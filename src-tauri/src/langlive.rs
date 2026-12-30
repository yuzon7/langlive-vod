use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderValue, COOKIE, ORIGIN, REFERER, USER_AGENT};
use serde::Deserialize;
use url::Url;

use crate::types::{LiveInfoResult, SearchAnchorResult};

pub const LANGLIVE_ORIGIN: &str = "https://www.lang.live";
pub const LANGLIVE_REFERER: &str = "https://www.lang.live/";
pub const LANGLIVE_USER_AGENT: &str =
    "ios/7.830 (ios 17.0; ; iPhone 15 (A2846/A3089/A3090/A3092))";

pub fn parse_langlive_room_id(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("請輸入浪Live 直播間網址或純數字房間 ID".to_string());
    }

    if trimmed.chars().all(|c| c.is_ascii_digit()) {
        return Ok(trimmed.to_string());
    }

    let normalized = if trimmed.to_ascii_lowercase().starts_with("http://")
        || trimmed.to_ascii_lowercase().starts_with("https://")
    {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };

    let parsed = Url::parse(&normalized).map_err(|_| {
        "網址格式不正確，請輸入如 https://www.lang.live/room/123456 或純數字房間 ID".to_string()
    })?;

    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    if host != "lang.live" && !host.ends_with(".lang.live") {
        return Err("僅支援浪Live（lang.live）網址或房間 ID".to_string());
    }

    let last_segment = parsed
        .path_segments()
        .and_then(|segs| segs.filter(|s| !s.is_empty()).last())
        .unwrap_or_default();

    if last_segment.is_empty() || !last_segment.chars().all(|c| c.is_ascii_digit()) {
        return Err("無法從網址解析房間 ID，請確認網址結尾包含數字房間編號".to_string());
    }

    Ok(last_segment.to_string())
}

#[derive(Debug, Default, Clone)]
pub struct FetchLangLiveOptions {
    pub proxy_url: Option<String>,
    pub cookie: Option<String>,
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct LangLiveApiResponse {
    ret_msg: Option<String>,
    data: Option<LangLiveApiData>,
}

#[derive(Debug, Deserialize)]
struct LangLiveApiData {
    live_info: Option<LangLiveInfoPayload>,
}

#[derive(Debug, Deserialize)]
struct LangLiveInfoPayload {
    nickname: Option<String>,
    headimg: Option<String>,
    sign: Option<String>,
    live_status: Option<i32>,
    liveurl: Option<String>,
    liveurl_hls: Option<String>,
}

#[derive(Debug, Deserialize)]
struct LangLiveSearchResponse {
    data: Option<LangLiveSearchData>,
}

#[derive(Debug, Deserialize)]
struct LangLiveSearchData {
    users: Option<Vec<LangLiveSearchUser>>,
}

#[derive(Debug, Deserialize)]
struct LangLiveSearchUser {
    pfid: Option<serde_json::Value>,
    uid: Option<serde_json::Value>,
    nickname: Option<String>,
    headimg: Option<String>,
    sign: Option<String>,
    live_status: Option<i32>,
    fans: Option<u64>,
}

fn build_client(options: &FetchLangLiveOptions) -> Result<reqwest::Client, String> {
    let mut headers = HeaderMap::new();
    headers.insert(ORIGIN, HeaderValue::from_static(LANGLIVE_ORIGIN));
    headers.insert(REFERER, HeaderValue::from_static(LANGLIVE_REFERER));
    headers.insert(USER_AGENT, HeaderValue::from_static(LANGLIVE_USER_AGENT));

    if let Some(cookie) = options
        .cookie
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if let Ok(val) = HeaderValue::from_str(cookie) {
            headers.insert(COOKIE, val);
        }
    }

    let timeout = Duration::from_millis(options.timeout_ms.unwrap_or(15_000));
    let mut builder = reqwest::Client::builder()
        .default_headers(headers)
        .timeout(timeout);

    if let Some(proxy_url) = options
        .proxy_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let proxy =
            reqwest::Proxy::all(proxy_url).map_err(|e| format!("代理伺服器設定無效：{e}"))?;
        builder = builder.proxy(proxy);
    }

    builder
        .build()
        .map_err(|e| format!("建立 HTTP 連線客戶端失敗：{e}"))
}

