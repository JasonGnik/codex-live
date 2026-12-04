use chrono::{DateTime, SecondsFormat, Utc};
use codex_live_types::Timestamp;

pub fn now_ms() -> i64 {
    Utc::now().timestamp_millis()
}

pub fn iso_from_ms(ms: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(ms)
        .unwrap_or_default()
        .to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn parse_iso_ms(s: &str) -> Option<i64> {
    DateTime::parse_from_rfc3339(s)
        .ok()
        .map(|d| d.timestamp_millis())
}

pub fn timestamp_from_epoch(epoch: i64) -> Timestamp {
    Timestamp {
        epoch,
        iso: DateTime::<Utc>::from_timestamp(epoch, 0)
            .unwrap_or_default()
            .to_rfc3339_opts(SecondsFormat::Secs, true),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips() {
        let ms = parse_iso_ms("2026-12-04T21:47:26.357Z").unwrap();
        assert_eq!(iso_from_ms(ms), "2026-12-04T21:47:26.357Z");
        assert_eq!(timestamp_from_epoch(1796895398).iso, "2026-12-10T09:36:38Z");
    }
}
