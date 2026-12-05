import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * 현재 창을 닫아 앱을 종료합니다.
 *
 * Tauri 권한 목록에 `core:window:allow-close`가 있어야 실제로 닫힙니다.
 * (기본 권한 묶음에는 닫기 명령이 포함돼 있지 않습니다.)
 */
export function exitApp(): void {
  try {
    void getCurrentWindow()
      .close()
      .catch(() => undefined);
  } catch {
    // Tauri 웹뷰 밖에서는 창을 닫을 수 없습니다.
  }
}
