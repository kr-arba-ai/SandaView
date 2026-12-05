import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getRotatedSize, type Size } from "../lib/viewerMath";

/**
 * 확대됐을 때 전체 이미지에서 지금 보이는 영역을 대략적으로 보여주는 미니맵입니다.
 *
 * - 작은 썸네일 위에 현재 보이는 영역을 사각형으로 표시합니다.
 * - 미니맵을 클릭하거나 끌면 그 위치가 화면 중앙에 오도록 이미지를 이동합니다.
 * - 전체가 화면에 다 들어갈 때(스크롤 여유 없음)는 렌더링하지 않습니다.
 */
interface ImageNavigatorProps {
  imagePath: string;
  naturalSize: Size | null;
  stageSize: Size | null;
  rotationDegrees: number;
  effectiveZoom: number;
  offset: { x: number; y: number };
  /** 미니맵에서 클릭/드래그한 위치(전체 이미지 대비 비율 0~1)를 알려줍니다. */
  onSelectPosition: (relativeX: number, relativeY: number) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export default function ImageNavigator({
  imagePath,
  naturalSize,
  stageSize,
  rotationDegrees,
  effectiveZoom,
  offset,
  onSelectPosition,
}: ImageNavigatorProps) {
  const [isDragging, setIsDragging] = useState(false);

  const rotatedSize = getRotatedSize(naturalSize, rotationDegrees);
  if (!rotatedSize || !stageSize || effectiveZoom <= 0) return null;

  const visibleWidth = stageSize.width / effectiveZoom;
  const visibleHeight = stageSize.height / effectiveZoom;

  // 전체가 다 보이면(확대되지 않음) 미니맵이 필요 없습니다.
  if (visibleWidth >= rotatedSize.width && visibleHeight >= rotatedSize.height) {
    return null;
  }

  // 이미지 중심 기준으로 보이는 영역의 중심을 구하고, 경계 안쪽으로 제한합니다.
  const visibleCenterX = rotatedSize.width / 2 - offset.x / effectiveZoom;
  const visibleCenterY = rotatedSize.height / 2 - offset.y / effectiveZoom;
  const visibleLeft = clamp(
    visibleCenterX - visibleWidth / 2,
    0,
    Math.max(0, rotatedSize.width - visibleWidth),
  );
  const visibleTop = clamp(
    visibleCenterY - visibleHeight / 2,
    0,
    Math.max(0, rotatedSize.height - visibleHeight),
  );

  const boxWidth = Math.min(176, Math.round((180 * rotatedSize.width) / rotatedSize.height));

  function moveToPointer(event: ReactPointerEvent<HTMLDivElement>) {
    const boxRect = event.currentTarget.getBoundingClientRect();
    if (boxRect.width <= 0 || boxRect.height <= 0) return;
    onSelectPosition(
      clamp((event.clientX - boxRect.left) / boxRect.width, 0, 1),
      clamp((event.clientY - boxRect.top) / boxRect.height, 0, 1),
    );
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    setIsDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 포인터 캡처가 실패해도 이동은 계속됩니다.
    }
    moveToPointer(event);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (isDragging) moveToPointer(event);
  }

  function finishDragging() {
    setIsDragging(false);
  }

  return (
    <div className="image-navigator">
      <div
        className={`navigator-box${isDragging ? " is-dragging" : ""}`}
        style={{
          aspectRatio: `${rotatedSize.width} / ${rotatedSize.height}`,
          width: `${boxWidth}px`,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDragging}
        onPointerCancel={finishDragging}
      >
        <img
          className="navigator-img"
          src={convertFileSrc(imagePath)}
          alt=""
          draggable={false}
        />
        <div
          className="navigator-viewport"
          style={{
            left: `${(visibleLeft / rotatedSize.width) * 100}%`,
            top: `${(visibleTop / rotatedSize.height) * 100}%`,
            width: `${Math.min(100, (visibleWidth / rotatedSize.width) * 100)}%`,
            height: `${Math.min(100, (visibleHeight / rotatedSize.height) * 100)}%`,
          }}
        />
      </div>
    </div>
  );
}
