import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FitMode } from "../lib/viewerMath";
import type { PageMode } from "../lib/viewerSettings";
import type { ExtensionStatusKind } from "../hooks/useExtensionAssociation";
import ExtensionStatusButton from "./ExtensionStatusButton";
import { useWindowContextMenu } from "./WindowContextMenu";

/** 뷰어 모드 메뉴의 분할 버튼 행입니다. */
function SegmentRow({
  value,
  options,
  disabled,
  onChange,
}: {
  value: string;
  options: { value: string; label: ReactNode }[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="fit-group vmm-seg">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={value === option.value ? "active" : undefined}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const IS_WINDOWS = /Windows/.test(navigator.userAgent);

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
  /** 압축 세션(임시 폴더)에서는 북마크를 쓰지 않습니다. */
  bookmarkDisabled?: boolean;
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
  /** 뷰어 모드 메뉴가 열려 있는지 알립니다. (상단바 숨김 중에도 메뉴를 유지하기 위함) */
  onViewerModeMenuOpenChange?: (open: boolean) => void;
  /** 창 우클릭 메뉴가 열려 있는지 알립니다. (상단바 숨김 중에도 메뉴를 유지하기 위함) */
  onWindowMenuOpenChange?: (open: boolean) => void;
  /* --- 뷰어 모드(페이지 보기) 설정 --- */
  viewerModeEnabled: boolean;
  onViewerModeEnabledChange: (enabled: boolean) => void;
  pageMode: PageMode;
  onPageModeChange: (mode: PageMode) => void;
  pairOffset: number;
  onPairOffsetChange: (offset: number) => void;
  reverseOrder: boolean;
  onReverseOrderChange: (reversed: boolean) => void;
  wideSpreadAloneInDouble: boolean;
  onWideSpreadAloneInDoubleChange: (alone: boolean) => void;
  splitOffset: number;
  onSplitOffsetChange: (offset: number) => void;
  spreadRatio: number;
  onSpreadRatioChange: (ratio: number) => void;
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
  bookmarkDisabled = false,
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
  onViewerModeMenuOpenChange,
  onWindowMenuOpenChange,
  viewerModeEnabled,
  onViewerModeEnabledChange,
  pageMode,
  onPageModeChange,
  pairOffset,
  onPairOffsetChange,
  reverseOrder,
  onReverseOrderChange,
  wideSpreadAloneInDouble,
  onWideSpreadAloneInDoubleChange,
  splitOffset,
  onSplitOffsetChange,
  spreadRatio,
  onSpreadRatioChange,
}: ViewerToolbarProps) {
  const [isViewerModeMenuOpen, setIsViewerModeMenuOpen] = useState(false);
  const viewerModeWrapRef = useRef<HTMLDivElement | null>(null);
  const windowMenu = useWindowContextMenu();

  useEffect(() => {
    onWindowMenuOpenChange?.(windowMenu.isOpen);
  }, [windowMenu.isOpen, onWindowMenuOpenChange]);

  useEffect(() => {
    if (!isViewerModeMenuOpen) return undefined;

    function handlePointerDown(event: MouseEvent) {
      if (
        viewerModeWrapRef.current &&
        !viewerModeWrapRef.current.contains(event.target as Node)
      ) {
        setIsViewerModeMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [isViewerModeMenuOpen]);

  // 메뉴가 열려 있는 동안 상단바가 사라지지 않도록 뷰어에 알립니다.
  useEffect(() => {
    onViewerModeMenuOpenChange?.(isViewerModeMenuOpen);
  }, [isViewerModeMenuOpen, onViewerModeMenuOpenChange]);

  const pageControlsDisabled = !viewerModeEnabled;
  const cutControlsDisabled = pageControlsDisabled || pageMode !== "single";

  const currentSummary = viewerModeEnabled
    ? `${
        pageMode === "single"
          ? "한장 보기"
          : `두장 보기 · 오프셋 ${pairOffset}`
      } · ${reverseOrder ? "역순" : "좌→우"}` +
      (pageMode === "single"
        ? ` · 인식 ${spreadRatio.toFixed(2)} · 자르기 ${splitOffset}%`
        : wideSpreadAloneInDouble
          ? " · 넓은 스프레드 단독"
          : " · 넓은 스프레드도 쌍으로")
    : "뷰어 모드 꺼짐 — 일반 뷰어";

  return (
    <>
      <header
        className="viewer-toolbar"
        onContextMenu={windowMenu.handleContextMenu}
        {...(IS_WINDOWS ? { "data-tauri-drag-region": "deep" } : {})}
      >
      <span className="viewer-title">{fileName}</span>
      <span className="viewer-counter">
        {currentIndex + 1} / {totalCount}
      </span>
      <div className="viewer-actions">
        {/* 뷰어 모드 버튼: 누르면 설정 메뉴가 뜹니다. */}
        <div className="viewer-mode-wrap" ref={viewerModeWrapRef}>
          <button
            type="button"
            aria-haspopup="true"
            aria-expanded={isViewerModeMenuOpen}
            className={viewerModeEnabled ? undefined : "viewer-mode-off"}
            title="뷰어 모드 설정 열기"
            onClick={() => setIsViewerModeMenuOpen((open) => !open)}
          >
            뷰어 모드 <span className="viewer-mode-caret">▾</span>
          </button>
          {isViewerModeMenuOpen ? (
            <div
              className={`viewer-mode-menu${viewerModeEnabled ? "" : " is-off"}`}
              role="menu"
            >
              <div className="vmm-title">뷰어 모드 설정</div>

              <div className="vmm-group vmm-master">
                <label
                  className="topbar-hide-toggle"
                  title="뷰어 모드 자체 켜기/끄기"
                >
                  <input
                    type="checkbox"
                    checked={viewerModeEnabled}
                    onChange={(event) =>
                      onViewerModeEnabledChange(event.currentTarget.checked)
                    }
                  />
                  뷰어 모드 사용
                </label>
                <p className="vmm-desc">
                  끄면 기존 이미지 뷰어처럼 한 장씩 표시합니다 (두장 보기·자르기
                  비활성).
                </p>
              </div>

              <div className="vmm-group">
                <div className="vmm-label">보기 모드</div>
                <SegmentRow
                  value={pageMode}
                  disabled={pageControlsDisabled}
                  options={[
                    { value: "single", label: "1장 보기" },
                    { value: "double", label: "2장 보기" },
                  ]}
                  onChange={(value) => onPageModeChange(value as PageMode)}
                />
              </div>

              <div className="vmm-group">
                <div className="vmm-label">두장 보기 짝 오프셋</div>
                <SegmentRow
                  value={String(pairOffset)}
                  disabled={pageControlsDisabled}
                  options={[
                    {
                      value: "0",
                      label: (
                        <>
                          오프셋 0
                          <small className="vmm-seg-sub">1-2 · 3-4 · 5-6</small>
                        </>
                      ),
                    },
                    {
                      value: "1",
                      label: (
                        <>
                          오프셋 1
                          <small className="vmm-seg-sub">1 단독 · 2-3 · 4-5</small>
                        </>
                      ),
                    },
                  ]}
                  onChange={(value) => onPairOffsetChange(Number(value))}
                />
              </div>

              <div className="vmm-group">
                <div className="vmm-label">읽기 순서</div>
                <SegmentRow
                  value={reverseOrder ? "rtl" : "ltr"}
                  disabled={pageControlsDisabled}
                  options={[
                    { value: "ltr", label: "좌→우" },
                    { value: "rtl", label: "역순 (오른쪽 먼저)" },
                  ]}
                  onChange={(value) => onReverseOrderChange(value === "rtl")}
                />
                <p className="vmm-desc">
                  두장 보기에서 페이지 좌/우 배치와, 자른 스프레드의 반쪽 순서에
                  적용됩니다.
                </p>
              </div>

              <div className="vmm-group">
                <div className="vmm-label">
                  넓은 스프레드 표시 (2장 보기)
                </div>
                <label
                  className="topbar-hide-toggle"
                  title="2장 보기에서 인식 비율보다 넓은 이미지를 자르지 않고 다음 장과 붙이지 않은 채 단독으로 표시합니다"
                >
                  <input
                    type="checkbox"
                    checked={wideSpreadAloneInDouble}
                    disabled={pageControlsDisabled}
                    onChange={(event) =>
                      onWideSpreadAloneInDoubleChange(event.currentTarget.checked)
                    }
                  />
                  넓은 이미지는 그대로 단독 표시
                </label>
                <p className="vmm-desc">
                  켜면 넓은 스프레드 이미지를 그대로 한 스프레드로만 보여줍니다.
                  끄면 다음 장과 쌍으로 붙여 표시합니다.
                </p>
              </div>

              <div className="vmm-group">
                <div className="vmm-label">넓은 스프레드 자르기 (1장 보기)</div>
                <p className="vmm-desc" style={{ marginTop: 0 }}>
                  1장 보기에서는 넓은 책·만화 스프레드 이미지를 자동으로 반으로
                  잘라 한쪽씩 보여줍니다.
                </p>
                <div className="vmm-row">
                  <span className="tb-label">자르기 오프셋</span>
                  <input
                    type="range"
                    min={-15}
                    max={15}
                    step={1}
                    value={splitOffset}
                    disabled={cutControlsDisabled}
                    title="자르기 선을 가운데(50%)에서 얼마나 치우칠지 조정합니다"
                    onChange={(event) =>
                      onSplitOffsetChange(Number(event.currentTarget.value))
                    }
                  />
                  <span className="cut-val">{splitOffset}%</span>
                </div>
                <div className="vmm-row" style={{ marginTop: 8 }}>
                  <span className="tb-label">인식 비율</span>
                  <input
                    type="range"
                    min={1}
                    max={1.8}
                    step={0.05}
                    value={spreadRatio}
                    disabled={cutControlsDisabled}
                    title="스프레드 인식 비율 (가로÷세로 임계값)"
                    onChange={(event) =>
                      onSpreadRatioChange(Number(event.currentTarget.value))
                    }
                  />
                  <span className="cut-val">{spreadRatio.toFixed(2)}</span>
                </div>
                <p className="vmm-desc">
                  인식 비율: 가로÷세로 비율이 이 값보다 크면 스프레드로
                  인식합니다. 자르기 오프셋은 자르기 선을 가운데에서 치우친
                  정도입니다. 2장 보기에서는 자르지 않습니다.
                </p>
              </div>

              <div className="vmm-foot">
                현재: <b>{currentSummary}</b>
              </div>
            </div>
          ) : null}
        </div>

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
          disabled={bookmarkDisabled}
          title={
            bookmarkDisabled
              ? "압축 세션에서는 북마크를 사용하지 않습니다"
              : isBookmarked
                ? "북마크 해제"
                : "북마크"
          }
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
      {windowMenu.menuElement}
    </>
  );
}
