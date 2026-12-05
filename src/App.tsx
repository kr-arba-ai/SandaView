import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import ThumbnailGrid from "./components/ThumbnailGrid";
import Viewer from "./components/Viewer";
import CenterToast from "./components/CenterToast";
import ExtensionStatusButton from "./components/ExtensionStatusButton";
import { useImageFolder } from "./hooks/useImageFolder";
import { useDragAndDropPaths } from "./hooks/useDragAndDropPaths";
import { useExternalOpenEvents } from "./hooks/useExternalOpenEvents";
import {
  getExtensionStatusKind,
  getExtensionStatusLabel,
  useExtensionAssociation,
} from "./hooks/useExtensionAssociation";
import { exitApp } from "./lib/exitApp";
import appIconUrl from "./assets/app-icon.png";
import "./App.css";

/**
 * Sanda View의 메인 화면입니다.
 *
 * 폴더 탐색 상태는 useImageFolder 훅이, 드래그앤드롭 연결은
 * useDragAndDropPaths 훅이 담당하고, 이 컴포넌트는 화면 조립만 합니다.
 */
export default function App() {
  const {
    folderPath,
    images,
    selectedIndex,
    selectedImage,
    isLoading,
    errorMessage,
    setSelectedIndex,
    openFolderDialog,
    openImageFileDialog,
    openDroppedPath,
    closeViewer,
    removeImage,
  } = useImageFolder();

  // 창은 숨김 상태로 시작합니다. 복원이 끝난 뒤 표시되도록 마운트 때 한 번 더 표시합니다.
  useEffect(() => {
    try {
      void getCurrentWindow()
        .show()
        .catch(() => undefined);
    } catch {
      // Tauri 웹뷰 밖에서는 창 표시 API를 쓸 수 없습니다.
    }
  }, []);

  // 목록 화면에서는 "ESC 종료" 체크와 관계없이 Esc를 누르면 앱을 종료합니다.
  // 뷰어가 열려 있을 때는 뷰어 쪽 ESC 처리(종료 또는 목록 복귀)를 따릅니다.
  useEffect(() => {
    if (selectedImage) return undefined;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") exitApp();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedImage]);

  // 토스트는 App에서 관리합니다. 이미지를 넘길 때 뷰어가 새로 마운트돼도
  // "첫 번째/마지막 이미지 입니다" 같은 알림이 사라지지 않기 위함입니다.
  const [toast, setToast] = useState<{ text: string; nonce: number } | null>(null);

  const showToastMessage = useCallback((text: string) => {
    // 연달아 눌러도 토스트 타이머가 새로 시작되도록 nonce를 함께 저장합니다.
    setToast({ text, nonce: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 1600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 확장자 연결 상태: 완전히 연결돼 있으면 버튼을 숨깁니다.
  // 연결돼 있지 않으면 버튼을 표시하고, 클릭하면 Windows 기본 앱 설정 창을 엽니다.
  const extensionStatus = useExtensionAssociation();
  const extensionStatusKind = getExtensionStatusKind(extensionStatus);
  const extensionStatusLabel = getExtensionStatusLabel(extensionStatusKind, extensionStatus);
  const extensionStatusTitle =
    extensionStatusKind === "connected"
      ? "모든 이미지 확장자가 Sanda View에 연결되어 있습니다"
      : extensionStatusKind === "partial" && extensionStatus
        ? `연결됨: ${extensionStatus.associatedExtensions.join(", ")}\n클릭하면 Windows 기본 앱 설정을 엽니다`
        : "클릭하면 Windows 기본 앱 설정을 엽니다";

  const handleExtensionAssociationClick = useCallback(async () => {
    if (extensionStatusKind === "connected") {
      showToastMessage("이미지 확장자가 연결되어 있습니다");
      return;
    }
    try {
      await invoke("open_default_apps_settings");
    } catch {
      showToastMessage("Windows 기본 앱 설정에서 Sanda View를 선택해 주세요");
    }
  }, [extensionStatusKind, showToastMessage]);

  const [thumbnailCacheVersion, setThumbnailCacheVersion] = useState(0);
  const [isClearingThumbnailCache, setIsClearingThumbnailCache] = useState(false);

  const clearThumbnailCache = useCallback(async () => {
    if (isClearingThumbnailCache) return;
    setIsClearingThumbnailCache(true);
    try {
      const removedCount = await invoke<number>("clear_thumbnail_cache");
      setThumbnailCacheVersion((version) => version + 1);
      showToastMessage(
        removedCount > 0
          ? `썸네일 ${removedCount.toLocaleString()}개를 지웠습니다`
          : "지울 썸네일이 없습니다",
      );
    } catch {
      showToastMessage("썸네일 캐시를 지우지 못했습니다");
    } finally {
      setIsClearingThumbnailCache(false);
    }
  }, [isClearingThumbnailCache, showToastMessage]);

  // 목록에서 선택한 파일입니다. 뷰어에서 돌아오면 이 파일이 선택된 상태로 보입니다.
  const [selectedGridPath, setSelectedGridPath] = useState<string | null>(null);

  const handleCloseViewer = useCallback(() => {
    if (selectedImage) setSelectedGridPath(selectedImage.path);
    closeViewer();
  }, [closeViewer, selectedImage]);

  // 새 폴더를 열면 이전 폴더의 선택은 의미가 없습니다.
  useEffect(() => {
    setSelectedGridPath(null);
  }, [folderPath]);

  useDragAndDropPaths(openDroppedPath);
  useExternalOpenEvents(openDroppedPath);

  if (selectedImage && selectedIndex !== null) {
    return (
      <>
        <Viewer
          key={selectedImage.path}
          images={images}
          index={selectedIndex}
          onClose={handleCloseViewer}
          onNavigate={setSelectedIndex}
          onDeleted={removeImage}
          showToastMessage={showToastMessage}
          extensionStatusKind={extensionStatusKind}
          extensionStatusLabel={extensionStatusLabel}
          extensionStatusTitle={extensionStatusTitle}
          onExtensionAssociationClick={handleExtensionAssociationClick}
        />
        <CenterToast text={toast?.text ?? null} />
      </>
    );
  }

  const statusText = isLoading
    ? "폴더를 읽는 중…"
    : folderPath
      ? `${folderPath} · 이미지 ${images.length}개`
      : "파일/폴더를 열거나 이미지를 끌어다 놓으세요";

  return (
    <div className="app">
      <header className="toolbar">
        <div className="brand">
          <img className="brand-icon" src={appIconUrl} alt="" />
          <span className="brand-name">Sanda View</span>
        </div>
        <button type="button" onClick={openImageFileDialog}>
          파일 열기
        </button>
        <button type="button" className="primary" onClick={openFolderDialog}>
          폴더 열기
        </button>
        <span className="toolbar-status">{statusText}</span>
        <button
          type="button"
          onClick={clearThumbnailCache}
          disabled={isClearingThumbnailCache}
          title="썸네일 캐시 파일을 모두 지웁니다"
        >
          썸네일 지우기
        </button>
        <ExtensionStatusButton
          kind={extensionStatusKind}
          label={extensionStatusLabel}
          title={extensionStatusTitle}
          onClick={handleExtensionAssociationClick}
        />
      </header>

      {errorMessage && <div className="error">{errorMessage}</div>}

      <main className="content">
        {isLoading ? (
          <p className="empty">폴더를 읽는 중…</p>
        ) : images.length > 0 ? (
          <ThumbnailGrid
            images={images}
            thumbnailCacheVersion={thumbnailCacheVersion}
            selectedPath={selectedGridPath}
            onSelect={setSelectedGridPath}
            onOpen={setSelectedIndex}
          />
        ) : (
          <div className="empty">
            <div className="empty-title">
              <img className="empty-icon" src={appIconUrl} alt="" />
              <h1>Sanda View</h1>
            </div>
            <p>가볍고 빠른 이미지 뷰어</p>
            <p className="empty-hint">
              JPG · PNG · WebP · GIF · BMP · ICO · TIFF · AVIF · SVG
              <br />
              폴더를 열거나, 이미지/폴더를 창으로 끌어다 놓으세요.
            </p>
            <div className="empty-actions">
              <button type="button" className="large" onClick={openImageFileDialog}>
                파일 열기
              </button>
              <button type="button" className="primary large" onClick={openFolderDialog}>
                폴더 열기
              </button>
            </div>
          </div>
        )}
      </main>

      <CenterToast text={toast?.text ?? null} />
    </div>
  );
}
