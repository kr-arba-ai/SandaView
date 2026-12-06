use tauri::Manager;

mod archive;
mod asset_protocol;
mod clipboard;
mod commands;
mod exif;
mod file_association;
mod open_file;
mod preview;
mod scanner;
mod thumbnail;
mod trash;
mod watcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // 창은 숨김 상태로 시작합니다. 저장된 위치/크기를 복원한 뒤 표시해
        // 기본 크기로 떴다가 이동하는 깜빡임을 없앱니다.
        .setup(|app| {
            use tauri::Manager;
            use tauri_plugin_window_state::WindowExt;

            if let Some(window) = app.get_webview_window("main") {
                let _ = window.restore_state(tauri_plugin_window_state::StateFlags::all());
                // Windows에서는 네이티브 제목표시줄을 없앱니다. (macOS는 기본 타이틀바 유지)
                #[cfg(windows)]
                {
                    let _ = window.set_decorations(false);
                }
                let _ = window.show();
            }
            // 이전 실행에서 남은 압축 세션 폴더를 정리합니다.
            archive::cleanup_stale_sessions(app.handle());
            Ok(())
        })
        .manage(open_file::PendingOpenFile(std::sync::Mutex::new(None)))
        .manage(asset_protocol::AllowedRoots(std::sync::Mutex::new(Vec::new())))
        .register_uri_scheme_protocol("sandaasset", |ctx, request| {
            asset_protocol::serve(ctx.app_handle(), &request)
        })
        .manage(watcher::FolderWatcher(std::sync::Mutex::new(None)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // 창 위치/크기/최대화 상태를 저장해 재실행 때 복원합니다.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                archive::cleanup_stale_sessions(window.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            archive::extract_archive,
            archive::cancel_archive_extraction,
            archive::cleanup_archive_sessions,
            commands::scan_images,
            commands::get_thumbnail,
            commands::clear_thumbnail_cache,
            commands::get_preview_image,
            commands::get_exif_info,
            commands::get_missing_bookmark_paths,
            clipboard::copy_image_to_clipboard,
            trash::trash_image,
            watcher::set_watched_folder,
            open_file::take_pending_open_file,
            asset_protocol::set_open_folder_root,
            file_association::get_extension_association_status,
            file_association::open_default_apps_settings
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application");

    // 파일 연결로 더블클릭해 실행된 경우: 인자로 넘어온 파일을 열어 대기열에 넣습니다.
    let command_line_args: Vec<String> = std::env::args().collect();
    if let Some(path) = open_file::image_path_from_args(&command_line_args) {
        open_file::queue_open_file(app.handle(), path);
    }

    app.run(|app_handle, event| {
        // macOS에서는 Finder에서 파일을 열면 RunEvent::Opened로 경로가 전달됩니다.
        #[cfg(target_os = "macos")]
        {
            if let tauri::RunEvent::Opened { urls } = event {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        if crate::scanner::is_image_path(&path)
                            || archive::is_archive_path(&path)
                        {
                            open_file::queue_open_file(
                                app_handle,
                                path.to_string_lossy().into_owned(),
                            );
                        }
                    }
                }
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = app_handle;
            let _ = event;
        }
    });
}
