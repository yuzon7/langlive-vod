use std::path::Path;
use sysinfo::Disks;

pub fn get_free_disk_space_gb(target_path: &str) -> f64 {
    let path = Path::new(target_path);
    let canonical = if path.exists() {
        std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
    } else {
        path.to_path_buf()
    };

    let target_str = canonical.to_string_lossy().to_lowercase();
    let target_clean = target_str.trim_start_matches(r"\\?\");

    let disks = Disks::new_with_refreshed_list();
    let mut best_match_len = 0usize;
    let mut best_available: Option<u64> = None;

    for disk in &disks {
        let mount = disk.mount_point().to_string_lossy().to_lowercase();
        let mount_clean = mount.trim_start_matches(r"\\?\");
        if target_clean.starts_with(mount_clean) && mount_clean.len() >= best_match_len {
            best_match_len = mount_clean.len();
            best_available = Some(disk.available_space());
        }
    }

    let bytes = best_available.unwrap_or_else(|| {
        disks
            .iter()
            .next()
            .map(|d| d.available_space())
            .unwrap_or(0)
    });

    let gb = bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    (gb * 10.0).round() / 10.0
}

pub fn is_disk_space_sufficient(free_disk_gb: f64, min_disk_space_gb: f64) -> bool {
    if min_disk_space_gb <= 0.0 {
        return true;
    }
    free_disk_gb >= min_disk_space_gb
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_disk_threshold() {
        assert!(is_disk_space_sufficient(10.5, 2.0));
        assert!(!is_disk_space_sufficient(1.5, 2.0));
        assert!(is_disk_space_sufficient(0.0, 0.0));
    }
}
