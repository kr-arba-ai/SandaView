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
        // 단일 실행: 두 번째로 실행하면 새 창을 만들지 않고 파일 경로만 넘깁니다.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(path) = open_file::image_path_from_args(&argv) {
                open_file::queue_open_file(app, path);
            }
        }))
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
        .invoke_handler(tauri::generate_handler![
            commands::scan_images,
            commands::get_thumbnail,
            commands::clear_thumbnail_cache,
            commands::get_preview_image,
            commands::get_exif_info,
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

    app.run(|_app_handle, _event| {});
}
