//! 폴더 스캔 전담 모듈입니다.
//!
//! 폴더를 재귀적으로 돌며 이미지 파일만 수집하고,
//! 파일명/크기/수정일/해상도를 ImageInfo 형태로 만들어 돌려줍니다.

use rayon::prelude::*;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageInfo {
    pub path: String,
    pub name: String,
    pub extension: String,
    pub size_bytes: u64,
    pub modified_unix: Option<i64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

pub(crate) const IMAGE_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "jfif", "png", "apng", "webp", "gif", "bmp", "ico", "tif", "tiff", "avif",
    "svg", "tga", "heic", "heif", "hif", "cr2", "cr3", "crw", "nef", "nrw", "arw", "raf", "dng",
    "rw2", "orf", "erf", "pef", "srw", "mrw", "x3f", "iiq", "kdc", "mos", "rwl", "3fr", "fff",
    "mef", "raw",
];

pub(crate) fn extension_of(path: &Path) -> String {
    path.extension()
        .map(|ext| ext.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// 경로가 지원하는 이미지 파일인지 알려줍니다. (파일 연결 등에서 사용)
pub fn is_image_path(path: &Path) -> bool {
    IMAGE_EXTENSIONS.contains(&extension_of(path).as_str())
}

fn image_info(path: &Path) -> ImageInfo {
    let metadata = std::fs::metadata(path).ok();
    let extension = extension_of(path);

    let (width, height) = if extension == "svg" {
        (None, None)
    } else {
        match image::ImageReader::open(path)
            .ok()
            .and_then(|reader| reader.with_guessed_format().ok())
            .and_then(|reader| reader.into_dimensions().ok())
        {
            Some((width, height)) => (Some(width), Some(height)),
            None => (None, None),
        }
    };

    ImageInfo {
        path: path.to_string_lossy().into_owned(),
        name: path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.to_string_lossy().into_owned()),
        extension,
        size_bytes: metadata.as_ref().map(|meta| meta.len()).unwrap_or(0),
        modified_unix: metadata
            .and_then(|meta| meta.modified().ok())
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_secs() as i64),
        width,
        height,
    }
}

/// Recursively scan a folder for supported image files, sorted by path.
pub fn scan_images(root: &str) -> Result<Vec<ImageInfo>, String> {
    let root_path = Path::new(root);
    if !root_path.is_dir() {
        return Err(format!("폴더를 찾을 수 없습니다: {root}"));
    }

    let mut files: Vec<PathBuf> = WalkDir::new(root_path)
        .follow_links(false)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_file())
        .map(|entry| entry.path().to_path_buf())
        .filter(|path| is_image_path(path))
        .collect();

    files.sort_by(|a, b| {
        a.to_string_lossy()
            .to_lowercase()
            .cmp(&b.to_string_lossy().to_lowercase())
    });

    // Reading dimensions from headers is cheap, but parallelising keeps
    // very large folders (tens of thousands of files) responsive.
    Ok(files.par_iter().map(|path| image_info(path)).collect())
}
