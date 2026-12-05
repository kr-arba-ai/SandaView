import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { ImageInfo } from "../types";
import {
  FIT_LABEL,
  clampZoom,
  computeFitScale,
  computeMaxPan,
  type FitMode,
  type Size,
} from "../lib/viewerMath";
import { useStageSize } from "../hooks/useStageSize";
import { useViewerKeyboard } from "../hooks/useViewerKeyboard";
import { useViewerWheel } from "../hooks/useViewerWheel";
import type { ExtensionStatusKind } from "../hooks/useExtensionAssociation";
import {
  loadHideTopBar,
  loadLastFitMode,
  loadShowInfoBar,
  saveHideTopBar,
  saveLastFitMode,
  saveShowInfoBar,
} from "../lib/viewerSettings";
import ViewerToolbar from "./ViewerToolbar";
import ViewerInfo from "./ViewerInfo";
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
 * - 왼쪽 버튼 드래그: 가로/세로 모두 팬합니다. (이미지 경계까지만)
 * - 휠 버튼(가운데 버튼)을 한 번 클릭하면 기본 이동 모드가 켜지고,
 *   버튼을 계속 누르지 않아도 마우스를 움직이면 이미지가 따라 이동합니다.
 *   다시 클릭하거나 Esc를 누르면 이동 모드가 꺼집니다.
 * - 모든 팬 이동은 이미지 경계까지만 이동합니다. (이미지 밖으로 끌 수 없음)
 */
interface ViewerProps {
  images: ImageInfo[];
  index: number;
  onClose: () => void;
  onNavigate: (index: number) => void;
  onDeleted: (path: string) => void;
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
  const [fitMode, setFitMode] = useState<FitMode | null>(() => loadLastFitMode());
  const [zoom, setZoom] = useState(1);
  const [rotationDegrees, setRotationDegrees] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [hideTopBar, setHideTopBar] = useState<boolean>(() => loadHideTopBar());
  const [isTopBarHovered, setIsTopBarHovered] = useState(false);
  const [showInfoBar, setShowInfoBar] = useState<boolean>(() => loadShowInfoBar());

