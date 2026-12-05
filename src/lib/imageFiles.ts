/**
 * 이미지 파일 확장자 판별과 경로 조각을 담당하는 작은 유틸리티입니다.
 * 폴더 열기/드래그앤드롭 로직에서 공유합니다.
 */

export const IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
  "ico",
  "tif",
  "tiff",
  "avif",
  "svg",
] as const;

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
