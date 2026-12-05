import { useEffect, type RefObject } from "react";
import type { Size } from "../lib/viewerMath";

/**
 * 마우스 휠로 이미지를 탐색하는 훅입니다.
 *
 * 동작 규칙
 * 1. 이미지 안에 스크롤할 수 있는 여유(넘치는 부분)가 있을 때는
 *    휠이 이미지 안에서 팬(이동)만 합니다.
 * 2. 스크롤 끝에 닿은 뒤 한 번 더 휠하면 그 방향의 다음/이전
 *    이미지로 넘어갑니다.
 * 3. 넘치는 부분이 전혀 없을 때는 휠이 곧바로 다음/이전 이미지로
 *    넘어갑니다.
 *
 * 세로 방향으로만 넘칠 때는 세로 휠이 세로 스크롤을,
 * 가로로만 넘칠 때는 세로 휠이 가로 스크롤을 대신합니다.
 */
interface UseViewerWheelOptions {
  stageRef: RefObject<HTMLDivElement | null>;
  stageSize: Size | null;
  offset: { x: number; y: number };
  maxPanX: number;
  maxPanY: number;
  onMoveImage: (nextOffset: { x: number; y: number }) => void;
  onPreviousImage: () => void;
  onNextImage: () => void;
}

export function useViewerWheel({
  stageRef,
  stageSize,
  offset,
  maxPanX,
  maxPanY,
  onMoveImage,
  onPreviousImage,
  onNextImage,
}: UseViewerWheelOptions): void {
  useEffect(() => {
    const stageElement = stageRef.current;
    if (!stageElement) return undefined;

    /** 휠 델타를 픽셀 단위로 바꿉니다 (라인/페이지 단위 휠 대응). */
    function toPixels(delta: number, pageSize: number, deltaMode: number): number {
      if (deltaMode === 1) return delta * 33; // 한 줄씩 이동하는 휠
      if (deltaMode === 2) return Math.sign(delta) * pageSize; // 한 페이지씩 이동하는 휠
      return delta;
    }

    /**
     * 한 축 방향으로 팬을 시도합니다.
     * 이미 스크롤 끝에 있으면 팬 대신 그 방향의 이미지로 넘어갑니다.
     */
    function panOrNavigate(axis: "x" | "y", amount: number) {
      if (amount === 0) return;

      const maxPan = axis === "x" ? maxPanX : maxPanY;
      const currentOffset = axis === "x" ? offset.x : offset.y;
      const nextOffset = Math.min(maxPan, Math.max(-maxPan, currentOffset - amount));

      if (nextOffset === currentOffset) {
        // 더 이상 스크롤할 수 없으므로 이미지 탐색으로 넘어갑니다.
        if (amount > 0) onNextImage();
        else onPreviousImage();
        return;
      }

      if (axis === "x") onMoveImage({ x: nextOffset, y: offset.y });
      else onMoveImage({ x: offset.x, y: nextOffset });
    }

    function handleWheel(event: WheelEvent) {
      event.preventDefault();

      const deltaX = toPixels(event.deltaX, stageSize?.width ?? 400, event.deltaMode);
      const deltaY = toPixels(event.deltaY, stageSize?.height ?? 400, event.deltaMode);

      if (Math.abs(deltaX) >= Math.abs(deltaY) && deltaX !== 0) {
        // 트랙패드처럼 가로 휠이 있는 경우
        panOrNavigate("x", deltaX);
      } else if (maxPanY > 0) {
        // 세로로 넘치는 이미지는 세로 휠로 스크롤합니다.
        panOrNavigate("y", deltaY);
      } else if (maxPanX > 0) {
        // 가로로만 넘치는 이미지는 세로 휠이 가로 스크롤을 대신합니다.
        panOrNavigate("x", deltaY);
      } else if (deltaY > 0) {
        onNextImage();
      } else if (deltaY < 0) {
        onPreviousImage();
      }
    }

    stageElement.addEventListener("wheel", handleWheel, { passive: false });
    return () => stageElement.removeEventListener("wheel", handleWheel);
  }, [
    stageRef,
    stageSize,
    offset,
    maxPanX,
    maxPanY,
    onMoveImage,
    onPreviousImage,
    onNextImage,
  ]);
}
