import ThumbnailGrid from "./components/ThumbnailGrid";
import Viewer from "./components/Viewer";
import { useImageFolder } from "./hooks/useImageFolder";
import { useDragAndDropPaths } from "./hooks/useDragAndDropPaths";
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

  useDragAndDropPaths(openDroppedPath);

  if (selectedImage && selectedIndex !== null) {
    return (
      <Viewer
        key={selectedImage.path}
        images={images}
        index={selectedIndex}
        onClose={closeViewer}
        onNavigate={setSelectedIndex}
        onDeleted={removeImage}
      />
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
          <span className="brand-mark">S</span>
          <span className="brand-name">Sanda View</span>
        </div>
        <button type="button" onClick={openImageFileDialog}>
          파일 열기
        </button>
        <button type="button" className="primary" onClick={openFolderDialog}>
          폴더 열기
        </button>
        <span className="toolbar-status">{statusText}</span>
      </header>

      {errorMessage && <div className="error">{errorMessage}</div>}

      <main className="content">
        {isLoading ? (
          <p className="empty">폴더를 읽는 중…</p>
        ) : images.length > 0 ? (
          <ThumbnailGrid images={images} onOpen={setSelectedIndex} />
        ) : (
          <div className="empty">
            <h1>Sanda View</h1>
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
    </div>
  );
}
