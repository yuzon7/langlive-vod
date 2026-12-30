pub fn build_autolaunch_command(exe_path: &str) -> String {
    format!("\"{exe_path}\" --autostart")
}

/// 開啟或關閉開機自啟動；同時移除 v1 留下的項目，避免兩版一起啟動並重複錄製。
pub fn apply_launch_at_login(enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        registry::RunEntries::current_user()?.apply(enabled, &current_command()?)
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
        registry::RunEntries::current_user().is_ok_and(|e| e.is_enabled())
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// 啟動時呼叫：接手 v1 的自啟動設定，並在 exe 換位置或改名後更新路徑。
pub fn sync_on_startup() -> Result<(), String> {
    #[cfg(all(windows, not(debug_assertions)))]
    {
        registry::RunEntries::current_user()?.sync(&current_command()?)
    }
    #[cfg(not(all(windows, not(debug_assertions))))]
    {
        Ok(())
    }
}

#[cfg(windows)]
fn current_command() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| format!("無法取得目前執行檔路徑：{e}"))?;
    Ok(build_autolaunch_command(&exe.to_string_lossy()))
}

#[cfg(windows)]
mod registry {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_ALL_ACCESS};
    use winreg::RegKey;

    const CURRENT_VERSION: &str = r"Software\Microsoft\Windows\CurrentVersion";
    const VALUE_NAME: &str = "LangLiveVOD";
    /// v1（Electron）以 AppUserModelId 作為登錄值名稱。
    const LEGACY_VALUE_NAMES: [&str; 2] = ["落日錄播 · LangLive VOD", "com.yuzon7.langlive-vod"];

    pub struct RunEntries {
        run: RegKey,
        /// 工作管理員「啟動應用程式」的開關狀態；不存在代表從未停用過。
        approved: Option<RegKey>,
    }

    impl RunEntries {
        pub fn current_user() -> Result<Self, String> {
            Self::open(CURRENT_VERSION)
        }

        fn open(base: &str) -> Result<Self, String> {
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            let (run, _) = hkcu
                .create_subkey(format!(r"{base}\Run"))
                .map_err(|e| format!("無法開啟開機自啟動登錄檔：{e}"))?;
            let approved = hkcu
                .open_subkey_with_flags(
                    format!(r"{base}\Explorer\StartupApproved\Run"),
                    KEY_ALL_ACCESS,
                )
                .ok();
            Ok(Self { run, approved })
        }

        fn has_command(&self, name: &str) -> bool {
            self.run
                .get_value::<String, _>(name)
                .is_ok_and(|v| !v.trim().is_empty())
        }

        /// 工作管理員停用的項目，第一個位元組為奇數。
        fn disabled_in_task_manager(&self, name: &str) -> bool {
            self.approved
                .as_ref()
                .and_then(|k| k.get_raw_value(name).ok())
                .and_then(|v| v.bytes.first().copied())
                .is_some_and(|b| b & 1 == 1)
        }

        pub fn is_enabled(&self) -> bool {
            self.has_command(VALUE_NAME)
        }

        fn write(&self, command: &str) -> Result<(), String> {
            self.run
                .set_value(VALUE_NAME, &command)
                .map_err(|e| format!("寫入開機自啟動登錄檔失敗：{e}"))
        }

        fn remove(&self, name: &str) {
            let _ = self.run.delete_value(name);
            if let Some(approved) = &self.approved {
                let _ = approved.delete_value(name);
            }
        }

        pub fn apply(&self, enabled: bool, command: &str) -> Result<(), String> {
            if enabled {
                self.write(command)?;
            } else {
                self.remove(VALUE_NAME);
            }
            LEGACY_VALUE_NAMES.iter().for_each(|name| self.remove(name));
            Ok(())
        }

        #[cfg_attr(debug_assertions, allow(dead_code))]
        pub fn sync(&self, command: &str) -> Result<(), String> {
            let legacy_enabled = LEGACY_VALUE_NAMES
                .iter()
                .any(|name| self.has_command(name) && !self.disabled_in_task_manager(name));
            // 寫入成功才移除舊項目，失敗時保留原本的自啟動。
            if self.is_enabled() || legacy_enabled {
                self.write(command)?;
            }
            LEGACY_VALUE_NAMES.iter().for_each(|name| self.remove(name));
            Ok(())
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use winreg::enums::RegType;
        use winreg::RegValue;

        /// 在獨立的測試機碼操作，不碰真正的自啟動設定。
        fn with_entries(test: impl FnOnce(&RunEntries)) {
            let base = format!(r"Software\LangLiveVOD-test-{}", uuid::Uuid::new_v4());
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            hkcu.create_subkey(format!(r"{base}\Explorer\StartupApproved\Run"))
                .unwrap();
            test(&RunEntries::open(&base).unwrap());
            hkcu.delete_subkey_all(&base).unwrap();
        }

        fn command(entries: &RunEntries) -> Option<String> {
            entries.run.get_value(VALUE_NAME).ok()
        }

        fn set_approved(entries: &RunEntries, name: &str, first_byte: u8) {
            let mut bytes = vec![0u8; 12];
            bytes[0] = first_byte;
            let value = RegValue {
                vtype: RegType::REG_BINARY,
                bytes: bytes.into(),
            };
            entries.approved.as_ref().unwrap().set_raw_value(name, &value).unwrap();
        }

        #[test]
        fn sync_takes_over_enabled_v1_entry() {
            with_entries(|e| {
                e.run.set_value(LEGACY_VALUE_NAMES[0], &"v1.exe").unwrap();
                set_approved(e, LEGACY_VALUE_NAMES[0], 2);
                e.sync("v2").unwrap();
                assert_eq!(command(e).as_deref(), Some("v2"));
                assert!(!e.has_command(LEGACY_VALUE_NAMES[0]));
                assert!(e.approved.as_ref().unwrap().get_raw_value(LEGACY_VALUE_NAMES[0]).is_err());
            });
        }

        #[test]
        fn sync_respects_v1_entry_disabled_in_task_manager() {
            with_entries(|e| {
                e.run.set_value(LEGACY_VALUE_NAMES[1], &"v1.exe").unwrap();
                set_approved(e, LEGACY_VALUE_NAMES[1], 3);
                e.sync("v2").unwrap();
                assert_eq!(command(e), None);
                assert!(!e.has_command(LEGACY_VALUE_NAMES[1]));
            });
        }

        #[test]
        fn sync_updates_path_but_never_enables_by_itself() {
            with_entries(|e| {
                e.sync("new").unwrap();
                assert!(!e.is_enabled());
                e.apply(true, "old").unwrap();
                e.sync("new").unwrap();
                assert_eq!(command(e).as_deref(), Some("new"));
            });
        }

        #[test]
        fn turning_off_removes_v1_entries_too() {
            with_entries(|e| {
                e.run.set_value(LEGACY_VALUE_NAMES[0], &"v1.exe").unwrap();
                e.apply(true, "v2").unwrap();
                assert!(!e.has_command(LEGACY_VALUE_NAMES[0]));
                e.apply(false, "v2").unwrap();
                assert!(!e.is_enabled());
            });
        }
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
