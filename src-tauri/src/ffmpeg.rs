use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Local;
use regex::Regex;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;
use tokio::sync::{oneshot, Mutex};

use crate::bundled_ffmpeg;
use crate::langlive::LANGLIVE_USER_AGENT;
use crate::types::VideoFormat;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn apply_windows_no_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

pub fn sanitize_file_name(name: &str) -> String {
    let mut replaced = String::with_capacity(name.len());
    for ch in name.chars() {
        if matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
            replaced.push('_');
        } else {
            replaced.push(ch);
        }
    }
    let collapsed = replaced.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        "unknown".to_string()
    } else {
        collapsed
    }
}

pub fn format_timestamp_for_file() -> String {
    Local::now().format("%Y%m%d_%H%M%S").to_string()
}

pub fn parse_ffmpeg_duration_seconds(stderr_chunk: &str) -> Option<u64> {
    let re = Regex::new(r"time=(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?").ok()?;
    let caps = re.captures(stderr_chunk)?;
    let hours: u64 = caps.get(1)?.as_str().parse().ok()?;
    let minutes: u64 = caps.get(2)?.as_str().parse().ok()?;
    let seconds: u64 = caps.get(3)?.as_str().parse().ok()?;
    Some(hours * 3600 + minutes * 60 + seconds)
}

/// 將 stderr 位元組切成行。FFmpeg 的 `-stats` 進度列以 `\r` 結尾、錄製結束才輸出 `\n`，
/// 因此兩者都必須視為行尾，否則錄製期間收不到任何進度。
#[derive(Default)]
struct StderrLineSplitter {
    pending: Vec<u8>,
}

impl StderrLineSplitter {
    fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        let mut lines = Vec::new();
        for &byte in chunk {
            if byte == b'\r' || byte == b'\n' {
                lines.extend(self.finish());
            } else {
                self.pending.push(byte);
            }
        }
        lines
    }

    fn finish(&mut self) -> Option<String> {
        let line = String::from_utf8_lossy(&self.pending).trim().to_string();
        self.pending.clear();
        (!line.is_empty()).then_some(line)
    }
}

#[derive(Debug, Clone)]
pub struct BuildRecordArgsInput {
    pub stream_url: String,
    pub output_path: String,
    pub format: VideoFormat,
    pub segment_enabled: bool,
    pub segment_seconds: u64,
    pub proxy_url: Option<String>,
}

pub fn build_record_args(input: &BuildRecordArgsInput) -> Vec<String> {
    let mut args = vec![
        "-y".to_string(),
        "-loglevel".to_string(),
        "warning".to_string(),
        "-stats".to_string(),
        "-headers".to_string(),
        "referer: https://www.lang.live\r\n".to_string(),
        "-user_agent".to_string(),
        LANGLIVE_USER_AGENT.to_string(),
        "-reconnect".to_string(),
        "1".to_string(),
        "-reconnect_streamed".to_string(),
        "1".to_string(),
        "-reconnect_delay_max".to_string(),
        "5".to_string(),
        "-rw_timeout".to_string(),
        "15000000".to_string(),
    ];

    if let Some(proxy) = input
        .proxy_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        args.push("-http_proxy".to_string());
        args.push(proxy.to_string());
    }

    args.push("-i".to_string());
    args.push(input.stream_url.clone());

    match input.format {
        VideoFormat::MP3 => {
            args.extend([
                "-vn".to_string(),
                "-c:a".to_string(),
                "libmp3lame".to_string(),
                "-q:a".to_string(),
                "2".to_string(),
            ]);
        }
        VideoFormat::M4A => {
            args.extend(["-vn".to_string(), "-c:a".to_string(), "copy".to_string()]);
        }
        _ => {
            args.extend([
                "-c:v".to_string(),
                "copy".to_string(),
                "-c:a".to_string(),
                "copy".to_string(),
            ]);
        }
    }

    if input.segment_enabled && input.segment_seconds >= 60 {
        let seg_fmt = match input.format {
            VideoFormat::TS => "mpegts",
            VideoFormat::MP4 => "mp4",
            VideoFormat::FLV => "flv",
            VideoFormat::MKV => "matroska",
            VideoFormat::MP3 => "mp3",
            VideoFormat::M4A => "ipod",
        };
        args.extend([
            "-f".to_string(),
            "segment".to_string(),
            "-segment_time".to_string(),
            input.segment_seconds.to_string(),
            "-segment_format".to_string(),
            seg_fmt.to_string(),
            "-reset_timestamps".to_string(),
            "1".to_string(),
            "-strftime".to_string(),
            "1".to_string(),
            input.output_path.clone(),
        ]);
        return args;
    }

    match input.format {
        VideoFormat::TS => args.extend(["-f".to_string(), "mpegts".to_string()]),
        VideoFormat::MP4 => args.extend(["-movflags".to_string(), "+faststart".to_string()]),
        VideoFormat::FLV => args.extend(["-f".to_string(), "flv".to_string()]),
        VideoFormat::MKV => args.extend(["-f".to_string(), "matroska".to_string()]),
        VideoFormat::MP3 | VideoFormat::M4A => {}
    }

    args.push(input.output_path.clone());
    args
}

