# Sanda View

**경량 이미지 뷰어** · **Windows 10/11 지원 (64-bit)**

Tauri 2 + Rust로 만든 가볍고 빠른 이미지 뷰어입니다. 폴더를 열면 재귀 스캔과 썸네일 캐시로 빠르게 탐색할 수 있고, 파일 생성/삭제가 있으면 자동으로 목록이 갱신됩니다.

## 스크린샷

**썸네일 그리드**

<img src="docs/screenshots/grid.png" alt="Sanda View 썸네일 그리드" width="900">

**뷰어**

<img src="docs/screenshots/viewer.png" alt="Sanda View 뷰어 화면" width="900">

**초기 화면**

<img src="docs/screenshots/home.png" alt="Sanda View 초기 화면" width="900">

## 지원 환경

- Windows 10 / Windows 11 (64-bit)
- Microsoft Edge WebView2 Runtime이 필요합니다. (Windows 11은 기본 포함)

## 지원 확장자

`.jpg` `.jpeg` `.png` `.webp` `.gif` `.bmp` `.ico` `.tif` `.tiff` `.avif` `.svg` `.heic` `.heif` `.cr2` `.cr3` `.nef` `.arw` `.raf` `.dng` `.rw2` `.orf` `.pef` `.srw` `.mrw` `.x3f` `.iiq` `.raw`

- JPG, PNG, WebP, GIF, BMP, ICO, TIFF는 Rust(`image` 크레이트)로 썸네일을 생성합니다.
- RAW(CR2/CR3/NEF/ARW/RAF/DNG 등)는 카메라에 내장된 미리보기를 꺼내 썸네일/뷰어에 표시합니다.
- HEIC/HEIF는 Windows 내장 디코더(WIC)로 변환합니다.
- AVIF, SVG 등은 웹뷰 원본 표시로 폴백합니다.

## 주요 기능

- 파일/폴더 열기 (다이얼로그 + 드래그앤드롭), 폴더 재귀 스캔
- 디스크 캐시 썸네일 그리드 (해상도/용량/수정일 표시)
- 그리드 가상화: 보이는 행만 렌더링해 수천 장 폴더에서도 빠르게 열리고 부드럽게 스크롤됨
- 썸네일은 보이는 부분부터 동시 2개까지만 생성하고, 상단바의 "썸네일 지우기"로 캐시를 정리할 수 있음
- 폴더 감시: 파일 생성/삭제 시 자동 재스캔 (이벤트 기반, 폴링 아님)
- 뷰어: 전체/세로/가로 맞춤(마지막 선택 모드 기억, 창 크기에 정확히 맞춤), 확대/축소, 팬, 회전
- EXIF 패널: 정보바(`Tab`)에 카메라/촬영 날짜/GPS 표시, 방향 자동 회전 적용
- 확대 시 미니맵: 전체 이미지에서 지금 보이는 영역 표시, 클릭/드래그로 위치 이동 (체크박스로 켜고 끄기, 설정 저장)
- Windows 파일 연결: 설치 후 이미지 파일을 더블클릭해 열기 (단일 실행)
- 확장자 연결 감지: 완전히 연결되면 버튼 숨김, 아니면 표시하고 클릭 시 Windows 기본 앱 설정 창 열기
- `Ctrl+C` 이미지 복사(가운데 토스트), `Delete` 휴지통 이동 확인
- 상단바 숨김 설정(숨기면 상단에 포인터를 가져갈 때 표시), 하단 정보바 `Tab` 토글

## 조작법

| 동작 | 방법 |
|---|---|
| 이전/다음 이미지 | `←`/`→`, `PageUp`/`PageDown`, 마우스 앞/뒤 버튼, 가로 휠 (경계에서 순환, 첫/마지막 토스트) |
| 첫/마지막 이미지 | `Home` / `End` |
| 세로 스크롤 | 휠 (스크롤 여유가 있을 때만 끝에서 멈춘 뒤 다음 장, 없으면 바로 이동) |
| 확대/축소 | `+`/`-`, `Ctrl`+휠 (커서 기준, 맞춤 해제, 다 들어가면 자동 가운데 정렬) |
| 맞춤 | `1` 전체 · `2` 세로 · `3` 가로 (숫자 키 입력 시 토스트 표시), 더블클릭으로 맞춤↔100% 전환 |
| 이미지 이동 | 왼쪽 버튼 드래그 (가로/세로, 이미지 경계까지만 이동), 휠 버튼으로는 이동하지 않음 |
| 회전 | `R` |
| 정보바 | `Tab` |
| 복사 | `Ctrl+C` |
| 삭제 | `Delete` (확인 후 휴지통으로 이동) |
| 목록으로 | `Esc` |

### 마우스 조작

| 동작 | 방법 |
|---|---|
| 이미지 열기 | 그리드에서 클릭 |
| 이미지 이동 | 왼쪽 버튼 드래그 (가로/세로, 이미지 경계까지만 이동) |
| 위/아래 스크롤 | 세로 휠 (스크롤 여유가 있을 때만 끝에서 멈춘 뒤 다음/이전 장, 없으면 바로 이동) |
| 이전/다음 장 이동 | 가로 휠 (팬하지 않고 바로 이동) |
| 확대/축소 | `Ctrl` + 휠 (커서 기준, 맞춤 해제, 다 들어가면 자동 가운데 정렬) |
| 이전/다음 장 이동 | 마우스 뒤로/앞으로 버튼 |
| 맞춤 ↔ 100% 전환 | 더블클릭 |
| 위치 이동 | 미니맵 클릭/드래그 (클릭한 위치를 화면 중앙으로 이동) |
| 휠 버튼(가운데) | 이동 기능 없음 |

