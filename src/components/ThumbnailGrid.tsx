import type { ImageInfo } from "../types";
import { formatBytes } from "../lib/format";
import ThumbnailImage from "./ThumbnailImage";

/** 썸네일 그리드: 이미지 목록을 카드 형태로 보여줍니다. */
interface ThumbnailGridProps {
  images: ImageInfo[];
  /** 썸네일 캐시를 지웠을 때 값을 올려 다시 만들게 합니다. */
  thumbnailCacheVersion: number;
  onOpen: (index: number) => void;
}

export default function ThumbnailGrid({
  images,
  thumbnailCacheVersion,
  onOpen,
}: ThumbnailGridProps) {
  return (
    <div className="grid">
      {images.map((image, index) => (
        <button
          key={image.path}
          type="button"
          className="card"
          onClick={() => onOpen(index)}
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
      ))}
    </div>
  );
}
