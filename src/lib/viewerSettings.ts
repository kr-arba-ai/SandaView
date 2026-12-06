import type { FitMode } from "./viewerMath";

/**
 * 뷰어 설정을 브라우저 저장소(localStorage)에 보관하는 모듈입니다.
 *
 * 현재는 "마지막으로 선택한 맞춤 모드", "상단바 숨김 설정",
 * "하단 정보바 표시 상태", "미니맵 표시 상태", "ESC 종료 설정"을 기억합니다.
 * 수동 줌(+/− 버튼으로 바꾼 배율)은 일시적인 값이라 저장하지 않습니다.
 */

const LAST_FIT_MODE_KEY = "sanda-view:last-fit-mode";
const HIDE_TOP_BAR_KEY = "sanda-view:hide-top-bar";
const SHOW_INFO_BAR_KEY = "sanda-view:show-info-bar";
const SHOW_NAVIGATOR_KEY = "sanda-view:show-navigator";
const ESCAPE_EXITS_APP_KEY = "sanda-view:escape-exits-app";
const PAGE_VIEWER_ENABLED_KEY = "sanda-view:page-viewer-enabled";
const PAGE_MODE_KEY = "sanda-view:page-mode";
const PAGE_PAIR_OFFSET_KEY = "sanda-view:page-pair-offset";
const PAGE_REVERSE_ORDER_KEY = "sanda-view:page-reverse-order";
const SPLIT_OFFSET_KEY = "sanda-view:split-offset";
const SPREAD_ASPECT_RATIO_KEY = "sanda-view:spread-aspect-ratio";
const WIDE_SPREAD_ALONE_IN_DOUBLE_KEY = "sanda-view:wide-spread-alone-in-double";

/** 페이지 보기 모드: 한 장씩(넓은 스프레드는 자동 자르기) / 두 장 스프레드 */
export type PageMode = "single" | "double";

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

/** 하단 정보바를 보여줄지 알려줍니다. 기본값은 숨김입니다. */
export function loadShowInfoBar(): boolean {
  try {
    return localStorage.getItem(SHOW_INFO_BAR_KEY) === "true";
  } catch {
    return false;
  }
}