## 설치 (Windows)

```powershell
npm run tauri -- build --bundles msi
```

생성된 MSI 설치 파일(`src-tauri/target/release/bundle/msi/Sanda View_<버전>_x64_en-US.msi`)을 실행해 설치합니다.

- 설치하면 이미지 확장자가 Sanda View에 연결 프로그램으로 등록됩니다.
- 기본 앱이 아직 Sanda View가 아니면 상단바에 연결 버튼이 표시됩니다. 클릭하면 Windows 기본 앱 설정 창이 열립니다.
- 업데이트는 새 버전 MSI를 기존 설치 위에 실행하면 됩니다. 앱 데이터와 설정은 유지됩니다.

## 개발

사전 준비: Node.js 20+, Rust (stable)

```powershell
npm install
npm run tauri dev                              # 개발 실행
npm run build                                  # 프론트엔드 빌드
cargo check --manifest-path src-tauri/Cargo.toml
```

## 기술 스택

| 영역 | 선택 | 비고 |
|---|---|---|
| 데스크톱 셸 | [Tauri 2](https://tauri.app) | Rust 셸 + OS WebView. Electron 대비 바이너리/메모리 부담이 작음 |
| 백엔드 코어 | Rust (`src-tauri`) | 폴더 스캔, 썸네일 생성/캐시, 이미지 디코딩 |
| 프론트엔드 | React 19 + TypeScript + Vite | 그리드/뷰어 UI |
| 이미지 처리 | `image` 크레이트 | JPEG/PNG/WebP/GIF/BMP/ICO/TIFF 디코딩, 썸네일 JPEG 생성 |
| 병렬 처리 | `rayon` | 대량 폴더 스캔 시 헤더(크기) 읽기 병렬화 |
| 폴더 스캔/감시 | `walkdir`, `notify` | 재귀 스캔 + 파일 변경 이벤트 감지 |
| 다이얼로그 | `tauri-plugin-dialog` | 네이티브 파일/폴더 열기 |
| 클립보드/휴지통 | `arboard`, `trash` | Ctrl+C 복사, Del 휴지통 이동 |
| 파일 연결 | `tauri-plugin-single-instance`, `winreg` | 실행 인자 처리, 연결 상태 감지 (Windows 전용) |

## 프로젝트 구조

```
sanda-view/
├── docs/screenshots/       # README용 스크린샷
├── scripts/                # 앱 아이콘 생성 스크립트
├── assets/                 # 앱 아이콘 원본(1024px)
├── src/                    # React UI
│   ├── App.tsx             # 화면 조립 (그리드/뷰어 전환), 토스트 상태
│   ├── components/         # 그리드, 뷰어, 툴바, 토스트, 모달 등 화면 조각
│   ├── hooks/              # 폴더/드래그앤드롭/외부 열기/연결 감지/스테이지/키보드/휠 훅
│   ├── lib/                # 맞춤·줌·팬 계산, 설정 저장, 썸네일 큐, 경로/포맷 유틸
│   └── types.ts            # ImageInfo, ExtensionAssociationStatus
└── src-tauri/              # Rust 코어
    └── src/
        ├── lib.rs          # Tauri 진입점, 플러그인/커맨드 등록
        ├── commands.rs     # 스캔/썸네일 커맨드
        ├── scanner.rs      # 재귀 스캔 + 헤더 크기 읽기
        ├── thumbnail.rs    # 썸네일 생성/디스크 캐시
        ├── clipboard.rs    # Ctrl+C 이미지 복사
        ├── open_file.rs    # 파일 연결로 열린 파일 처리
        ├── file_association.rs # 확장자 연결 감지/기본 앱 설정 열기
        ├── trash.rs        # 휴지통으로 이동
        └── watcher.rs      # 폴더 변경 감시
```

Rust 커맨드 ↔ 프론트 통신은 Tauri IPC(`invoke`)로 이뤄지며, 이미지는 Tauri Asset Protocol(`convertFileSrc`)로 표시합니다.

썸네일 캐시는 앱 캐시 폴더(`thumbnails/`)에 `{이름}_{크기}_{수정시각}.jpg` 형태로 저장됩니다. 원본이 바뀌면 캐시 파일명이 달라져 자동으로 새 썸네일이 생성됩니다.

## 작업 기록

작업 내역은 [WORKLOG.md](./WORKLOG.md)에 날짜별로 남기고, 변경 사항은 이 폴더의 git 저장소에 커밋으로 이력을 관리합니다.

## 구현할지 고민 중인 사항

아래는 로드맵이 아니라, 필요해지면 구현할지 그때 고민할 사항입니다.

- 정렬/검색/필터, 즐겨찾기·태그 (SQLite): 지금은 필요하지 않음
- Asset Protocol 범위 제한 등 보안 강화: 배포 전에 재검토 (지금은 보류)
