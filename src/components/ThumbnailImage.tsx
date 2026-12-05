import { useEffect, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { ImageInfo } from "../types";

/**
 * 썸네일 한 장을 보여주는 컴포넌트입니다.
 *
 * Rust가 만든 캐시 썸네일을 우선 사용하고, 만들지 못한 형식은
 * 원본 파일을 직접 보여주는 방식으로 폴백합니다.
 */
export default function ThumbnailImage({ image }: { image: ImageInfo }) {
  const [thumbnailSrc, setThumbnailSrc] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;
    setThumbnailSrc(null);

    invoke<string>("get_thumbnail", { path: image.path })
      .then((thumbnailPath) => {
        if (!isCancelled) setThumbnailSrc(convertFileSrc(thumbnailPath));
      })
      .catch(() => {
        // Rust가 아직 디코딩하지 못하는 형식이면 원본을 보여줍니다.
        if (!isCancelled) setThumbnailSrc(convertFileSrc(image.path));
      });

    return () => {
      isCancelled = true;
    };
  }, [image.path]);

  if (thumbnailSrc === null) {
    return <div className="thumb-placeholder">{image.extension.toUpperCase()}</div>;
  }

  return (
    <img
      className="thumb-img"
      src={thumbnailSrc}
      alt={image.name}
      loading="lazy"
      draggable={false}
    />
  );
}