/** 하단 정보바 표시 상태를 저장합니다. */
export function saveShowInfoBar(shouldShow: boolean): void {
  try {
    localStorage.setItem(SHOW_INFO_BAR_KEY, String(shouldShow));
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}

/** 미니맵을 보여줄지 알려줍니다. 기본값은 켜짐입니다. */
export function loadShowNavigator(): boolean {
  try {
    return localStorage.getItem(SHOW_NAVIGATOR_KEY) !== "false";
  } catch {
    return true;
  }
}

/** 미니맵 표시 상태를 저장합니다. */
export function saveShowNavigator(shouldShow: boolean): void {
  try {
    localStorage.setItem(SHOW_NAVIGATOR_KEY, String(shouldShow));
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}

function loadBoolean(key: string, defaultValue: boolean): boolean {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? defaultValue : saved === "true";
  } catch {
    return defaultValue;
  }
}

function saveBoolean(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}

/** 뷰어 모드(페이지 보기 기능) 자체가 켜져 있는지 알려줍니다. 기본값은 켜짐입니다. */
export function loadPageViewerEnabled(): boolean {
  return loadBoolean(PAGE_VIEWER_ENABLED_KEY, true);
}

export function savePageViewerEnabled(value: boolean): void {
  saveBoolean(PAGE_VIEWER_ENABLED_KEY, value);
}

/** 마지막으로 선택한 페이지 보기 모드를 불러옵니다. 기본값은 한 장 보기입니다. */
export function loadPageMode(): PageMode {
  try {
    return localStorage.getItem(PAGE_MODE_KEY) === "double" ? "double" : "single";
  } catch {
    return "single";
  }
}

export function savePageMode(value: PageMode): void {
  try {
    localStorage.setItem(PAGE_MODE_KEY, value);
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}

/** 두 장 보기 짝 오프셋(0: 1-2·3-4 / 1: 1 단독·2-3·4-5)을 불러옵니다. */
export function loadPagePairOffset(): number {
  try {
    return localStorage.getItem(PAGE_PAIR_OFFSET_KEY) === "1" ? 1 : 0;
  } catch {
    return 0;
  }
}

export function savePagePairOffset(value: number): void {
  try {
    localStorage.setItem(PAGE_PAIR_OFFSET_KEY, value === 1 ? "1" : "0");
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}

/** 읽기 순서 역순(오른쪽 페이지/반쪽 먼저)인지 알려줍니다. 기본값은 좌→우입니다. */
export function loadPageReverseOrder(): boolean {
  return loadBoolean(PAGE_REVERSE_ORDER_KEY, false);
}

export function savePageReverseOrder(value: boolean): void {
  saveBoolean(PAGE_REVERSE_ORDER_KEY, value);
}

const SPLIT_OFFSET_MIN = -15;
const SPLIT_OFFSET_MAX = 15;

export function clampSplitOffset(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(SPLIT_OFFSET_MAX, Math.max(SPLIT_OFFSET_MIN, Math.round(value)));
}

/** 스프레드 자르기 오프셋(%)을 불러옵니다. 기본값은 0(가운데)입니다. */
export function loadSplitOffset(): number {
  try {
    const saved = localStorage.getItem(SPLIT_OFFSET_KEY);
    return saved === null ? 0 : clampSplitOffset(Number(saved));
  } catch {
    return 0;
  }
}

export function saveSplitOffset(value: number): void {
  try {
    localStorage.setItem(SPLIT_OFFSET_KEY, String(clampSplitOffset(value)));
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}

const SPREAD_RATIO_MIN = 1;
const SPREAD_RATIO_MAX = 1.8;
const SPREAD_RATIO_DEFAULT = 1.15;

export function clampSpreadRatio(value: number): number {
  if (!Number.isFinite(value)) return SPREAD_RATIO_DEFAULT;
  return Math.min(SPREAD_RATIO_MAX, Math.max(SPREAD_RATIO_MIN, value));
}

/** 스프레드 인식 비율(가로÷세로 임계값)을 불러옵니다. 기본값은 1.15입니다. */
export function loadSpreadAspectRatio(): number {
  try {
    const saved = localStorage.getItem(SPREAD_ASPECT_RATIO_KEY);
    return saved === null ? SPREAD_RATIO_DEFAULT : clampSpreadRatio(Number(saved));
  } catch {
    return SPREAD_RATIO_DEFAULT;
  }
}

export function saveSpreadAspectRatio(value: number): void {
  try {
    localStorage.setItem(SPREAD_ASPECT_RATIO_KEY, String(clampSpreadRatio(value)));
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}

/**
 * 두 장 보기에서 넓은 스프레드 이미지를 그대로(자르지 않고, 다음 장과 붙이지 않고)
 * 단독으로 표시할지 알려줍니다. 기본값은 켜짐입니다.
 */
export function loadWideSpreadAloneInDouble(): boolean {
  return loadBoolean(WIDE_SPREAD_ALONE_IN_DOUBLE_KEY, true);
}

export function saveWideSpreadAloneInDouble(value: boolean): void {
  saveBoolean(WIDE_SPREAD_ALONE_IN_DOUBLE_KEY, value);
}

/** ESC 종료 설정이 켜져 있는지 알려줍니다. 기본값은 꺼짐(목록으로 돌아가기)입니다. */
export function loadEscapeExitsApp(): boolean {
  try {
    return localStorage.getItem(ESCAPE_EXITS_APP_KEY) === "true";
  } catch {
    return false;
  }
}

/** ESC 종료 설정을 저장합니다. */
export function saveEscapeExitsApp(shouldExit: boolean): void {
  try {
    localStorage.setItem(ESCAPE_EXITS_APP_KEY, String(shouldExit));
  } catch {
    // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
  }
}
