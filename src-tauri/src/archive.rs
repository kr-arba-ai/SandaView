//! 압축파일(ZIP/CBZ·암호화 ZIP, 7Z/CB7, TAR 계열) 열기 전담 모듈입니다.
//!
//! 아카이브를 앱 캐시의 세션 폴더(`archive-sessions/<세션>`)에 추출하고,
//! 이후 기존 폴더 스캔 흐름(그리드 목록 → 뷰어)에 그대로 태웁니다.
//! 추출 중 진행 상황은 `archive-extract-progress` 이벤트로 프론트에 알리고,
//! 취소는 `cancel_archive_extraction` 커맨드의 플래그로 처리합니다.

use serde::Serialize;
use std::cmp::Ordering;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering as AtomicOrdering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

pub const EXTRACT_PROGRESS_EVENT: &str = "archive-extract-progress";
pub const ERR_PASSWORD_REQUIRED: &str = "ARCHIVE_PASSWORD_REQUIRED";
pub const ERR_PASSWORD_INVALID: &str = "ARCHIVE_PASSWORD_INVALID";
pub const ERR_CANCELLED: &str = "ARCHIVE_CANCELLED";

static CANCELLED: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractProgress {
    pub archive_name: String,
    pub current: String,
    pub done: usize,
    pub total: usize,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub percent: Option<f64>,
}

/// 진행 중인 압축 해제를 취소합니다. (취소 버튼에서 호출)
#[tauri::command]
pub fn cancel_archive_extraction() {
    CANCELLED.store(true, AtomicOrdering::SeqCst);
}

/// 이전 압축 세션 폴더를 모두 지웁니다. (새로 열 때 / 앱 종료 정리에서 호출)
#[tauri::command]
pub fn cleanup_archive_sessions(app: AppHandle) -> Result<(), String> {
    if let Ok(cache_dir) = app.path().app_cache_dir() {
        cleanup_sessions_in(&cache_dir.join("archive-sessions"));
    }
    Ok(())
}

pub(crate) fn cleanup_sessions_in(root: &Path) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let _ = fs::remove_dir_all(&path);
        } else {
            let _ = fs::remove_file(&path);
        }
    }
}

/// 시작 시 남은 세션 폴더를 정리합니다. (비정상 종료 대비)
pub(crate) fn cleanup_stale_sessions(app: &AppHandle) {
    if let Ok(cache_dir) = app.path().app_cache_dir() {
        cleanup_sessions_in(&cache_dir.join("archive-sessions"));
    }
}

fn check_cancelled() -> Result<(), String> {
    if CANCELLED.load(AtomicOrdering::SeqCst) {
        Err(ERR_CANCELLED.to_string())
    } else {
        Ok(())
    }
}

/// 비밀번호 관련 오류 메시지를 프론트에서 처리할 코드로 바꿉니다.
fn map_password_err(message: String, had_password: bool) -> String {
    if message.contains(ERR_CANCELLED) {
        return ERR_CANCELLED.to_string();
    }
    if message.to_lowercase().contains("password") {
        if had_password {
            ERR_PASSWORD_INVALID.to_string()
        } else {
            ERR_PASSWORD_REQUIRED.to_string()
        }
    } else {
        message
    }
}

struct Reporter {
    app: Option<AppHandle>,
    archive_name: String,
    current: String,
    done: usize,
    total: usize,
    done_bytes: u64,
    total_bytes: u64,
    last_emit_bytes: u64,
}

impl Reporter {
    fn new(app: Option<AppHandle>, archive_name: String) -> Self {
        Reporter {
            app,
            archive_name,
            current: String::new(),
            done: 0,
            total: 0,
            done_bytes: 0,
            total_bytes: 0,
            last_emit_bytes: 0,
        }
    }

    fn percent(&self) -> Option<f64> {
        if self.total_bytes > 0 {
            Some((self.done_bytes as f64 / self.total_bytes as f64 * 100.0).min(100.0))
        } else if self.total > 0 {
            Some(self.done as f64 / self.total as f64 * 100.0)
        } else {
            None
        }
    }

    fn emit(&mut self) {
        self.last_emit_bytes = self.done_bytes;
        let Some(app) = &self.app else {
            return;
        };
        let _ = app.emit(
            EXTRACT_PROGRESS_EVENT,
            ExtractProgress {
                archive_name: self.archive_name.clone(),
                current: self.current.clone(),
                done: self.done,
                total: self.total,
                done_bytes: self.done_bytes,
                total_bytes: self.total_bytes,
                percent: self.percent(),
            },
        );
    }

