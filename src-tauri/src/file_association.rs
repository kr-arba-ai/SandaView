//! 파일 확장자 연결 상태를 감지하는 모듈입니다.
//!
//! Windows에서는 레지스트리를 읽기 전용으로 확인합니다.
//! 확장자별 기본 연결 프로그램(UserChoice, 없으면 확장자 기본값)을 찾고,
//! 그 프로그램의 실행 명령이 현재 앱(Sanda View)을 가리키는지 비교합니다.
//!
//! 주의: Windows 정책상 앱이 몰래 기본 앱을 바꾸는 것은 불가능합니다.
//! 이 모듈은 상태를 알려주기만 하고, 변경은 Windows 기본 앱 설정에서 합니다.

use serde::Serialize;

#[cfg(windows)]
use winreg::{enums::*, HKEY, RegKey};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionAssociationStatus {
    /// Sanda View가 기본 연결 프로그램인 확장자 목록
    pub associated_extensions: Vec<String>,
    /// 전체 지원 확장자 개수
    pub total_extensions: usize,
}

#[cfg(windows)]
fn associated_extensions() -> Vec<String> {
    let current_exe = std::env::current_exe()
        .map(|path| normalize_path(&path.to_string_lossy()))
        .unwrap_or_default();

    crate::scanner::IMAGE_EXTENSIONS
        .iter()
        .filter(|extension| is_default_for_extension(extension, &current_exe))
        .map(|extension| (*extension).to_string())
        .collect()
}

#[cfg(windows)]
fn read_string_value(root: HKEY, subkey_path: &str, value_name: &str) -> Option<String> {
    let key = RegKey::predef(root)
        .open_subkey_with_flags(subkey_path, KEY_READ)
        .ok()?;
    key.get_value::<String, _>(value_name).ok()
}

#[cfg(windows)]
fn normalize_path(path: &str) -> String {
    path.trim()
        .trim_matches('"')
        .replace('/', "\\")
        .to_lowercase()
        .trim_start_matches(r"\\?\")
        .to_string()
}

#[cfg(windows)]
fn executable_path_from_command(command: &str) -> String {
    let trimmed = command.trim();
    if let Some(rest) = trimmed.strip_prefix('"') {
        // 따옴표로 감싼 경로는 닫는 따옴표까지가 실행 파일 경로입니다.
        return rest.split('"').next().unwrap_or_default().to_string();
    }
    trimmed
        .split_whitespace()
        .next()
        .unwrap_or_default()
        .to_string()
}

/// 확장자의 기본 연결 프로그램이 Sanda View인지 확인합니다.
#[cfg(windows)]
fn is_default_for_extension(extension: &str, current_exe_normalized: &str) -> bool {
    // 1) 사용자가 고른 기본 앱(UserChoice)을 우선 확인합니다.
    let user_choice_path = format!(
        r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.${extension}\UserChoice"
    );
    let prog_id = read_string_value(HKEY_CURRENT_USER, &user_choice_path, "ProgId")
        // 2) UserChoice가 없으면 확장자에 등록된 기본 연결 프로그램을 봅니다.
        .or_else(|| read_string_value(HKEY_CLASSES_ROOT, &format!(".{extension}"), ""));

    let Some(prog_id) = prog_id.filter(|value| !value.is_empty()) else {
        return false;
    };

    // 연결 프로그램의 실행 명령이 현재 실행 중인 Sanda View를 가리키는지 비교합니다.
    if prog_id.to_lowercase().contains("sanda") {
        return true;
    }
    let Some(open_command) =
        read_string_value(HKEY_CLASSES_ROOT, &format!(r"{prog_id}\shell\open\command"), "")
    else {
        return false;
    };
    normalize_path(&executable_path_from_command(&open_command)) == current_exe_normalized
}

#[cfg(not(windows))]
fn associated_extensions() -> Vec<String> {
    Vec::new()
}

/// 지원 확장자 중 Sanda View가 기본 연결 프로그램인 것들을 알려줍니다.
#[tauri::command]
pub fn get_extension_association_status() -> ExtensionAssociationStatus {
    ExtensionAssociationStatus {
        associated_extensions: associated_extensions(),
        total_extensions: crate::scanner::IMAGE_EXTENSIONS.len(),
    }
}
