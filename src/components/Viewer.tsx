import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
  type CSSProperties,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ExifInfo, ImageInfo } from "../types";
import {
  FIT_LABEL,
  clampZoom,
  computeFitScale,
  computeMaxPan,
  getRotatedSize,
  type FitMode,
  type Size,
} from "../lib/viewerMath";
import { useStageSize } from "../hooks/useStageSize";
import { useViewerKeyboard } from "../hooks/useViewerKeyboard";
import { useViewerWheel } from "../hooks/useViewerWheel";
import type { ExtensionStatusKind } from "../hooks/useExtensionAssociation";
import {
  loadEscapeExitsApp,
  loadHideTopBar,
  loadLastFitMode,
  loadShowInfoBar,
  loadShowNavigator,
  saveEscapeExitsApp,
  saveHideTopBar,
  saveLastFitMode,
  saveShowInfoBar,
  saveShowNavigator,
} from "../lib/viewerSettings";
import ViewerToolbar from "./ViewerToolbar";
import { exitApp } from "../lib/exitApp";
import { needsPreviewConversion, toSandaAssetUrl } from "../lib/imageFiles";
import ViewerInfo from "./ViewerInfo";
import ImageNavigator from "./ImageNavigator";
import DeleteConfirmModal from "./DeleteConfirmModal";

