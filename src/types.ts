export interface ImageInfo {
  path: string;
  name: string;
  extension: string;
  sizeBytes: number;
  modifiedUnix: number | null;
  width: number | null;
  height: number | null;
}
