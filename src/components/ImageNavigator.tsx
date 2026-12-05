import { convertFileSrc } from "@tauri-apps/api/core";
import { getRotatedSize, type Size } from "../lib/viewerMath";

/**
 * 확대됐을 때 전체 이미지에서 지금 보이는 영역을 대략적으로 보여주는 미니맵입니다.
 *
 * - 작은 썸네일 위에 현재 보이는 영역을 사각형으로 표시합니다.
 * - 전체 이미지 크기와 보이는 영역의 크기를 함께 알려줍니다.
 * - 전체가 화면에 다 들어갈 때(스크롤 여유 없음)는 렌더링하지 않습니다.
 */
interface ImageNavigatorProps {
  imagePath: string;
  naturalSize: Size | null;
  stageSize: Size | null;
  rotationDegrees: number;
  effectiveZoom: number;
  offset: { x: number; y: number };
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
}: ImageNavigatorProps) {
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

  return (
    <div className="image-navigator">
      <div
        className="navigator-box"
        style={{
          aspectRatio: `${rotatedSize.width} / ${rotatedSize.height}`,
          width: `${boxWidth}px`,
        }}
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
      <div className="navigator-info">
        <span>
          전체 {rotatedSize.width}×{rotatedSize.height}
        </span>
        <span>
          영역 {Math.round(Math.min(visibleWidth, rotatedSize.width))}×
          {Math.round(Math.min(visibleHeight, rotatedSize.height))}
        </span>
        <span>
          위치 {Math.round(visibleLeft)}, {Math.round(visibleTop)}
        </span>
      </div>
    </div>
  );
}
