/** 휴지통으로 보내기 전 확인을 받는 모달입니다. */
interface DeleteConfirmModalProps {
  isOpen: boolean;
  fileName: string;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export default function DeleteConfirmModal({
  isOpen,
  fileName,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        // 바깥 영역을 클릭하면 취소한 것으로 봅니다.
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label="삭제 확인">
        <h2>삭제 확인</h2>
        <p className="modal-name">{fileName}</p>
        <p>이 이미지를 휴지통으로 보내시겠습니까?</p>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            취소
          </button>
          <button type="button" className="danger" onClick={() => void onConfirm()}>
            확인
          </button>
        </div>
      </div>
    </div>
  );
}
