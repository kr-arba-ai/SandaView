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

#[cfg(windows)]
fn windows_build_number() -> u32 {
    read_string_value(
        HKEY_LOCAL_MACHINE,
        r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        "CurrentBuildNumber",
    )
    .and_then(|value| value.parse::<u32>().ok())
    .unwrap_or(0)
}

/// Sanda View가 사용자별/머신별 등록 앱으로 남아 있는지 확인합니다.
#[cfg(windows)]
fn registered_app_query_parameter() -> Option<&'static str> {
    if read_string_value(HKEY_CURRENT_USER, r"Software\RegisteredApplications", "Sanda View")
        .is_some()
    {
        Some("registeredAppUser")
    } else if read_string_value(
        HKEY_LOCAL_MACHINE,
        r"Software\RegisteredApplications",
        "Sanda View",
    )
    .is_some()
    {
        Some("registeredAppMachine")
    } else {
        None
    }
}

/// Windows 버전에 맞는 기본 앱 설정 주소를 만듭니다.
///
/// - Windows 10: 기본 앱 목록을 엽니다.
/// - Windows 11: 설치 등록된 앱이면 Sanda View 전용 기본 앱 페이지를 엽니다.
///   (앱 전용 쿼리는 Windows 11에서 도입된 동작이라 Win10에서는 쓰지 않습니다.)
/// - 개발 실행처럼 등록되지 않은 경우: 두 버전 모두 기본 목록을 엽니다.
#[cfg(windows)]
fn default_apps_settings_uri() -> String {
    const WINDOWS_11_FIRST_BUILD: u32 = 22000;

    if windows_build_number() >= WINDOWS_11_FIRST_BUILD {
        if let Some(query_parameter) = registered_app_query_parameter() {
            return format!("ms-settings:defaultapps?{query_parameter}=Sanda%20View");
        }
    }

    "ms-settings:defaultapps".to_string()
}

/// Windows 기본 앱 설정 창을 엽니다.
///
/// opener 플러그인의 기본 허용 목록에는 `ms-settings:`가 없어 차단되므로,
/// 고정된 설정 주소만 `explorer.exe`로 직접 엽니다.
#[tauri::command]
pub fn open_default_apps_settings() -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(default_apps_settings_uri())
            .spawn()
            .map_err(|err| format!("기본 앱 설정을 열 수 없습니다: {err}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Windows 전용 기능입니다.".to_string())
    }
}