    /// 큰 파일 복사 중에는 512KB 이상 쌓였을 때만 이벤트를 보냅니다.
    fn emit_maybe(&mut self) {
        if self.done_bytes.saturating_sub(self.last_emit_bytes) >= 512 * 1024 {
            self.emit();
        }
    }
}

/// reader에서 writer로 복사하면서 진행 상황(바이트)과 취소를 확인합니다.
fn copy_with_progress<R: Read>(
    reader: &mut R,
    writer: &mut File,
    reporter: &mut Reporter,
) -> Result<u64, String> {
    let mut buf = [0u8; 64 * 1024];
    let mut written: u64 = 0;
    loop {
        check_cancelled()?;
        let read = reader
            .read(&mut buf)
            .map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        writer
            .write_all(&buf[..read])
            .map_err(|e| e.to_string())?;
        written += read as u64;
        reporter.done_bytes += read as u64;
        reporter.emit_maybe();
    }
    Ok(written)
}

/// 파일명이 이미지로 취급할 엔트리인지 확인합니다.
/// macOS에서 만든 ZIP의 `__MACOSX/` 및 `._파일명`(AppleDouble)은 제외합니다.
fn is_image_entry_name(name: &str) -> bool {
    let normalized = name.replace('\\', "/");
    let mut parts = normalized.split('/');
    if parts.any(|part| part == "__MACOSX") {
        return false;
    }
    let base = normalized.rsplit('/').next().unwrap_or("");
    if base.starts_with("._") {
        return false;
    }
    crate::scanner::is_image_path(Path::new(base))
}

/// 엔트리 이름을 안전한 상대 경로로 바꿉니다. (백슬래시 정규화, 경로 탈출 차단)
fn sanitize_rel_path(name: &str) -> Option<PathBuf> {
    let normalized = name.replace('\\', "/");
    let mut out = PathBuf::new();
    for part in normalized.split('/') {
        match part {
            "" | "." => {}
            ".." => return None,
            _ => out.push(part),
        }
    }
    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

fn dest_path(session_dir: &Path, seq: usize, rel: &Path) -> PathBuf {
    let file_name = rel
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    let mut dest = session_dir.to_path_buf();
    if let Some(parent) = rel.parent() {
        dest.push(parent);
    }
    dest.push(format!("{:06}_{}", seq + 1, file_name));
    dest
}

fn create_parent_dirs(dest: &Path) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 숫자 덩어리를 자연 순서로 비교합니다. (2.jpg < 10.jpg)
fn natural_cmp(a: &str, b: &str) -> Ordering {
    let a_chars: Vec<char> = a.chars().collect();
    let b_chars: Vec<char> = b.chars().collect();
    let (mut i, mut j) = (0usize, 0usize);
    while i < a_chars.len() && j < b_chars.len() {
        let (ca, cb) = (a_chars[i], b_chars[j]);
        if ca.is_ascii_digit() && cb.is_ascii_digit() {
            let start_a = i;
            while i < a_chars.len() && a_chars[i].is_ascii_digit() {
                i += 1;
            }
            let start_b = j;
            while j < b_chars.len() && b_chars[j].is_ascii_digit() {
                j += 1;
            }
            let num_a: String = a_chars[start_a..i].iter().collect();
            let num_b: String = b_chars[start_b..j].iter().collect();
            let trim_a = num_a.trim_start_matches('0');
            let trim_b = num_b.trim_start_matches('0');
            match trim_a.len().cmp(&trim_b.len()) {
                Ordering::Equal => match trim_a.cmp(trim_b) {
                    Ordering::Equal => continue,
                    other => return other,
                },
                other => return other,
            }
        } else {
            match ca.cmp(&cb) {
                Ordering::Equal => {
                    i += 1;
                    j += 1;
                }
                other => return other,
            }
        }
    }
    (a_chars.len() - i).cmp(&(b_chars.len() - j))
}

#[derive(Clone, Copy, PartialEq)]
enum Comp {
    Plain,
    Gz,
    Xz,
    Zst,
    Bz2,
}

enum Kind {
    Zip,
    SevenZ,
    Tar(Comp),
    Single(Comp),
}

/// 열 수 있는 아카이브 확장자인지 알려줍니다. (파일 연결/드래그앤드롭에서 사용)
pub(crate) fn is_archive_path(path: &Path) -> bool {
    classify(path).is_ok()
}

fn classify(path: &Path) -> Result<Kind, String> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let has_suffix = |suffix: &str| name.ends_with(suffix);
    if has_suffix(".tar.gz") || has_suffix(".tgz") {
        Ok(Kind::Tar(Comp::Gz))
    } else if has_suffix(".tar.xz") || has_suffix(".txz") {
        Ok(Kind::Tar(Comp::Xz))
    } else if has_suffix(".tar.zst") || has_suffix(".tzst") {
        Ok(Kind::Tar(Comp::Zst))
    } else if has_suffix(".tar.bz2") || has_suffix(".tbz2") || has_suffix(".tbz") {
        Ok(Kind::Tar(Comp::Bz2))
    } else if has_suffix(".tar") {
        Ok(Kind::Tar(Comp::Plain))
    } else if has_suffix(".7z") || has_suffix(".cb7") {
        Ok(Kind::SevenZ)
    } else if has_suffix(".zip") || has_suffix(".cbz") || has_suffix(".zipx") {
        Ok(Kind::Zip)
    } else if has_suffix(".gz") {
        Ok(Kind::Single(Comp::Gz))
    } else if has_suffix(".xz") {
        Ok(Kind::Single(Comp::Xz))
    } else if has_suffix(".zst") {
        Ok(Kind::Single(Comp::Zst))
    } else if has_suffix(".bz2") {
        Ok(Kind::Single(Comp::Bz2))
    } else {
        Err(format!("지원하지 않는 압축파일 형식입니다: {name}"))
    }
}

