import type { ExtensionStatusKind } from "../hooks/useExtensionAssociation";

/**
 * 확장자 연결 상태 버튼입니다.
 *
 * 완전히 연결돼 있으면 아무것도 렌더링하지 않습니다(숨김).
 * 일부만 연결됐거나 전혀 연결 안 됐을 때만 표시하고,
 * 클릭하면 Windows 기본 앱 설정을 엽니다.
 */
interface ExtensionStatusButtonProps {
  kind: ExtensionStatusKind;
  label: string;
  title: string;
  onClick: () => void;
}

export default function ExtensionStatusButton({
  kind,
  label,
  title,
  onClick,
}: ExtensionStatusButtonProps) {
  if (kind === "connected") return null;

  return (
    <button type="button" className="extension-status" title={title} onClick={onClick}>
      <span className={`status-dot is-${kind}`} aria-hidden="true" />
      {label}
    </button>
  );
}
