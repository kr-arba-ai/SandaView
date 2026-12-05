import type { FitMode } from "./viewerMath";

/**
 * 뷰어 설정을 브라우저 저장소(localStorage)에 보관하는 모듈입니다.
 *
 * 현재는 "마지막으로 선택한 맞춤 모드"와 "상단바 숨김 설정"을 기억합니다.
 * 수동 줌(+/− 버튼으로 바꾼 배율)은 일시적인 값이라 저장하지 않습니다.
 */

const LAST_FIT_MODE_KEY = "sanda-view:last-fit-mode";
const HIDE_TOP_BAR_KEY = "sanda-view:hide-top-bar";

const FIT_MODES: readonly FitMode[] = ["all", "width", "height"];

function isFitMode(value: string | null): value is FitMode {
  return value !== null && (FIT_MODES as readonly string[]).includes(value);
}

/** 마지막으로 선택한 맞춤 모드를 불러옵니다. 없으면 전체 맞춤을 기본값으로 합니다. */
export function loadLastFitMode(): FitMode {
  try {
    const savedMode = localStorage.getItem(LAST_FIT_MODE_KEY);
    return isFitMode(savedMode) ? savedMode : "all";
  } catch {
    return "all";
  }
}

/** 맞춤 모드를 선택하면 다음에 참고할 수 있게 저장합니다. */
export function saveLastFitMode(fitMode: FitMode): void {
  try {
    localStorage.setItem(LAST_FIT_MODE_KEY, fitMode);
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}

/** 상단바 숨김 설정이 켜져 있는지 알려줍니다. 기본값은 꺼짐입니다. */
export function loadHideTopBar(): boolean {
  try {
    return localStorage.getItem(HIDE_TOP_BAR_KEY) === "true";
  } catch {
    return false;
  }
}

/** 상단바 숨김 설정을 저장합니다. */
export function saveHideTopBar(shouldHide: boolean): void {
  try {
    localStorage.setItem(HIDE_TOP_BAR_KEY, String(shouldHide));
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}
