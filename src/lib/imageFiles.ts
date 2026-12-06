/**
 * 이미지 파일 확장자 판별과 경로 조각을 담당하는 작은 유틸리티입니다.
 * 폴더 열기/드래그앤드롭 로직에서 공유합니다.
 */

export const IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "jfif",
  "png",
  "apng",
  "webp",
  "gif",
  "bmp",
  "ico",
  "tif",
  "tiff",
  "avif",
  "svg",
  "tga",
  "heic",
  "heif",
  "hif",
  "cr2",
  "cr3",
  "crw",
  "nef",
  "nrw",
  "arw",
  "raf",
  "dng",
  "rw2",
  "orf",
  "erf",
  "pef",
  "srw",
  "mrw",
  "x3f",
  "iiq",
  "kdc",
  "mos",
  "rwl",
  "3fr",
  "fff",
  "mef",
  "raw",
] as const;

/**
 * 브라우저가 원본 형식으로 표시할 수 없어 Rust가 JPEG로 변환해야 하는 확장자입니다.
 * (AVIF는 웹뷰가 직접 표시하므로 변환하지 않습니다.)
 */
export const PREVIEW_CONVERSION_EXTENSIONS = [
  "tga",
  "heic",
  "heif",
  "hif",
  "cr2",
  "cr3",
  "crw",
  "nef",
  "nrw",
  "arw",
  "raf",
  "dng",
  "rw2",
  "orf",
  "erf",
  "pef",
  "srw",
  "mrw",
  "x3f",
  "iiq",
  "kdc",
  "mos",
  "rwl",
  "3fr",
  "fff",
  "mef",
  "raw",
] as const;

/** Rust 프리뷰 변환이 필요한 파일인지 알려줍니다. */
export function needsPreviewConversion(filePath: string): boolean {
  return (PREVIEW_CONVERSION_EXTENSIONS as readonly string[]).includes(getFileExtension(filePath));
}

/**
 * 열 수 있는 압축파일 확장자입니다.
 * ZIP/CBZ(암호화 포함), 7Z/CB7, TAR 계열을 지원합니다. (RAR/CBR·분할 압축은 제외)
 */
export const ARCHIVE_EXTENSIONS = [
  "zip",
  "cbz",
  "zipx",
  "7z",
  "cb7",
  "tar",
  "tgz",
  "txz",
  "tzst",
  "tbz2",
  "tbz",
  "gz",
  "xz",
  "zst",
  "bz2",
] as const;

/** 파일 경로가 지원하는 압축파일 확장자로 끝나는지 알려줍니다. */
export function isArchiveFile(filePath: string): boolean {
  const extension = getFileExtension(filePath);
  return (ARCHIVE_EXTENSIONS as readonly string[]).includes(extension);
}

/** 파일 경로가 지원하는 이미지 확장자로 끝나는지 알려줍니다. */
export function isImageFile(filePath: string): boolean {
  const extension = filePath.split(".").pop()?.toLowerCase() ?? "";
  return (IMAGE_EXTENSIONS as readonly string[]).includes(extension);
}

/** 파일 경로에서 확장자를 제외한 확장자 문자열만 돌려줍니다. */
export function getFileExtension(filePath: string): string {
  return filePath.split(".").pop()?.toLowerCase() ?? "";
}

/** 파일이 들어 있는 폴더 경로를 돌려줍니다. */
export function parentDirOfFile(filePath: string): string {
  const separatorIndex = Math.max(filePath.lastIndexOf("\\"), filePath.lastIndexOf("/"));
  return separatorIndex > 0 ? filePath.slice(0, separatorIndex) : filePath;
}

/**
 * 로컬 이미지 파일을 커스텀 프로토콜 주소로 바꿉니다.
 * Rust 쪽에서 연 폴더와 캐시 폴더만 허용합니다.
 */
export function toSandaAssetUrl(filePath: string): string {
  // Windows 웹뷰는 http://<scheme>.localhost/ 형식을 커스텀 프로토콜로 받지만,
  // macOS 웹뷰는 scheme://localhost/ 형식을 써야 핸들러에 도달합니다.
  const isWindows = /Windows/.test(navigator.userAgent);
  return isWindows
    ? `http://sandaasset.localhost/${encodeURIComponent(filePath)}`
    : `sandaasset://localhost/${encodeURIComponent(filePath)}`;
}
