import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { ImageInfo } from "../types";
import { requestThumbnail, type ThumbnailPriority } from "../lib/thumbnailQueue";
import { needsPreviewConversion } from "../lib/imageFiles";

/**
 * 썸네일 한 장을 보여주는 컴포넌트입니다.
 *
 * 화면에 보이는 부분부터 썸네일을 만듭니다. 빠르게 스크롤해서 지나가는
 * 부분은 보이는 것으로 치지 않고, 화면에 잠깐(150ms) 머물렀을 때만 만듭니다.
 * Rust가 만든 캐시 썸네일을 우선 사용하고, 만들지 못한 형식은
 * 원본 파일을 직접 보여주는 방식으로 폴백합니다.
 */
export default function ThumbnailImage({ image }: { image: ImageInfo }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [thumbnailPriority, setThumbnailPriority] = useState<ThumbnailPriority>("visible");
  const [thumbnailSrc, setThumbnailSrc] = useState<string | null>(null);

  // 화면에 잠깐 머물렀을 때만 로딩을 시작합니다. (빠른 스크롤 통과분 제외)
  useEffect(() => {
    const containerElement = containerRef.current;
    if (!containerElement) return undefined;
    if (!("IntersectionObserver" in window)) {
      setShouldLoad(true);
      return undefined;
    }

    let dwellTimer: number | null = null;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;

        if (entry.isIntersecting) {
          if (dwellTimer === null) {
            dwellTimer = window.setTimeout(() => {
              // 실제로 화면 안에 있으면 우선순위를 높게, 여백에 있으면 낮게 잡습니다.
              const rect = containerElement.getBoundingClientRect();
              const isActuallyVisible =
                rect.bottom > 0 &&
                rect.top < window.innerHeight &&
                rect.right > 0 &&
                rect.left < window.innerWidth;
              setThumbnailPriority(isActuallyVisible ? "visible" : "prefetch");
              setShouldLoad(true);
              observer.disconnect();
            }, 150);
          }
        } else if (dwellTimer !== null) {
          window.clearTimeout(dwellTimer);
          dwellTimer = null;
        }
      },
      { rootMargin: "80px" },
    );
    observer.observe(containerElement);

    return () => {
      observer.disconnect();
      if (dwellTimer !== null) window.clearTimeout(dwellTimer);
    };
  }, []);

  useEffect(() => {
    if (!shouldLoad) return undefined;

    let isCancelled = false;
    setThumbnailSrc(null);

    requestThumbnail(image.path, thumbnailPriority)
      .then((thumbnailPath) => {
        if (!isCancelled) setThumbnailSrc(convertFileSrc(thumbnailPath));
      })
      .catch(() => {
        // 변환이 필요한 형식(RAW/HEIC)은 원본 폴백이 깨진 그림이 되므로 플레이스홀더를 유지합니다.
        if (!isCancelled && !needsPreviewConversion(image.path)) {
          setThumbnailSrc(convertFileSrc(image.path));
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [image.path, shouldLoad, thumbnailPriority]);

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