pub fn build_remux_args(input_ts_path: &str, output_mp4_path: &str) -> Vec<String> {
    vec![
        "-y".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-i".to_string(),
        input_ts_path.to_string(),
        "-c".to_string(),
        "copy".to_string(),
        "-movflags".to_string(),
        "+faststart".to_string(),
        output_mp4_path.to_string(),
    ]
}

/// 在 blocking 執行緒解析路徑；單檔版首次使用時需解出內嵌的 FFmpeg。
async fn resolve_ffmpeg_binary_async(configured_path: &str) -> String {
    let configured = configured_path.to_string();
    tokio::task::spawn_blocking(move || resolve_ffmpeg_binary(&configured))
        .await
        .unwrap_or_else(|_| "ffmpeg".to_string())
}

/// 偵測順序：自訂路徑 → 內嵌 FFmpeg → 主程式旁的 FFmpeg → 系統 `PATH`。
pub fn resolve_ffmpeg_binary(configured_path: &str) -> String {
    let trimmed = configured_path.trim();
    if !trimmed.is_empty()
        && !trimmed.eq_ignore_ascii_case("ffmpeg")
        && !trimmed.eq_ignore_ascii_case("auto")
    {
        return trimmed.to_string();
    }

    if let Some(Ok(path)) = bundled_ffmpeg::ensure() {
        return path.to_string_lossy().to_string();
    }

    let exe_name = if cfg!(windows) {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    };

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(exe_dir) = current_exe.parent() {
            candidates.push(exe_dir.join("ffmpeg").join(exe_name));
            candidates.push(exe_dir.join("resources").join("ffmpeg").join(exe_name));
            candidates.push(exe_dir.join(exe_name));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("build").join("ffmpeg").join(exe_name));
        candidates.push(cwd.join("..").join("build").join("ffmpeg").join(exe_name));
    }

    for candidate in candidates {
        if candidate.is_file() {
            return candidate.to_string_lossy().to_string();
        }
    }

    "ffmpeg".to_string()
}

#[derive(Debug, Clone)]
pub struct FfmpegCheckResult {
    pub available: bool,
    pub version: Option<String>,
    pub error: Option<String>,
}

pub async fn check_ffmpeg(ffmpeg_path: &str) -> FfmpegCheckResult {
    let bin = resolve_ffmpeg_binary_async(ffmpeg_path).await;
    let mut cmd = Command::new(&bin);
    cmd.arg("-version")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    apply_windows_no_window(&mut cmd);

    match cmd.output().await {
        Ok(output) => {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let first_line = stdout
                    .lines()
                    .next()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("ffmpeg available")
                    .to_string();
                FfmpegCheckResult {
                    available: true,
                    version: Some(first_line),
                    error: None,
                }
            } else {
                let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                let code = output.status.code().unwrap_or(-1);
                FfmpegCheckResult {
                    available: false,
                    version: None,
                    error: Some(if stderr.is_empty() {
                        format!("FFmpeg 檢測失敗（退出碼 {code}）")
                    } else {
                        stderr
                    }),
                }
            }
        }
        Err(err) => {
            let bundled_error = tokio::task::spawn_blocking(bundled_ffmpeg::ensure)
                .await
                .ok()
                .flatten()
                .and_then(Result::err);
            FfmpegCheckResult {
                available: false,
                version: None,
                error: Some(
                    bundled_error.unwrap_or_else(|| format!("找不到 FFmpeg（{bin}）：{err}")),
                ),
            }
        }
    }
}

