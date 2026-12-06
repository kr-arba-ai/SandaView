import type { ExifInfo, ImageInfo } from "../types";
import { formatBytes, formatModified } from "../lib/format";

/** 뷰어 하단에 파일 정보와 EXIF 정보를 보여주는 영역입니다. */
export default function ViewerInfo({
  image,
  exifInfo,
}: {
  image: ImageInfo;
  exifInfo: ExifInfo | null;
}) {
  const dimensionsText =
    image.width !== null && image.height !== null
      ? `${image.width}×${image.height} · `
      : "";

  const gpsText =
    exifInfo?.gpsLatitude != null && exifInfo?.gpsLongitude != null
      ? `${exifInfo.gpsLatitude.toFixed(5)}, ${exifInfo.gpsLongitude.toFixed(5)}`
      : null;

  return (
    <footer className="viewer-info">
      <span>{image.path}</span>
      <span>
        {dimensionsText}
        {formatBytes(image.sizeBytes)} · {formatModified(image.modifiedUnix)} ·{" "}
        {image.extension.toUpperCase()}
      </span>
      {exifInfo?.camera && <span>카메라 {exifInfo.camera}</span>}
      {exifInfo?.dateTime && <span>촬영 {exifInfo.dateTime}</span>}
      {gpsText && <span>GPS {gpsText}</span>}
      <span className="viewer-hint">
        ←/→·PgUp/PgDn·앞뒤 버튼·휠·좌우 클릭 이동 · Home/End 첫/마지막 · +/− 줌 · Ctrl+휠 커서 줌 · 1 전체맞춤 · 2 세로맞춤 · 3
        가로맞춤 · R 회전 · 왼쪽 드래그 이동 · Ctrl+C 복사 · Del 휴지통 · 더블클릭
        맞춤/100% · 뷰어 모드 메뉴에서 1장/2장·짝 오프셋·역순·스프레드 자르기 설정 · Tab 정보바 · Esc 목록
      </span>
    </footer>
  );
}
