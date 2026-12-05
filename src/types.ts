export interface ImageInfo {
  path: string;
  name: string;
  extension: string;
  sizeBytes: number;
  modifiedUnix: number | null;
  width: number | null;
  height: number | null;
}

/** 확장자 연결 상태 (Rust `get_extension_association_status`와 공유) */
export interface ExtensionAssociationStatus {
  /** Sanda View가 기본 연결 프로그램인 확장자 목록 */
  associatedExtensions: string[];
  /** 전체 지원 확장자 개수 */
  totalExtensions: number;
}

/** EXIF 정보 (Rust `get_exif_info`와 공유) */
export interface ExifInfo {
  camera: string | null;
  dateTime: string | null;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  orientation: number | null;
}

/** EXIF 정보 (Rust `get_exif_info`와 공유) */
export interface ExifInfo {
  camera: string | null;
  dateTime: string | null;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  orientation: number | null;
}
