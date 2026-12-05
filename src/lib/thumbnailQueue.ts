import { invoke } from "@tauri-apps/api/core";

/**
 * 썸네일 요청의 동시 실행 개수를 제한하는 모듈입니다.
 *
 * 빠르게 스크롤하면 한 번에 많은 이미지가 화면을 지나가는데,
 * 요청이 한꺼번에 몰리면 컴퓨터가 버벅입니다.
 * 그래서 실제로는 최대 4개까지만 Rust에 보내고 나머지는 줄을 서서 기다립니다.
 */

const MAX_CONCURRENT_THUMBNAIL_REQUESTS = 4;

interface ThumbnailRequestJob {
  path: string;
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
    invoke<string>("get_thumbnail", { path: job.path })
      .then(job.resolve, job.reject)
      .finally(() => {
        activeRequestCount -= 1;
        startNextJobs();
      });
  }
}

/** 썸네일을 만들어 달라고 요청합니다. 동시 실행 개수는 내부에서 제한합니다. */
export function requestThumbnail(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    waitingJobs.push({ path, resolve, reject });
    startNextJobs();
  });
}
