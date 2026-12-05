import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * 창으로 파일/폴더를 끌어다 놓았을 때 첫 번째 경로만 알려주는 훅입니다.
 *
 * Tauri 웹뷰가 아닌 일반 브라우저 개발 환경에서는 이벤트가 오지 않습니다.
 */
export function useDragAndDropPaths(
  onFirstPathDropped: (droppedPath: string) => void,
): void {
  useEffect(() => {
    let isDisposed = false;
    let removeListener: (() => void) | undefined;

    void getCurrentWindow()
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;
        const firstDroppedPath = event.payload.paths[0];
        if (firstDroppedPath) onFirstPathDropped(firstDroppedPath);
      })
      .then((unlisten) => {
        if (isDisposed) unlisten();
        else removeListener = unlisten;
      })
      .catch(() => {
        // 일반 브라우저 개발 환경에서는 드래그앤드롭을 사용할 수 없습니다.
      });

    return () => {
      isDisposed = true;
      removeListener?.();
    };
  }, [onFirstPathDropped]);
}
