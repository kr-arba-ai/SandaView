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
#[cfg(windows)]
use winreg::types::FromRegValue;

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

#[cfg(target_os = "macos")]
fn associated_extensions() -> Vec<String> {
    // macOS에서는 기본 앱 지정이 Finder 작업이라 상태를 조회하지 않습니다.
    // 앱 번들이 문서 타입을 선언하므로 선택지에 표시되고, 안내 버튼도 띄우지 않습니다.
    crate::scanner::IMAGE_EXTENSIONS
        .iter()
        .map(|extension| (*extension).to_string())
        .collect()
}

#[cfg(not(any(windows, target_os = "macos")))]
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
fn read_u32_value(root: HKEY, subkey_path: &str, value_name: &str) -> Option<u32> {
    let key = RegKey::predef(root)
        .open_subkey_with_flags(subkey_path, KEY_READ)
        .ok()?;
    key.get_value::<u32, _>(value_name).ok()
}

/// (빌드 번호, 누적 업데이트 리비전)을 돌려줍니다. 예: Windows 11 22H2는 (22621, ...)
#[cfg(windows)]
fn windows_build_and_revision() -> (u32, u32) {
    let version_key = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
    let build_number = read_string_value(HKEY_LOCAL_MACHINE, version_key, "CurrentBuildNumber")
        .and_then(|value| value.parse::<u32>().ok())
        .unwrap_or(0);
    let revision = read_u32_value(HKEY_LOCAL_MACHINE, version_key, "UBR").unwrap_or(0);
    (build_number, revision)
}

/// 앱 전용 기본 앱 페이지 쿼리를 지원하는 빌드인지 확인합니다.
///
/// Microsoft 문서상 이 쿼리는 Windows 11 21H2(빌드 22000.1817)와
/// 22H2(빌드 22621.1555)의 2023년 4월 누적 업데이트부터 도입됐습니다.
#[cfg(windows)]
fn supports_default_app_query() -> bool {
    let (build_number, revision) = windows_build_and_revision();
    (build_number == 22000 && revision >= 1817)
        || (build_number == 22621 && revision >= 1555)
        || build_number >= 22631
}

/// URI 쿼리 값으로 쓸 수 있게 이름을 이스케이프합니다.
#[cfg(windows)]
fn escape_uri_component(value: &str) -> String {
    let mut escaped = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                escaped.push(byte as char)
            }
            _ => escaped.push_str(&format!("%{byte:02X}")),
        }
    }
    escaped
}

/// RegisteredApplications에서 Sanda View로 등록된 실제 이름을 찾습니다.
#[cfg(windows)]
fn find_registered_app_name(root: HKEY, current_exe_normalized: &str) -> Option<String> {
    let registered_apps = RegKey::predef(root)
        .open_subkey_with_flags(r"Software\RegisteredApplications", KEY_READ)
        .ok()?;

    for entry in registered_apps.enum_values() {
        let Ok((name, value)) = entry else {
            continue;
        };
        let Ok(registration_path) = String::from_reg_value(&value) else {
            continue;
        };
        if name.to_lowercase().contains("sanda")
            || registration_path.to_lowercase().contains("sanda")
            || normalize_path(&registration_path) == current_exe_normalized
        {
            return Some(name);
        }
    }
    None
}

/// 설치 등록된 이름으로 앱 전용 쿼리 문자열을 만듭니다.
/// 사용자별 등록(HKCU)을 먼저 보고, 없으면 머신별 등록(HKLM)을 봅니다.
#[cfg(windows)]
fn registered_app_query() -> Option<String> {
    let current_exe = std::env::current_exe()
        .map(|path| normalize_path(&path.to_string_lossy()))
        .unwrap_or_default();

    if let Some(name) = find_registered_app_name(HKEY_CURRENT_USER, &current_exe) {
        return Some(format!(
            "registeredAppUser={}",
            escape_uri_component(&name)
        ));
    }
    if let Some(name) = find_registered_app_name(HKEY_LOCAL_MACHINE, &current_exe) {
        return Some(format!(
            "registeredAppMachine={}",
            escape_uri_component(&name)
        ));
    }
    None
}

/// Windows 버전에 맞는 기본 앱 설정 주소를 만듭니다.
///
/// - Windows 10: 기본 앱 목록을 엽니다.
/// - Windows 11(쿼리 지원 빌드): 설치 등록된 앱이면 Sanda View 전용
///   기본 앱 페이지를 바로 엽니다.
/// - 개발 실행처럼 등록되지 않은 경우: 두 버전 모두 기본 목록을 엽니다.
#[cfg(windows)]
fn default_apps_settings_uri() -> String {
    if supports_default_app_query() {
        if let Some(query) = registered_app_query() {
            return format!("ms-settings:defaultapps?{query}");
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
    #[cfg(target_os = "macos")]
    {
        Err("macOS에서는 Finder에서 기본 앱으로 지정해 주세요.".to_string())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        Err("이 플랫폼에서는 지원되지 않습니다.".to_string())
    }
}
