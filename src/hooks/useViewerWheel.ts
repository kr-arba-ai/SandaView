import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Size } from "../lib/viewerMath";

/**
 * 마우스 휠로 이미지를 탐색하는 훅입니다.
 *
 * 동작 규칙
 * 1. 세로 휠: 이미지 안에서 위/아래로 팬합니다. 좌우 팬은 하지 않습니다.
 * 2. 스크롤 끝에 닿으면 이미지가 잠깐 딸려오며 걸린 느낌을 주고,
 *    그 상태에서 잠시 뒤에 다시 휠해야 다음/이전 이미지로 넘어갑니다.
 *    반대 방향으로 휠하면 걸림이 바로 풀립니다.
 * 3. 가로 휠(또는 Shift+휠): 팬하지 않고 곧바로 이전/다음 이미지로 넘어갑니다.
 * 4. Ctrl(또는 Cmd)+휠: 확대/축소합니다. (맞춤 해제는 호출 측에서 처리)
 *
 * 반환값의 verticalEdgePull은 끝에 걸린 정도를 나타내는 추가 오프셋으로,
 * 렌더링 시 이미지의 Y 위치에 더하면 됩니다.
 */
interface UseViewerWheelOptions {
  stageRef: RefObject<HTMLDivElement | null>;
  stageSize: Size | null;
  offset: { x: number; y: number };
  maxPanY: number;
  onMoveImage: (nextOffset: { x: number; y: number }) => void;
  onZoomAtPointer: (factor: number, clientX: number, clientY: number) => void;
  onPreviousImage: () => void;
  onNextImage: () => void;
}

type EdgeDirection = "next" | "prev";

/** 끝에 걸린 뒤 다시 휠했을 때 넘어가기까지 기다리는 시간(ms) */
const EDGE_HOLD_MS = 260;
/** 걸림을 풀어버리는 시간(ms). 이 안에 다시 휠하면 넘어갑니다. */
const EDGE_RELEASE_MS = 1200;
/** 걸렸을 때 이미지가 딸려오는 기본 거리(px) */
const EDGE_PULL_STEP_PX = 12;
/** 걸림으로 딸려올 수 있는 최대 거리(px) */
const EDGE_PULL_MAX_PX = 20;
/** 가로 휠 한 번으로 넘긴 뒤 연속 이벤트를 무시하는 시간(ms) */
const HORIZONTAL_NAV_LOCK_MS = 300;
/** 가로 휠을 몇 px 이상 굴렸을 때 한 장 넘어갈지 정하는 기준값 */
const HORIZONTAL_NAV_THRESHOLD_PX = 50;

