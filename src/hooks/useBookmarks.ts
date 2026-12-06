import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { BookmarkFolder, BookmarkItem } from "../types";

/** 맨 위 "새 북마크" 영역의 식별자입니다. */
export const BOOKMARK_INBOX_ID = "inbox";

export type BookmarkWithMissing = BookmarkItem & { missing: boolean };

interface StoredBookmarkState {
  folders: BookmarkFolder[];
  bookmarks: BookmarkItem[];
  inboxCollapsed: boolean;
}

const STORAGE_KEY = "sanda-view:bookmarks";

function fileNameOfPath(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function createFolderId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 저장된 북마크 상태(폴더/항목/접기 상태)를 불러옵니다. */
function loadStoredBookmarks(): StoredBookmarkState {
  const fallback: StoredBookmarkState = { folders: [], bookmarks: [], inboxCollapsed: false };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredBookmarkState>;

    const folders: BookmarkFolder[] = Array.isArray(parsed.folders)
      ? parsed.folders
          .filter(
            (folder): folder is BookmarkFolder =>
              typeof folder?.id === "string" && typeof folder?.name === "string",
          )
          .map((folder) => ({ ...folder, collapsed: folder.collapsed === true }))
      : [];
    const folderIds = new Set(folders.map((folder) => folder.id));

    const bookmarks: BookmarkItem[] = Array.isArray(parsed.bookmarks)
      ? parsed.bookmarks
          .filter(
            (bookmark): bookmark is BookmarkItem =>
              typeof bookmark?.path === "string" && bookmark.path.length > 0,
          )
          .map((bookmark) => ({
            path: bookmark.path,
            name: typeof bookmark.name === "string" && bookmark.name ? bookmark.name : fileNameOfPath(bookmark.path),
            // 폴더가 사라진 항목은 새 북마크로 돌려보냅니다.
            folderId:
              bookmark.folderId === BOOKMARK_INBOX_ID || folderIds.has(bookmark.folderId)
                ? bookmark.folderId
                : BOOKMARK_INBOX_ID,
          }))
      : [];

    return { folders, bookmarks, inboxCollapsed: parsed.inboxCollapsed === true };
  } catch {
    return fallback;
  }
}

/**
 * 북마크 폴더/항목 상태와 존재 여부(파일 없음) 판정을 담당합니다.
 *
 * - 새 북마크는 맨 위 "새 북마크" 영역에 쌓입니다.
 * - 해제는 바로 하지 않고 확인 모달을 거치도록 pending 상태만 세웁니다.
 * - 파일이 없어진 북마크는 자동으로 지우지 않고 missing으로 표시합니다.
 */
