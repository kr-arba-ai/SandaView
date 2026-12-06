import { useEffect } from "react";

/** 확인/취소 모달입니다. 바깥 클릭과 Esc는 취소, Enter는 확인합니다. */
interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  name?: string | null;
  message?: string | null;
  confirmLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export default function ConfirmModal({
  isOpen,
  title,
  name,
  message,
  confirmLabel = "확인",
  danger = false,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return undefined;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      } else if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        void onConfirm();
      }
    }

    // 다른 단축키(예: 목록으로 돌아가기/Esc 종료)보다 먼저 처리합니다.
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, onCancel, onConfirm]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {name ? <p className="modal-name">{name}</p> : null}
        {message ? <p>{message}</p> : null}
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            취소
          </button>
          <button
            type="button"
            className={danger ? "danger" : undefined}
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
