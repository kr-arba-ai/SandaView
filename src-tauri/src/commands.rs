//! 프론트엔드가 호출하는 Tauri 커맨드 중 폴더 스캔과 썸네일을 담당합니다.
//!
//! 실제 처리는 scanner/thumbnail 모듈이 하고, 이 파일은 커맨드 진입점만 제공합니다.
//! 복사(clipboard.rs), 휴지통(trash.rs)도 각자 모듈에서 커맨드를 제공합니다.

use tauri::Manager;

use crate::scanner::ImageInfo;

/// 폴더를 재귀 스캔해 이미지 목록을 돌려줍니다.
#[tauri::command]
pub fn scan_images(root: String) -> Result<Vec<ImageInfo>, String> {
    crate::scanner::scan_images(&root)
}

/// 캐시된 320px JPEG 썸네일 경로를 돌려주고, 필요하면 새로 만듭니다.
/// 실패하면 프론트엔드가 원본 파일을 보여주는 방식으로 폴백합니다.
#[tauri::command]
pub fn get_thumbnail(app: tauri::AppHandle, path: String) -> Result<String, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|err| format!("캐시 폴더를 찾을 수 없습니다: {err}"))?;
    crate::thumbnail::get_or_create_thumbnail(&cache_dir, &path)
}
