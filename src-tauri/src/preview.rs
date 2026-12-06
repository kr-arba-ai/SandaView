//! 디코딩과 미리보기 변환을 담당하는 모듈입니다.
//!
//! - 일반 형식(JPG/PNG 등): `image` 크레이트로 열고 EXIF 방향을 적용합니다.
//! - RAW: rawler로 임베디드 미리보기(내장 JPEG)를 꺼냅니다. 전체 RAW 디모자이크보다 훨씬 빠릅니다.
//! - HEIC/HEIF (Windows): Windows 내장 WIC 디코더로 변환합니다.
//! - AVIF: 웹뷰(Chromium)가 직접 표시하므로 변환하지 않습니다.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use image::DynamicImage;

const PREVIEW_MAX_SIZE: u32 = 2048;

const RAW_EXTENSIONS: &[&str] = &[
    "cr2", "cr3", "crw", "nef", "nrw", "arw", "raf", "dng", "rw2", "orf", "erf", "pef", "srw",
    "mrw", "x3f", "iiq", "kdc", "mos", "rwl", "3fr", "fff", "mef", "raw",
];

const HEIC_EXTENSIONS: &[&str] = &["heic", "heif", "hif"];

fn load_raw_preview(path: &Path) -> Result<DynamicImage, String> {
    let params = rawler::decoders::RawDecodeParams::default();
    rawler::analyze::extract_preview_pixels(path, &params)
        .map_err(|err| format!("RAW 미리보기를 만들 수 없습니다: {err}"))
}

/// 파일을 디코딩해 DynamicImage로 돌려줍니다. (방향 자동 회전 포함)
pub fn load_decoded_image(path: &Path) -> Result<DynamicImage, String> {
    let extension = crate::scanner::extension_of(path);

    if RAW_EXTENSIONS.contains(&extension.as_str()) {
        return load_raw_preview(path);
    }

    if HEIC_EXTENSIONS.contains(&extension.as_str()) {
        #[cfg(windows)]
        {
            return decode_heic_with_wic(path);
        }
        #[cfg(target_os = "macos")]
        {
            return decode_heic_with_sips(path);
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        {
            return Err("HEIC 미리보기는 이 플랫폼에서 지원되지 않습니다.".to_string());
        }
    }

    let mut image =
        image::open(path).map_err(|err| format!("이미지를 열 수 없습니다: {err}"))?;
    if let Some(orientation) = crate::exif::read_orientation(path) {
        image.apply_orientation(orientation);
    }
    Ok(image)
}

/// 이미지를 JPEG로 임시 파일에 저장한 뒤 목적지로 교체해 저장합니다.
/// 동시에 같은 파일을 만들 때 서로 깨뜨리지 않기 위함입니다.
pub fn save_jpeg_atomically(dest: &Path, image: &DynamicImage) -> Result<String, String> {
    let parent_dir = dest.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent_dir).map_err(|err| err.to_string())?;

    let unique_suffix = format!(
        "{}_{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0)
    );
    let temp_dest = parent_dir.join(format!(
        "{}_{}.tmp.jpg",
        dest.file_stem()
            .map(|stem| stem.to_string_lossy().into_owned())
            .unwrap_or_else(|| "preview".to_string()),
        unique_suffix
    ));

    image
        .to_rgb8()
        .save(&temp_dest)
        .map_err(|err| format!("미리보기를 저장할 수 없습니다: {err}"))?;

    match fs::rename(&temp_dest, dest) {
        Ok(()) => Ok(dest.to_string_lossy().into_owned()),
        Err(err) => {
            let _ = fs::remove_file(&temp_dest);
            if dest.is_file() {
                Ok(dest.to_string_lossy().into_owned())
            } else {
                Err(format!("미리보기를 저장할 수 없습니다: {err}"))
            }
        }
    }
}

/// 뷰어 표시용 미리보기(최대 2048px JPEG)를 캐시에서 만들거나 재사용합니다.
pub fn get_or_create_preview(cache_root: &Path, source: &str) -> Result<String, String> {
    let src = Path::new(source);
    if !src.is_file() {
        return Err(format!("파일을 찾을 수 없습니다: {source}"));
    }

    if crate::scanner::extension_of(src) == "svg" {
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
        .unwrap_or_else(|| "image".to_string())
        .replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");

    let preview_dir: PathBuf = cache_root.join("previews");
    fs::create_dir_all(&preview_dir).map_err(|err| err.to_string())?;

    let dest = preview_dir.join(format!("{}_{}_{}.jpg", stem, size, modified));
    if dest.is_file() {
        return Ok(dest.to_string_lossy().into_owned());
    }

    let decoded = load_decoded_image(src)?;
    let preview = decoded.thumbnail(PREVIEW_MAX_SIZE, PREVIEW_MAX_SIZE);
    save_jpeg_atomically(&dest, &preview)
}

#[cfg(windows)]
struct ComInitGuard(bool);

#[cfg(windows)]
impl ComInitGuard {
    fn init() -> Self {
        let init_result = unsafe {
            windows::Win32::System::Com::CoInitializeEx(
                None,
                windows::Win32::System::Com::COINIT_MULTITHREADED,
            )
        };
        Self(init_result.is_ok())
    }
}

#[cfg(windows)]
impl Drop for ComInitGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe {
                windows::Win32::System::Com::CoUninitialize();
            }
        }
    }
}

