import { useEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { ImageInfo } from "../types";

/**
 * 썸네일 한 장을 보여주는 컴포넌트입니다.
 *
 * 화면에 보이는 부분부터 썸네일을 만듭니다. 화면 밖에 있는 이미지는
 * IntersectionObserver로 감지될 때까지 만들지 않습니다.
 * Rust가 만든 캐시 썸네일을 우선 사용하고, 만들지 못한 형식은
 * 원본 파일을 직접 보여주는 방식으로 폴백합니다.
 */
export default function ThumbnailImage({ image }: { image: ImageInfo }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [thumbnailSrc, setThumbnailSrc] = useState<string | null>(null);

  // 화면에 가까워질 때만 로딩을 시작합니다.
  useEffect(() => {
    const containerElement = containerRef.current;
    if (!containerElement) return undefined;
    if (!("IntersectionObserver" in window)) {
      setShouldLoad(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(containerElement);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!shouldLoad) return undefined;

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
  }, [image.path, shouldLoad]);

  return (
    <div className="thumb-content" ref={containerRef}>
      {thumbnailSrc === null ? (
        <div className="thumb-placeholder">{image.extension.toUpperCase()}</div>
      ) : (
        <img
          className="thumb-img"
          src={thumbnailSrc}
          alt={image.name}
          loading="lazy"
          draggable={false}
        />
      )}
    </div>
  );
}
