import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { BookmarkFolder, ImageInfo } from "../types";
import { BOOKMARK_INBOX_ID, type BookmarkWithMissing } from "../hooks/useBookmarks";
import { getFileExtension, parentDirOfFile } from "../lib/imageFiles";
import { formatBytes } from "../lib/format";
import ThumbnailImage from "./ThumbnailImage";
import ConfirmModal from "./ConfirmModal";

/** 드래그 중 놓을 위치 표시 상태입니다. */
type DropTarget =
  | { kind: "item"; path: string; folderId: string; before: boolean }
  | { kind: "folder-into"; id: string }
  | { kind: "folder-reorder"; id: string; before: boolean }
  | null;

/** 끌고 있는 대상입니다. */
type DragSource = { kind: "bookmark"; path: string } | { kind: "folder"; id: string };

interface BookmarkPanelSection {
  id: string;
  name: string;
  collapsed: boolean;
  isInbox: boolean;
}

interface BookmarkPanelProps {
  folders: BookmarkFolder[];
  bookmarks: BookmarkWithMissing[];
  inboxCollapsed: boolean;
  /** 방금 추가되어 잠깐 강조할 파일 경로입니다. */
  highlightPath: string | null;
  thumbnailCacheVersion: number;
  imagesByPath: Map<string, ImageInfo>;
  onClose: () => void;
  onToggleInboxCollapsed: () => void;
  onToggleFolderCollapsed: (id: string) => void;
  onCreateFolder: () => string;
  onRenameFolder: (id: string, name: string) => void;
  onDeleteFolder: (id: string) => void;
  onToggleBookmark: (path: string) => void;
  onRemoveBookmark: (path: string) => void;
  onOpenBookmark: (bookmark: BookmarkWithMissing) => void;
  onMoveBookmark: (
    path: string,
    targetFolderId: string,
    targetPath: string | null,
    before: boolean,
  ) => void;
  onMoveFolder: (fromId: string, toId: string, before: boolean) => void;
}

/**
 * 북마크 패널입니다.
 *
 * 맨 위 "새 북마크"에 새로 추가한 항목이 쌓이고, 그 아래에 사용자가 만든
 * 북마크 폴더가 접힌 채로 놓입니다. 항목을 끌어 폴더 줄에 놓으면 그 폴더로
 * 들어가고, 항목 사이에 놓으면 순서가 바뀌며, 폴더 줄을 끌면 폴더 순서가 바뀝니다.
 */