/** 벡터를 주어진 각도(도)로 회전합니다. 커서 줌 계산에 사용합니다. */
function rotateVector(x: number, y: number, degrees: number): { x: number; y: number } {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** 상단바 숨김 모드에서 포인터가 이 거리 안에 들어오면 상단바를 보여줍니다. */
const TOP_BAR_REVEAL_ZONE_PX = 64;

/** 팬 값을 이미지 경계 안쪽으로 제한합니다. */
function clampPanValue(value: number, maxPan: number): number {
  return Math.min(maxPan, Math.max(-maxPan, value));
}

/**
 * 이미지 뷰어 화면입니다.
 *
 * 상태(줌/회전/팬/맞춤)와 행동(복사/삭제)만 여기서 관리하고,
 * 크기 계산은 viewerMath, 키보드/휠 처리는 훅,
 * 화면 조각은 하위 컴포넌트에 맡깁니다.
 *
 * 팬 규칙:
 * - 왼쪽 버튼을 누른 채 끌면 가로/세로 모두 팬합니다. 휠 버튼으로는 이동하지 않습니다.
 * - 모든 팬 이동은 이미지 경계까지만 이동합니다. (이미지 밖으로 끌 수 없음)
 */
interface ViewerProps {
  images: ImageInfo[];
  index: number;
  onClose: () => void;
  onNavigate: (index: number) => void;
  onDeleted: (path: string) => void;
  isBookmarked: boolean;
  onToggleBookmark: (path: string) => void;
  showToastMessage: (text: string) => void;
  extensionStatusKind: ExtensionStatusKind;
  extensionStatusLabel: string;
  extensionStatusTitle: string;
  onExtensionAssociationClick: () => void;
}

export default function Viewer({
  images,
  index,
  onClose,
  onNavigate,
  onDeleted,
  isBookmarked,
  onToggleBookmark,
  showToastMessage,
  extensionStatusKind,
  extensionStatusLabel,
  extensionStatusTitle,
  onExtensionAssociationClick,
}: ViewerProps) {
  const image = images[index];
  const stageRef = useRef<HTMLDivElement>(null);

  const panDragStart = useRef<{
    pointerX: number;
    pointerY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const stageSize = useStageSize(stageRef);

  const [naturalSize, setNaturalSize] = useState<Size | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [exifInfo, setExifInfo] = useState<ExifInfo | null>(null);
  const [fitMode, setFitMode] = useState<FitMode | null>(() => loadLastFitMode());
  const [zoom, setZoom] = useState(1);
  const [rotationDegrees, setRotationDegrees] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [hideTopBar, setHideTopBar] = useState<boolean>(() => loadHideTopBar());
  const [isTopBarHovered, setIsTopBarHovered] = useState(false);
  const [showInfoBar, setShowInfoBar] = useState<boolean>(() => loadShowInfoBar());
  const [showNavigator, setShowNavigator] = useState<boolean>(() => loadShowNavigator());
  const [escapeExitsApp, setEscapeExitsApp] = useState<boolean>(() => loadEscapeExitsApp());
  const [topBarHeight, setTopBarHeight] = useState(54);

  // 다른 이미지로 넘어가면 줌/회전/팬 상태를 기본값으로 되돌립니다.
  // 맞춤 모드는 마지막으로 선택한 모드를 불러와 적용합니다.
  const currentImagePath = image?.path;
  useEffect(() => {
    const currentImage =
      images.find((candidate) => candidate.path === currentImagePath) ?? image;
    setNaturalSize(
      currentImage && currentImage.width !== null && currentImage.height !== null
        ? { width: currentImage.width, height: currentImage.height }
        : null,
    );
    setFitMode(loadLastFitMode());
    setZoom(1);
    setRotationDegrees(0);
    setOffset({ x: 0, y: 0 });
    // `image`와 `images`는 currentImagePath에서 파생되므로 경로 변경 시점에만 실행합니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentImagePath]);

  // RAW/HEIC처럼 브라우저가 표시 못하는 형식은 Rust 변환본을 쓰고,
  // EXIF 정보는 정보바 표시를 위해 따로 불러옵니다.
  useEffect(() => {
    if (!currentImagePath) {
      setPreviewSrc(null);
      setExifInfo(null);
      return undefined;
    }

    let isCancelled = false;

    if (needsPreviewConversion(currentImagePath)) {
      setPreviewSrc(null);
      invoke<string>("get_preview_image", { path: currentImagePath })
        .then((previewPath) => {
          if (!isCancelled) setPreviewSrc(toSandaAssetUrl(previewPath));
        })
        .catch(() => {
          // 변환에 실패한 형식은 원본을 보여주지 않고(브라우저가 못 읽음) 알림만 띄웁니다.
          if (!isCancelled) showToastMessage("미리보기를 만들 수 없습니다");
        });
    } else {
      setPreviewSrc(toSandaAssetUrl(currentImagePath));
    }

    invoke<ExifInfo>("get_exif_info", { path: currentImagePath })
      .then((info) => {
        if (!isCancelled) setExifInfo(info);
      })
      .catch(() => {
        if (!isCancelled) setExifInfo(null);
      });

    return () => {
      isCancelled = true;
    };
  }, [currentImagePath]);

  // 맞춤 배율과 수동 줌을 합쳐 실제로 화면에 적용할 배율을 만듭니다.
  const fitScale = computeFitScale(stageSize, naturalSize, rotationDegrees, fitMode);
  const effectiveZoom = fitMode ? (fitScale ?? 1) : zoom;
  const maxPan = computeMaxPan(stageSize, naturalSize, rotationDegrees, effectiveZoom);
  const zoomLabel = fitMode ? FIT_LABEL[fitMode] : `${Math.round(effectiveZoom * 100)}%`;

  // 상단바가 내려올 때 미니맵을 그만큼 아래로 옮기기 위한 높이를 측정합니다.
  useLayoutEffect(() => {
    const toolbarElement =
      stageRef.current?.parentElement?.querySelector<HTMLElement>(".viewer-toolbar");
    if (!toolbarElement) return undefined;

    const updateTopBarHeight = () =>
      setTopBarHeight(toolbarElement.getBoundingClientRect().height);
    updateTopBarHeight();

    const resizeObserver = new ResizeObserver(updateTopBarHeight);
    resizeObserver.observe(toolbarElement);
    return () => resizeObserver.disconnect();
  }, []);

  // 축소해서 이미지가 스테이지에 완전히 들어가면(빈 공간이 생기면) 바로 가운데로 맞춥니다.
  // 클릭해서 맞추기를 다시 누르지 않아도 됩니다.
  useLayoutEffect(() => {
    if (maxPan.x <= 0.5 && maxPan.y <= 0.5 && (offset.x !== 0 || offset.y !== 0)) {
      setOffset({ x: 0, y: 0 });
    }
  }, [maxPan.x, maxPan.y, offset.x, offset.y]);

  // 이전/다음 이미지: 끝에서는 순환(wrap)해서 반대쪽 끝으로 넘어갑니다.
  // 순환해서 첫/마지막 이미지에 닿으면 그 사실을 토스트로 알립니다.
  const showPreviousImage = useCallback(() => {
    if (images.length === 0) return;
    if (index <= 0) {
      showToastMessage("마지막 이미지 입니다");
      onNavigate(images.length - 1);
      return;
    }
    onNavigate(index - 1);
  }, [images.length, index, onNavigate, showToastMessage]);

  const showNextImage = useCallback(() => {
    if (images.length === 0) return;
    if (index >= images.length - 1) {
      showToastMessage("첫 번째 이미지 입니다");
      onNavigate(0);
      return;
    }
    onNavigate(index + 1);
  }, [images.length, index, onNavigate, showToastMessage]);

  const showFirstImage = useCallback(() => {
    if (images.length === 0 || index === 0) {
      showToastMessage("첫 번째 이미지 입니다");
      return;
    }
    onNavigate(0);
  }, [images.length, index, onNavigate, showToastMessage]);

  const showLastImage = useCallback(() => {
    if (images.length === 0 || index === images.length - 1) {
      showToastMessage("마지막 이미지 입니다");
      return;
    }
    onNavigate(images.length - 1);
  }, [images.length, index, onNavigate, showToastMessage]);

  /**
   * 커서 위치를 기준으로 확대/축소합니다.
   * 커서 아래에 있던 이미지 지점이 줌이 바뀌어도 같은 위치에 머무르게 합니다.
   * 맞춤 모드는 해제됩니다.
   */
  const zoomAtPointer = useCallback(
    (factor: number, clientX: number, clientY: number) => {
      const stageElement = stageRef.current;
      if (!stageElement || !naturalSize) {
        setZoom(clampZoom(effectiveZoom * factor));
        setFitMode(null);
        return;
      }

      const stageRect = stageElement.getBoundingClientRect();
      const pointerFromStageCenter = {
        x: clientX - (stageRect.left + stageRect.width / 2),
        y: clientY - (stageRect.top + stageRect.height / 2),
      };
      const pointerFromImageCenter = {
        x: pointerFromStageCenter.x - offset.x,
        y: pointerFromStageCenter.y - offset.y,
      };

      // 화면 좌표 → 회전 전 이미지 좌표 → 현재 배율로 나눠 원본 위치를 구합니다.
      const imageLocalPoint = rotateVector(
        pointerFromImageCenter.x,
        pointerFromImageCenter.y,
        -rotationDegrees,
      );
      const originalPoint = {
        x: imageLocalPoint.x / effectiveZoom,
        y: imageLocalPoint.y / effectiveZoom,
      };

      const nextZoom = clampZoom(effectiveZoom * factor);
      const rotatedNextPoint = rotateVector(
        originalPoint.x * nextZoom,
        originalPoint.y * nextZoom,
        rotationDegrees,
      );

      setZoom(nextZoom);
      setFitMode(null);
      setOffset({
        x: pointerFromStageCenter.x - rotatedNextPoint.x,
        y: pointerFromStageCenter.y - rotatedNextPoint.y,
      });
    },
    [effectiveZoom, naturalSize, offset, rotationDegrees],
  );

  const { clearVerticalEdgeHold } = useViewerWheel({
    stageRef,
    stageSize,
    offset,
    maxPanY: maxPan.y,
    onMoveImage: setOffset,
    onZoomAtPointer: zoomAtPointer,
    onPreviousImage: showPreviousImage,
    onNextImage: showNextImage,
  });

  // 미니맵에서 선택한 위치를 화면 중앙에 오도록 이미지를 이동합니다.
  const moveImageToNavigatorPosition = useCallback(
    (relativeX: number, relativeY: number) => {
      const rotatedSize = getRotatedSize(naturalSize, rotationDegrees);
      if (!rotatedSize) return;

      clearVerticalEdgeHold();
      setOffset({
        x: clampPanValue(
          (rotatedSize.width / 2 - relativeX * rotatedSize.width) * effectiveZoom,
          maxPan.x,
        ),
        y: clampPanValue(
          (rotatedSize.height / 2 - relativeY * rotatedSize.height) * effectiveZoom,
          maxPan.y,
        ),
      });
    },
    [clearVerticalEdgeHold, effectiveZoom, maxPan.x, maxPan.y, naturalSize, rotationDegrees],
  );

  const applyFitMode = useCallback(
    (nextFitMode: FitMode) => {
      clearVerticalEdgeHold();
      setFitMode(nextFitMode);
      saveLastFitMode(nextFitMode);
      setOffset({ x: 0, y: 0 });
    },
    [clearVerticalEdgeHold],
  );

  // 숫자 키(1/2/3)로 맞춤을 바꿀 때는 모드 이름을 토스트로 알려줍니다.
  const applyFitModeFromKeyboard = useCallback(
    (nextFitMode: FitMode) => {
      applyFitMode(nextFitMode);
      showToastMessage(FIT_LABEL[nextFitMode]);
    },
    [applyFitMode, showToastMessage],
  );

  const zoomByFactor = useCallback(
    (factor: number) => {
      clearVerticalEdgeHold();
      setZoom(clampZoom(effectiveZoom * factor));
      setFitMode(null);
    },
    [clearVerticalEdgeHold, effectiveZoom],
  );

  const zoomIn = useCallback(() => zoomByFactor(1.25), [zoomByFactor]);
  const zoomOut = useCallback(() => zoomByFactor(1 / 1.25), [zoomByFactor]);

  const rotateClockwise = useCallback(() => {
    setRotationDegrees((current) => (current + 90) % 360);
  }, []);

  // 더블클릭: 맞춤 상태면 실제 픽셀(100%)로, 아니면 마지막 맞춤 모드로 되돌립니다.
  const toggleActualSize = useCallback(() => {
    if (fitMode) {
      clearVerticalEdgeHold();
      setZoom(1);
      setFitMode(null);
      setOffset({ x: 0, y: 0 });
    } else {
      applyFitMode(loadLastFitMode());
    }
  }, [applyFitMode, clearVerticalEdgeHold, fitMode]);

  const copyCurrentImage = useCallback(async () => {
    if (!image) return;
    try {
      await invoke("copy_image_to_clipboard", { path: image.path });
      showToastMessage("복사 되었습니다");
    } catch {
      showToastMessage("복사에 실패했습니다");
    }
  }, [image, showToastMessage]);

  const openDeleteConfirm = useCallback(() => setIsDeleteConfirmOpen(true), []);
  const cancelDelete = useCallback(() => setIsDeleteConfirmOpen(false), []);

  const confirmDelete = useCallback(async () => {
    if (!image) return;
    try {
      await invoke("trash_image", { path: image.path });
      setIsDeleteConfirmOpen(false);
      onDeleted(image.path);
    } catch {
      setIsDeleteConfirmOpen(false);
      showToastMessage("삭제에 실패했습니다");
    }
  }, [image, onDeleted, showToastMessage]);

  const toggleHideTopBar = useCallback((shouldHide: boolean) => {
    setHideTopBar(shouldHide);
    saveHideTopBar(shouldHide);
    if (!shouldHide) setIsTopBarHovered(false);
  }, []);

  const toggleInfoBar = useCallback(() => {
    const nextShouldShow = !showInfoBar;
    setShowInfoBar(nextShouldShow);
    saveShowInfoBar(nextShouldShow);
  }, [showInfoBar]);

  const toggleShowNavigator = useCallback((shouldShow: boolean) => {
    setShowNavigator(shouldShow);
    saveShowNavigator(shouldShow);
  }, []);

  const toggleEscapeExitsApp = useCallback((shouldExit: boolean) => {
    setEscapeExitsApp(shouldExit);
    saveEscapeExitsApp(shouldExit);
  }, []);

  // ESC 동작: "ESC 종료"가 켜져 있으면 앱을 종료하고, 아니면 목록으로 돌아갑니다.
  // "목록으로" 버튼은 설정과 관계없이 항상 목록으로 돌아갑니다.
  const handleEscape = useCallback(() => {
    if (escapeExitsApp) {
      exitApp();
    } else {
      onClose();
    }
  }, [escapeExitsApp, onClose]);

  useViewerKeyboard({
    isDeleteConfirmOpen,
    onEscape: handleEscape,
    onPreviousImage: showPreviousImage,
    onNextImage: showNextImage,
    onFirstImage: showFirstImage,
    onLastImage: showLastImage,
    onZoomIn: zoomIn,
    onZoomOut: zoomOut,
    onApplyFitMode: applyFitModeFromKeyboard,
    onRotateClockwise: rotateClockwise,
    onToggleBookmarkCurrentImage: () => {
      if (image) onToggleBookmark(image.path);
    },
    onCopyCurrentImage: copyCurrentImage,
    onRequestDelete: openDeleteConfirm,
    onCancelDelete: cancelDelete,
    onConfirmDelete: confirmDelete,
    onToggleInfoBar: toggleInfoBar,
  });

  if (!image) return null;

  function handleImageLoad(event: SyntheticEvent<HTMLImageElement>) {
    // 스캔 단계에서 크기를 못 읽은 형식(SVG 등)은 여기서 실제 크기를 구합니다.
    const { naturalWidth, naturalHeight } = event.currentTarget;
    if (naturalWidth <= 0 || naturalHeight <= 0) return;
    setNaturalSize((previousSize) =>
      previousSize?.width === naturalWidth && previousSize?.height === naturalHeight
        ? previousSize
        : { width: naturalWidth, height: naturalHeight },
    );
  }

  function handleImagePointerDown(event: ReactPointerEvent<HTMLImageElement>) {
    if (event.button === 1) {
      // 휠 버튼으로는 이동하지 않습니다. 브라우저 기본 자동 스크롤도 막습니다.
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;

    // 전체 맞춤 상태에서는 움직일 수 있는 여유가 없습니다.
    if (fitMode === "all") return;

    clearVerticalEdgeHold();
    panDragStart.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleImagePointerMove(event: ReactPointerEvent<HTMLImageElement>) {
    const dragStart = panDragStart.current;
    if (!dragStart) return;

    const movedX = event.clientX - dragStart.pointerX;
    const movedY = event.clientY - dragStart.pointerY;

    setOffset({
      // 왼쪽 버튼 드래그는 확대된 이미지를 가로/세로 모두 이동하며,
      // 이미지 경계를 넘어가지 않습니다.
      x: clampPanValue(dragStart.offsetX + movedX, maxPan.x),
      y: clampPanValue(dragStart.offsetY + movedY, maxPan.y),
    });
  }

  function finishImageDrag() {
    panDragStart.current = null;
  }

  function handleSideButtonPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    // 마우스 앞/뒤 버튼(옆 버튼)으로 이전/다음 이미지 이동
    if (event.button === 3) {
      event.preventDefault();
      showPreviousImage();
    } else if (event.button === 4) {
      event.preventDefault();
      showNextImage();
    }
  }

  function handleViewerMouseMove(event: ReactMouseEvent<HTMLDivElement>) {
    if (!hideTopBar) return;
    const pointerY = event.clientY - event.currentTarget.getBoundingClientRect().top;
    // 툴바가 두 줄로 늘어난 경우에도 툴바 전체 영역에 마우스가 있으면 유지합니다.
    const revealZonePx = Math.max(TOP_BAR_REVEAL_ZONE_PX, topBarHeight);
    setIsTopBarHovered(pointerY <= revealZonePx);
  }

  return (
    <div
      className={`viewer${hideTopBar ? " auto-hide-topbar" : ""}${
        isTopBarHovered ? " topbar-visible" : ""
      }`}
      onMouseMove={handleViewerMouseMove}
      onMouseLeave={() => setIsTopBarHovered(false)}
      onPointerDown={handleSideButtonPointerDown}
      style={{ "--topbar-height": `${topBarHeight}px` } as CSSProperties}
    >
      <ViewerToolbar
        fileName={image.name}
        currentIndex={index}
        totalCount={images.length}
        zoomLabel={zoomLabel}
        fitMode={fitMode}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onApplyFitMode={applyFitMode}
        onRotateClockwise={rotateClockwise}
        isBookmarked={isBookmarked}
        onToggleBookmark={() => onToggleBookmark(image.path)}
        onClose={onClose}
        hideTopBar={hideTopBar}
        onHideTopBarChange={toggleHideTopBar}
        showNavigator={showNavigator}
        onShowNavigatorChange={toggleShowNavigator}
        escapeExitsApp={escapeExitsApp}
        onEscapeExitsAppChange={toggleEscapeExitsApp}
        extensionStatusKind={extensionStatusKind}
        extensionStatusLabel={extensionStatusLabel}
        extensionStatusTitle={extensionStatusTitle}
        onExtensionAssociationClick={onExtensionAssociationClick}
      />

      <div className="viewer-stage" ref={stageRef}>
        {previewSrc ? (
          <img
            className="viewer-img"
            src={previewSrc}
            alt={image.name}
            draggable={false}
            style={{
              width: naturalSize?.width,
              height: naturalSize?.height,
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${effectiveZoom}) rotate(${rotationDegrees}deg)`,
              cursor: fitMode === "all" ? "default" : "grab",
            }}
            onLoad={handleImageLoad}
            onDoubleClick={toggleActualSize}
            onPointerDown={handleImagePointerDown}
            onPointerMove={handleImagePointerMove}
            onPointerUp={finishImageDrag}
            onPointerCancel={finishImageDrag}
          />
        ) : (
          <div className="viewer-preview-placeholder">{image.extension.toUpperCase()}</div>
        )}
        {showNavigator && (
          <ImageNavigator
            imageSrc={previewSrc ?? toSandaAssetUrl(image.path)}
            naturalSize={naturalSize}
            stageSize={stageSize}
            rotationDegrees={rotationDegrees}
            effectiveZoom={effectiveZoom}
            offset={offset}
            onSelectPosition={moveImageToNavigatorPosition}
          />
        )}
      </div>

      {showInfoBar && <ViewerInfo image={image} exifInfo={exifInfo} />}

      <DeleteConfirmModal
        isOpen={isDeleteConfirmOpen}
        fileName={image.name}
        onCancel={cancelDelete}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
