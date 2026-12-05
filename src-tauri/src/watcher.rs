//! 폴더 변경 감시 전담 모듈입니다.
//!
//! 파일 목록을 계속 다시 읽는 폴링 대신, 운영체제 파일시스템 이벤트를
//! 구독합니다. 폴더에 파일이 생기거나 사라지면 프론트엔드에 이벤트를
//! 보내고, 프론트엔드는 그때만 목록을 다시 스캔합니다.

use std::path::Path;
use std::sync::Mutex;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Manager};

/// 현재 감시 중인 폴더 워처를 보관합니다. 폴더가 바뀌면 이전 워처를 교체합니다.
pub struct FolderWatcher(pub Mutex<Option<RecommendedWatcher>>);

/// `root` 폴더 감시를 시작하거나 교체합니다. `None`이면 감시를 끕니다.
#[tauri::command]
pub fn set_watched_folder(app: AppHandle, root: Option<String>) -> Result<(), String> {
    let watcher_state = app.state::<FolderWatcher>();
    let mut watched_folder = watcher_state
        .0
        .lock()
        .map_err(|_| "폴더 감시 상태를 잠그는 데 실패했습니다.".to_string())?;

    // 기존 워처를 버리면 이전 폴더의 감시가 함께 해제됩니다.
    *watched_folder = None;

    let Some(root) = root else {
        return Ok(());
    };

    let app_for_callback = app.clone();
    let root_for_callback = root.clone();
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        // 생성/삭제/이름 변경 등 어떤 변경이든 프론트엔드에 알립니다.
        // 실제 스캔은 프론트엔드에서 디버운스해 한 번만 수행합니다.
        if result.is_ok() {
            let _ = app_for_callback.emit("folder-changed", root_for_callback.clone());
        }
    })
    .map_err(|err| format!("폴더 감시를 시작할 수 없습니다: {err}"))?;

    watcher
        .watch(Path::new(&root), RecursiveMode::Recursive)
        .map_err(|err| format!("폴더를 감시할 수 없습니다: {err}"))?;

    *watched_folder = Some(watcher);
    Ok(())
}
