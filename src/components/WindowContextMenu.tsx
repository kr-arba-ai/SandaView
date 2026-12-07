import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { exitApp } from "../lib/exitApp";

const IS_WINDOWS = /Windows/.test(navigator.userAgent);

interface WindowMenuState {
  x: number;
  y: number;
  isMaximized: boolean;
  copyPath: string | null;
}

interface WindowContextMenuOptions {
  /** 우클릭한 요소에서 복사할 이미지 경로를 찾습니다. 없으면 복사 항목을 표시하지 않습니다. */
  getImageCopyPath?: (target: HTMLElement) => string | null;
  onCopyImage?: (path: string) => void | Promise<void>;
}

/**
 * Windows에서 창 전체에서 우클릭했을 때 창 메뉴(최소화/최대화/종료)를 띄웁니다.
 * macOS는 네이티브 타이틀바를 쓰므로 동작하지 않습니다.
 */
export function useWindowContextMenu(options?: WindowContextMenuOptions) {
  const [menu, setMenu] = useState<WindowMenuState | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (!menu) return undefined;

    function handlePointerDown(event: PointerEvent) {
      if (!(event.target as HTMLElement).closest(".window-context-menu")) {
        setMenu(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMenu(null);
      }
    }

    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("blur", closeMenu);
    };
  }, [menu, closeMenu]);

  const handleContextMenu = useCallback((event: ReactMouseEvent) => {
    if (!IS_WINDOWS) return;
    // 이름 수정 같은 입력칸에서는 기본 편집 메뉴를 둡니다.
    if ((event.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) {
      return;
    }
    event.preventDefault();

    const target = event.target as HTMLElement;
    const copyPath =
      optionsRef.current?.getImageCopyPath?.(target) &&
      optionsRef.current?.onCopyImage
        ? optionsRef.current.getImageCopyPath(target)
        : null;

    const menuWidth = 168;
    const menuHeight = copyPath ? 172 : 132;
    const x = Math.max(6, Math.min(event.clientX, window.innerWidth - menuWidth - 6));
    const y = Math.max(6, Math.min(event.clientY, window.innerHeight - menuHeight - 6));
    setMenu({ x, y, isMaximized: false, copyPath });

    try {
      void getCurrentWindow()
        .isMaximized()
        .then((isMaximized) =>
          setMenu((previous) => (previous ? { ...previous, isMaximized } : previous)),
        )
        .catch(() => undefined);
    } catch {
      // Tauri 웹뷰 밖에서는 창 상태를 알 수 없습니다.
    }
  }, []);

  const runWindowAction = useCallback((action: () => void) => {
    action();
    setMenu(null);
  }, []);

  const menuElement = menu ? (
    <div
      className="window-context-menu"
      style={{ left: menu.x, top: menu.y }}
      role="menu"
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {menu.copyPath ? (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const path = menu.copyPath;
              setMenu(null);
              if (path) void optionsRef.current?.onCopyImage?.(path);
            }}
          >
            이미지 복사
          </button>
          <div className="window-menu-separator" />
        </>
      ) : null}
      <button
        type="button"
        role="menuitem"
        onClick={() =>
          runWindowAction(() => {
            try {
              void getCurrentWindow()
                .minimize()
                .catch(() => undefined);
            } catch {
              // Tauri 웹뷰 밖에서는 창을 줄일 수 없습니다.
            }
          })
        }
      >
        최소화
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() =>
          runWindowAction(() => {
            try {
              void getCurrentWindow()
                .toggleMaximize()
                .catch(() => undefined);
            } catch {
              // Tauri 웹뷰 밖에서는 최대화할 수 없습니다.
            }
          })
        }
      >
        {menu.isMaximized ? "복원" : "최대화"}
      </button>
      <button type="button" role="menuitem" onClick={() => runWindowAction(exitApp)}>
        종료
      </button>
    </div>
  ) : null;

  return { handleContextMenu, menuElement, isOpen: menu !== null };
}