export default function BookmarkPanel({
  folders,
  bookmarks,
  inboxCollapsed,
  highlightPath,
  thumbnailCacheVersion,
  imagesByPath,
  onClose,
  onToggleInboxCollapsed,
  onToggleFolderCollapsed,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onToggleBookmark,
  onRemoveBookmark,
  onOpenBookmark,
  onMoveBookmark,
  onMoveFolder,
}: BookmarkPanelProps) {
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [dragInfo, setDragInfo] = useState<DragSource | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>(null);
  const suppressClickRef = useRef(false);
  const [missingTargetPath, setMissingTargetPath] = useState<string | null>(null);
  const [pendingDeleteFolderId, setPendingDeleteFolderId] = useState<string | null>(null);
  // 패널 안에서의 선택입니다. 그리드 파일 선택과는 별개로 움직입니다.
  const [selectedBookmarkPath, setSelectedBookmarkPath] = useState<string | null>(null);

  const missingCount = bookmarks.filter((bookmark) => bookmark.missing).length;
  const sections: BookmarkPanelSection[] = [
    { id: BOOKMARK_INBOX_ID, name: "새 북마크", collapsed: inboxCollapsed, isInbox: true },
    ...folders.map((folder) => ({ ...folder, isInbox: false })),
  ];

  const missingBookmark = missingTargetPath
    ? bookmarks.find((bookmark) => bookmark.path === missingTargetPath)
    : undefined;

  // 북마크가 사라지면 파일 없음 확인 상자도 닫습니다.
  useEffect(() => {
    if (missingTargetPath && !bookmarks.some((bookmark) => bookmark.path === missingTargetPath)) {
      setMissingTargetPath(null);
    }
  }, [bookmarks, missingTargetPath]);

  /**
   * 포인터 기반 드래그를 시작합니다.
   *
   * HTML5 드래그 이벤트는 웹뷰 환경에서 드롭 위치 표시가 잡히지 않는 경우가 있어,
   * pointermove/pointerup을 직접 추적합니다. 일정 거리 이상 이동하면 끌기로 보고,
   * 커서 아래 요소로 폴더/항목 위치를 판정합니다.
   */
  function startPointerDrag(
    event: ReactPointerEvent<HTMLDivElement>,
    source: DragSource,
    label: string,
  ) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, input, .bm-remove, .folder-tools")) return;

    const startX = event.clientX;
    const startY = event.clientY;
    let isActive = false;
    let ghost: HTMLDivElement | null = null;
    let currentDrop: DropTarget = null;

    function applyDropTarget(next: DropTarget) {
      currentDrop = next;
      setDropTarget((previous) =>
        JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
      );
    }

    function cleanup() {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleCancel);
      ghost?.remove();
      ghost = null;
    }

    function handleMove(moveEvent: PointerEvent) {
      if (!isActive) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) return;
        isActive = true;
        setDragInfo(source);
        ghost = document.createElement("div");
        ghost.className = "bm-drag-ghost";
        ghost.textContent = label;
        document.body.appendChild(ghost);
      }
      moveEvent.preventDefault();
      if (ghost) {
        ghost.style.transform = `translate(${moveEvent.clientX + 14}px, ${moveEvent.clientY + 14}px)`;
      }

      const elementBelow = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const itemElement = elementBelow?.closest<HTMLElement>("[data-bm-path]");
      const folderElement = elementBelow?.closest<HTMLElement>("[data-folder-head]");
      let next: DropTarget = null;

      if (source.kind === "bookmark") {
        if (itemElement && itemElement.dataset.bmPath !== source.path) {
          const rect = itemElement.getBoundingClientRect();
          next = {
            kind: "item",
            path: itemElement.dataset.bmPath ?? "",
            folderId: itemElement.dataset.bmFolderId ?? "",
            before: moveEvent.clientY - rect.top < rect.height / 2,
          };
        } else if (folderElement) {
          next = { kind: "folder-into", id: folderElement.dataset.folderHead ?? "" };
        }
      } else if (
        folderElement &&
        folderElement.dataset.folderHead !== source.id &&
        folderElement.dataset.isInbox !== "true"
      ) {
        const rect = folderElement.getBoundingClientRect();
        next = {
          kind: "folder-reorder",
          id: folderElement.dataset.folderHead ?? "",
          before: moveEvent.clientY - rect.top < rect.height / 2,
        };
      }
      applyDropTarget(next);
    }

    function handleUp() {
      cleanup();
      if (!isActive) return;
      suppressClickRef.current = true;
      if (currentDrop) {
        if (source.kind === "bookmark") {
          if (currentDrop.kind === "item") {
            onMoveBookmark(source.path, currentDrop.folderId, currentDrop.path, currentDrop.before);
          } else if (currentDrop.kind === "folder-into") {
            onMoveBookmark(source.path, currentDrop.id, null, true);
          }
        } else if (currentDrop.kind === "folder-reorder") {
          onMoveFolder(source.id, currentDrop.id, currentDrop.before);
        }
      }
      setDragInfo(null);
      setDropTarget(null);
    }

    function handleCancel() {
      cleanup();
      if (!isActive) return;
      suppressClickRef.current = true;
      setDragInfo(null);
      setDropTarget(null);
    }

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleCancel);
  }

  function startRenameFolder(folder: BookmarkFolder) {
    setEditingFolderId(folder.id);
    setEditingName(folder.name);
  }

  function commitRenameFolder(id: string) {
    if (editingFolderId !== id) return;
    onRenameFolder(id, editingName);
    setEditingFolderId(null);
  }

  function handleCreateFolder() {
    const id = onCreateFolder();
    setEditingFolderId(id);
    setEditingName("새 폴더");
  }

  const pendingDeleteFolder = pendingDeleteFolderId
    ? folders.find((folder) => folder.id === pendingDeleteFolderId)
    : undefined;

  return (
    <>
      <aside className="bookmark-panel">
        <div className="bookmark-panel-head">
          <span className="star-ico">★</span>
          <h2>북마크</h2>
          <span className="count">
            {bookmarks.length}개 파일 · 폴더 {folders.length}개
            {missingCount > 0 ? ` (없음 ${missingCount})` : ""}
          </span>
          <button type="button" className="close" onClick={onClose} title="패널 닫기">
            ✕
          </button>
        </div>

        <div className="bookmark-panel-tools">
          <button type="button" className="new-folder-btn" onClick={handleCreateFolder}>
            + 새 북마크 폴더
          </button>
        </div>

        <div className="bookmark-panel-list">
          {bookmarks.length === 0 && folders.length === 0 ? (
            <div className="panel-empty">
              북마크가 없습니다.
              <br />
              카드나 뷰어의 별(☆)을 눌러 추가해 보세요.
            </div>
          ) : null}

          {sections.map((section) => {
            const items = bookmarks.filter((bookmark) => bookmark.folderId === section.id);
            const folderMissingCount = items.filter((bookmark) => bookmark.missing).length;
            const isDropIntoFolder =
              dropTarget?.kind === "folder-into" && dropTarget.id === section.id;
            const folderDropBefore =
              dropTarget?.kind === "folder-reorder" &&
              dropTarget.id === section.id &&
              dropTarget.before;
            const folderDropAfter =
              dropTarget?.kind === "folder-reorder" &&
              dropTarget.id === section.id &&
              !dropTarget.before;

            return (
              <div key={section.id} style={{ display: "contents" }}>
                <div
                  className={`folder-head${section.collapsed ? " collapsed" : ""}${
                    isDropIntoFolder ? " drop-into-folder" : ""
                  }${folderDropBefore ? " drop-before" : ""}${
                    folderDropAfter ? " drop-after" : ""
                  }${dragInfo?.kind === "folder" && dragInfo.id === section.id ? " dragging" : ""}`}
                  data-folder-head={section.id}
                  data-is-inbox={section.isInbox ? "true" : "false"}
                  title={
                    section.isInbox
                      ? "북마크를 여기에 놓으면 새 북마크로 이동합니다"
                      : "끌어서 폴더 순서 변경"
                  }
                  onClick={(event) => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      return;
                    }
                    if ((event.target as HTMLElement).closest(".folder-tools, .folder-rename")) {
                      return;
                    }
                    if (section.isInbox) onToggleInboxCollapsed();
                    else onToggleFolderCollapsed(section.id);
                  }}
                  onPointerDown={(event) => {
                    if (section.isInbox || editingFolderId === section.id) return;
                    startPointerDrag(event, { kind: "folder", id: section.id }, section.name);
                  }}
                >
                  <span className="chev">▾</span>
                  {editingFolderId === section.id ? (
                    <input
                      className="folder-rename"
                      value={editingName}
                      autoFocus
                      onFocus={(event) => event.currentTarget.select()}
                      onChange={(event) => setEditingName(event.currentTarget.value)}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Enter") commitRenameFolder(section.id);
                        else if (event.key === "Escape") setEditingFolderId(null);
                      }}
                      onBlur={() => commitRenameFolder(section.id)}
                    />
                  ) : (
                    <span>
                      <span className={section.isInbox ? "folder-ico inbox-star-ico" : "folder-ico"}>{section.isInbox ? "★" : isDropIntoFolder ? "📂" : "📁"}</span>{" "}
                      {section.name}
                    </span>
                  )}
                  <span className="fcount">{items.length}개</span>
                  {folderMissingCount > 0 ? (
                    <span className="missing-tag">없음 {folderMissingCount}</span>
                  ) : null}
                  {!section.isInbox ? (
                    <span className="folder-tools">
                      <button
                        type="button"
                        className="icon-btn"
                        title="폴더 이름 수정"
                        onClick={(event) => {
                          event.stopPropagation();
                          const folder = folders.find((candidate) => candidate.id === section.id);
                          if (folder) startRenameFolder(folder);
                        }}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title="폴더 삭제"
                        onClick={(event) => {
                          event.stopPropagation();
                          setPendingDeleteFolderId(section.id);
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  ) : null}
                </div>

                {section.collapsed ? null : items.length === 0 ? (
                  <div className="folder-empty">
                    {section.isInbox
                      ? "새 북마크가 없습니다. 카드의 별을 누르면 여기에 맨 위에 생깁니다."
                      : "비어 있습니다. 북마크를 이 폴더 줄로 끌어다 놓아보세요."}
                  </div>
                ) : (
                  items.map((bookmark) => {
                    const knownImage = imagesByPath.get(bookmark.path);
                    const imageInfo: ImageInfo = knownImage ?? {
                      path: bookmark.path,
                      name: bookmark.name,
                      extension: getFileExtension(bookmark.path),
                      sizeBytes: 0,
                      modifiedUnix: null,
                      width: null,
                      height: null,
                    };
                    const isDragging =
                      dragInfo?.kind === "bookmark" && dragInfo.path === bookmark.path;
                    const isPanelSelected = selectedBookmarkPath === bookmark.path;
                    const itemDropBefore =
                      dropTarget?.kind === "item" &&
                      dropTarget.path === bookmark.path &&
                      dropTarget.before;
                    const itemDropAfter =
                      dropTarget?.kind === "item" &&
                      dropTarget.path === bookmark.path &&
                      !dropTarget.before;

                    return (
                      <div
                        key={bookmark.path}
                        className={`bm-item${isPanelSelected && !bookmark.missing ? " active" : ""}${
                          bookmark.missing ? " missing" : ""
                        }${bookmark.path === highlightPath ? " just-added" : ""}${
                          isDragging ? " dragging" : ""
                        }${itemDropBefore ? " drop-before" : ""}${
                          itemDropAfter ? " drop-after" : ""
                        }`}
                        data-bm-path={bookmark.path}
                        data-bm-folder-id={section.id}
                        title="클릭하면 선택만 되고, 더블클릭하면 열립니다"
                        onClick={() => {
                          if (suppressClickRef.current) {
                            suppressClickRef.current = false;
                            return;
                          }
                          setSelectedBookmarkPath(bookmark.path);
                          if (bookmark.missing) setMissingTargetPath(bookmark.path);
                        }}
                        onDoubleClick={() => {
                          if (bookmark.missing) {
                            setMissingTargetPath(bookmark.path);
                            return;
                          }
                          onOpenBookmark?.(bookmark);
                        }}
                        onPointerDown={(event) =>
                          startPointerDrag(
                            event,
                            { kind: "bookmark", path: bookmark.path },
                            bookmark.name,
                          )
                        }
                      >
                        {bookmark.missing ? (
                          <span className="bm-thumb-placeholder">이미지 없음</span>
                        ) : (
                          <span className="bm-thumb">
                            <ThumbnailImage
                              key={`${bookmark.path}:${thumbnailCacheVersion}`}
                              image={imageInfo}
                            />
                          </span>
                        )}
                        <span className="bm-text">
                          <span className="bm-name">
                            {bookmark.name}
                            {bookmark.missing ? (
                              <span className="missing-badge">파일 없음</span>
                            ) : null}
                          </span>
                          <span className="bm-meta">
                            {bookmark.missing
                              ? "삭제됐거나 이동했을 수 있습니다"
                              : knownImage && knownImage.sizeBytes > 0
                                ? `${formatBytes(knownImage.sizeBytes)}${
                                    knownImage.width !== null && knownImage.height !== null
                                      ? ` · ${knownImage.width}×${knownImage.height}`
                                      : ""
                                  }`
                                : parentDirOfFile(bookmark.path)}
                          </span>
                        </span>
                        <span
                          className={bookmark.missing ? "bm-remove" : "bm-remove bookmarked"}
                          role="button"
                          title="북마크 해제"
                          onClick={(event) => {
                            event.stopPropagation();
                            onToggleBookmark(bookmark.path);
                          }}
                        >
                          {bookmark.missing ? "☆" : "★"}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>

        {missingBookmark ? (
          <div className="missing-confirm">
            <div>파일을 찾을 수 없습니다.</div>
            <div className="mc-name">
              {missingBookmark.name}
              {` (북마크 폴더: ${
                missingBookmark.folderId === BOOKMARK_INBOX_ID
                  ? "새 북마크"
                  : folders.find((folder) => folder.id === missingBookmark.folderId)?.name ?? ""
              })`}
            </div>
            <div>이동했거나 삭제됐을 수 있습니다. 북마크에서 제거할까요?</div>
            <div className="mc-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onRemoveBookmark(missingBookmark.path);
                  setMissingTargetPath(null);
                }}
              >
                북마크에서 제거
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setMissingTargetPath(null)}
              >
                유지하기
              </button>
            </div>
          </div>
        ) : null}

        <div className="bookmark-panel-foot">더블클릭하면 해당 이미지를 엽니다.</div>
      </aside>

      <ConfirmModal
        isOpen={pendingDeleteFolder !== undefined}
        title="북마크 폴더를 삭제하겠습니까?"
        name={pendingDeleteFolder?.name}
        message="이 폴더에 있던 북마크는 함께 제거됩니다. 실제 파일은 삭제되지 않습니다."
        confirmLabel="폴더 삭제"
        danger
        onCancel={() => setPendingDeleteFolderId(null)}
        onConfirm={() => {
          if (pendingDeleteFolderId) onDeleteFolder(pendingDeleteFolderId);
          setPendingDeleteFolderId(null);
        }}
      />
    </>
  );
}
