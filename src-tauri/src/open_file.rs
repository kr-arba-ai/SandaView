//! 파일 연결로 열린 파일을 처리하는 모듈입니다.
//!
//! 설치본에서 이미지 파일을 더블클릭하면 이 앱이 파일 경로를 인자로 받아
//! 실행됩니다. 처음 실행할 때는 대기열(pending)에 넣어 프론트엔드가
//! 시작 직후 가져가게 하고, 이미 실행 중일 때는 이벤트로 알려줍니다.

use std::path::Path;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State};

/// 프론트엔드가 아직 가져가지 않은 파일 경로를 보관합니다.
pub struct PendingOpenFile(pub Mutex<Option<String>>);

/// 실행 인자 목록에서 실제로 존재하는 이미지 파일 경로를 찾습니다.
pub fn image_path_from_args(args: &[String]) -> Option<String> {
    args.iter()
        .skip(1)
        .find(|arg| {
            let path = Path::new(arg.as_str());
            path.is_file()
                && (crate::scanner::is_image_path(path) || crate::archive::is_archive_path(path))
        })
        .cloned()
}

/// 열어야 할 파일 경로를 대기열에 넣고, 켜져 있는 프론트엔드에도 알립니다.
pub fn queue_open_file(app: &AppHandle, path: String) {
    if let Ok(mut pending) = app.state::<PendingOpenFile>().0.lock() {
        *pending = Some(path.clone());
    }
    let _ = app.emit("open-image-path", path);
}

/// 프론트엔드가 시작할 때 대기열에 있는 파일 경로를 가져갑니다.
#[tauri::command]
pub fn take_pending_open_file(pending: State<'_, PendingOpenFile>) -> Option<String> {
    pending.0.lock().ok().and_then(|mut slot| slot.take())
}
