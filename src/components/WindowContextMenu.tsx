import {
  useCallback,
  useEffect,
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
}

/**
 * Windows 커스텀 제목표시줄 영역에서 우클릭했을 때 창 메뉴(최소화/최대화/종료)를 띄웁니다.
 * macOS는 네이티브 타이틀바를 쓰므로 동작하지 않습니다.
 */
export function useWindowContextMenu() {
  const [menu, setMenu] = useState<WindowMenuState | null>(null);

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
    event.preventDefault();

    const menuWidth = 168;
    const menuHeight = 132;
    const x = Math.max(6, Math.min(event.clientX, window.innerWidth - menuWidth - 6));
    const y = Math.max(6, Math.min(event.clientY, window.innerHeight - menuHeight - 6));
    setMenu({ x, y, isMaximized: false });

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