  // 휠 버튼 클릭으로 켜지는 이동 모드의 시작점과 시작 오프셋입니다.
  const [middleMove, setMiddleMove] = useState<{
    pointerX: number;
    pointerY: number;
    stageX: number;
    stageY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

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

  // 맞춤 배율과 수동 줌을 합쳐 실제로 화면에 적용할 배율을 만듭니다.
  const fitScale = computeFitScale(stageSize, naturalSize, rotationDegrees, fitMode);
  const effectiveZoom = fitMode ? (fitScale ?? 1) : zoom;
  const maxPan = computeMaxPan(stageSize, naturalSize, rotationDegrees, effectiveZoom);
  const zoomLabel = fitMode ? FIT_LABEL[fitMode] : `${Math.round(effectiveZoom * 100)}%`;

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
      setMiddleMove(null);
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

  // 휠로 팬하면 이동 모드를 끕니다. (이동 모드 기준점으로 스냅백하지 않도록)
  const moveImageFromWheel = useCallback((nextOffset: { x: number; y: number }) => {
    setMiddleMove(null);
    setOffset(nextOffset);
  }, []);

  // 휠 버튼 클릭으로 켜진 이동 모드: 버튼을 누르지 않아도 마우스 이동을 따라갑니다.
  // 이동 범위는 이미지 경계 안쪽으로 제한합니다. 다시 클릭하면 꺼집니다.
  useEffect(() => {
    const activeMiddleMove = middleMove;
    if (!activeMiddleMove) return undefined;
    const { pointerX, pointerY, offsetX, offsetY } = activeMiddleMove;

    function handlePointerMove(event: PointerEvent) {
      setOffset({
        x: clampPanValue(offsetX + (event.clientX - pointerX), maxPan.x),
        y: clampPanValue(offsetY + (event.clientY - pointerY), maxPan.y),
      });
    }

    function handlePointerDown(event: PointerEvent) {
      // 가운데 버튼 클릭은 스테이지 핸들러가 토글을 담당합니다.
      // 활성화한 바로 그 클릭에 꺼지지 않도록 여기서 무시합니다.
      if (event.button === 1) return;
      setMiddleMove(null);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [middleMove, maxPan.x, maxPan.y]);

  const { clearVerticalEdgeHold } = useViewerWheel({
    stageRef,
    stageSize,
    offset,
    maxPanY: maxPan.y,
    onMoveImage: moveImageFromWheel,
    onZoomAtPointer: zoomAtPointer,
    onPreviousImage: showPreviousImage,
    onNextImage: showNextImage,
  });

  const applyFitMode = useCallback(
    (nextFitMode: FitMode) => {
      clearVerticalEdgeHold();
      setMiddleMove(null);
      setFitMode(nextFitMode);
      saveLastFitMode(nextFitMode);
      setOffset({ x: 0, y: 0 });
    },
    [clearVerticalEdgeHold],
  );

  const zoomByFactor = useCallback(
    (factor: number) => {
      clearVerticalEdgeHold();
      setMiddleMove(null);
      setZoom(clampZoom(effectiveZoom * factor));
      setFitMode(null);
    },
    [clearVerticalEdgeHold, effectiveZoom],
  );

  const zoomIn = useCallback(() => zoomByFactor(1.25), [zoomByFactor]);
  const zoomOut = useCallback(() => zoomByFactor(1 / 1.25), [zoomByFactor]);

  const rotateClockwise = useCallback(() => {
    setMiddleMove(null);
    setRotationDegrees((current) => (current + 90) % 360);
  }, []);

  // 더블클릭: 맞춤 상태면 실제 픽셀(100%)로, 아니면 마지막 맞춤 모드로 되돌립니다.
  const toggleActualSize = useCallback(() => {
    if (fitMode) {
      clearVerticalEdgeHold();
      setMiddleMove(null);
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

  const cancelMiddleMove = useCallback(() => setMiddleMove(null), []);

  useViewerKeyboard({
    isDeleteConfirmOpen,
    onClose,
    onPreviousImage: showPreviousImage,
    onNextImage: showNextImage,
    onFirstImage: showFirstImage,
    onLastImage: showLastImage,
    onZoomIn: zoomIn,
    onZoomOut: zoomOut,
    onApplyFitMode: applyFitMode,
    onRotateClockwise: rotateClockwise,
    onCopyCurrentImage: copyCurrentImage,
    onRequestDelete: openDeleteConfirm,
    onCancelDelete: cancelDelete,
    onConfirmDelete: confirmDelete,
    onToggleInfoBar: toggleInfoBar,
    isMiddleMoveActive: middleMove !== null,
    onCancelMiddleMove: cancelMiddleMove,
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

  // 스테이지(이미지 포함)에서의 가운데 버튼 클릭으로 이동 모드를 켜고 끕니다.
  function handleStagePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 1) return;
    event.preventDefault();
    clearVerticalEdgeHold();
    if (middleMove) {
      setMiddleMove(null);
      return;
    }
    const stageRect = stageRef.current?.getBoundingClientRect();
    setMiddleMove({
      pointerX: event.clientX,
      pointerY: event.clientY,
      stageX: event.clientX - (stageRect?.left ?? 0),
      stageY: event.clientY - (stageRect?.top ?? 0),
      offsetX: offset.x,
      offsetY: offset.y,
    });
  }

  function handleImagePointerDown(event: ReactPointerEvent<HTMLImageElement>) {
    if (event.button !== 0) return;

    // 이동 모드가 켜져 있을 때의 클릭은 모드 끄기만 하고 드래그를 시작하지 않습니다.
    if (middleMove) {
      setMiddleMove(null);
      return;
    }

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

  function handleViewerMouseMove(event: ReactMouseEvent<HTMLDivElement>) {
    if (!hideTopBar) return;
    const pointerY = event.clientY - event.currentTarget.getBoundingClientRect().top;
    setIsTopBarHovered(pointerY <= TOP_BAR_REVEAL_ZONE_PX);
  }

  return (
    <div
      className={`viewer${hideTopBar ? " auto-hide-topbar" : ""}${
        isTopBarHovered ? " topbar-visible" : ""
      }${middleMove ? " middle-move-active" : ""}`}
      onMouseMove={handleViewerMouseMove}
      onMouseLeave={() => setIsTopBarHovered(false)}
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
        onClose={onClose}
        hideTopBar={hideTopBar}
        onHideTopBarChange={toggleHideTopBar}
        extensionStatusKind={extensionStatusKind}
        extensionStatusLabel={extensionStatusLabel}
        extensionStatusTitle={extensionStatusTitle}
        onExtensionAssociationClick={onExtensionAssociationClick}
      />

      <div className="viewer-stage" ref={stageRef} onPointerDown={handleStagePointerDown}>
        <img
          className="viewer-img"
          src={convertFileSrc(image.path)}
          alt={image.name}
          draggable={false}
          style={{
            width: naturalSize?.width,
            height: naturalSize?.height,
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${effectiveZoom}) rotate(${rotationDegrees}deg)`,
            cursor: middleMove ? "move" : fitMode === "all" ? "default" : "grab",
          }}
          onLoad={handleImageLoad}
          onDoubleClick={toggleActualSize}
          onPointerDown={handleImagePointerDown}
          onPointerMove={handleImagePointerMove}
          onPointerUp={finishImageDrag}
          onPointerCancel={finishImageDrag}
        />
        {middleMove && (
          <div
            className="middle-move-indicator"
            style={{ left: middleMove.stageX, top: middleMove.stageY }}
            aria-hidden="true"
          >
            ✥
          </div>
        )}
      </div>

      {showInfoBar && <ViewerInfo image={image} />}

      <DeleteConfirmModal
        isOpen={isDeleteConfirmOpen}
        fileName={image.name}
        onCancel={cancelDelete}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