fn open_reader(file: File, comp: Comp) -> Result<Box<dyn Read + Send>, String> {
    let reader: Box<dyn Read + Send> = match comp {
        Comp::Plain => Box::new(io::BufReader::new(file)),
        Comp::Gz => Box::new(flate2::read::GzDecoder::new(file)),
        Comp::Xz => Box::new(xz2::read::XzDecoder::new(file)),
        Comp::Zst => Box::new(
            zstd::stream::read::Decoder::new(file).map_err(|e| e.to_string())?,
        ),
        Comp::Bz2 => Box::new(bzip2::read::BzDecoder::new(file)),
    };
    Ok(reader)
}

fn extract_zip(
    path: &Path,
    session_dir: &Path,
    password: Option<&str>,
    reporter: &mut Reporter,
) -> Result<(), String> {
    let had_password = password.map(|p| !p.is_empty()).unwrap_or(false);
    let pw_bytes: &[u8] = password.unwrap_or("").as_bytes();
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| map_password_err(e.to_string(), had_password))?;

    struct Meta {
        index: usize,
        raw_name: String,
        rel: PathBuf,
        size: u64,
        is_lzma: bool,
        encrypted: bool,
    }
    let mut metas: Vec<Meta> = Vec::new();
    for index in 0..archive.len() {
        // 암호화된 항목은 메타데이터를 읽을 때도 비밀번호가 필요합니다.
        let entry = archive
            .by_index_decrypt(index, pw_bytes)
            .map_err(|e| map_password_err(e.to_string(), had_password))?;
        if entry.is_dir() {
            continue;
        }
        let raw_name = entry.name().to_owned();
        if !is_image_entry_name(&raw_name) {
            continue;
        }
        let Some(rel) = sanitize_rel_path(&raw_name) else {
            continue;
        };
        metas.push(Meta {
            index,
            raw_name,
            rel,
            size: entry.size(),
            is_lzma: entry.compression() == zip::CompressionMethod::Lzma,
            encrypted: entry.encrypted(),
        });
    }
    metas.sort_by(|a, b| natural_cmp(&a.raw_name, &b.raw_name));
    if metas.is_empty() {
        return Err("압축파일 안에 이미지가 없습니다.".to_string());
    }
    reporter.total = metas.len();
    reporter.total_bytes = metas.iter().map(|m| m.size).sum();
    reporter.emit();

    for (seq, meta) in metas.iter().enumerate() {
        check_cancelled()?;
        reporter.current = meta.raw_name.clone();
        reporter.emit();
        let dest = dest_path(session_dir, seq, &meta.rel);
        create_parent_dirs(&dest)?;
        let mut out = File::create(&dest).map_err(|e| e.to_string())?;
        if meta.is_lzma && !meta.encrypted {
            // zip-rs의 LZMA 리더는 표준 ZIP LZMA 헤더(버전+속성)와 맞지 않아 직접 디코딩합니다.
            let mut raw = archive
                .by_index_raw(meta.index)
                .map_err(|e| map_password_err(e.to_string(), had_password))?;
            let mut header = [0u8; 9];
            raw.read_exact(&mut header)
                .map_err(|e| map_password_err(e.to_string(), had_password))?;
            let props_size = u16::from_le_bytes([header[2], header[3]]);
            if props_size != 5 {
                return Err(format!(
                    "지원하지 않는 ZIP LZMA 속성 크기입니다: {props_size}"
                ));
            }
            let dict_size = u32::from_le_bytes([header[5], header[6], header[7], header[8]]);
            let mut decoder = sevenz_rust::lzma::LZMAReader::new_with_props(
                raw,
                meta.size,
                header[4],
                dict_size,
                None,
            )
            .map_err(|e| e.to_string())?;
            copy_with_progress(&mut decoder, &mut out, reporter)
                .map_err(|e| map_password_err(e, had_password))?;
        } else {
            let mut entry = archive
                .by_index_decrypt(meta.index, pw_bytes)
                .map_err(|e| map_password_err(e.to_string(), had_password))?;
            copy_with_progress(&mut entry, &mut out, reporter)
                .map_err(|e| map_password_err(e, had_password))?;
        }
        reporter.done += 1;
        reporter.emit();
    }
    Ok(())
}

