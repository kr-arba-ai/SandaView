import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * 파일 연결(이미지 파일을 더블클릭해 앱 실행)로 열린 파일을 처리하는 훅입니다.
 *
 * - 앱 시작 시: Rust 대기열에 있던 파일 경로를 가져와 엽니다.
 * - 앱 실행 중: Rust가 "open-image-path" 이벤트로 알려준 파일을 엽니다.
 *
 * 두 경우 모두 폴더를 스캔하고 해당 파일을 뷰어에서 여는
 * 기존 처리(openDroppedPath)를 재사용합니다.
 */
export function useExternalOpenEvents(onOpenPath: (path: string) => void): void {
  useEffect(() => {
    let isDisposed = false;
    let removeListener: (() => void) | undefined;

    void (async () => {
      // 먼저 이벤트 리스너를 등록해, 등록 뒤에 도착하는 파일을 놓치지 않습니다.
      const unlisten = await listen<string>("open-image-path", (event) => {
        if (!isDisposed) onOpenPath(event.payload);
      }).catch(() => undefined);

      if (isDisposed) {
        unlisten?.();
        return;
      }
      removeListener = unlisten;

      const pendingPath = await invoke<string | null>("take_pending_open_file").catch(
        () => null,
      );
      if (!isDisposed && pendingPath) onOpenPath(pendingPath);
    })();

    return () => {
      isDisposed = true;
      removeListener?.();
    };
  }, [onOpenPath]);
}
