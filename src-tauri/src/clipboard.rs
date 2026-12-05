//! 클립보드 복사 전담 모듈입니다.
//!
//! 현재 이미지를 비트맵으로 복사해 다른 앱(채팅, 편집기, 문서)에
//! 붙여넣을 수 있게 합니다.

use std::borrow::Cow;

/// `path`의 이미지를 클립보드에 비트맵으로 복사합니다.
///
/// `image` 크레이트가 디코딩하지 못하는 형식(SVG 등)은 파일 경로를
/// 텍스트로 복사하는 방식으로 폴백합니다.
#[tauri::command]
pub fn copy_image_to_clipboard(path: String) -> Result<(), String> {
    let mut clipboard =
        arboard::Clipboard::new().map_err(|err| format!("클립보드를 열 수 없습니다: {err}"))?;

    match image::open(&path) {
        Ok(image) => {
            let (width, height) = (image.width(), image.height());
            let rgba_bytes = image.to_rgba8().into_raw();
            clipboard
                .set_image(arboard::ImageData {
                    width: width as usize,
                    height: height as usize,
                    bytes: Cow::Owned(rgba_bytes),
                })
                .map_err(|err| format!("이미지를 복사할 수 없습니다: {err}"))
        }
        Err(_) => clipboard
            .set_text(path)
            .map_err(|err| format!("경로를 복사할 수 없습니다: {err}")),
    }
}
