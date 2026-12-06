import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ImageInfo } from "../types";
import { formatBytes } from "../lib/format";
import ThumbnailImage from "./ThumbnailImage";

/**
 * 썸네일 그리드입니다.
 *
 * 이미지가 수천 장이어도 화면에 보이는 행만 렌더링합니다(가상화).
 * 전체 목록을 DOM에 올리지 않으므로 폴더를 열 때의 멈춤과
 * 스크롤 버벅임이 크게 줄어듭니다.
 */
interface ThumbnailGridProps {
  images: ImageInfo[];
  /** 썸네일 캐시를 지웠을 때 값을 올려 다시 만들게 합니다. */
  thumbnailCacheVersion: number;
  /** 선택된 파일 경로입니다. 클릭하면 선택만 되고, 더블클릭하면 열립니다. */
  selectedPath: string | null;
  onSelect: (path: string) => void;
  onOpen: (index: number) => void;
  /** 북마크된 파일인지 알려줍니다. */
  isBookmarked?: (path: string) => boolean;
  /** 카드 별표를 눌렀을 때 북마크를 토글합니다. */
  onToggleBookmark?: (path: string) => void;
  /** 값이 바뀌면 목록 스크롤을 맨 위로 올립니다. (정렬 방향 변경 등) */
  scrollResetKey?: string | number;
}

const CARD_MIN_WIDTH = 170;
const GRID_GAP = 12;
const CARD_HEIGHT = 204;
const ROW_PITCH = CARD_HEIGHT + GRID_GAP;

export default function ThumbnailGrid({
  images,
  thumbnailCacheVersion,
  selectedPath,
  onSelect,
  onOpen,
  isBookmarked,
  onToggleBookmark,
  scrollResetKey,
}: ThumbnailGridProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  // 스크롤 컨테이너(.content)를 찾고, 그리드 너비 변화를 추적합니다.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    setScrollElement(container.closest<HTMLElement>(".content"));

    const updateContainerWidth = () => setContainerWidth(container.clientWidth);
    updateContainerWidth();

    const resizeObserver = new ResizeObserver(updateContainerWidth);
    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, []);

  const columnCount = Math.max(
    1,
    Math.floor((containerWidth + GRID_GAP) / (CARD_MIN_WIDTH + GRID_GAP)),
  );
  const rowCount = Math.ceil(images.length / columnCount);

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollElement,
    estimateSize: () => ROW_PITCH,
    overscan: 3,
  });

  const selectedIndex = selectedPath
    ? images.findIndex((image) => image.path === selectedPath)
    : -1;

  // 처음으로 선택이 잡히면 그 파일이 가운데에 오게 스크롤합니다.
  // 이후 방향키로 선택이 움직이면 화면 안에 들어오게만 스크롤합니다.
  const hasScrolledToSelectedRef = useRef(false);
  useEffect(() => {
    if (selectedIndex < 0 || !scrollElement || containerWidth === 0) return;

    const selectedRowIndex = Math.floor(selectedIndex / columnCount);
    if (!hasScrolledToSelectedRef.current) {
      hasScrolledToSelectedRef.current = true;
      virtualizer.scrollToIndex(selectedRowIndex, { align: "center" });
    } else {
      virtualizer.scrollToIndex(selectedRowIndex, { align: "auto" });
    }
    // virtualizer 객체는 렌더링마다 새로 생기므로 의존성에서 제외합니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIndex, scrollElement, containerWidth, columnCount]);

  // 정렬 방향이 바뀌면 스크롤을 맨 위로 올립니다.
  const previousScrollResetKeyRef = useRef(scrollResetKey);
  useEffect(() => {
    if (previousScrollResetKeyRef.current === scrollResetKey) return;
    previousScrollResetKeyRef.current = scrollResetKey;
    if (!scrollElement) return;
    virtualizer.scrollToIndex(0, { align: "start" });
    // virtualizer 객체는 렌더링마다 새로 생기므로 의존성에서 제외합니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollResetKey, scrollElement]);

  // 방향키로 선택을 이동하고, Enter로 선택한 이미지를 엽니다.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (images.length === 0) return;

      if (event.key === "Enter") {
        const target = event.target as HTMLElement | null;
        const isOnCard = !target || target === document.body || target.closest(".card");
        if (selectedIndex >= 0 && isOnCard) {
          event.preventDefault();
          onOpen(selectedIndex);
        }
        return;
      }

      if (
        (event.key === "b" || event.key === "B") &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        if (selectedIndex >= 0) {
          event.preventDefault();
          onToggleBookmark?.(images[selectedIndex].path);
        }
        return;
      }

      let nextIndex: number | null = null;
      switch (event.key) {
        case "ArrowLeft":
          nextIndex = selectedIndex <= 0 ? 0 : selectedIndex - 1;
          break;
        case "ArrowRight":
          nextIndex = selectedIndex < 0 ? 0 : Math.min(images.length - 1, selectedIndex + 1);
          break;
        case "ArrowUp":
          nextIndex = selectedIndex < 0 ? 0 : Math.max(0, selectedIndex - columnCount);
          break;
        case "ArrowDown":
          nextIndex =
            selectedIndex < 0
              ? 0
              : Math.min(images.length - 1, selectedIndex + columnCount);
          break;
        case "Home":
          nextIndex = 0;
          break;
        case "End":
          nextIndex = images.length - 1;
          break;
        default:
          return;
      }

      event.preventDefault();
      onSelect(images[nextIndex].path);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [columnCount, images, onOpen, onSelect, onToggleBookmark, selectedIndex]);

  return (
    <div ref={containerRef} className="virtual-grid">
      <div className="virtual-grid-inner" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const rowImages = images.slice(
            virtualRow.index * columnCount,
            (virtualRow.index + 1) * columnCount,
          );

          return (
            <div
              key={virtualRow.key}
              className="virtual-row"
              style={{
                transform: `translateY(${virtualRow.start}px)`,
                gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
              }}
            >
              {rowImages.map((image, offsetInRow) => {
                const imageIndex = virtualRow.index * columnCount + offsetInRow;
                const bookmarked = isBookmarked?.(image.path) ?? false;
                return (
                  <button
                    key={image.path}
                    type="button"
                    className={
                      image.path === selectedPath
                        ? bookmarked
                          ? "card selected bookmarked"
                          : "card selected"
                        : bookmarked
                          ? "card bookmarked"
                          : "card"
                    }
                    onClick={() => onSelect(image.path)}
                    onDoubleClick={() => onOpen(imageIndex)}
                    title={image.path}
                  >
                    <ThumbnailImage
                      key={`${image.path}:${thumbnailCacheVersion}`}
                      image={image}
                    />
                    <span
                      className="card-star"
                      role="button"
                      title={bookmarked ? "북마크 해제" : "북마크"}
                      onClick={(event) => {
                        event.stopPropagation();
                        onToggleBookmark?.(image.path);
                      }}
                      onDoubleClick={(event) => event.stopPropagation()}
                    >
                      <span className={bookmarked ? "card-star-glyph filled" : "card-star-glyph outline"}>
                        {bookmarked ? "★" : "☆"}
                      </span>
                    </span>
                    <span className="card-name">{image.name}</span>
                    <span className="card-meta">
                      {formatBytes(image.sizeBytes)}
                      {image.width !== null && image.height !== null
                        ? ` · ${image.width}×${image.height}`
                        : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
