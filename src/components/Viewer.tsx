import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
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
  loadPageMode,
  loadPagePairOffset,
  loadPageReverseOrder,
  loadPageViewerEnabled,
  loadShowInfoBar,
  loadShowNavigator,
  loadSplitOffset,
  loadSpreadAspectRatio,
  loadWideSpreadAloneInDouble,
  saveEscapeExitsApp,
  saveHideTopBar,
  saveLastFitMode,
  savePageMode,
  savePagePairOffset,
  savePageReverseOrder,
  savePageViewerEnabled,
  saveShowInfoBar,
  saveShowNavigator,
  saveSplitOffset,
  saveSpreadAspectRatio,
  saveWideSpreadAloneInDouble,
  type PageMode,
} from "../lib/viewerSettings";
import ViewerToolbar from "./ViewerToolbar";
import { useWindowContextMenu } from "./WindowContextMenu";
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

/** 페이지 모드에서 화면에 표시하는 단위입니다. (파일 한 장 또는 크게 자른 반쪽) */
interface PageUnit {
  fileIndex: number;
  half: "left" | "right" | null;
  /** 가로÷세로 비율이 인식 임계값보다 큰 넓은 이미지인지 */
  wide: boolean;
}

function isSpreadImage(image: ImageInfo, ratio: number): boolean {
  return (
    image.width !== null &&
    image.height !== null &&
    image.width > image.height * ratio
  );
}

/**
 * 표시 단위를 만듭니다.
 * - 뷰어 모드 ON + 한장 보기: 넓은 스프레드는 좌/우 반쪽으로 자릅니다.
 * - 그 외: 파일 한 장이 한 단위입니다. (두장 보기에서는 자르지 않습니다.)
 */
function buildPageUnits(
  images: ImageInfo[],
  viewerModeEnabled: boolean,
  mode: PageMode,
  spreadRatio: number,
): PageUnit[] {
  const units: PageUnit[] = [];
  images.forEach((image, fileIndex) => {
    const wide = isSpreadImage(image, spreadRatio);
    if (viewerModeEnabled && mode === "single" && wide) {
      units.push(
        { fileIndex, half: "left", wide: false },
        { fileIndex, half: "right", wide: false },
      );
    } else {
      units.push({ fileIndex, half: null, wide });
    }
  });
  return units;
}

/** 한장 보기 순서입니다. 역순이면 자른 반쪽의 순서가 뒤집힙니다. */
function buildSingleSequence(
  units: PageUnit[],
  viewerModeEnabled: boolean,
  reverseOrder: boolean,
): PageUnit[] {
  if (!viewerModeEnabled || !reverseOrder) return units;
  const sequence: PageUnit[] = [];
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i];
    const next = units[i + 1];
    if (
      unit.half === "left" &&
      next?.half === "right" &&
      next.fileIndex === unit.fileIndex
    ) {
      sequence.push(next, unit);
      i += 1;
    } else {
      sequence.push(unit);
    }
  }
  return sequence;
}

/**
 * 두장 보기 쌍을 만듭니다.
 * - 짝 오프셋 1이면 첫 장이 단독으로 시작합니다.
 * - 넓은 스프레드 단독 표시가 켜져 있으면 넓은 이미지는 자르지 않고
 *   다음 장과 붙이지 않은 채 단독으로 표시합니다.
 */
