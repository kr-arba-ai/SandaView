import { invoke } from "@tauri-apps/api/core";

/**
 * 썸네일 요청을 한꺼번에 몰아넣지 않는 큐입니다.
 *
 * - 동시 실행은 최대 2개로 제한해 CPU를 갑자기 많이 쓰지 않게 합니다.
 * - 화면에 실제로 보이는 요청(visible)을 여백 영역의 선행 요청(prefetch)보다
 *   먼저 처리합니다. 줄을 서 있는 것만 순서를 바꿉니다.
 * - 너무 오래 걸리는 요청은 버리고 다음 요청으로 넘어갑니다.
 */

export type ThumbnailPriority = "visible" | "prefetch";

const MAX_CONCURRENT_THUMBNAIL_REQUESTS = 2;
const THUMBNAIL_REQUEST_TIMEOUT_MS = 8000;

const PRIORITY_ORDER: Record<ThumbnailPriority, number> = {
  visible: 0,
  prefetch: 1,
};

interface ThumbnailRequestJob {
  path: string;
  priority: ThumbnailPriority;
  resolve: (thumbnailPath: string) => void;
  reject: (reason: unknown) => void;
}

let activeRequestCount = 0;
const waitingJobs: ThumbnailRequestJob[] = [];

function startNextJobs() {
  while (activeRequestCount < MAX_CONCURRENT_THUMBNAIL_REQUESTS && waitingJobs.length > 0) {
    const job = waitingJobs.shift();
    if (!job) break;

    activeRequestCount += 1;

    let timeoutTimer: number | null = null;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeoutTimer = window.setTimeout(
        () => reject(new Error("썸네일 요청 시간 초과")),
        THUMBNAIL_REQUEST_TIMEOUT_MS,
      );
    });

    Promise.race([
      invoke<string>("get_thumbnail", { path: job.path }),
      timeoutPromise,
    ])
      .then(job.resolve, job.reject)
      .finally(() => {
        if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
        activeRequestCount -= 1;
        startNextJobs();
      });
  }
}

/** 썸네일을 만들어 달라고 요청합니다. 동시 실행 개수와 우선순위는 내부에서 관리합니다. */
export function requestThumbnail(
  path: string,
  priority: ThumbnailPriority = "prefetch",
): Promise<string> {
  return new Promise((resolve, reject) => {
    const job: ThumbnailRequestJob = { path, priority, resolve, reject };

    // visible 요청은 기다리고 있는 prefetch 요청보다 앞에 넣습니다.
    const insertIndex = waitingJobs.findIndex(
      (waitingJob) => PRIORITY_ORDER[waitingJob.priority] > PRIORITY_ORDER[priority],
    );
    if (insertIndex >= 0) waitingJobs.splice(insertIndex, 0, job);
    else waitingJobs.push(job);

    startNextJobs();
  });
}
