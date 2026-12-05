//! 휴지통 이동 전담 모듈입니다.
//!
//! 파일을 영구 삭제하지 않고 운영체제 휴지통으로 보냅니다.

/// `path`의 파일을 OS 휴지통/휴지통으로 이동합니다.
#[tauri::command]
pub fn trash_image(path: String) -> Result<(), String> {
    trash::delete(&path).map_err(|err| format!("휴지통으로 보내지 못했습니다: {err}"))
}
