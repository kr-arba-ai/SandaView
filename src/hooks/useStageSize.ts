import { useEffect, useState, type RefObject } from "react";
import type { Size } from "../lib/viewerMath";

/**
 * 요소의 현재 크기를 실시간으로 알려주는 훅입니다.
 *
 * 창 크기가 바뀌면 ResizeObserver가 새 크기를 알려주므로,
 * 뷰어의 맞춤 계산이 자동으로 갱신됩니다.
 */
export function useStageSize(stageRef: RefObject<HTMLDivElement | null>): Size | null {
  const [stageSize, setStageSize] = useState<Size | null>(null);

  useEffect(() => {
    const stageElement = stageRef.current;
    if (!stageElement) return undefined;

    const updateStageSize = () =>
      setStageSize({ width: stageElement.clientWidth, height: stageElement.clientHeight });

    updateStageSize();

    const resizeObserver = new ResizeObserver(updateStageSize);
    resizeObserver.observe(stageElement);
    return () => resizeObserver.disconnect();
  }, [stageRef]);

  return stageSize;
}