pub async fn remux_ts_to_mp4(
    ffmpeg_path: &str,
    input_ts_path: &Path,
    delete_source: bool,
) -> Result<String, String> {
    let bin = resolve_ffmpeg_binary_async(ffmpeg_path).await;
    let input_str = input_ts_path.to_string_lossy().to_string();
    let output_path = input_ts_path.with_extension("mp4");
    let output_str = output_path.to_string_lossy().to_string();
    let args = build_remux_args(&input_str, &output_str);

    let mut cmd = Command::new(&bin);
    cmd.args(&args)
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    apply_windows_no_window(&mut cmd);

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("啟動 FFmpeg 轉檔失敗：{e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let code = output.status.code().unwrap_or(-1);
        return Err(if stderr.is_empty() {
            format!("TS 轉 MP4 失敗（退出碼 {code}）")
        } else {
            stderr
        });
    }

    if delete_source && input_ts_path.exists() {
        let _ = tokio::fs::remove_file(input_ts_path).await;
    }

    Ok(output_str)
}

pub struct RecordingHandle {
    pub output_folder: String,
    pub output_path: String,
    pub is_segmented: bool,
    stop_tx: Mutex<Option<oneshot::Sender<()>>>,
    done_rx: Mutex<Option<oneshot::Receiver<()>>>,
}

impl RecordingHandle {
    pub async fn stop(&self) {
        if let Some(tx) = self.stop_tx.lock().await.take() {
            let _ = tx.send(());
        }
        if let Some(rx) = self.done_rx.lock().await.take() {
            let _ = rx.await;
        }
    }
}

pub struct StartRecordingOptions {
    pub ffmpeg_path: String,
    pub stream_url: String,
    pub output_dir: String,
    pub output_folder: Option<String>,
    pub anchor_name: String,
    pub room_id: String,
    pub format: VideoFormat,
    pub segment_enabled: bool,
    pub segment_seconds: u64,
    pub proxy_url: Option<String>,
}

