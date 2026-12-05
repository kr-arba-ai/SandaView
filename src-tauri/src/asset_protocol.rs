//! 로컬 이미지 파일을 웹뷰에 제공하는 커스텀 프로토콜입니다.
//!
//! 기본 Asset Protocol(`scope: ["**"]`)은 아무 파일이나 읽을 수 있어
//! 그대로 두기 어려웠습니다. 대신 이 프로토콜은 아래만 허용합니다.
//!
//! - 앱 캐시 폴더 (썸네일/미리보기)
//! - 사용자가 연 폴더 (스캔한 루트 폴더와 그 하위)
//!
//! 폴더는 어떤 드라이브에 있어도 되고, 범위를 좁히면서 생길 수 있는
//! "다른 드라이브의 사진을 못 읽는" 문제를 피합니다.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager};

/// 지금 읽기를 허용하는 루트 폴더 목록입니다.
pub struct AllowedRoots(pub Mutex<Vec<PathBuf>>);

/// 스캔한 폴더를 허용 루트로 등록합니다.
#[tauri::command]
pub fn set_open_folder_root(
    state: tauri::State<'_, AllowedRoots>,
    root: Option<String>,
) -> Result<(), String> {
    let mut roots = Vec::new();
    if let Some(root) = root {
        let canonical_root = fs::canonicalize(&root)
            .map_err(|err| format!("폴더를 찾을 수 없습니다: {err}"))?;
        roots.push(canonical_root);
    }

    let mut allowed_roots = state
        .0
        .lock()
        .map_err(|_| "허용 폴더 상태를 잠그는 데 실패했습니다.".to_string())?;
    *allowed_roots = roots;
    Ok(())
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
        {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).unwrap_or("");
            if let Ok(byte) = u8::from_str_radix(hex, 16) {
                decoded.push(byte);
                index += 3;
                continue;
            }
        }
        decoded.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

fn requested_file_path(request: &tauri::http::Request<Vec<u8>>) -> Option<PathBuf> {
    let raw_path = request.uri().path().strip_prefix('/')?;
    Some(PathBuf::from(percent_decode(raw_path)))
}

fn mime_type_for_path(path: &Path) -> &'static str {
    match crate::scanner::extension_of(path).as_str() {
        "jpg" | "jpeg" | "jfif" => "image/jpeg",
        "png" | "apng" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "tif" | "tiff" => "image/tiff",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "tga" => "image/x-targa",
        "heic" | "heif" | "hif" => "image/heic",
        _ => "application/octet-stream",
    }
}

fn empty_response(status: u16) -> tauri::http::Response<Vec<u8>> {
    tauri::http::Response::builder()
        .status(status)
        .body(Vec::new())
        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
}

fn is_allowed(app: &AppHandle, canonical_path: &Path) -> bool {
    if !crate::scanner::is_image_path(canonical_path) {
        return false;
    }

    // 썸네일/미리보기 캐시는 항상 허용합니다.
    if let Ok(cache_dir) = app.path().app_cache_dir() {
        if let Ok(canonical_cache_dir) = fs::canonicalize(&cache_dir) {
            if canonical_path.starts_with(&canonical_cache_dir) {
                return true;
            }
        }
    }

    let allowed_roots = app.state::<AllowedRoots>();
    match allowed_roots.0.lock() {
        Ok(roots) => roots
            .iter()
            .any(|root| canonical_path.starts_with(root)),
        Err(_) => false,
    }
}

/// `sandaasset://` 요청을 처리합니다.
pub fn serve(app: &AppHandle, request: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    let Some(requested_path) = requested_file_path(request) else {
        return empty_response(404);
    };
    let Ok(canonical_path) = fs::canonicalize(&requested_path) else {
        return empty_response(404);
    };
    if !is_allowed(app, &canonical_path) {
        return empty_response(403);
    }

    match fs::read(&canonical_path) {
        Ok(bytes) => tauri::http::Response::builder()
            .header("Content-Type", mime_type_for_path(&canonical_path))
            .header("Cache-Control", "no-cache")
            .body(bytes)
            .unwrap_or_else(|_| empty_response(500)),
        Err(_) => empty_response(404),
    }
}
