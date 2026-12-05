/**
 * 뷰어의 크기 계산만 담당하는 순수 함수 모음입니다.
 *
 * 화면에 영향을 주지 않으므로 입력(스테이지 크기, 원본 크기, 회전 각도,
 * 줌)만으로 결과를 예측할 수 있습니다.
 */

/** 맞춤 방식: 전체가 보이게 / 너비를 가득 / 높이를 가득 */
export type FitMode = "all" | "width" | "height";

export interface Size {
  width: number;
  height: number;
}

export const FIT_LABEL: Record<FitMode, string> = {
  all: "전체 맞춤",
  width: "가로 맞춤",
  height: "세로 맞춤",
};

/** 이미지가 스테이지 가장자리에 딱 붙지 않도록 남겨두는 여유 비율 */
const FIT_MARGIN = 0.92;

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 32;

/** 줌 배율을 허용 범위 안으로 제한합니다. */
export function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

/**
 * 회전 각도를 반영한 이미지 크기입니다.
 * 90도/270도 회전이면 가로와 세로가 서로 바뀝니다.
 */
export function getRotatedSize(naturalSize: Size | null, rotationDegrees: number): Size | null {
  if (!naturalSize) return null;
  const isTurnedSideways = rotationDegrees % 180 !== 0;
  return isTurnedSideways
    ? { width: naturalSize.height, height: naturalSize.width }
    : naturalSize;
}

/**
 * 맞춤 모드에 필요한 배율을 계산합니다.
 *
 * - 전체 맞춤(all): 이미지가 스테이지에 모두 들어가는 배율
 * - 가로 맞춤(width): 이미지 너비가 스테이지를 가득 채우는 배율
 * - 세로 맞춤(height): 이미지 높이가 스테이지를 가득 채우는 배율
 *
 * 수동 줌(fitMode = null)이거나 크기를 아직 모르면 null을 돌려줍니다.
 */
export function computeFitScale(
  stageSize: Size | null,
  naturalSize: Size | null,
  rotationDegrees: number,
  fitMode: FitMode | null,
): number | null {
  if (!fitMode) return null;

  const rotatedSize = getRotatedSize(naturalSize, rotationDegrees);
  if (!stageSize || !rotatedSize) return null;

  const scaleForWidth = (stageSize.width * FIT_MARGIN) / rotatedSize.width;
  const scaleForHeight = (stageSize.height * FIT_MARGIN) / rotatedSize.height;

  switch (fitMode) {
    case "width":
      return scaleForWidth;
    case "height":
      return scaleForHeight;
    case "all":
      return Math.min(scaleForWidth, scaleForHeight);
  }
}

/**
 * 이미지 중심에서 위/아래/왼쪽/오른쪽으로 팬(이동)할 수 있는 최대 거리입니다.
 *
 * 표시 크기가 스테이지보다 클 때만 0보다 커집니다.
 * 이 값을 이용해 휠 스크롤이 가능한 범위를 판단합니다.
 */
export function computeMaxPan(
  stageSize: Size | null,
  naturalSize: Size | null,
  rotationDegrees: number,
  zoom: number,
): { x: number; y: number } {
  const rotatedSize = getRotatedSize(naturalSize, rotationDegrees);
  if (!stageSize || !rotatedSize) return { x: 0, y: 0 };

  const displayedWidth = rotatedSize.width * zoom;
  const displayedHeight = rotatedSize.height * zoom;
  const viewportWidth = stageSize.width * FIT_MARGIN;
  const viewportHeight = stageSize.height * FIT_MARGIN;

  return {
    x: Math.max(0, (displayedWidth - viewportWidth) / 2),
    y: Math.max(0, (displayedHeight - viewportHeight) / 2),
  };
}