export function useViewerWheel({
  stageRef,
  stageSize,
  offset,
  maxPanY,
  onMoveImage,
  onZoomAtPointer,
  onPreviousImage,
  onNextImage,
}: UseViewerWheelOptions) {
  const [verticalEdgePull, setVerticalEdgePull] = useState(0);

  const edgeHoldRef = useRef<{ direction: EdgeDirection; expiresAt: number } | null>(null);
  const edgePullTimerRef = useRef<number | null>(null);
  const edgeReleaseTimerRef = useRef<number | null>(null);
  const horizontalAccumulatorRef = useRef(0);
  const horizontalNavLockedUntilRef = useRef(0);

  /** 걸림 상태와 딸려온 오프셋을 모두 해제합니다. */
  const clearVerticalEdgeHold = useCallback(() => {
    edgeHoldRef.current = null;
    setVerticalEdgePull(0);
    if (edgePullTimerRef.current !== null) window.clearTimeout(edgePullTimerRef.current);
    if (edgeReleaseTimerRef.current !== null) window.clearTimeout(edgeReleaseTimerRef.current);
    edgePullTimerRef.current = null;
    edgeReleaseTimerRef.current = null;
  }, []);

  // 언마운트 시 타이머를 정리합니다.
  useEffect(() => {
    return () => {
      if (edgePullTimerRef.current !== null) window.clearTimeout(edgePullTimerRef.current);
      if (edgeReleaseTimerRef.current !== null) window.clearTimeout(edgeReleaseTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const stageElement = stageRef.current;
    if (!stageElement) return undefined;

    /** 휠 델타를 픽셀 단위로 바꿉니다 (라인/페이지 단위 휠 대응). */
    function toPixels(delta: number, pageSize: number, deltaMode: number): number {
      if (deltaMode === 1) return delta * 33; // 한 줄씩 이동하는 휠
      if (deltaMode === 2) return Math.sign(delta) * pageSize; // 한 페이지씩 이동하는 휠
      return delta;
    }

    /** 스크롤 끝에 닿았을 때 "걸렸다"는 느낌을 주는 처리를 시작합니다. */
    function startEdgeHold(direction: EdgeDirection) {
      edgeHoldRef.current = { direction, expiresAt: performance.now() + EDGE_HOLD_MS };
      setVerticalEdgePull(direction === "next" ? -EDGE_PULL_STEP_PX : EDGE_PULL_STEP_PX);

      if (edgePullTimerRef.current !== null) window.clearTimeout(edgePullTimerRef.current);
      if (edgeReleaseTimerRef.current !== null) window.clearTimeout(edgeReleaseTimerRef.current);

      // 잠시 뒤 딸려왔던 이미지를 제자리로 되돌리고, 그 뒤로는 넘어갈 준비가 됩니다.
      edgePullTimerRef.current = window.setTimeout(() => setVerticalEdgePull(0), EDGE_HOLD_MS);
      // 너무 오래 지나면 걸림 자체를 풀어 다음 휠에서 다시 걸리게 합니다.
      edgeReleaseTimerRef.current = window.setTimeout(() => {
        edgeHoldRef.current = null;
      }, EDGE_RELEASE_MS);
    }

    /** 끝에 걸린 상태에서 휠이 들어왔을 때 넘어갈 차례인지 판단합니다. */
    function handleWheelBeyondEdge(direction: EdgeDirection) {
      const hold = edgeHoldRef.current;
      const now = performance.now();

      if (!hold || hold.direction !== direction || now < hold.expiresAt) {
        if (!hold || hold.direction !== direction) {
          startEdgeHold(direction);
        } else {
          // 아직 기다리는 중: 딸려오는 정도를 조금씩 키웁니다.
          setVerticalEdgePull((previousPull) =>
            direction === "next"
              ? Math.max(-EDGE_PULL_MAX_PX, previousPull - 4)
              : Math.min(EDGE_PULL_MAX_PX, previousPull + 4),
          );
        }
        return;
      }

      // 충분히 걸린 뒤의 휠이므로 이제 다음/이전 이미지로 넘어갑니다.
      clearVerticalEdgeHold();
      if (direction === "next") onNextImage();
      else onPreviousImage();
    }

    /** 세로 휠: 위/아래 팬만 하고, 끝에 닿으면 걸림 처리를 합니다. */
    function panVerticallyOrHold(amount: number) {
      if (amount === 0) return;
      horizontalAccumulatorRef.current = 0;

      const isAtTopEdge = offset.y >= maxPanY - 0.5;
      const isAtBottomEdge = offset.y <= -maxPanY + 0.5;

      if (amount > 0 && isAtBottomEdge) {
        handleWheelBeyondEdge("next");
        return;
      }
      if (amount < 0 && isAtTopEdge) {
        handleWheelBeyondEdge("prev");
        return;
      }

      // 반대 방향으로 움직이기 시작하면 걸림을 풉니다.
      if (edgeHoldRef.current) clearVerticalEdgeHold();

      const nextOffsetY = Math.min(maxPanY, Math.max(-maxPanY, offset.y - amount));
      onMoveImage({ x: offset.x, y: nextOffsetY });
    }

    /** 가로 휠: 팬하지 않고 일정량 이상 굴리면 이전/다음 이미지로 넘어갑니다. */
    function navigateHorizontally(deltaX: number) {
      const now = performance.now();
      if (now < horizontalNavLockedUntilRef.current) return;

      horizontalAccumulatorRef.current += deltaX;
      if (Math.abs(horizontalAccumulatorRef.current) < HORIZONTAL_NAV_THRESHOLD_PX) return;

      const shouldGoNext = horizontalAccumulatorRef.current > 0;
      horizontalAccumulatorRef.current = 0;
      horizontalNavLockedUntilRef.current = now + HORIZONTAL_NAV_LOCK_MS;
      clearVerticalEdgeHold();
      if (shouldGoNext) onNextImage();
      else onPreviousImage();
    }

    function handleWheel(event: WheelEvent) {
      event.preventDefault();

      const deltaX = toPixels(event.deltaX, stageSize?.width ?? 400, event.deltaMode);
      const deltaY = toPixels(event.deltaY, stageSize?.height ?? 400, event.deltaMode);

      // Ctrl+휠(또는 트랙패드 핀치): 확대/축소
      if (event.ctrlKey || event.metaKey) {
        if (deltaY === 0) return;
        clearVerticalEdgeHold();
        const factor = Math.exp(-deltaY * 0.0015);
        onZoomAtPointer(Math.min(2, Math.max(0.5, factor)), event.clientX, event.clientY);
        return;
      }

      if (Math.abs(deltaX) >= Math.abs(deltaY) && deltaX !== 0) {
        navigateHorizontally(deltaX);
      } else {
        panVerticallyOrHold(deltaY);
      }
    }

    stageElement.addEventListener("wheel", handleWheel, { passive: false });
    return () => stageElement.removeEventListener("wheel", handleWheel);
  }, [
    stageRef,
    stageSize,
    offset,
    maxPanY,
    onMoveImage,
    onZoomAtPointer,
    onPreviousImage,
    onNextImage,
    clearVerticalEdgeHold,
  ]);

  return { verticalEdgePull, clearVerticalEdgeHold };
}
