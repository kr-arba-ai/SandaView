import { formatBytes } from "../lib/format";

/** Rust `archive-extract-progress` 이벤트 페이로드와 같은 모양입니다. */
export interface ExtractProgress {
  archiveName: string;
  current: string;
  done: number;
  total: number;
  doneBytes: number;
  totalBytes: number;
  percent: number | null;
}

interface ArchiveExtractModalProps {
  progress: ExtractProgress | null;
  onCancel: () => void;
}

/** 압축 해제 진행 상황을 보여주는 모달입니다. (취소 가능) */
export default function ArchiveExtractModal({
  progress,
  onCancel,
}: ArchiveExtractModalProps) {
  if (!progress) return null;

  const percent =
    progress.percent ??
    (progress.totalBytes > 0
      ? Math.min(100, (progress.doneBytes / progress.totalBytes) * 100)
      : progress.total > 0
        ? (progress.done / progress.total) * 100
        : null);

  return (
    <div className="modal-backdrop">
      <div className="modal extract-modal" role="dialog" aria-modal="true" aria-label="압축 해제 중">
        <h2>압축 해제 중…</h2>
        <p className="modal-name">{progress.archiveName}</p>
        <div
          className={
            percent === null
              ? "extract-bar indeterminate"
              : "extract-bar"
          }
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent === null ? undefined : Math.round(percent)}
        >
          <div
            className="extract-fill"
            style={percent === null ? undefined : { width: `${percent}%` }}
          />
        </div>
        <div className="extract-meta">
          <span>
            {progress.total > 0
              ? `${progress.done} / ${progress.total} 파일`
              : `${progress.done} 파일`}
          </span>
          {progress.totalBytes > 0 ? (
            <span>
              {formatBytes(progress.doneBytes)} / {formatBytes(progress.totalBytes)}
            </span>
          ) : null}
          {percent !== null ? <span>{Math.round(percent)}%</span> : null}
        </div>
        <p className="extract-current">{progress.current || "준비 중…"}</p>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            취소
          </button>
        </div>
      </div>
    </div>
  );
}