/// `on_exit` 會在 `RecordingHandle::stop()` 返回之前執行完畢，
/// 呼叫端可在其中同步登記後續工作（例如轉檔），確保結束程式時不會遺漏。
pub async fn start_ffmpeg_recording<FP, FS, FE>(
    options: StartRecordingOptions,
    on_progress: FP,
    on_stderr: FS,
    on_exit: FE,
) -> Result<Arc<RecordingHandle>, String>
where
    FP: Fn(u64, u64) + Send + Sync + 'static,
    FS: Fn(String) + Send + Sync + 'static,
    FE: FnOnce(Option<i32>, bool, String) + Send + 'static,
{
    let safe_anchor = sanitize_file_name(&options.anchor_name);
    let output_folder = options
        .output_folder
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            Path::new(&options.output_dir)
                .join(format!("{safe_anchor}_{}", options.room_id))
                .to_string_lossy()
                .to_string()
        });

    tokio::fs::create_dir_all(&output_folder)
        .await
        .map_err(|e| format!("建立錄影資料夾失敗：{e}"))?;

    let ext = options.format.extension();
    let is_segmented = options.segment_enabled && options.segment_seconds >= 60;
    let file_name = if is_segmented {
        format!("%Y%m%d_%H%M%S_{safe_anchor}.{ext}")
    } else {
        format!("{}_{safe_anchor}.{ext}", format_timestamp_for_file())
    };
    let output_path = Path::new(&output_folder)
        .join(file_name)
        .to_string_lossy()
        .to_string();

    let bin = resolve_ffmpeg_binary_async(&options.ffmpeg_path).await;
    let args = build_record_args(&BuildRecordArgsInput {
        stream_url: options.stream_url,
        output_path: output_path.clone(),
        format: options.format,
        segment_enabled: is_segmented,
        segment_seconds: options.segment_seconds,
        proxy_url: options.proxy_url,
    });

    let mut cmd = Command::new(&bin);
    cmd.args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    apply_windows_no_window(&mut cmd);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("啟動 FFmpeg 錄製失敗：{e}"))?;

    let mut stdin = child.stdin.take();
    let stderr = child.stderr.take();
    let stopped_manually = Arc::new(AtomicBool::new(false));
    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let (done_tx, done_rx) = oneshot::channel::<()>();

    let output_path_for_stat = output_path.clone();
    let on_progress = Arc::new(on_progress);
    let on_stderr = Arc::new(on_stderr);

    if let Some(stderr_stream) = stderr {
        let on_progress_c = Arc::clone(&on_progress);
        let on_stderr_c = Arc::clone(&on_stderr);
        tokio::spawn(async move {
            let mut stderr_stream = stderr_stream;
            let mut splitter = StderrLineSplitter::default();
            let mut chunk = [0u8; 4096];
            let mut last_stat: Option<Instant> = None;
            loop {
                let (lines, eof) = match stderr_stream.read(&mut chunk).await {
                    Ok(0) | Err(_) => (splitter.finish().into_iter().collect(), true),
                    Ok(n) => (splitter.push(&chunk[..n]), false),
                };
                for line in lines {
                    if let Some(dur) = parse_ffmpeg_duration_seconds(&line) {
                        if last_stat.map_or(true, |t| t.elapsed() >= Duration::from_millis(1500)) {
                            last_stat = Some(Instant::now());
                            let size = if !is_segmented {
                                tokio::fs::metadata(&output_path_for_stat)
                                    .await
                                    .map(|m| m.len())
                                    .unwrap_or(0)
                            } else {
                                0
                            };
                            on_progress_c(dur, size);
                        }
                    } else if !line.starts_with("frame=") && !line.starts_with("size=") {
                        on_stderr_c(line);
                    }
                }
                if eof {
                    break;
                }
            }
        });
    }

    let stopped_flag = Arc::clone(&stopped_manually);
    let output_path_for_exit = output_path.clone();
    tokio::spawn(async move {
        let exit_code: Option<i32> = tokio::select! {
            status = child.wait() => {
                status.ok().and_then(|s| s.code())
            }
            _ = stop_rx => {
                stopped_flag.store(true, Ordering::SeqCst);
                if let Some(mut s) = stdin.take() {
                    let _ = s.write_all(b"q\n").await;
                    let _ = s.flush().await;
                }
                match tokio::time::timeout(Duration::from_secs(6), child.wait()).await {
                    Ok(Ok(status)) => status.code(),
                    Ok(Err(_)) => None,
                    Err(_) => {
                        let _ = child.kill().await;
                        child.wait().await.ok().and_then(|s| s.code())
                    }
                }
            }
        };

        let manual = stopped_flag.load(Ordering::SeqCst);
        on_exit(exit_code, manual, output_path_for_exit);
        let _ = done_tx.send(());
    });

    Ok(Arc::new(RecordingHandle {
        output_folder,
        output_path,
        is_segmented,
        stop_tx: Mutex::new(Some(stop_tx)),
        done_rx: Mutex::new(Some(done_rx)),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_windows_illegal_chars() {
        assert_eq!(sanitize_file_name("主播:A/B*C?"), "主播_A_B_C_");
        assert_eq!(sanitize_file_name("   "), "unknown");
    }

    #[test]
    fn parses_ffmpeg_progress_duration() {
        let line = "frame= 1200 fps= 30 q=-1.0 size=   12345kB time=01:02:03.45 bitrate=2500kbits/s";
        assert_eq!(parse_ffmpeg_duration_seconds(line), Some(3723));
        assert_eq!(parse_ffmpeg_duration_seconds("no duration here"), None);
    }

    #[test]
    fn builds_ts_and_segmented_and_proxy_args() {
        let args = build_record_args(&BuildRecordArgsInput {
            stream_url: "https://cdn.lang.live/live.m3u8".to_string(),
            output_path: "D:\\rec\\test.ts".to_string(),
            format: VideoFormat::TS,
            segment_enabled: false,
            segment_seconds: 1800,
            proxy_url: Some("http://127.0.0.1:7890".to_string()),
        });
        assert!(args.contains(&"referer: https://www.lang.live\r\n".to_string()));
        assert!(args.contains(&"-http_proxy".to_string()));
        assert!(args.contains(&"mpegts".to_string()));

        let seg_args = build_record_args(&BuildRecordArgsInput {
            stream_url: "https://cdn.lang.live/live.m3u8".to_string(),
            output_path: "D:\\rec\\%Y%m%d.ts".to_string(),
            format: VideoFormat::TS,
            segment_enabled: true,
            segment_seconds: 600,
            proxy_url: None,
        });
        assert!(seg_args.contains(&"segment".to_string()));
        assert!(seg_args.contains(&"-strftime".to_string()));
    }

    #[test]
    fn builds_remux_args() {
        let args = build_remux_args("a.ts", "a.mp4");
        assert!(args.contains(&"+faststart".to_string()));
        assert!(args.contains(&"copy".to_string()));
    }

    #[test]
    fn splits_progress_on_carriage_return() {
        let mut splitter = StderrLineSplitter::default();
        assert!(splitter.push(b"frame=1 time=00:00:0").is_empty());
        assert_eq!(
            splitter.push(b"1.00 speed=1x\rframe=2 time=00:00:02.00"),
            vec!["frame=1 time=00:00:01.00 speed=1x"]
        );
        assert_eq!(
            splitter.push(b"\r\nwarning\n"),
            vec!["frame=2 time=00:00:02.00", "warning"]
        );
        assert_eq!(splitter.finish(), None);
    }
}