fn extract_7z(
    path: &Path,
    session_dir: &Path,
    password: Option<&str>,
    reporter: &mut Reporter,
) -> Result<(), String> {
    let pw_str = password.unwrap_or("");
    let had_password = !pw_str.is_empty();
    let map_err = |message: String| map_password_err(message, had_password);

    let mut reader = sevenz_rust::SevenZReader::open(path, pw_str.into())
        .map_err(|e| map_err(e.to_string()))?;

    let image_flags: Vec<bool> = reader
        .archive()
        .files
        .iter()
        .map(|e| e.has_stream() && !e.is_directory() && is_image_entry_name(e.name()))
        .collect();
    reporter.total = image_flags.iter().filter(|flag| **flag).count();
    reporter.total_bytes = reader
        .archive()
        .files
        .iter()
        .zip(image_flags.iter())
        .filter(|(_, is_img)| **is_img)
        .map(|(e, _)| e.size())
        .sum();
    if reporter.total == 0 {
        return Err("압축파일 안에 이미지가 없습니다.".to_string());
    }
    reporter.emit();

    let session = session_dir.to_path_buf();
    let mut file_index: usize = 0;
    let mut seq: usize = 0;
    let result = reader.for_each_entries(&mut |entry: &sevenz_rust::SevenZArchiveEntry, stream: &mut dyn Read| {
        let this_index = file_index;
        file_index += 1;
        if this_index >= image_flags.len() || !image_flags[this_index] {
            // 건너뛰는 엔트리도 solid 스트림 정렬을 위해 끝까지 읽어야 합니다.
            let mut sink = io::sink();
            io::copy(stream, &mut sink).map_err(|e| sevenz_rust::Error::other(e.to_string()))?;
            return Ok(true);
        }
        if CANCELLED.load(AtomicOrdering::SeqCst) {
            return Err(sevenz_rust::Error::other(ERR_CANCELLED.to_string()));
        }
        let raw_name = entry.name().to_owned();
        let rel = sanitize_rel_path(&raw_name)
            .ok_or_else(|| sevenz_rust::Error::other("잘못된 경로의 엔트리입니다".to_string()))?;
        reporter.current = raw_name;
        reporter.emit();
        let dest = dest_path(&session, seq, &rel);
        seq += 1;
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| sevenz_rust::Error::other(e.to_string()))?;
        }
        let mut out =
            File::create(&dest).map_err(|e| sevenz_rust::Error::other(e.to_string()))?;
        let mut buf = [0u8; 64 * 1024];
        loop {
            if CANCELLED.load(AtomicOrdering::SeqCst) {
                return Err(sevenz_rust::Error::other(ERR_CANCELLED.to_string()));
            }
            let read = stream
                .read(&mut buf)
                .map_err(|e| sevenz_rust::Error::other(e.to_string()))?;
            if read == 0 {
                break;
            }
            out.write_all(&buf[..read])
                .map_err(|e| sevenz_rust::Error::other(e.to_string()))?;
            reporter.done_bytes += read as u64;
            reporter.emit_maybe();
        }
        reporter.done += 1;
        reporter.emit();
        Ok(true)
    });
    match result {
        Ok(_) => Ok(()),
        Err(sevenz_rust::Error::PasswordRequired) => {
            Err(map_password_err("password required".to_string(), had_password))
        }
        Err(sevenz_rust::Error::MaybeBadPassword(_)) => {
            Err(map_password_err("password error".to_string(), had_password))
        }
        Err(e) => Err(map_err(e.to_string())),
    }
}

