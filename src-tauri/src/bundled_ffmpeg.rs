//! 單檔發布版內嵌的 FFmpeg（feature `embed-ffmpeg`）。
//! 首次使用時解到 `%LOCALAPPDATA%\langlive-vod\ffmpeg\<雜湊>\ffmpeg.exe`，之後直接沿用。

use std::path::{Path, PathBuf};

/// 回傳可用的內嵌 FFmpeg 路徑；未啟用內嵌時為 `None`。會阻塞，請在 blocking 執行緒呼叫。
pub fn ensure() -> Option<Result<PathBuf, String>> {
    #[cfg(feature = "embed-ffmpeg")]
    {
        let base = dirs::data_local_dir()?.join("langlive-vod").join("ffmpeg");
        Some(embedded::ensure_in(&base))
    }
    #[cfg(not(feature = "embed-ffmpeg"))]
    {
        None
    }
}

/// 將內嵌的 FFmpeg 解到指定資料夾，供打包流程核對內容。
pub fn extract_to(dir: &Path) -> Result<PathBuf, String> {
    #[cfg(feature = "embed-ffmpeg")]
    {
        embedded::ensure_in(dir)
    }
    #[cfg(not(feature = "embed-ffmpeg"))]
    {
        let _ = dir;
        Err("此版本未內嵌 FFmpeg".to_string())
    }
}

#[cfg(feature = "embed-ffmpeg")]
mod embedded {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::sync::{Mutex, PoisonError};

    const PACKED: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/ffmpeg.zst"));
    const SHA256: &str = env!("LANGLIVE_FFMPEG_SHA256");
    const NOTICE: &str = "FFmpeg 是獨立程式，不屬於 LangLive VOD 的 MIT 授權範圍，採 GPL v3 授權。\r\n\
執行檔來源：https://www.gyan.dev/ffmpeg/builds/\r\n\
FFmpeg 原始碼：https://ffmpeg.org/download.html\r\n\
授權全文：https://www.gnu.org/licenses/gpl-3.0.html\r\n";

    /// 本次執行已驗證過的路徑，避免每次檢查都重算雜湊。
    static VERIFIED: Mutex<Option<PathBuf>> = Mutex::new(None);

    fn is_valid(path: &Path) -> bool {
        std::fs::read(path).is_ok_and(|raw| {
            let hash: String = Sha256::digest(&raw).iter().map(|b| format!("{b:02x}")).collect();
            hash == SHA256
        })
    }

    pub fn ensure_in(base: &Path) -> Result<PathBuf, String> {
        let dir = base.join(&SHA256[..16]);
        let target = dir.join("ffmpeg.exe");

        let mut verified = VERIFIED.lock().unwrap_or_else(PoisonError::into_inner);
        if verified.as_deref() == Some(target.as_path()) && target.is_file() {
            return Ok(target);
        }
        if !is_valid(&target) {
            extract(&dir, &target).map_err(|e| format!("解出內建 FFmpeg 失敗：{e}"))?;
            remove_other_versions(base, &dir);
        }
        *verified = Some(target.clone());
        Ok(target)
    }

    fn extract(dir: &Path, target: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        // 先寫暫存檔再改名，中途被關閉也不會留下不完整的 ffmpeg.exe。
        let tmp = dir.join(format!("ffmpeg.{}.tmp", std::process::id()));
        let result = zstd::decode_all(PACKED)
            .and_then(|raw| std::fs::write(&tmp, raw))
            .and_then(|()| std::fs::rename(&tmp, target));
        if result.is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
        result?;
        let _ = std::fs::write(dir.join("FFMPEG-LICENSE.txt"), NOTICE);
        Ok(())
    }

    /// 更新後清掉舊版 FFmpeg；仍在使用的檔案刪不掉，下次再試即可。
    fn remove_other_versions(base: &Path, keep: &Path) {
        let Ok(entries) = std::fs::read_dir(base) else {
            return;
        };
        for path in entries.flatten().map(|e| e.path()) {
            let is_version_dir = path.file_name().and_then(|n| n.to_str()).is_some_and(|n| {
                n.len() == 16 && n.bytes().all(|b| b.is_ascii_hexdigit())
            });
            if path != keep && is_version_dir {
                let _ = std::fs::remove_dir_all(path);
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn extracts_repairs_and_cleans_old_versions() {
            let base = std::env::temp_dir().join(format!("langlive-ff-{}", uuid::Uuid::new_v4()));
            let old = base.join("0123456789abcdef");
            let unrelated = base.join("keep-me");
            std::fs::create_dir_all(&old).unwrap();
            std::fs::create_dir_all(&unrelated).unwrap();

            let path = ensure_in(&base).unwrap();
            assert!(is_valid(&path));
            assert!(!old.exists());
            assert!(unrelated.exists());

            // 檔案損毀後，重新啟動會自動修復。
            std::fs::write(&path, b"broken").unwrap();
            *VERIFIED.lock().unwrap() = None;
            assert!(is_valid(&ensure_in(&base).unwrap()));

            // 執行期間被刪除（例如防毒隔離）也會重新解出。
            std::fs::remove_file(&path).unwrap();
            assert!(is_valid(&ensure_in(&base).unwrap()));

            std::fs::remove_dir_all(&base).unwrap();
        }
    }
}