function buildDoublePairs(
  units: PageUnit[],
  pairOffset: number,
  wideSpreadAlone: boolean,
): PageUnit[][] {
  const pairs: PageUnit[][] = [];
  let i = 0;
  if (pairOffset === 1 && units.length > 0) {
    pairs.push([units[0]]);
    i = 1;
  }
  while (i < units.length) {
    const unit = units[i];
    if (wideSpreadAlone && unit.wide) {
      pairs.push([unit]);
      i += 1;
      continue;
    }
    const next = units[i + 1];
    if (next && !(wideSpreadAlone && next.wide)) {
      pairs.push([unit, next]);
      i += 2;
    } else {
      pairs.push([unit]);
      i += 1;
    }
  }
  return pairs;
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
  /** 압축 아카이브를 임시 폴더에 푼 세션인지 (삭제/북마크 비활성) */
  isArchiveSession?: boolean;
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
  isArchiveSession = false,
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
  /** 뷰어 모드 메뉴가 열려 있으면 상단바를 계속 보여줍니다. */
  const [isViewerModeMenuPinned, setIsViewerModeMenuPinned] = useState(false);
  /** 창 우클릭 메뉴입니다. 열려 있으면 상단바를 계속 보여줍니다. 본 이미지에서는 복사 항목을 함께 띄웁니다. */
  const windowMenu = useWindowContextMenu({
    getImageCopyPath: (target) =>
      target.closest(".viewer-img") ? (image?.path ?? null) : null,
    onCopyImage: async (path) => {
      try {
        await invoke("copy_image_to_clipboard", { path });
        showToastMessage("복사 되었습니다");
      } catch {
        showToastMessage("복사에 실패했습니다");
      }
    },
  });
  const [showInfoBar, setShowInfoBar] = useState<boolean>(() => loadShowInfoBar());
  const [showNavigator, setShowNavigator] = useState<boolean>(() => loadShowNavigator());
  const [escapeExitsApp, setEscapeExitsApp] = useState<boolean>(() => loadEscapeExitsApp());
  const [topBarHeight, setTopBarHeight] = useState(54);

  /* 페이지 보기(뷰어 모드) 설정 */
  const [viewerModeEnabled, setViewerModeEnabledState] = useState<boolean>(() =>
    loadPageViewerEnabled(),
  );
  const [pageMode, setPageModeState] = useState<PageMode>(() => loadPageMode());
  const [pairOffset, setPairOffsetState] = useState<number>(() => loadPagePairOffset());
  const [reverseOrder, setReverseOrderState] = useState<boolean>(() =>
    loadPageReverseOrder(),
  );
  const [wideSpreadAloneInDouble, setWideSpreadAloneState] = useState<boolean>(() =>
    loadWideSpreadAloneInDouble(),
  );
  const [splitOffset, setSplitOffsetState] = useState<number>(() => loadSplitOffset());
  const [spreadRatio, setSpreadRatioState] = useState<number>(() =>
    loadSpreadAspectRatio(),
  );
  const [pageZoom, setPageZoom] = useState(1);

  const setViewerModeEnabled = useCallback((enabled: boolean) => {
    setViewerModeEnabledState(enabled);
    savePageViewerEnabled(enabled);
  }, []);
  const setPageMode = useCallback((mode: PageMode) => {
    setPageModeState(mode);
    savePageMode(mode);
  }, []);
  const setPairOffset = useCallback((offset: number) => {
    setPairOffsetState(offset);
    savePagePairOffset(offset);
  }, []);
  const setReverseOrder = useCallback((reversed: boolean) => {
    setReverseOrderState(reversed);
    savePageReverseOrder(reversed);
  }, []);
  const setWideSpreadAloneInDouble = useCallback((alone: boolean) => {
    setWideSpreadAloneState(alone);
    saveWideSpreadAloneInDouble(alone);
  }, []);
  const setSplitOffset = useCallback((offset: number) => {
    setSplitOffsetState(offset);
    saveSplitOffset(offset);
  }, []);
  const setSpreadRatio = useCallback((ratio: number) => {
    setSpreadRatioState(ratio);
    saveSpreadAspectRatio(ratio);
  }, []);

  const pageUnits = useMemo(
    () => buildPageUnits(images, viewerModeEnabled, pageMode, spreadRatio),
    [images, viewerModeEnabled, pageMode, spreadRatio],
  );
  const singleSequence = useMemo(
    () => buildSingleSequence(pageUnits, viewerModeEnabled, reverseOrder),
    [pageUnits, viewerModeEnabled, reverseOrder],
  );
  const doublePairs = useMemo(
    () => buildDoublePairs(pageUnits, pairOffset, wideSpreadAloneInDouble),
    [pageUnits, pairOffset, wideSpreadAloneInDouble],
  );
  const isDoubleView = viewerModeEnabled && pageMode === "double";

  const [unitCursor, setUnitCursor] = useState<number>(() => {
    const found = singleSequence.findIndex((unit) => unit.fileIndex === index);
    return found >= 0 ? found : 0;
  });
  const [pairCursor, setPairCursor] = useState<number>(() => {
    const found = doublePairs.findIndex((pair) =>
      pair.some((unit) => unit.fileIndex === index),
    );
    return found >= 0 ? found : 0;
  });

  // 모드 설정을 바꾸면 지금 보고 있는 파일을 새 순서/짝에서 찾아 맞춥니다.
  useEffect(() => {
    if (!viewerModeEnabled) return;
    if (isDoubleView) {
      const found = doublePairs.findIndex((pair) =>
        pair.some((unit) => unit.fileIndex === index),
      );
      if (found >= 0) setPairCursor(found);
    } else {
      const found = singleSequence.findIndex((unit) => unit.fileIndex === index);
      if (found >= 0) setUnitCursor(found);
    }
    // index는 설정 변경 시점의 현재 파일을 가리킵니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    viewerModeEnabled,
    pageMode,
    pairOffset,
    reverseOrder,
    spreadRatio,
    wideSpreadAloneInDouble,
    index,
  ]);

  const clampedUnitCursor = Math.min(
    unitCursor,
    Math.max(0, singleSequence.length - 1),
  );
  const clampedPairCursor = Math.min(
    pairCursor,
    Math.max(0, doublePairs.length - 1),
  );
  const currentUnits: PageUnit[] = !viewerModeEnabled
    ? []
    : isDoubleView
      ? (doublePairs[clampedPairCursor] ?? [])
      : singleSequence[clampedUnitCursor]
        ? [singleSequence[clampedUnitCursor]]
        : [];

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
    setPageZoom(1);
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
  const toolbarZoomLabel = viewerModeEnabled
    ? fitMode
      ? FIT_LABEL[fitMode]
      : `${Math.round(pageZoom * 100)}%`
    : zoomLabel;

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
    if (!viewerModeEnabled) {
      if (index <= 0) {
        showToastMessage("마지막 이미지 입니다");
        onNavigate(images.length - 1);
        return;
      }
      onNavigate(index - 1);
      return;
    }
    if (isDoubleView) {
      if (doublePairs.length === 0) return;
      if (clampedPairCursor <= 0) {
        showToastMessage("마지막 이미지 입니다");
        const target = doublePairs.length - 1;
        setPairCursor(target);
        const targetFile = doublePairs[target][0]?.fileIndex;
        if (targetFile !== undefined && targetFile !== index) onNavigate(targetFile);
        return;
      }
      const nextPair = clampedPairCursor - 1;
      setPairCursor(nextPair);
      const targetFile = doublePairs[nextPair][0]?.fileIndex;
      if (targetFile !== undefined && targetFile !== index) onNavigate(targetFile);
      return;
    }
    if (singleSequence.length === 0) return;
    if (clampedUnitCursor <= 0) {
      showToastMessage("마지막 이미지 입니다");
      const target = singleSequence.length - 1;
      setUnitCursor(target);
      const targetFile = singleSequence[target].fileIndex;
      if (targetFile !== index) onNavigate(targetFile);
      return;
    }
    const nextUnit = clampedUnitCursor - 1;
    setUnitCursor(nextUnit);
    const targetFile = singleSequence[nextUnit].fileIndex;
    if (targetFile !== index) onNavigate(targetFile);
  }, [
    images.length,
    index,
    onNavigate,
    showToastMessage,
    viewerModeEnabled,
    isDoubleView,
    clampedPairCursor,
    clampedUnitCursor,
    doublePairs,
    singleSequence,
  ]);

  const showNextImage = useCallback(() => {
    if (images.length === 0) return;
    if (!viewerModeEnabled) {
      if (index >= images.length - 1) {
        showToastMessage("첫 번째 이미지 입니다");
        onNavigate(0);
        return;
      }
      onNavigate(index + 1);
      return;
    }
    if (isDoubleView) {
      if (doublePairs.length === 0) return;
      if (clampedPairCursor >= doublePairs.length - 1) {
        showToastMessage("첫 번째 이미지 입니다");
        setPairCursor(0);
        const targetFile = doublePairs[0][0]?.fileIndex;
        if (targetFile !== undefined && targetFile !== index) onNavigate(targetFile);
        return;
      }
      const nextPair = clampedPairCursor + 1;
      setPairCursor(nextPair);
      const targetFile = doublePairs[nextPair][0]?.fileIndex;
      if (targetFile !== undefined && targetFile !== index) onNavigate(targetFile);
      return;
    }
    if (singleSequence.length === 0) return;
    if (clampedUnitCursor >= singleSequence.length - 1) {
      showToastMessage("첫 번째 이미지 입니다");
      setUnitCursor(0);
      const targetFile = singleSequence[0].fileIndex;
      if (targetFile !== index) onNavigate(targetFile);
      return;
    }
    const nextUnit = clampedUnitCursor + 1;
    setUnitCursor(nextUnit);
    const targetFile = singleSequence[nextUnit].fileIndex;
    if (targetFile !== index) onNavigate(targetFile);
  }, [
    images.length,
    index,
    onNavigate,
    showToastMessage,
    viewerModeEnabled,
    isDoubleView,
    clampedPairCursor,
    clampedUnitCursor,
    doublePairs,
    singleSequence,
  ]);

  const showFirstImage = useCallback(() => {
    if (images.length === 0) return;
    if (!viewerModeEnabled) {
      if (index === 0) {
        showToastMessage("첫 번째 이미지 입니다");
        return;
      }
      onNavigate(0);
      return;
    }
    if (isDoubleView) {
      if (clampedPairCursor === 0 || doublePairs.length === 0) {
        showToastMessage("첫 번째 이미지 입니다");
        return;
      }
      setPairCursor(0);
      const targetFile = doublePairs[0][0]?.fileIndex;
      if (targetFile !== undefined && targetFile !== index) onNavigate(targetFile);
      return;
    }
    if (clampedUnitCursor === 0 || singleSequence.length === 0) {
      showToastMessage("첫 번째 이미지 입니다");
      return;
    }
    setUnitCursor(0);
    const targetFile = singleSequence[0].fileIndex;
    if (targetFile !== index) onNavigate(targetFile);
  }, [
    images.length,
    index,
    onNavigate,
    showToastMessage,
    viewerModeEnabled,
    isDoubleView,
    clampedPairCursor,
    clampedUnitCursor,
    doublePairs,
    singleSequence,
  ]);

  const showLastImage = useCallback(() => {
    if (images.length === 0) return;
    if (!viewerModeEnabled) {
      if (index === images.length - 1) {
        showToastMessage("마지막 이미지 입니다");
        return;
      }
      onNavigate(images.length - 1);
      return;
    }
    if (isDoubleView) {
      const lastPair = doublePairs.length - 1;
      if (clampedPairCursor === lastPair || lastPair < 0) {
        showToastMessage("마지막 이미지 입니다");
        return;
      }
      setPairCursor(lastPair);
      const targetFile = doublePairs[lastPair][0]?.fileIndex;
      if (targetFile !== undefined && targetFile !== index) onNavigate(targetFile);
      return;
    }
    const lastUnit = singleSequence.length - 1;
    if (clampedUnitCursor === lastUnit || lastUnit < 0) {
      showToastMessage("마지막 이미지 입니다");
      return;
    }
    setUnitCursor(lastUnit);
    const targetFile = singleSequence[lastUnit].fileIndex;
    if (targetFile !== index) onNavigate(targetFile);
  }, [
    images.length,
    index,
    onNavigate,
    showToastMessage,
    viewerModeEnabled,
    isDoubleView,
    clampedPairCursor,
    clampedUnitCursor,
    doublePairs,
    singleSequence,
  ]);

  /**
   * 커서 위치를 기준으로 확대/축소합니다.
   * 커서 아래에 있던 이미지 지점이 줌이 바뀌어도 같은 위치에 머무르게 합니다.
   * 맞춤 모드는 해제됩니다.
   */
  const zoomAtPointer = useCallback(
    (factor: number, clientX: number, clientY: number) => {
      if (viewerModeEnabled) {
        setPageZoom((current) => clampZoom(current * factor));
        setFitMode(null);
        return;
      }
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
    [effectiveZoom, naturalSize, offset, rotationDegrees, viewerModeEnabled],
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
      setPageZoom(1);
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
      if (viewerModeEnabled) {
        setPageZoom((current) => clampZoom(current * factor));
        setFitMode(null);
        return;
      }
      setZoom(clampZoom(effectiveZoom * factor));
      setFitMode(null);
    },
    [clearVerticalEdgeHold, effectiveZoom, viewerModeEnabled],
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

  const openDeleteConfirm = useCallback(() => {
    if (isArchiveSession) {
      showToastMessage("압축파일 안의 임시 파일은 삭제할 수 없습니다");
      return;
    }
    setIsDeleteConfirmOpen(true);
  }, [isArchiveSession, showToastMessage]);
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
      if (!image) return;
      if (isArchiveSession) {
        showToastMessage("압축 세션에서는 북마크를 사용하지 않습니다");
        return;
      }
      onToggleBookmark(image.path);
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

  function renderPageUnit(unit: PageUnit) {
    const file = images[unit.fileIndex];
    if (!file) return null;
    const src =
      unit.fileIndex === index && previewSrc
        ? previewSrc
        : needsPreviewConversion(file.path)
          ? null
          : toSandaAssetUrl(file.path);
    const key = `${unit.fileIndex}-${unit.half ?? "whole"}`;
    if (!src) {
      return (
        <div key={key} className="page-unit-placeholder">
          {file.extension.toUpperCase()}
        </div>
      );
    }
    if (unit.half) {
      const cutFraction = Math.min(0.9, Math.max(0.1, 0.5 + splitOffset / 100));
      const frac = unit.half === "left" ? cutFraction : 1 - cutFraction;
      const aspect =
        file.width && file.height ? (file.width * frac) / file.height : undefined;
      const leftOffset =
        unit.half === "left" ? "0%" : `-${(cutFraction / frac) * 100}%`;
      const fitWidth = fitMode === "width";
      return (
        <div
          key={key}
          className="page-unit half"
          style={
            fitWidth
              ? { width: "100%", aspectRatio: aspect ? String(aspect) : undefined }
              : { height: "100%", aspectRatio: aspect ? String(aspect) : undefined }
          }
        >
          <img
            className="page-half-img"
            src={src}
            alt={file.name}
            draggable={false}
            style={
              fitWidth
                ? { width: `${100 / frac}%`, height: "auto", left: leftOffset }
                : { height: "100%", left: leftOffset }
            }
          />
        </div>
      );
    }
    return (
      <img
        key={key}
        className="page-unit-img"
        src={src}
        alt={file.name}
        draggable={false}
      />
    );
  }

  function handlePageModeDoubleClick() {
    if (fitMode) {
      setFitMode(null);
      setPageZoom(1);
    } else {
      applyFitMode(loadLastFitMode());
    }
  }

  const toolbarFileName =
    currentUnits[0] !== undefined
      ? (images[currentUnits[0].fileIndex]?.name ?? image.name)
      : image.name;

  return (
    <div
      className={`viewer${hideTopBar ? " auto-hide-topbar" : ""}${
        isTopBarHovered || isViewerModeMenuPinned || windowMenu.isOpen ? " topbar-visible" : ""
      }`}
      onMouseMove={handleViewerMouseMove}
      onMouseLeave={() => {
        setIsTopBarHovered(false);
        setIsViewerModeMenuPinned(false);
      }}
      onContextMenu={windowMenu.handleContextMenu}
      onPointerDown={handleSideButtonPointerDown}
      style={{ "--topbar-height": `${topBarHeight}px` } as CSSProperties}
    >
      <ViewerToolbar
        fileName={viewerModeEnabled ? toolbarFileName : image.name}
        currentIndex={
          viewerModeEnabled
            ? isDoubleView
              ? clampedPairCursor
              : clampedUnitCursor
            : index
        }
        totalCount={
          viewerModeEnabled
            ? isDoubleView
              ? doublePairs.length
              : singleSequence.length
            : images.length
        }
        zoomLabel={toolbarZoomLabel}
        fitMode={fitMode}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onApplyFitMode={applyFitMode}
        onRotateClockwise={rotateClockwise}
        isBookmarked={isBookmarked}
        onToggleBookmark={() => onToggleBookmark(image.path)}
        bookmarkDisabled={isArchiveSession}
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
        onViewerModeMenuOpenChange={setIsViewerModeMenuPinned}
        viewerModeEnabled={viewerModeEnabled}
        onViewerModeEnabledChange={setViewerModeEnabled}
        pageMode={pageMode}
        onPageModeChange={setPageMode}
        pairOffset={pairOffset}
        onPairOffsetChange={setPairOffset}
        reverseOrder={reverseOrder}
        onReverseOrderChange={setReverseOrder}
        wideSpreadAloneInDouble={wideSpreadAloneInDouble}
        onWideSpreadAloneInDoubleChange={setWideSpreadAloneInDouble}
        splitOffset={splitOffset}
        onSplitOffsetChange={setSplitOffset}
        spreadRatio={spreadRatio}
        onSpreadRatioChange={setSpreadRatio}
      />

      {windowMenu.menuElement}

      <div className="viewer-stage" ref={stageRef}>
        {viewerModeEnabled ? (
          <>
            <div
              className="page-nav-zone left"
              onClick={() =>
                reverseOrder ? showNextImage() : showPreviousImage()
              }
            />
            <div
              className="page-nav-zone right"
              onClick={() =>
                reverseOrder ? showPreviousImage() : showNextImage()
              }
            />
            <div
              className={`page-mode-stage${isDoubleView ? " double" : " single"}${fitMode === "width" ? " fit-width" : ""}${isDoubleView && currentUnits.length === 1 ? " single-alone" : ""}`}
              style={{
                transform: `scale(${pageZoom}) rotate(${rotationDegrees}deg)`,
              }}
              onDoubleClick={handlePageModeDoubleClick}
            >
              {currentUnits.map((unit) => renderPageUnit(unit))}
            </div>
          </>
        ) : previewSrc ? (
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
        {showNavigator && !viewerModeEnabled && (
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