export function useBookmarks() {
  const [stored] = useState<StoredBookmarkState>(loadStoredBookmarks);
  const [folders, setFolders] = useState<BookmarkFolder[]>(stored.folders);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(stored.bookmarks);
  const [inboxCollapsed, setInboxCollapsed] = useState<boolean>(stored.inboxCollapsed);
  const [missingPaths, setMissingPaths] = useState<ReadonlySet<string>>(new Set());
  const [pendingUnbookmarkPath, setPendingUnbookmarkPath] = useState<string | null>(null);

  // 상태가 바뀔 때마다 저장합니다.
  useEffect(() => {
    try {
      const toStore: StoredBookmarkState = { folders, bookmarks, inboxCollapsed };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
    } catch {
      // 저장 공간을 쓸 수 없어도 앱 동작에는 영향이 없습니다.
    }
  }, [folders, bookmarks, inboxCollapsed]);

  const isBookmarked = useCallback(
    (path: string) => bookmarks.some((bookmark) => bookmark.path === path),
    [bookmarks],
  );

  const bookmarksWithMissing: BookmarkWithMissing[] = bookmarks.map((bookmark) => ({
    ...bookmark,
    missing: missingPaths.has(bookmark.path),
  }));

  /** 북마크 파일 존재 여부를 다시 확인해 없는 파일을 missing으로 표시합니다. */
  const refreshMissing = useCallback(async () => {
    const paths = bookmarks.map((bookmark) => bookmark.path);
    if (paths.length === 0) {
      setMissingPaths(new Set());
      return;
    }
    try {
      const missing = await invoke<string[]>("get_missing_bookmark_paths", { paths });
      setMissingPaths(new Set(missing));
    } catch {
      // Tauri 웹뷰 밖에서는 존재 여부를 판정할 수 없습니다.
    }
  }, [bookmarks]);

  // 북마크 목록이 바뀔 때마다 존재 여부를 맞춥니다.
  useEffect(() => {
    void refreshMissing();
  }, [refreshMissing]);

  /** 북마크를 토글합니다. 이미 있으면 해제 확인을 먼저 거칩니다. */
  const toggleBookmark = useCallback(
    (path: string) => {
      if (bookmarks.some((bookmark) => bookmark.path === path)) {
        setPendingUnbookmarkPath(path);
        return;
      }
      const item: BookmarkItem = {
        path,
        name: fileNameOfPath(path),
        folderId: BOOKMARK_INBOX_ID,
      };
      setBookmarks((previous) =>
        previous.some((bookmark) => bookmark.path === path) ? previous : [item, ...previous],
      );
      setInboxCollapsed(false);
    },
    [bookmarks],
  );

  const confirmUnbookmark = useCallback(() => {
    if (!pendingUnbookmarkPath) return;
    const path = pendingUnbookmarkPath;
    setPendingUnbookmarkPath(null);
    setBookmarks((previous) => previous.filter((bookmark) => bookmark.path !== path));
  }, [pendingUnbookmarkPath]);

  const cancelUnbookmark = useCallback(() => {
    setPendingUnbookmarkPath(null);
  }, []);

  /** 확인을 이미 거친 항목(파일 없음 항목 정리 등)을 바로 제거합니다. */
  const removeBookmark = useCallback((path: string) => {
    setBookmarks((previous) => previous.filter((bookmark) => bookmark.path !== path));
  }, []);

  const createFolder = useCallback((): string => {
    const id = createFolderId();
    setFolders((previous) => [...previous, { id, name: "새 폴더", collapsed: true }]);
    return id;
  }, []);

  const renameFolder = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setFolders((previous) =>
      previous.map((folder) => (folder.id === id ? { ...folder, name: trimmed } : folder)),
    );
  }, []);

  const deleteFolder = useCallback((id: string) => {
    setFolders((previous) => previous.filter((folder) => folder.id !== id));
    setBookmarks((previous) => previous.filter((bookmark) => bookmark.folderId !== id));
  }, []);

  const toggleFolderCollapsed = useCallback((id: string) => {
    setFolders((previous) =>
      previous.map((folder) =>
        folder.id === id ? { ...folder, collapsed: !folder.collapsed } : folder,
      ),
    );
  }, []);

  const toggleInboxCollapsed = useCallback(() => {
    setInboxCollapsed((previous) => !previous);
  }, []);

  /** 북마크를 다른 폴더/위치로 옮깁니다. targetPath가 없으면 그 폴더 맨 아래에 넣습니다. */
  const moveBookmark = useCallback(
    (path: string, targetFolderId: string, targetPath: string | null, before: boolean) => {
      setBookmarks((previous) => {
        const fromIndex = previous.findIndex((bookmark) => bookmark.path === path);
        if (fromIndex < 0) return previous;
        const next = [...previous];
        const [moved] = next.splice(fromIndex, 1);
        const movedItem: BookmarkItem = { ...moved, folderId: targetFolderId };

        if (targetPath && targetPath !== path) {
          let targetIndex = next.findIndex((bookmark) => bookmark.path === targetPath);
          if (targetIndex < 0) targetIndex = next.length;
          else if (!before) targetIndex += 1;
          next.splice(targetIndex, 0, movedItem);
        } else {
          let insertAt = next.length;
          for (let i = next.length - 1; i >= 0; i--) {
            if (next[i].folderId === targetFolderId) {
              insertAt = i + 1;
              break;
            }
          }
          next.splice(insertAt, 0, movedItem);
        }
        return next;
      });

      if (targetFolderId === BOOKMARK_INBOX_ID) {
        setInboxCollapsed(false);
      } else {
        setFolders((previous) =>
          previous.map((folder) =>
            folder.id === targetFolderId ? { ...folder, collapsed: false } : folder,
          ),
        );
      }
    },
    [],
  );

  /** 북마크 폴더 자체의 순서를 바꿉니다. */
  const moveFolder = useCallback((fromId: string, toId: string, before: boolean) => {
    setFolders((previous) => {
      const fromIndex = previous.findIndex((folder) => folder.id === fromId);
      if (fromIndex < 0) return previous;
      const next = [...previous];
      const [moved] = next.splice(fromIndex, 1);
      let targetIndex = next.findIndex((folder) => folder.id === toId);
      if (targetIndex < 0) targetIndex = next.length;
      else if (!before) targetIndex += 1;
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }, []);

  return {
    folders,
    bookmarks: bookmarksWithMissing,
    inboxCollapsed,
    pendingUnbookmarkPath,
    isBookmarked,
    refreshMissing,
    toggleBookmark,
    confirmUnbookmark,
    cancelUnbookmark,
    removeBookmark,
    createFolder,
    renameFolder,
    deleteFolder,
    toggleFolderCollapsed,
    toggleInboxCollapsed,
    moveBookmark,
    moveFolder,
  };
}
