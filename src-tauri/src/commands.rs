//! 프론트엔드가 호출하는 Tauri 커맨드 중 폴더 스캔과 썸네일을 담당합니다.
//!
//! 실제 처리는 scanner/thumbnail 모듈이 하고, 이 파일은 커맨드 진입점만 제공합니다.
//! 복사(clipboard.rs), 휴지통(trash.rs)도 각자 모듈에서 커맨드를 제공합니다.
//!
//! 스캔과 썸네일 생성은 이미지가 많을 때 오래 걸릴 수 있어
//! `spawn_blocking`으로 메인 스레드 밖에서 처리합니다.
//! 동기 커맨드였다면 작업이 끝날 때까지 창이 멈춰 보입니다.

use tauri::Manager;

use crate::scanner::ImageInfo;

/// 폴더를 재귀 스캔해 이미지 목록을 돌려줍니다. (백그라운드 스레드에서 실행)
#[tauri::command]
pub async fn scan_images(root: String) -> Result<Vec<ImageInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || crate::scanner::scan_images(&root))
        .await
        .map_err(|err| format!("스캔 작업을 실행할 수 없습니다: {err}"))?
}

/// 캐시된 320px JPEG 썸네일 경로를 돌려주고, 필요하면 새로 만듭니다.
/// 실패하면 프론트엔드가 원본 파일을 보여주는 방식으로 폴백합니다.
/// (백그라운드 스레드에서 실행)
#[tauri::command]
pub async fn get_thumbnail(app: tauri::AppHandle, path: String) -> Result<String, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|err| format!("캐시 폴더를 찾을 수 없습니다: {err}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::thumbnail::get_or_create_thumbnail(&cache_dir, &path)
    })
    .await
    .map_err(|err| format!("썸네일 작업을 실행할 수 없습니다: {err}"))?
}

/// 썸네일 캐시 파일을 모두 지우고 지운 개수를 돌려줍니다. (백그라운드 스레드에서 실행)
#[tauri::command]
pub async fn clear_thumbnail_cache(app: tauri::AppHandle) -> Result<usize, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|err| format!("캐시 폴더를 찾을 수 없습니다: {err}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::thumbnail::clear_thumbnail_cache(&cache_dir)
    })
    .await
    .map_err(|err| format!("썸네일 정리 작업을 실행할 수 없습니다: {err}"))?
}

/// 브라우저가 표시할 수 없는 형식(RAW/HEIC 등)의 미리보기 JPEG 경로를 돌려줍니다.
/// (백그라운드 스레드에서 실행)
#[tauri::command]
pub async fn get_preview_image(app: tauri::AppHandle, path: String) -> Result<String, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|err| format!("캐시 폴더를 찾을 수 없습니다: {err}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::preview::get_or_create_preview(&cache_dir, &path)
    })
    .await
    .map_err(|err| format!("미리보기 작업을 실행할 수 없습니다: {err}"))?
}

/// 북마크 경로 중 실제로 존재하지 않는 파일 경로를 돌려줍니다.
/// (폴더가 열려 있지 않은 북마크도 파일 존재 여부만으로 판단합니다.)
#[tauri::command]
pub fn get_missing_bookmark_paths(paths: Vec<String>) -> Vec<String> {
    paths
        .into_iter()
        .filter(|path| !std::path::Path::new(path).is_file())
        .collect()
}

/// 파일의 EXIF 정보(카메라/날짜/GPS)를 읽어 돌려줍니다. (백그라운드 스레드에서 실행)
#[tauri::command]
pub async fn get_exif_info(path: String) -> Result<crate::exif::ExifInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::exif::read_exif_info(std::path::Path::new(&path))
    })
    .await
    .map_err(|err| format!("EXIF 작업을 실행할 수 없습니다: {err}"))
}
