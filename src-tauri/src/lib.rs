mod clipboard;
mod commands;
mod scanner;
mod thumbnail;
mod trash;
mod watcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(watcher::FolderWatcher(std::sync::Mutex::new(None)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::scan_images,
            commands::get_thumbnail,
            clipboard::copy_image_to_clipboard,
            trash::trash_image,
            watcher::set_watched_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
