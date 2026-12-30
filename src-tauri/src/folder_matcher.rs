use std::collections::HashSet;
use std::path::Path;

use regex::Regex;
use unicode_normalization::UnicodeNormalization;

use crate::ffmpeg::sanitize_file_name;
use crate::types::{FolderMatchItem, FolderMatchType, FolderSyncResult, SearchAnchorResult};

#[derive(Debug, Clone)]
pub struct RoomRef {
    pub room_id: String,
    pub anchor_name: String,
}

#[derive(Debug, Clone)]
pub struct FolderRenameHint {
    pub room_id: String,
    pub old_folder_name: String,
    pub new_folder_name: String,
}

pub fn normalize_anchor_name(name: &str) -> String {
    name.nfkc()
        .collect::<String>()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect::<String>()
        .trim()
        .to_string()
}

pub fn extract_search_keywords(folder_name: &str) -> Vec<String> {
    let mut candidates: Vec<String> = Vec::new();
    let raw = folder_name.trim();
    if !raw.is_empty() {
        candidates.push(raw.to_string());
    }

    let cleaned: String = raw
        .nfkc()
        .map(|c| {
            if c.is_alphanumeric() || c.is_whitespace() {
                c
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    if !cleaned.is_empty() && !candidates.contains(&cleaned) {
        candidates.push(cleaned.clone());
    }

    let parts: Vec<&str> = cleaned
        .split(' ')
        .filter(|p| p.chars().count() >= 2)
        .collect();
    for part in parts.into_iter().rev() {
        let p = part.to_string();
        if !candidates.contains(&p) {
            candidates.push(p);
        }
    }

    candidates
}

fn find_room_match<'a>(
    folder_name: &str,
    rooms: &'a [RoomRef],
    claimed_room_ids: &HashSet<String>,
    rename_hints: &[FolderRenameHint],
) -> Option<(&'a RoomRef, FolderMatchType)> {
    let lower_folder = folder_name.trim().to_lowercase();
    if lower_folder.is_empty() {
        return None;
    }

    let available: Vec<&RoomRef> = rooms
        .iter()
        .filter(|r| !claimed_room_ids.contains(&r.room_id))
        .collect();

    // 0. Hidden rename history match
    for hint in rename_hints.iter().rev() {
        if hint.old_folder_name.trim().to_lowercase() == lower_folder
            || hint.new_folder_name.trim().to_lowercase() == lower_folder
        {
            if let Some(room) = available.iter().find(|r| r.room_id == hint.room_id) {
                return Some((room, FolderMatchType::ExactName));
            }
        }
    }

    // 1. Exact anchor name match (raw or sanitized)
    for room in &available {
        let raw_lower = room.anchor_name.trim().to_lowercase();
        let safe_lower = sanitize_file_name(&room.anchor_name).to_lowercase();
        if lower_folder == raw_lower || lower_folder == safe_lower {
            return Some((room, FolderMatchType::ExactName));
        }
    }

    // 2. Exact "<anchorName>_<roomId>" match
    for room in &available {
        let combined = format!(
            "{}_{}",
            sanitize_file_name(&room.anchor_name),
            room.room_id
        )
        .to_lowercase();
        if lower_folder == combined {
            return Some((room, FolderMatchType::NameWithId));
        }
    }

    // 3. Room ID token match
    for room in &available {
        let pattern = format!(r"(^|[^0-9]){}($|[^0-9])", regex::escape(&room.room_id));
        if let Ok(re) = Regex::new(&pattern) {
            if re.is_match(folder_name) {
                return Some((room, FolderMatchType::RoomId));
            }
        }
    }

    // 4. Normalized fuzzy match
    let norm_folder = normalize_anchor_name(folder_name);
    let folder_segments: Vec<String> = extract_search_keywords(folder_name)
        .into_iter()
        .skip(1)
        .map(|s| normalize_anchor_name(&s))
        .filter(|s| s.chars().count() >= 2)
        .collect();

    if norm_folder.chars().count() >= 2 {
        for room in &available {
            let norm_anchor = normalize_anchor_name(&room.anchor_name);
            if norm_anchor.chars().count() >= 2
                && (norm_folder == norm_anchor
                    || norm_folder.contains(&norm_anchor)
                    || norm_anchor.contains(&norm_folder)
                    || folder_segments.iter().any(|seg| norm_anchor.contains(seg)))
            {
                return Some((room, FolderMatchType::FuzzyName));
            }
        }
    }

    None
}

pub fn match_folders_to_rooms(
    scanned_dir: &str,
    folder_names: &[String],
    rooms: &[RoomRef],
    rename_hints: &[FolderRenameHint],
) -> FolderSyncResult {
    let mut matched = Vec::new();
    let mut unmatched_folders = Vec::new();
    let mut claimed_room_ids = HashSet::new();

    for folder_name in folder_names {
        if let Some((room, match_type)) =
            find_room_match(folder_name, rooms, &claimed_room_ids, rename_hints)
        {
            claimed_room_ids.insert(room.room_id.clone());
            matched.push(FolderMatchItem {
                folder_name: folder_name.clone(),
                folder_path: Path::new(scanned_dir)
                    .join(folder_name)
                    .to_string_lossy()
                    .to_string(),
                room_id: room.room_id.clone(),
                anchor_name: room.anchor_name.clone(),
                match_type,
            });
        } else {
            unmatched_folders.push(folder_name.clone());
        }
    }

    FolderSyncResult {
        scanned_dir: scanned_dir.to_string(),
        total_folders: folder_names.len(),
        matched,
        added: Vec::new(),
        unmatched_folders,
    }
}

fn score_candidate_name(folder_name: &str, candidate_name: &str, fans_count: Option<u64>) -> i64 {
    let norm_folder = normalize_anchor_name(folder_name);
    let norm_cand = normalize_anchor_name(candidate_name);
    if norm_folder.is_empty() || norm_cand.is_empty() {
        return 0;
    }

    let mut score: f64 = 0.0;
    if norm_cand == norm_folder {
        score += 1000.0;
    } else if norm_cand.contains(&norm_folder) || norm_folder.contains(&norm_cand) {
        score += 500.0;
    }

    let folder_chars: HashSet<char> = norm_folder.chars().collect();
    let shared = folder_chars.iter().filter(|&&ch| norm_cand.contains(ch)).count();
    if !folder_chars.is_empty() {
        score += ((shared as f64 / folder_chars.len() as f64) * 300.0).round();
    }

    if let Some(fans) = fans_count.filter(|&f| f > 0) {
        score += ((fans as f64 + 1.0).log10() * 4.0).min(20.0);
    }

    score.round() as i64
}

pub fn pick_best_search_candidate(
    folder_name: &str,
    candidates: &[SearchAnchorResult],
) -> Option<SearchAnchorResult> {
    let mut best: Option<&SearchAnchorResult> = None;
    let mut best_score: i64 = -1;

    for item in candidates {
        let score = score_candidate_name(folder_name, &item.anchor_name, item.fans_count);
        if score > best_score {
            best_score = score;
            best = Some(item);
        }
    }

    if best_score >= 240 {
        best.cloned()
    } else {
        None
    }
}

pub async fn scan_and_match_folders(
    target_dir: &str,
    rooms: &[RoomRef],
    rename_hints: &[FolderRenameHint],
) -> FolderSyncResult {
    let dir_path = Path::new(target_dir);
    if target_dir.trim().is_empty() || !dir_path.exists() {
        return FolderSyncResult {
            scanned_dir: target_dir.to_string(),
            total_folders: 0,
            matched: Vec::new(),
            added: Vec::new(),
            unmatched_folders: Vec::new(),
        };
    }

    let mut folder_names = Vec::new();
    if let Ok(mut rd) = tokio::fs::read_dir(dir_path).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            if let Ok(ft) = entry.file_type().await {
                if ft.is_dir() {
                    if let Some(name) = entry.file_name().to_str() {
                        folder_names.push(name.to_string());
                    }
                }
            }
        }
    }
    folder_names.sort();

    match_folders_to_rooms(target_dir, &folder_names, rooms, rename_hints)
}

