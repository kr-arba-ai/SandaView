import { useEffect } from "react";
import type { FitMode } from "../lib/viewerMath";

/**
 * 뷰어에서 키보드 단축키를 처리하는 훅입니다.
 *
 * 단축키 목록
 * - 삭제 확인 모달이 열려 있을 때: Esc 취소 / Enter 확인
 * - Ctrl+C (또는 Cmd+C): 현재 이미지 복사
 * - Delete: 삭제 확인 모달 열기
 * - ← / → : 이전/다음 이미지
 * - PageUp / PageDown: 이전/다음 이미지
 * - Home / End: 첫 번째/마지막 이미지
 * - + / - : 확대/축소
 * - 1 / 2 / 3 : 전체 맞춤 / 세로 맞춤 / 가로 맞춤
 * - R: 시계 방향으로 90도 회전
 * - B: 북마크 추가/해제
 * - Tab: 하단 정보바 켜기/끄기
 * - Esc: 목록으로 돌아가기 (또는 "ESC 종료" 설정이 켜져 있으면 앱 종료)
 */
interface UseViewerKeyboardOptions {
  isDeleteConfirmOpen: boolean;
  onEscape: () => void;
  onPreviousImage: () => void;
  onNextImage: () => void;
  onFirstImage: () => void;
  onLastImage: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onApplyFitMode: (fitMode: FitMode) => void;
  onRotateClockwise: () => void;
  onToggleBookmarkCurrentImage: () => void;
  onCopyCurrentImage: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onToggleInfoBar: () => void;
}

export function useViewerKeyboard({
  isDeleteConfirmOpen,
  onEscape,
  onPreviousImage,
  onNextImage,
  onFirstImage,
  onLastImage,
  onZoomIn,
  onZoomOut,
  onApplyFitMode,
  onRotateClockwise,
  onToggleBookmarkCurrentImage,
  onCopyCurrentImage,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
  onToggleInfoBar,
}: UseViewerKeyboardOptions): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      // 삭제 확인 모달이 열려 있으면 모달 전용 키만 처리합니다.
      if (isDeleteConfirmOpen) {
        if (event.key === "Escape") onCancelDelete();
        else if (event.key === "Enter") onConfirmDelete();
        return;
      }

      const isCopyShortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c";

      if (isCopyShortcut) {
        event.preventDefault();
        onCopyCurrentImage();
      } else if (event.key === "Delete") {
        event.preventDefault();
        onRequestDelete();
      } else if (event.key === "Tab" && !event.repeat) {
        // Tab을 길게 누르고 있어도 한 번만 토글되도록 repeat 이벤트는 무시합니다.
        event.preventDefault();
        onToggleInfoBar();
      } else if (event.key === "Escape") {
        onEscape();
      } else if (event.key === "Home") {
        event.preventDefault();
        onFirstImage();
      } else if (event.key === "End") {
        event.preventDefault();
        onLastImage();
      } else if (event.key === "PageUp") {
        event.preventDefault();
        onPreviousImage();
      } else if (event.key === "PageDown") {
        event.preventDefault();
        onNextImage();
      } else if (event.key === "ArrowLeft") {
        onPreviousImage();
      } else if (event.key === "ArrowRight") {
        onNextImage();
      } else if (event.key === "+" || event.key === "=") {
        onZoomIn();
      } else if (event.key === "-") {
        onZoomOut();
      } else if (event.key === "1" || event.key === "0") {
        onApplyFitMode("all");
      } else if (event.key === "2") {
        onApplyFitMode("height");
      } else if (event.key === "3") {
        onApplyFitMode("width");
      } else if (event.key === "r" || event.key === "R") {
        onRotateClockwise();
      } else if (
        (event.key === "b" || event.key === "B") &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        onToggleBookmarkCurrentImage();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isDeleteConfirmOpen,
    onEscape,
    onPreviousImage,
    onNextImage,
    onFirstImage,
    onLastImage,
    onZoomIn,
    onZoomOut,
    onApplyFitMode,
    onRotateClockwise,
    onToggleBookmarkCurrentImage,
    onCopyCurrentImage,
    onRequestDelete,
    onCancelDelete,
    onConfirmDelete,
    onToggleInfoBar,
  ]);
}
