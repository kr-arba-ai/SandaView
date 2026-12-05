# Sanda View

가볍고 빠른 크로스 플랫폼(Windows / macOS / Linux) 이미지 뷰어.

## 기술 스택

| 영역 | 선택 | 비고 |
|---|---|---|
| 데스크톱 셸 | [Tauri 2](https://tauri.app) | Rust 셸 + OS WebView. Electron 대비 바이너리/메모리 부담이 작음 |
| 백엔드 코어 | Rust (`src-tauri`) | 폴더 스캔, 썸네일 생성/캐시, 이미지 디코딩 |
| 프론트엔드 | React 19 + TypeScript + Vite | 그리드/뷰어 UI. Tauri는 프레임워크 무관(Vue/Svelte 등 교체 가능) |
| 이미지 처리 | `image` 크레이트 | JPEG/PNG/WebP/GIF/BMP/ICO/TIFF 디코딩, 썸네일 JPEG 생성 |
| 병렬 처리 | `rayon` | 대량 폴더 스캔 시 헤더(크기) 읽기 병렬화 |
| 폴더 스캔 | `walkdir` | 재귀 스캔 |
| 폴더 선택 | `tauri-plugin-dialog` | 네이티브 폴더 열기 다이얼로그 |
| 클립보드 | `arboard` | Ctrl+C 이미지 복사 (비트맵) |
| 휴지통 | `trash` | Del 확인 후 OS 휴지통으로 이동 |
| 폴더 감시 | `notify` | 파일 생성/삭제 이벤트 감지 (폴링 스캔 아님) |

### 구조

```
sanda-view/
├── src/                          # React UI
│   ├── App.tsx                   # 화면 조립 (그리드/뷰어 전환)
│   ├── components/
│   │   ├── ThumbnailGrid.tsx     # 썸네일 그리드
│   │   ├── ThumbnailImage.tsx    # 캐시 썸네일 로딩/폴백
│   │   ├── ExtensionStatusButton.tsx # 확장자 연결 상태 (완전 연결 시 숨김)
│   │   ├── Viewer.tsx            # 뷰어 상태 관리 (줌/회전/팬/맞춤)
│   │   ├── ViewerToolbar.tsx     # 뷰어 상단 툴바
│   │   ├── ViewerInfo.tsx        # 뷰어 하단 파일 정보
│   │   ├── CenterToast.tsx       # 가운데 알림 토스트
│   │   └── DeleteConfirmModal.tsx# 삭제 확인 모달
│   ├── hooks/
│   │   ├── useImageFolder.ts     # 폴더 스캔/선택 상태
│   │   ├── useDragAndDropPaths.ts# 드래그앤드롭 경로 수신
│   │   ├── useExternalOpenEvents.ts# 파일 연결로 열린 파일 처리
│   │   └── useExtensionAssociation.ts# 확장자 연결 상태 감지
│   │   ├── useStageSize.ts       # 스테이지 크기 실시간 추적
│   │   ├── useViewerKeyboard.ts  # 키보드 단축키
│   │   └── useViewerWheel.ts     # 휠 팬/이미지 탐색
│   ├── lib/
│   │   ├── viewerMath.ts         # 맞춤/줌/팬 계산 (순수 함수)
│   │   ├── viewerSettings.ts     # 마지막 맞춤 모드 저장(localStorage)
│   │   ├── imageFiles.ts         # 확장자 판별/경로 유틸
│   │   └── format.ts             # 용량/날짜 포맷
│   └── types.ts                  # ImageInfo (Rust와 공유하는 형태)
└── src-tauri/                    # Rust 코어
    └── src/
        ├── lib.rs                # Tauri 앱 진입점, 플러그인/커맨드 등록
        ├── commands.rs           # scan_images, get_thumbnail 커맨드
        ├── scanner.rs            # 재귀 스캔 + 헤더에서 크기 읽기
        ├── thumbnail.rs          # 320px JPEG 썸네일 생성/디스크 캐시
        ├── clipboard.rs          # Ctrl+C 이미지 복사
        ├── open_file.rs          # 파일 연결로 열린 파일 (실행 인자/대기열)
        ├── file_association.rs   # 확장자 연결 상태 감지 (레지스트리 읽기)
        ├── trash.rs              # 휴지통으로 이동
        └── watcher.rs            # 폴더 변경 감시 (notify 이벤트)
```

Rust 커맨드 ↔ 프론트 통신은 Tauri IPC(`invoke`)로 이뤄지며, 이미지는
Tauri Asset Protocol(`convertFileSrc`)로 표시합니다.

썸네일 캐시는 앱 캐시 폴더(`thumbnails/`)에
`{이름}_{크기}_{수정시각}.jpg` 형태로 저장됩니다. 원본이 바뀌면
캐시 파일명이 달라져 자동으로 새 썸네일이 생성됩니다.

## 실행

사전 준비: Node.js 20+, Rust (stable)

```powershell
npm install
npm run tauri dev      # 개발 실행
npm run tauri build    # 릴리스 빌드 (.exe/.msi, .dmg, .AppImage 등)
```

## 작업 기록

작업 내역은 [WORKLOG.md](./WORKLOG.md)에 날짜별로 남기고, 변경 사항은
이 폴더의 git 저장소에 커밋으로 이력을 관리합니다. 코드 수정 시에는
WORKLOG에 한 항목을 추가하고 관련 커밋을 함께 남기는 것을 원칙으로 합니다.

## 현재 상태 (MVP 1단계)

- [x] 파일/폴더 열기 (다이얼로그 + 드래그앤드롭)
- [x] Windows 파일 연결 (설치본에서 이미지 파일을 Sanda View로 열기, 단일 실행)
- [x] 확장자 연결 감지: 완전히 연결되면 버튼 숨김, 아니면 표시하고 클릭 시 Windows 기본 앱 설정 창 열기
- [x] 재귀 스캔, 이미지 크기(해상도)/용량/수정일 수집
- [x] 썸네일 그리드 (Rust 디코딩 + 디스크 캐시, 실패 시 원본 폴백)
- [x] 폴더 감시: 파일 생성/삭제 시 자동 재스캔 (이벤트 기반, 계속 스캔하는 폴링 아님)
- [x] 뷰어: 전체/가로/세로 맞춤(마지막 선택 모드 기억, 창 크기·회전 시 자동 재맞춤), 이전/다음·Home/End·PgUp/PgDn(경계에서 순환, 첫/마지막 토스트), 줌(+/−, 드래그 팬), 회전(R), 더블클릭 맞춤↔100%, 휠 탐색(스크롤 여유 있을 때만 상하 끝에서 멈춘 뒤 다음 장, 좌우 휠은 탐색 전용, Ctrl+휠 커서 줌, 휠버튼 클릭 이동 모드·이미지 경계까지만 이동), Ctrl+C 복사(가운데 토스트), Del 삭제 확인 후 휴지통 이동, 우측 상단바 숨김 설정, 하단 정보바 숨김(Tab 토글), Esc 목록 복귀
- [ ] EXIF 패널 (카메라/날짜/GPS, 방향 자동 회전 포함)
- [ ] 대량 폴더용 가상화 그리드 (TanStack Virtual)
- [ ] AVIF/HEIF/RAW 프리뷰 (Rust 변환)
- [ ] 정렬/검색/필터, 즐겨찾기·태그 (SQLite)
- [ ] Asset Protocol 스코프를 사용자 폴더+캐시로 제한하는 보안 강화

## 로드맵

1. **MVP** — 스캔/그리드/뷰어/캐시 (현재)
2. **포맷·정보 확장** — EXIF+자동 회전, AVIF/HEIF/RAW 프리뷰
3. **정리 기능** — 즐겨찾기, 태그, 휴지통 이동, 최근 폴더, SQLite 메타데이터