pub async fn resolve_anchor_output_folder(
    output_dir: &str,
    anchor_name: &str,
    room_id: &str,
    existing_output_folder: Option<&str>,
) -> String {
    if let Some(existing) = existing_output_folder.filter(|p| !p.trim().is_empty()) {
        if Path::new(existing).exists() {
            return existing.to_string();
        }
    }

    let result = scan_and_match_folders(
        output_dir,
        &[RoomRef {
            room_id: room_id.to_string(),
            anchor_name: anchor_name.to_string(),
        }],
        &[],
    )
    .await;

    if let Some(first) = result.matched.first() {
        return first.folder_path.clone();
    }

    Path::new(output_dir)
        .join(format!("{}_{room_id}", sanitize_file_name(anchor_name)))
        .to_string_lossy()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_exact_id_fuzzy_and_rename_history() {
        let rooms = vec![
            RoomRef {
                room_id: "1001".to_string(),
                anchor_name: "星光小星".to_string(),
            },
            RoomRef {
                room_id: "2002".to_string(),
                anchor_name: "日落晴晴".to_string(),
            },
        ];
        let hints = vec![FolderRenameHint {
            room_id: "2002".to_string(),
            old_folder_name: "舊晴晴資料夾".to_string(),
            new_folder_name: "日落晴晴".to_string(),
        }];

        let folders = vec![
            "星光小星_1001".to_string(),
            "舊晴晴資料夾".to_string(),
            "未知資料夾".to_string(),
        ];

        let res = match_folders_to_rooms("D:\\Rec", &folders, &rooms, &hints);
        assert_eq!(res.matched.len(), 2);
        assert_eq!(res.unmatched_folders, vec!["未知資料夾".to_string()]);
    }

    #[test]
    fn picks_best_candidate_above_threshold() {
        let candidates = vec![
            SearchAnchorResult {
                room_id: "1".to_string(),
                anchor_name: "完全無關的人".to_string(),
                avatar_url: None,
                bio: None,
                is_live: false,
                fans_count: Some(50000),
            },
            SearchAnchorResult {
                room_id: "2".to_string(),
                anchor_name: "✨小雨滴✨".to_string(),
                avatar_url: None,
                bio: None,
                is_live: true,
                fans_count: Some(1200),
            },
        ];
        let best = pick_best_search_candidate("小雨滴", &candidates).unwrap();
        assert_eq!(best.room_id, "2");
    }

    fn candidate(room_id: &str, anchor_name: &str) -> SearchAnchorResult {
        SearchAnchorResult {
            room_id: room_id.to_string(),
            anchor_name: anchor_name.to_string(),
            avatar_url: None,
            bio: None,
            is_live: false,
            fans_count: Some(5000),
        }
    }

    #[test]
    fn normalizes_names_by_stripping_emoji_and_punctuation() {
        assert_eq!(normalize_anchor_name("++小星💕"), "小星");
        assert_eq!(normalize_anchor_name("Luna露娜🐸✨"), "luna露娜");
    }

    #[test]
    fn extracts_progressive_search_keywords() {
        assert_eq!(
            extract_search_keywords("星光小兔💘兔兔🪽"),
            vec!["星光小兔💘兔兔🪽", "星光小兔 兔兔", "兔兔", "星光小兔"]
        );
    }

    #[test]
    fn matches_by_fuzzy_name_and_room_id() {
        let rooms = vec![
            RoomRef {
                room_id: "1000003".to_string(),
                anchor_name: "Sunny🍀💫💫".to_string(),
            },
            RoomRef {
                room_id: "1000004".to_string(),
                anchor_name: "活力💗小晴💗".to_string(),
            },
        ];
        let folders = vec!["Sunny".to_string(), "小晴_1000004".to_string()];
        let res = match_folders_to_rooms("D:\\Rec", &folders, &rooms, &[]);
        assert_eq!(res.matched.len(), 2);
        assert_eq!(res.matched[0].room_id, "1000003");
        assert!(matches!(res.matched[0].match_type, FolderMatchType::FuzzyName));
        assert_eq!(res.matched[1].room_id, "1000004");
        assert!(matches!(res.matched[1].match_type, FolderMatchType::RoomId));
    }

    #[test]
    fn rejects_weak_search_candidates() {
        let weak = [candidate("2000099", "demo小西💘")];
        assert!(pick_best_search_candidate("星光小兔💘兔兔🪽", &weak).is_none());
    }
}
