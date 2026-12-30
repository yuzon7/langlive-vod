fn main() {
    #[cfg(feature = "embed-ffmpeg")]
    embed_ffmpeg();

    tauri_build::build()
}

/// 壓縮 FFmpeg 供 `bundled_ffmpeg.rs` 內嵌。來源預設為 `build/ffmpeg/ffmpeg.exe`。
#[cfg(feature = "embed-ffmpeg")]
fn embed_ffmpeg() {
    use sha2::{Digest, Sha256};
    use std::path::PathBuf;

    println!("cargo:rerun-if-env-changed=LANGLIVE_FFMPEG_EXE");
    let source = std::env::var_os("LANGLIVE_FFMPEG_EXE")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("../build/ffmpeg/ffmpeg.exe"));
    println!("cargo:rerun-if-changed={}", source.display());

    let raw = std::fs::read(&source).unwrap_or_else(|e| {
        panic!("找不到要內嵌的 FFmpeg（{}）：{e}；請先執行 npm run prepare:ffmpeg", source.display())
    });
    let hash: String = Sha256::digest(&raw).iter().map(|b| format!("{b:02x}")).collect();
    let packed = zstd::encode_all(raw.as_slice(), 19).expect("壓縮 FFmpeg 失敗");

    let out = PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("ffmpeg.zst");
    std::fs::write(out, packed).expect("寫入壓縮後的 FFmpeg 失敗");
    println!("cargo:rustc-env=LANGLIVE_FFMPEG_SHA256={hash}");
}
