import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type { ImageInfo } from "../types";
import { IMAGE_EXTENSIONS, isImageFile, parentDirOfFile } from "../lib/imageFiles";

/**
 * 폴더 탐색과 이미지 목록/선택 상태를 담당하는 훅입니다.
 *
 * 화면 컴포넌트는 이 훅이 제공하는 상태와 함수만 사용하면 됩니다.
 */
export function useImageFolder() {
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const [images, setImages] = useState<ImageInfo[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  /** 압축 아카이브를 풀어 만든 임시 폴더를 보고 있는지 */
  const [isArchiveSession, setIsArchiveSession] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectedImage = selectedIndex !== null ? images[selectedIndex] : undefined;

  /** Rust 커맨드로 폴더를 재귀 스캔해 이미지 목록을 채웁니다. */
  const scanFolder = useCallback(async (rootPath: string): Promise<ImageInfo[]> => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const scannedImages = await invoke<ImageInfo[]>("scan_images", { root: rootPath });
      // 방금 스캔한 폴더만 커스텀 프로토콜로 읽을 수 있게 허용합니다.
      try {
        await invoke("set_open_folder_root", { root: rootPath });
      } catch {
        // 허용 폴더 등록에 실패해도 목록 표시는 계속합니다.
      }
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

  /** 압축 해제 세션 폴더(임시 공간)를 엽니다. 목록(그리드)은 이 폴더를 봅니다. */
  const openExtractedFolder = useCallback(
    async (dirPath: string): Promise<ImageInfo[]> => {
      setIsArchiveSession(true);
      setSelectedIndex(null);
      return scanFolder(dirPath);
    },
    [scanFolder],
  );

  /** 이전 압축 세션을 정리합니다. (실제 폴더로 전환할 때) */
  const discardArchiveSession = useCallback(() => {
    setIsArchiveSession(false);
    void invoke("cleanup_archive_sessions").catch(() => undefined);
  }, []);

  /** 네이티브 폴더 선택 다이얼로그를 열고, 고른 폴더를 스캔합니다. */
  const openFolderDialog = useCallback(async () => {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") {
      discardArchiveSession();
      setSelectedIndex(null);
      await scanFolder(selected);
    }
  }, [scanFolder, discardArchiveSession]);

  /**
   * 드래그앤드롭된 경로를 처리합니다.
   *
   * - 폴더: 그 폴더를 스캔합니다.
   * - 이미지 파일: 해당 파일이 속한 폴더를 스캔하고 그 파일을 뷰어에서 엽니다.
   */
  const openDroppedPath = useCallback(
    async (droppedPath: string) => {
      discardArchiveSession();
      if (isImageFile(droppedPath)) {
        const scannedImages = await scanFolder(parentDirOfFile(droppedPath));
        const droppedIndex = scannedImages.findIndex((image) => image.path === droppedPath);
        if (droppedIndex >= 0) setSelectedIndex(droppedIndex);
      } else {
        setSelectedIndex(null);
        await scanFolder(droppedPath);
      }
    },
    [scanFolder, discardArchiveSession],
  );

  /**
   * 파일 선택 다이얼로그를 열고, 고른 이미지 파일을 뷰어에서 엽니다.
   * 처리 방식은 드래그앤드롭과 같아 openDroppedPath를 재사용합니다.
   */
  const openImageFileDialog = useCallback(async () => {
    const selected = await open({
      directory: false,
      multiple: false,
      filters: [{ name: "이미지", extensions: [...IMAGE_EXTENSIONS] }],
    });
    if (typeof selected === "string") {
      await openDroppedPath(selected);
    }
  }, [openDroppedPath]);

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

  // 폴더 감시: 파일이 생기거나 사라지면 Rust 워처가 이벤트를 보내고,
  // 그때만 목록을 다시 스캔합니다(계속 스캔하는 폴링 방식이 아닙니다).
  // 짧은 시간에 이벤트가 몰리면 타이머를 리셋해 마지막에 한 번만 스캔합니다.
  const refreshTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!folderPath || isArchiveSession) {
      // 압축 세션 폴더는 감시하지 않습니다. (추출 중 재스캔 루프 방지)
      void invoke("set_watched_folder", { root: null }).catch(() => undefined);
      return undefined;
    }

    void invoke("set_watched_folder", { root: folderPath }).catch(() => undefined);

    let isDisposed = false;
    let removeListener: (() => void) | undefined;

    void listen<string>("folder-changed", (event) => {
      if (isDisposed || event.payload !== folderPath) return;

      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        const selectedPathBeforeRefresh = selectedImage?.path;
        const selectedIndexBeforeRefresh = selectedIndex;

        void scanFolder(folderPath).then((scannedImages) => {
          if (selectedPathBeforeRefresh === undefined || selectedIndexBeforeRefresh === null) {
            return;
          }
          // 보고 있던 이미지가 새로 생긴 파일 때문에 밀려도 같은 이미지를 유지합니다.
          const refreshedIndex = scannedImages.findIndex(
            (image) => image.path === selectedPathBeforeRefresh,
          );
          if (refreshedIndex >= 0) {
            setSelectedIndex(refreshedIndex);
          } else if (scannedImages.length > 0) {
            // 보고 있던 파일이 외부에서 삭제된 경우 인접한 이미지로 넘어갑니다.
            setSelectedIndex(Math.min(selectedIndexBeforeRefresh, scannedImages.length - 1));
          } else {
            setSelectedIndex(null);
          }
        });
      }, 350);
    })
      .then((unlisten) => {
        if (isDisposed) unlisten();
        else removeListener = unlisten;
      })
      .catch(() => {
        // Tauri 웹뷰 밖에서는 폴더 감시 이벤트를 받을 수 없습니다.
      });

    return () => {
      isDisposed = true;
      removeListener?.();
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [folderPath, scanFolder, selectedImage, selectedIndex, isArchiveSession]);

  return {
    folderPath,
    images,
    selectedIndex,
    selectedImage,
    isLoading,
    errorMessage,
    isArchiveSession,
    setSelectedIndex,
    openFolderDialog,
    openImageFileDialog,
    openDroppedPath,
    openExtractedFolder,
    closeViewer,
    removeImage,
  };
}
