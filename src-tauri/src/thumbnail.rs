//! 썸네일 생성과 디스크 캐시를 담당하는 모듈입니다.
//!
//! 썸네일은 320px JPEG로 만들고 캐시 폴더에 저장해 재사용합니다.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const THUMBNAIL_MAX_SIZE: u32 = 320;

fn sanitize_stem(stem: &str) -> String {
    let cleaned: String = stem
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "image".to_string()
    } else {
        cleaned
    }
}

/// 캐시된 썸네일 폴더의 파일을 모두 지우고 지운 개수를 돌려줍니다.
pub fn clear_thumbnail_cache(cache_root: &Path) -> Result<usize, String> {
    let thumb_dir: PathBuf = cache_root.join("thumbnails");
    if !thumb_dir.is_dir() {
        return Ok(0);
    }

    let mut removed_count = 0;
    let entries =
        fs::read_dir(&thumb_dir).map_err(|err| format!("썸네일 폴더를 읽을 수 없습니다: {err}"))?;
    for entry in entries {
        let entry =
            entry.map_err(|err| format!("썸네일 폴더를 읽을 수 없습니다: {err}"))?;
        let is_file = entry.file_type().map(|kind| kind.is_file()).unwrap_or(false);
        if is_file && fs::remove_file(entry.path()).is_ok() {
            removed_count += 1;
        }
    }
    Ok(removed_count)
}

/// Return the path of a cached JPEG thumbnail for `source`, creating it if needed.
///
/// The cache file name encodes the source size + modification time, so a
/// changed original automatically produces a fresh thumbnail while repeat
/// visits are served straight from disk. SVG files are passed through
/// untouched (the webview renders them natively); anything the `image`
/// crate cannot decode surfaces as an error and the frontend falls back
/// to the original file.
pub fn get_or_create_thumbnail(cache_root: &Path, source: &str) -> Result<String, String> {
    let src = Path::new(source);
    if !src.is_file() {
        return Err(format!("파일을 찾을 수 없습니다: {source}"));
    }

    let extension = src
        .extension()
        .map(|ext| ext.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if extension == "svg" {
        return Ok(source.to_string());
    }

    let metadata = fs::metadata(src).map_err(|err| err.to_string())?;
    let size = metadata.len();
    let modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
        .unwrap_or(0);

    let stem = src
        .file_stem()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "image".to_string());

    let thumb_dir: PathBuf = cache_root.join("thumbnails");
    fs::create_dir_all(&thumb_dir).map_err(|err| err.to_string())?;

    let dest = thumb_dir.join(format!(
        "{}_{}_{}.jpg",
        sanitize_stem(&stem),
        size,
        modified
    ));
    if dest.is_file() {
        return Ok(dest.to_string_lossy().into_owned());
    }

    // NOTE: EXIF orientation is not applied yet (planned with the EXIF
    // panel in phase 2); thumbnails of rotated phone photos may appear
    // sideways until then.
    let image = image::open(src).map_err(|err| format!("이미지를 열 수 없습니다: {err}"))?;
    let thumbnail = image.thumbnail(THUMBNAIL_MAX_SIZE, THUMBNAIL_MAX_SIZE);

    // 동시에 같은 이미지를 요청할 수 있으므로 임시 파일에 먼저 저장한 뒤 교체합니다.
    let unique_suffix = format!(
        "{}_{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0)
    );
    let temp_dest = thumb_dir.join(format!(
        "{}_{}_{}_{}.tmp.jpg",
        sanitize_stem(&stem),
        size,
        modified,
        unique_suffix
    ));
    thumbnail
        .to_rgb8()
        .save(&temp_dest)
        .map_err(|err| format!("썸네일을 저장할 수 없습니다: {err}"))?;

    match fs::rename(&temp_dest, &dest) {
        Ok(()) => Ok(dest.to_string_lossy().into_owned()),
        Err(err) => {
            let _ = fs::remove_file(&temp_dest);
            if dest.is_file() {
                Ok(dest.to_string_lossy().into_owned())
            } else {
                Err(format!("썸네일을 저장할 수 없습니다: {err}"))
            }
        }
    }
}
