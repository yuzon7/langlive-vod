#[cfg(windows)]
const RUN_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(windows)]
const VALUE_NAME: &str = "LangLiveVOD";

pub fn build_autolaunch_command(exe_path: &str) -> String {
    format!("\"{exe_path}\" --autostart")
}

pub fn apply_launch_at_login(enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (run_key, _) = hkcu
            .create_subkey(RUN_KEY_PATH)
            .map_err(|e| format!("無法開啟開機自啟動登錄檔：{e}"))?;

        if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("無法取得目前執行檔路徑：{e}"))?;
            let cmd = build_autolaunch_command(&exe.to_string_lossy());
            run_key
                .set_value(VALUE_NAME, &cmd)
                .map_err(|e| format!("寫入開機自啟動登錄檔失敗：{e}"))?;
        } else {
            let _ = run_key.delete_value(VALUE_NAME);
        }
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = enabled;
        Ok(())
    }
}

pub fn get_launch_at_login_status() -> bool {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let Ok(run_key) = hkcu.open_subkey(RUN_KEY_PATH) else {
            return false;
        };
        let value: Result<String, _> = run_key.get_value(VALUE_NAME);
        value.map(|v| !v.trim().is_empty()).unwrap_or(false)
    }

    #[cfg(not(windows))]
    {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_quoted_autostart_command() {
        let cmd = build_autolaunch_command(r"D:\Apps\LangLive VOD\落日錄播.exe");
        assert_eq!(cmd, r#""D:\Apps\LangLive VOD\落日錄播.exe" --autostart"#);
    }
}