fn extract_tar(
    path: &Path,
    session_dir: &Path,
    comp: Comp,
    reporter: &mut Reporter,
) -> Result<(), String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let reader = open_reader(file, comp)?;
    let mut archive = tar::Archive::new(reader);
    let mut seq: usize = 0;
    let entries = archive
        .entries()
        .map_err(|e| e.to_string())?;
    for entry in entries {
        check_cancelled()?;
        let mut entry = entry.map_err(|e| e.to_string())?;
        if entry.header().entry_type().is_dir() {
            continue;
        }
        let raw_name = entry
            .path()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();
        let rel = if is_image_entry_name(&raw_name) {
            sanitize_rel_path(&raw_name)
        } else {
            None
        };
        let Some(rel) = rel else {
            // 건너뛰는 엔트리도 끝까지 읽어야 다음 엔트리 정렬이 맞습니다.
            io::copy(&mut entry, &mut io::sink()).map_err(|e| e.to_string())?;
            continue;
        };
        reporter.current = raw_name;
        reporter.emit();
        let dest = dest_path(session_dir, seq, &rel);
        seq += 1;
        create_parent_dirs(&dest)?;
        let mut out = File::create(&dest).map_err(|e| e.to_string())?;
        copy_with_progress(&mut entry, &mut out, reporter)?;
        reporter.done += 1;
        reporter.emit();
    }
    Ok(())
}

fn extract_single(
    path: &Path,
    session_dir: &Path,
    comp: Comp,
    reporter: &mut Reporter,
) -> Result<(), String> {
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    if !crate::scanner::is_image_path(Path::new(&stem)) {
        return Err("압축 해제된 파일이 지원 이미지 형식이 아닙니다.".to_string());
    }
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut reader = open_reader(file, comp)?;
    reporter.total = 1;
    reporter.current = stem.clone();
    reporter.emit();
    let dest = dest_path(session_dir, 0, Path::new(&stem));
    create_parent_dirs(&dest)?;
    let mut out = File::create(&dest).map_err(|e| e.to_string())?;
    copy_with_progress(&mut reader, &mut out, reporter)?;
    reporter.done = 1;
    reporter.emit();
    Ok(())
}

fn extract_to_session(
    app: AppHandle,
    path: &Path,
    session_dir: &Path,
    password: Option<String>,
) -> Result<(), String> {
    let archive_name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let mut reporter = Reporter::new(Some(app), archive_name);
    match classify(path)? {
        Kind::Zip => extract_zip(path, session_dir, password.as_deref(), &mut reporter),
        Kind::SevenZ => extract_7z(path, session_dir, password.as_deref(), &mut reporter),
        Kind::Tar(comp) => extract_tar(path, session_dir, comp, &mut reporter),
        Kind::Single(comp) => extract_single(path, session_dir, comp, &mut reporter),
    }
}

