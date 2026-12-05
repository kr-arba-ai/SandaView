/** 화면 가운데에 잠깐 떴다 사라지는 알림 토스트입니다. */
export default function CenterToast({ text }: { text: string | null }) {
  if (!text) return null;

  return (
    <div className="toast" role="status">
      {text}
    </div>
  );
}