fn json_id_to_string(val: Option<&serde_json::Value>) -> Option<String> {
    match val? {
        serde_json::Value::String(s) => {
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        }
        serde_json::Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

pub async fn fetch_langlive_info(
    room_id: &str,
    options: &FetchLangLiveOptions,
) -> Result<LiveInfoResult, String> {
    let client = build_client(options)?;
    let url = Url::parse_with_params(
        "https://api.lang.live/langweb/v1/room/liveinfo",
        &[("room_id", room_id)],
    )
    .map_err(|e| format!("API 網址組裝失敗：{e}"))?;

    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("連線浪Live API 失敗：{e}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "浪Live API 回傳錯誤狀態碼 HTTP {}",
            response.status().as_u16()
        ));
    }

    let json: LangLiveApiResponse = response
        .json()
        .await
        .map_err(|e| format!("解析浪Live API 回應失敗：{e}"))?;

    let live_info = match json.data.and_then(|d| d.live_info) {
        Some(info) => info,
        None => {
            let msg = json
                .ret_msg
                .filter(|m| !m.trim().is_empty())
                .map(|m| format!("（{m}）"))
                .unwrap_or_default();
            return Err(format!("找不到房間 {room_id} 的直播資訊{msg}"));
        }
    };

    let anchor_name = live_info
        .nickname
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| format!("主播_{room_id}"));

    let avatar_url = live_info
        .headimg
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let bio = live_info
        .sign
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let is_live_flag = live_info.live_status == Some(1);
    if !is_live_flag {
        return Ok(LiveInfoResult {
            room_id: room_id.to_string(),
            anchor_name,
            avatar_url,
            bio,
            is_live: false,
            flv_url: None,
            m3u8_url: None,
            record_url: None,
        });
    }

    let flv_url = live_info
        .liveurl
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let m3u8_url = live_info
        .liveurl_hls
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let record_url = m3u8_url.clone().or_else(|| flv_url.clone());

    Ok(LiveInfoResult {
        room_id: room_id.to_string(),
        anchor_name,
        avatar_url,
        bio,
        is_live: record_url.is_some(),
        flv_url,
        m3u8_url,
        record_url,
    })
}

pub async fn search_langlive_anchors(
    keyword: &str,
    options: &FetchLangLiveOptions,
) -> Result<Vec<SearchAnchorResult>, String> {
    let trimmed = keyword.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let client = build_client(options)?;
    let url = Url::parse_with_params(
        "https://api.lang.live/langweb/v1/search/global",
        &[("keyword", trimmed), ("page", "1"), ("limit", "20")],
    )
    .map_err(|e| format!("搜尋 API 網址組裝失敗：{e}"))?;

    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("連線浪Live 搜尋 API 失敗：{e}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "浪Live 搜尋 API 回傳錯誤狀態碼 HTTP {}",
            response.status().as_u16()
        ));
    }

    let json: LangLiveSearchResponse = response
        .json()
        .await
        .map_err(|e| format!("解析浪Live 搜尋回應失敗：{e}"))?;

    let users = json.data.and_then(|d| d.users).unwrap_or_default();
    let mut results = Vec::new();

    for user in users {
        let Some(id) =
            json_id_to_string(user.pfid.as_ref()).or_else(|| json_id_to_string(user.uid.as_ref()))
        else {
            continue;
        };
        let anchor_name = user
            .nickname
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| format!("主播_{id}"));
        let avatar_url = user
            .headimg
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        let bio = user
            .sign
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);

        results.push(SearchAnchorResult {
            room_id: id,
            anchor_name,
            avatar_url,
            bio,
            is_live: user.live_status == Some(1),
            fans_count: user.fans,
        });
    }

    results.sort_by(|a, b| {
        b.is_live
            .cmp(&a.is_live)
            .then_with(|| b.fans_count.unwrap_or(0).cmp(&a.fans_count.unwrap_or(0)))
    });

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_pure_numeric_room_id() {
        assert_eq!(parse_langlive_room_id("1234567").unwrap(), "1234567");
        assert_eq!(parse_langlive_room_id("  7654321  ").unwrap(), "7654321");
    }

    #[test]
    fn parses_full_and_schemeless_urls() {
        assert_eq!(
            parse_langlive_room_id("https://www.lang.live/room/1000001").unwrap(),
            "1000001"
        );
        assert_eq!(
            parse_langlive_room_id("https://www.lang.live/main/1000001?from=share").unwrap(),
            "1000001"
        );
        assert_eq!(
            parse_langlive_room_id("www.lang.live/room/987654").unwrap(),
            "987654"
        );
    }

    #[test]
    fn rejects_invalid_or_non_langlive_inputs() {
        assert!(parse_langlive_room_id("").is_err());
        assert!(parse_langlive_room_id("https://www.twitch.tv/123456").is_err());
        assert!(parse_langlive_room_id("https://www.lang.live/room/not-a-number").is_err());
    }
}
