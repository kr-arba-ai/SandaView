import type { ImageInfo } from "../types";
import { formatBytes, formatModified } from "../lib/format";

/** 뷰어 하단에 파일 정보를 보여주는 영역입니다. */
export default function ViewerInfo({ image }: { image: ImageInfo }) {
  const dimensionsText =
    image.width !== null && image.height !== null
      ? `${image.width}×${image.height} · `
      : "";

  return (
    <footer className="viewer-info">
      <span>{image.path}</span>
      <span>
        {dimensionsText}
        {formatBytes(image.sizeBytes)} · {formatModified(image.modifiedUnix)} ·{" "}
        {image.extension.toUpperCase()}
      </span>
      <span className="viewer-hint">
        ←/→·PgUp/PgDn·앞뒤 버튼·휠 이동 · Home/End 첫/마지막 · +/− 줌 · Ctrl+휠 커서 줌 · 1 가로맞춤 · 2 세로맞춤 · 3
        전체맞춤 · R 회전 · 왼쪽 드래그 이동 · Ctrl+C 복사 · Del 휴지통 · 더블클릭
        맞춤/100% · Tab 정보바 · Esc 목록
      </span>
    </footer>
  );
}