/// 아카이브를 임시 세션 폴더에 풀고 그 폴더 경로를 돌려줍니다.
/// 암호가 필요하면 `ARCHIVE_PASSWORD_REQUIRED`, 틀리면 `ARCHIVE_PASSWORD_INVALID`,
/// 취소되면 `ARCHIVE_CANCELLED` 오류를 돌려줍니다.
#[tauri::command]
pub async fn extract_archive(
    app: AppHandle,
    path: String,
    password: Option<String>,
) -> Result<String, String> {
    let archive_path = PathBuf::from(&path);
    if !archive_path.is_file() {
        return Err(format!("파일을 찾을 수 없습니다: {path}"));
    }
    classify(&archive_path)?;

    let cache_dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let sessions_root = cache_dir.join("archive-sessions");
    cleanup_sessions_in(&sessions_root);
    fs::create_dir_all(&sessions_root).map_err(|e| e.to_string())?;

    let stem_raw = archive_path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "archive".to_string());
    let stem: String = stem_raw
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .take(40)
        .collect();
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    let session_dir = sessions_root.join(format!("{}-{}-{}", stem, stamp, std::process::id()));
    fs::create_dir_all(&session_dir).map_err(|e| e.to_string())?;

    CANCELLED.store(false, AtomicOrdering::SeqCst);

    let app_for_task = app.clone();
    let session_for_task = session_dir.clone();
    let path_for_task = archive_path.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        extract_to_session(app_for_task, &path_for_task, &session_for_task, password)
    })
    .await;

    let outcome = match result {
        Ok(inner) => inner,
        Err(join_err) => Err(join_err.to_string()),
    };
    match outcome {
        Ok(()) => Ok(session_dir.to_string_lossy().into_owned()),
        Err(message) => {
            let _ = fs::remove_dir_all(&session_dir);
            Err(message)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn natural_order_numeric_chunks() {
        assert_eq!(natural_cmp("2.jpg", "10.jpg"), Ordering::Less);
        assert_eq!(natural_cmp("a10b", "a9b"), Ordering::Greater);
        assert_eq!(natural_cmp("001.jpg", "01.jpg"), Ordering::Equal);
    }

    #[test]
    fn sanitize_blocks_parent_escape() {
        assert_eq!(sanitize_rel_path("../evil.jpg"), None);
        assert_eq!(sanitize_rel_path("a/../../evil.jpg"), None);
        assert_eq!(
            sanitize_rel_path("folder\\sub\\001.jpg"),
            Some(PathBuf::from("folder/sub/001.jpg"))
        );
    }

    #[test]
    fn macos_appledouble_is_ignored() {
        assert!(!is_image_entry_name("__MACOSX/._001.jpg"));
        assert!(!is_image_entry_name("folder/._002.jpg"));
        assert!(is_image_entry_name("folder/002.jpg"));
    }

    #[test]
    fn dest_path_prefixes_sequence() {
        let dest = dest_path(Path::new("/tmp/session"), 2, Path::new("sub/003.jpg"));
        assert!(dest.ends_with("sub/000003_003.jpg"));
    }

    fn test_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or_default();
        let dir = std::env::temp_dir().join(format!(
            "sanda-view-archive-test-{}-{}-{}",
            label,
            std::process::id(),
            nanos
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("test dir");
        dir
    }

    fn test_reporter() -> Reporter {
        Reporter::new(None, "test-archive".to_string())
    }

    fn collected_files(root: &Path) -> Vec<PathBuf> {
        walkdir::WalkDir::new(root)
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_file())
            .map(|e| e.path().to_path_buf())
            .collect()
    }

    fn write_zip(path: &Path, entries: &[(&str, &[u8])], password: Option<&str>) {
        use std::io::Write as _;
        let file = File::create(path).unwrap();
        let mut writer = zip::ZipWriter::new(file);
        let mut options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        if let Some(pw) = password {
            options = options.with_aes_encryption(zip::AesMode::Aes256, pw);
        }
        for (name, data) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(data).unwrap();
        }
        writer.finish().unwrap();
    }

    #[test]
    fn extract_zip_natural_order_and_appledouble_skip() {
        let dir = test_dir("zip");
        let zip_path = dir.join("sample.cbz");
        write_zip(
            &zip_path,
            &[
                ("10.jpg", b"ten"),
                ("__MACOSX/._2.jpg", b"junk"),
                ("2.jpg", b"two"),
                ("sub/1.jpg", b"one-sub"),
                ("notes.txt", b"skip"),
            ],
            None,
        );
        let session = dir.join("out");
        fs::create_dir_all(&session).unwrap();
        extract_zip(&zip_path, &session, None, &mut test_reporter()).expect("zip extract");
        assert_eq!(fs::read_to_string(session.join("000001_2.jpg")).unwrap(), "two");
        assert_eq!(fs::read_to_string(session.join("000002_10.jpg")).unwrap(), "ten");
        assert_eq!(
            fs::read_to_string(session.join("sub/000003_1.jpg")).unwrap(),
            "one-sub"
        );
        let files = collected_files(&session);
        assert_eq!(files.len(), 3);
        assert!(files.iter().all(|p| !p.to_string_lossy().contains("._")));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extract_zip_password_flow() {
        let dir = test_dir("zip-pw");
        let zip_path = dir.join("secret.cbz");
        write_zip(&zip_path, &[("001.jpg", b"secret-page")], Some("secret123"));

        for (pw, expected) in [
            (None, ERR_PASSWORD_REQUIRED),
            (Some("wrong"), ERR_PASSWORD_INVALID),
        ] {
            let session = dir.join(format!("out-{}", expected));
            fs::create_dir_all(&session).unwrap();
            let err = extract_zip(&zip_path, &session, pw, &mut test_reporter())
                .expect_err("password must be required");
            assert_eq!(err, expected);
        }

        let session = dir.join("out-ok");
        fs::create_dir_all(&session).unwrap();
        extract_zip(&zip_path, &session, Some("secret123"), &mut test_reporter())
            .expect("correct password extracts");
        assert_eq!(
            fs::read_to_string(session.join("000001_001.jpg")).unwrap(),
            "secret-page"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extract_tar_gz_skips_non_images_and_continues() {
        let dir = test_dir("tar");
        let tar_path = dir.join("sample.tar.gz");
        {
            let file = File::create(&tar_path).unwrap();
            let encoder =
                flate2::write::GzEncoder::new(file, flate2::Compression::default());
            let mut builder = tar::Builder::new(encoder);
            for (name, data) in [
                ("001.jpg", &b"img1"[..]),
                ("notes.txt", &b"skip-me"[..]),
                ("002.jpg", &b"img2"[..]),
                ("__MACOSX/._002.jpg", &b"junk"[..]),
            ] {
                let mut header = tar::Header::new_gnu();
                header.set_size(data.len() as u64);
                header.set_mode(0o644);
                builder.append_data(&mut header, name, data).unwrap();
            }
            let encoder = builder.into_inner().unwrap();
            encoder.finish().unwrap();
        }
        let session = dir.join("out");
        fs::create_dir_all(&session).unwrap();
        extract_tar(&tar_path, &session, Comp::Gz, &mut test_reporter()).expect("tar extract");
        assert_eq!(fs::read_to_string(session.join("000001_001.jpg")).unwrap(), "img1");
        assert_eq!(fs::read_to_string(session.join("000002_002.jpg")).unwrap(), "img2");
        assert_eq!(collected_files(&session).len(), 2);
        let _ = fs::remove_dir_all(&dir);
    }

    fn write_7z(path: &Path, src: &Path, password: Option<&str>) {
        let mut writer = sevenz_rust::SevenZWriter::create(path).unwrap();
        if let Some(pw) = password {
            writer.set_encrypt_header(true);
            writer.set_content_methods(vec![
                sevenz_rust::AesEncoderOptions::new(pw.into()).into(),
                sevenz_rust::lzma::LZMA2Options::with_preset(6).into(),
            ]);
        }
        writer.push_source_path(src, |_| true).unwrap();
        writer.finish().unwrap();
    }

    fn make_7z_src(dir: &Path) -> PathBuf {
        let src = dir.join("src");
        fs::create_dir_all(src.join("sub")).unwrap();
        fs::write(src.join("1.jpg"), b"one").unwrap();
        fs::write(src.join("sub/2.jpg"), b"two").unwrap();
        fs::write(src.join("notes.txt"), b"skip").unwrap();
        src
    }

    fn extracted_contents(session: &Path) -> Vec<String> {
        let mut contents: Vec<String> = collected_files(session)
            .iter()
            .map(|p| fs::read_to_string(p).unwrap_or_default())
            .collect();
        contents.sort();
        contents
    }

    fn tar_bytes(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut builder = tar::Builder::new(Vec::new());
        for (name, data) in entries {
            let mut header = tar::Header::new_gnu();
            header.set_size(data.len() as u64);
            header.set_mode(0o644);
            builder.append_data(&mut header, name, *data).unwrap();
        }
        builder.finish().unwrap();
        builder.into_inner().unwrap()
    }

    fn write_compressed(path: &Path, comp: Comp, data: &[u8]) {
        use std::io::Write as _;
        let file = File::create(path).unwrap();
        match comp {
            Comp::Plain => {
                let mut file = file;
                file.write_all(data).unwrap();
            }
            Comp::Gz => {
                let mut encoder =
                    flate2::write::GzEncoder::new(file, flate2::Compression::default());
                encoder.write_all(data).unwrap();
                encoder.finish().unwrap();
            }
            Comp::Xz => {
                let mut encoder = xz2::write::XzEncoder::new(file, 6);
                encoder.write_all(data).unwrap();
                encoder.finish().unwrap();
            }
            Comp::Zst => {
                let mut encoder = zstd::stream::write::Encoder::new(file, 3).unwrap();
                encoder.write_all(data).unwrap();
                encoder.finish().unwrap();
            }
            Comp::Bz2 => {
                let mut encoder =
                    bzip2::write::BzEncoder::new(file, bzip2::Compression::default());
                encoder.write_all(data).unwrap();
                encoder.try_finish().unwrap();
            }
        }
    }

    #[test]
    fn extract_tar_all_variants() {
        let dir = test_dir("tar-all");
        let tar_data = tar_bytes(&[
            ("001.jpg", b"img1"),
            ("notes.txt", b"skip-me"),
            ("002.jpg", b"img2"),
        ]);
        for (comp, ext) in [
            (Comp::Plain, "tar"),
            (Comp::Gz, "tar.gz"),
            (Comp::Xz, "tar.xz"),
            (Comp::Zst, "tar.zst"),
            (Comp::Bz2, "tar.bz2"),
        ] {
            let tar_path = dir.join(format!("sample.{}", ext));
            write_compressed(&tar_path, comp, &tar_data);
            let session = dir.join(format!("out-{}", ext));
            fs::create_dir_all(&session).unwrap();
            extract_tar(&tar_path, &session, comp, &mut test_reporter())
                .unwrap_or_else(|e| panic!("tar variant {ext}: {e}"));
            assert_eq!(
                fs::read_to_string(session.join("000001_001.jpg")).unwrap(),
                "img1",
                "variant {ext}"
            );
            assert_eq!(
                fs::read_to_string(session.join("000002_002.jpg")).unwrap(),
                "img2",
                "variant {ext}"
            );
            assert_eq!(collected_files(&session).len(), 2, "variant {ext}");
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extract_single_gz_image() {
        use std::io::Write as _;
        let dir = test_dir("single");
        let gz_path = dir.join("001.jpg.gz");
        {
            let file = File::create(&gz_path).unwrap();
            let mut encoder =
                flate2::write::GzEncoder::new(file, flate2::Compression::default());
            encoder.write_all(b"single-image").unwrap();
            encoder.finish().unwrap();
        }
        let session = dir.join("out");
        fs::create_dir_all(&session).unwrap();
        extract_single(&gz_path, &session, Comp::Gz, &mut test_reporter())
            .expect("single gz extract");
        assert_eq!(
            fs::read_to_string(session.join("000001_001.jpg")).unwrap(),
            "single-image"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extract_zip_compression_methods() {
        use std::io::Write as _;
        let dir = test_dir("zip-methods");
        for (label, method) in [
            ("stored", zip::CompressionMethod::Stored),
            ("deflated", zip::CompressionMethod::Deflated),
            ("bzip2", zip::CompressionMethod::Bzip2),
            // LZMA 방식은 zip 크레이트 라이터가 쓰기를 지원하지 않아 아래 픽스처 테스트로 검증합니다.
            ("zstd", zip::CompressionMethod::Zstd),
        ] {
            let zip_path = dir.join(format!("method-{}.zip", label));
            {
                let file = File::create(&zip_path).unwrap();
                let mut writer = zip::ZipWriter::new(file);
                let options = zip::write::SimpleFileOptions::default()
                    .compression_method(method)
                    .large_file(true);
                writer.start_file("001.jpg", options).unwrap();
                writer.write_all(b"method-page").unwrap();
                writer.finish().unwrap();
            }
            let session = dir.join(format!("out-{}", label));
            fs::create_dir_all(&session).unwrap();
            extract_zip(&zip_path, &session, None, &mut test_reporter())
                .unwrap_or_else(|e| panic!("zip method {label}: {e}"));
            assert_eq!(
                fs::read_to_string(session.join("000001_001.jpg")).unwrap(),
                "method-page",
                "method {label}"
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extract_zip_lzma_method_fixture() {
        // Python zipfile(ZIP_LZMA)로 만든 픽스처입니다. (zip 크레이터는 LZMA 쓰기 미지원)
        let dir = test_dir("zip-lzma");
        let zip_path = dir.join("lzma.zip");
        fs::write(&zip_path, include_bytes!("../tests/fixtures/zip-lzma-method.zip")).unwrap();
        let session = dir.join("out");
        fs::create_dir_all(&session).unwrap();
        extract_zip(&zip_path, &session, None, &mut test_reporter()).expect("lzma zip extract");
        assert_eq!(
            fs::read_to_string(session.join("000001_001.jpg")).unwrap(),
            "lzma-method-page"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extract_7z_plain_and_encrypted() {
        let dir = test_dir("7z");
        let src = make_7z_src(&dir);

        let plain_path = dir.join("plain.7z");
        write_7z(&plain_path, &src, None);
        let session = dir.join("out-plain");
        fs::create_dir_all(&session).unwrap();
        extract_7z(&plain_path, &session, None, &mut test_reporter()).expect("7z extract");
        assert_eq!(extracted_contents(&session), vec!["one", "two"]);

        let secret_path = dir.join("secret.7z");
        write_7z(&secret_path, &src, Some("secret123"));
        for (pw, expected) in [
            (None, ERR_PASSWORD_REQUIRED),
            (Some("wrong"), ERR_PASSWORD_INVALID),
        ] {
            let session = dir.join(format!("out-{}", expected));
            fs::create_dir_all(&session).unwrap();
            let err = extract_7z(&secret_path, &session, pw, &mut test_reporter())
                .expect_err("7z password must be required");
            assert_eq!(err, expected, "password case: {:?}", pw);
        }
        let session = dir.join("out-ok");
        fs::create_dir_all(&session).unwrap();
        extract_7z(&secret_path, &session, Some("secret123"), &mut test_reporter())
            .expect("7z correct password extracts");
        assert_eq!(extracted_contents(&session), vec!["one", "two"]);
        let _ = fs::remove_dir_all(&dir);
    }
}