/// Windows 내장 WIC 디코더로 HEIC/HEIF를 디코딩합니다.
#[cfg(windows)]
fn decode_heic_with_wic(path: &Path) -> Result<DynamicImage, String> {
    let _com_guard = ComInitGuard::init();
    decode_heic_with_wic_inner(path)
}

#[cfg(windows)]
fn decode_heic_with_wic_inner(path: &Path) -> Result<DynamicImage, String> {
    use windows::Win32::Foundation::GENERIC_READ;
    use windows::Win32::Graphics::Imaging::*;
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::core::{Interface, HSTRING};

    let decode_error = |context: &str, err: windows::core::Error| {
        format!("HEIC 디코딩에 실패했습니다({context}): {err}")
    };

    unsafe {
        let factory: IWICImagingFactory =
            CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)
                .map_err(|err| decode_error("팩토리 생성", err))?;

        let file_name = HSTRING::from(path.as_os_str());
        let decoder = factory
            .CreateDecoderFromFilename(
                windows::core::PCWSTR::from_raw(file_name.as_ptr()),
                None,
                GENERIC_READ,
                WICDecodeMetadataCacheOnDemand,
            )
            .map_err(|err| decode_error("디코더 열기", err))?;

        let frame = decoder
            .GetFrame(0)
            .map_err(|err| decode_error("프레임 읽기", err))?;
        let source: IWICBitmapSource = frame
            .cast()
            .map_err(|err| decode_error("소스 변환", err))?;

        let converter = factory
            .CreateFormatConverter()
            .map_err(|err| decode_error("포맷 변환기 생성", err))?;
        converter
            .Initialize(
                &source,
                &GUID_WICPixelFormat32bppRGBA,
                WICBitmapDitherTypeNone,
                None::<&IWICPalette>,
                0.0,
                WICBitmapPaletteTypeCustom,
            )
            .map_err(|err| decode_error("포맷 초기화", err))?;

        let (mut width, mut height) = (0u32, 0u32);
        converter
            .GetSize(&mut width, &mut height)
            .map_err(|err| decode_error("크기 확인", err))?;
        if width == 0 || height == 0 {
            return Err("HEIC 이미지 크기를 읽을 수 없습니다.".to_string());
        }

        let stride = (width * 4) as usize;
        let mut pixels = vec![0u8; stride * height as usize];
        converter
            .CopyPixels(std::ptr::null(), stride as u32, &mut pixels)
            .map_err(|err| decode_error("픽셀 복사", err))?;

        let buffer = image::ImageBuffer::<image::Rgba<u8>, Vec<u8>>::from_raw(
            width, height, pixels,
        )
        .ok_or_else(|| "HEIC 이미지 버퍼를 만들 수 없습니다.".to_string())?;
        Ok(DynamicImage::ImageRgba8(buffer))
    }
}

/// macOS 내장 `sips` 도구로 HEIC/HEIF를 JPEG로 변환해 디코딩합니다.
#[cfg(target_os = "macos")]
fn decode_heic_with_sips(path: &Path) -> Result<DynamicImage, String> {
    let unique_suffix = format!(
        "{}_{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0)
    );
    let temp_path = std::env::temp_dir().join(format!("sanda-view-heic-{unique_suffix}.jpg"));

    let output = std::process::Command::new("/usr/bin/sips")
        .args(["-s", "format", "jpeg"])
        .arg(path)
        .args(["--out"])
        .arg(&temp_path)
        .output()
        .map_err(|err| format!("HEIC 디코딩에 실패했습니다(sips 실행): {err}"))?;

    if !output.status.success() || !temp_path.is_file() {
        let _ = fs::remove_file(&temp_path);
        return Err("HEIC 디코딩에 실패했습니다(sips).".to_string());
    }

    let decoded = image::open(&temp_path)
        .map_err(|err| format!("HEIC 디코딩에 실패했습니다(sips 결과 열기): {err}"));
    let _ = fs::remove_file(&temp_path);
    let mut image = decoded?;

    if let Some(orientation) = crate::exif::read_orientation(path) {
        image.apply_orientation(orientation);
    }
    Ok(image)
}
