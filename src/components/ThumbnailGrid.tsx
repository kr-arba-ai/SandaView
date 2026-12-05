import { useLayoutEffect, useRef, useState } from "react";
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
  onOpen: (index: number) => void;
}

const CARD_MIN_WIDTH = 170;
const GRID_GAP = 12;
const CARD_HEIGHT = 204;
const ROW_PITCH = CARD_HEIGHT + GRID_GAP;

export default function ThumbnailGrid({
  images,
  thumbnailCacheVersion,
  onOpen,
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
                return (
                  <button
                    key={image.path}
                    type="button"
                    className="card"
                    onClick={() => onOpen(imageIndex)}
                    title={image.path}
                  >
                    <ThumbnailImage
                      key={`${image.path}:${thumbnailCacheVersion}`}
                      image={image}
                    />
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
