import { useCallback, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { ImageInfo } from "../types";
import { isImageFile, parentDirOfFile } from "../lib/imageFiles";

/**
 * 폴더 탐색과 이미지 목록/선택 상태를 담당하는 훅입니다.
 *
 * 화면 컴포넌트는 이 훅이 제공하는 상태와 함수만 사용하면 됩니다.
 */
export function useImageFolder() {
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const [images, setImages] = useState<ImageInfo[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectedImage = selectedIndex !== null ? images[selectedIndex] : undefined;

  /** Rust 커맨드로 폴더를 재귀 스캔해 이미지 목록을 채웁니다. */
  const scanFolder = useCallback(async (rootPath: string): Promise<ImageInfo[]> => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const scannedImages = await invoke<ImageInfo[]>("scan_images", { root: rootPath });
      setFolderPath(rootPath);
      setImages(scannedImages);
      return scannedImages;
    } catch (error) {
      setErrorMessage(`폴더를 읽지 못했습니다: ${String(error)}`);
      return [];
    } finally {
      setIsLoading(false);
    }
  }, []);

  /** 네이티브 폴더 선택 다이얼로그를 열고, 고른 폴더를 스캔합니다. */
  const openFolderDialog = useCallback(async () => {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") {
      setSelectedIndex(null);
      await scanFolder(selected);
    }
  }, [scanFolder]);

  /**
   * 드래그앤드롭된 경로를 처리합니다.
   *
   * - 폴더: 그 폴더를 스캔합니다.
   * - 이미지 파일: 해당 파일이 속한 폴더를 스캔하고 그 파일을 뷰어에서 엽니다.
   */
  const openDroppedPath = useCallback(
    async (droppedPath: string) => {
      if (isImageFile(droppedPath)) {
        const scannedImages = await scanFolder(parentDirOfFile(droppedPath));
        const droppedIndex = scannedImages.findIndex((image) => image.path === droppedPath);
        if (droppedIndex >= 0) setSelectedIndex(droppedIndex);
      } else {
        setSelectedIndex(null);
        await scanFolder(droppedPath);
      }
    },
    [scanFolder],
  );

  /** 뷰어를 닫고 그리드 목록으로 돌아갑니다. */
  const closeViewer = useCallback(() => {
    setSelectedIndex(null);
  }, []);

  /**
   * 휴지통으로 보낸 이미지를 목록에서 제거합니다.
   *
   * 같은 위치의 다음 이미지를 선택하고, 마지막 이미지를 지웠다면
   * 이전 이미지를 선택합니다. 남은 이미지가 없으면 선택을 해제합니다.
   */
  const removeImage = useCallback(
    (deletedPath: string) => {
      const deletedIndex = images.findIndex((image) => image.path === deletedPath);
      if (deletedIndex < 0) return;

      const remainingImages = images.filter((image) => image.path !== deletedPath);
      setImages(remainingImages);

      if (remainingImages.length === 0) {
        setSelectedIndex(null);
      } else {
        setSelectedIndex(Math.min(deletedIndex, remainingImages.length - 1));
      }
    },
    [images],
  );

  return {
    folderPath,
    images,
    selectedIndex,
    selectedImage,
    isLoading,
    errorMessage,
    setSelectedIndex,
    openFolderDialog,
    openDroppedPath,
    closeViewer,
    removeImage,
  };
}
