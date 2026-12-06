import type { FitMode } from "../lib/viewerMath";
import type { ExtensionStatusKind } from "../hooks/useExtensionAssociation";
import ExtensionStatusButton from "./ExtensionStatusButton";

/** 뷰어 상단 툴바입니다. */
interface ViewerToolbarProps {
  fileName: string;
  currentIndex: number;
  totalCount: number;
  /** 맞춤 모드면 모드 이름, 수동 줌이면 퍼센트 문자열 */
  zoomLabel: string;
  fitMode: FitMode | null;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onApplyFitMode: (fitMode: FitMode) => void;
  onRotateClockwise: () => void;
  isBookmarked: boolean;
  onToggleBookmark: () => void;
  onClose: () => void;
  hideTopBar: boolean;
  onHideTopBarChange: (shouldHide: boolean) => void;
  showNavigator: boolean;
  onShowNavigatorChange: (shouldShow: boolean) => void;
  escapeExitsApp: boolean;
  onEscapeExitsAppChange: (shouldExit: boolean) => void;
  extensionStatusKind: ExtensionStatusKind;
  extensionStatusLabel: string;
  extensionStatusTitle: string;
  onExtensionAssociationClick: () => void;
}

export default function ViewerToolbar({
  fileName,
  currentIndex,
  totalCount,
  zoomLabel,
  fitMode,
  onZoomIn,
  onZoomOut,
  onApplyFitMode,
  onRotateClockwise,
  isBookmarked,
  onToggleBookmark,
  onClose,
  hideTopBar,
  onHideTopBarChange,
  showNavigator,
  onShowNavigatorChange,
  escapeExitsApp,
  onEscapeExitsAppChange,
  extensionStatusKind,
  extensionStatusLabel,
  extensionStatusTitle,
  onExtensionAssociationClick,
}: ViewerToolbarProps) {
  return (
    <header className="viewer-toolbar">
      <span className="viewer-title">{fileName}</span>
      <span className="viewer-counter">
        {currentIndex + 1} / {totalCount}
      </span>
      <div className="viewer-actions">
        <button type="button" onClick={onZoomOut}>
          −
        </button>
        <span className="zoom-label">{zoomLabel}</span>
        <button type="button" onClick={onZoomIn}>
          +
        </button>
        <div className="fit-group">
          <button
            type="button"
            className={fitMode === "all" ? "active" : undefined}
            onClick={() => onApplyFitMode("all")}
          >
            전체
          </button>
          <button
            type="button"
            className={fitMode === "height" ? "active" : undefined}
            onClick={() => onApplyFitMode("height")}
          >
            세로
          </button>
          <button
            type="button"
            className={fitMode === "width" ? "active" : undefined}
            onClick={() => onApplyFitMode("width")}
          >
            가로
          </button>
        </div>
        <button type="button" onClick={onRotateClockwise}>
          회전
        </button>
        <button
          type="button"
          className={isBookmarked ? "bookmark-toggle on" : "bookmark-toggle"}
          onClick={onToggleBookmark}
          title={isBookmarked ? "북마크 해제" : "북마크"}
        >
          {isBookmarked ? "★ 북마크됨" : "☆ 북마크"}
        </button>
        <button type="button" onClick={onClose}>
          목록으로
        </button>
        <ExtensionStatusButton
          kind={extensionStatusKind}
          label={extensionStatusLabel}
          title={extensionStatusTitle}
          onClick={onExtensionAssociationClick}
        />
        <label className="topbar-hide-toggle" title="미니맵 표시 설정">
          <input
            type="checkbox"
            checked={showNavigator}
            onChange={(event) => onShowNavigatorChange(event.currentTarget.checked)}
          />
          미니맵
        </label>
        <label className="topbar-hide-toggle" title="상단바 숨김 설정">
          <input
            type="checkbox"
            checked={hideTopBar}
            onChange={(event) => onHideTopBarChange(event.currentTarget.checked)}
          />
          상단바 숨김
        </label>
        <label
          className="topbar-hide-toggle"
          title="켜면 ESC를 눌렀을 때 앱을 종료하고, 끄면 목록으로 돌아갑니다"
        >
          <input
            type="checkbox"
            checked={escapeExitsApp}
            onChange={(event) => onEscapeExitsAppChange(event.currentTarget.checked)}
          />
          ESC 종료
        </label>
      </div>
    </header>
  );
}
