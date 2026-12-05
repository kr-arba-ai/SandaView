import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ExtensionAssociationStatus } from "../types";

/**
 * Windows 파일 확장자 연결 상태를 확인하는 훅입니다.
 *
 * 시작 시 한 번 확인하고, Windows 설정에서 기본 앱을 바꾼 뒤
 * 창으로 돌아오면 포커스 이벤트로 다시 확인합니다.
 */
export type ExtensionStatusKind = "connected" | "partial" | "disconnected" | "unknown";

export function getExtensionStatusKind(
  status: ExtensionAssociationStatus | null,
): ExtensionStatusKind {
  if (!status) return "unknown";
  if (status.associatedExtensions.length === 0) return "disconnected";
  if (status.associatedExtensions.length >= status.totalExtensions) return "connected";
  return "partial";
}

export function getExtensionStatusLabel(
  kind: ExtensionStatusKind,
  status: ExtensionAssociationStatus | null,
): string {
  switch (kind) {
    case "connected":
      return "연결됨";
    case "partial":
      return `일부 연결 ${status?.associatedExtensions.length ?? 0}/${status?.totalExtensions ?? 0}`;
    case "disconnected":
      return "연결 안 됨";
    case "unknown":
      return "확인 불가";
  }
}

export function useExtensionAssociation(): ExtensionAssociationStatus | null {
  const [status, setStatus] = useState<ExtensionAssociationStatus | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const latestStatus = await invoke<ExtensionAssociationStatus>(
        "get_extension_association_status",
      );
      setStatus(latestStatus);
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    let isDisposed = false;
    let removeListener: (() => void) | undefined;

    void getCurrentWindow()
      .onFocusChanged(({ payload: isFocused }) => {
        if (isFocused) void refreshStatus();
      })
      .then((unlisten) => {
        if (isDisposed) unlisten();
        else removeListener = unlisten;
      })
      .catch(() => {
        // Tauri 웹뷰 밖에서는 포커스 이벤트를 받을 수 없습니다.
      });

    return () => {
      isDisposed = true;
      removeListener?.();
    };
  }, [refreshStatus]);

  return status;
}
