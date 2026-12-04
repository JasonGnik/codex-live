//! Redaction boundary: every free-text string that leaves the server goes through [`clean`].

use regex::Regex;
use std::sync::LazyLock;

pub const MAX_TEXT_CHARS: usize = 80;

static RULES: LazyLock<Vec<(Regex, &'static str)>> = LazyLock::new(|| {
    [
        (r"(?i)\bBearer\s+[A-Za-z0-9._~+/=\-]+", "Bearer [REDACTED]"),
        (r"\bsk-[A-Za-z0-9_\-]{6,}", "sk-[REDACTED]"),
        (r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{6,}", "gh_[REDACTED]"),
        (r"\bgithub_pat_[A-Za-z0-9_]{6,}", "github_pat_[REDACTED]"),
        (r"\bxox[abprs]-[A-Za-z0-9\-]{6,}", "xox-[REDACTED]"),
        (r"\bAKIA[0-9A-Z]{16}\b", "AKIA[REDACTED]"),
        (
            r#"(?i)\b([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD))("?)\s*([=:])\s*("[^"]*"|'[^']*'|[^\s"']+)"#,
            "${1}${2}${3}[REDACTED]",
        ),
        (r"(?i)\b(--?(?:password|token|api-key|key|secret))[ =]\S+", "${1} [REDACTED]"),
        (r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", "[EMAIL]"),
    ]
    .into_iter()
    .map(|(re, rep)| (Regex::new(re).expect("valid redaction regex"), rep))
    .collect()
});

/// Removes known secret shapes from `text`.
pub fn redact(text: &str) -> String {
    RULES.iter().fold(text.to_string(), |acc, (re, rep)| {
        re.replace_all(&acc, *rep).into_owned()
    })
}

/// Collapses whitespace and truncates to `max` chars, appending `…` when cut.
pub fn truncate(text: &str, max: usize) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() <= max {
        return flat;
    }
    let mut out: String = flat.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

/// Redact first (so a cut never exposes a partial secret), then flatten and truncate.
pub fn clean(text: &str) -> String {
    truncate(&redact(text), MAX_TEXT_CHARS)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_openai_keys() {
        let out = redact("curl -H x sk-proj-abcDEF1234567890 done");
        assert!(!out.contains("abcDEF1234567890"), "{out}");
        assert!(out.contains("sk-[REDACTED]"));
    }

    #[test]
    fn redacts_github_tokens() {
        let out = redact("git clone https://ghp_ABCdef1234567890xyz@github.com/x/y");
        assert!(!out.contains("ABCdef1234567890xyz"), "{out}");
        let out = redact("token github_pat_11ABCDEFG0123456789_abcdef");
        assert!(!out.contains("11ABCDEFG"), "{out}");
    }

    #[test]
    fn redacts_bearer_headers() {
        let out = redact("curl -H 'Authorization: Bearer eyJhbGciOi.payload.sig' https://x");
        assert!(!out.contains("eyJhbGciOi"), "{out}");
        assert!(out.contains("Bearer [REDACTED]"));
        assert!(!redact("authorization: bearer abc.def").contains("abc.def"));
    }

    #[test]
    fn redacts_key_and_token_assignments() {
        for (input, leaked) in [
            ("OPENAI_API_KEY=abc123 cargo run", "abc123"),
            ("export GH_TOKEN=\"t0ken value\"", "t0ken value"),
            ("AWS_SECRET_ACCESS_KEY='zzz' x", "zzz"),
            ("psql password=hunter2 host=db", "hunter2"),
            ("{\"api_key\": \"k-998877\"}", "k-998877"),
            ("mysql --password=hunter2", "hunter2"),
        ] {
            let out = redact(input);
            assert!(!out.contains(leaked), "{input:?} -> {out:?}");
            assert!(out.contains("[REDACTED]"), "{input:?} -> {out:?}");
        }
    }

    #[test]
    fn redacts_emails() {
        let out = redact("git config user.email jason@example.com");
        assert!(!out.contains("jason@example.com"));
        assert!(out.contains("[EMAIL]"));
    }

    #[test]
    fn leaves_ordinary_commands_alone() {
        let cmd = "cargo test -p codex-live-server --all-features";
        assert_eq!(redact(cmd), cmd);
        assert_eq!(redact("rg -n 'max_tokens' src/"), "rg -n 'max_tokens' src/");
    }

    #[test]
    fn truncates_to_80_chars_with_ellipsis() {
        let long = "x".repeat(200);
        let out = clean(&long);
        assert_eq!(out.chars().count(), MAX_TEXT_CHARS);
        assert!(out.ends_with('…'));
        assert_eq!(clean("short"), "short");
    }

    #[test]
    fn truncation_is_char_safe_and_flattens_newlines() {
        let out = clean(&format!("line one\n\n  line two {}", "é".repeat(100)));
        assert!(out.starts_with("line one line two é"));
        assert_eq!(out.chars().count(), MAX_TEXT_CHARS);
    }

    #[test]
    fn secret_past_the_cut_is_still_redacted_before_truncation() {
        let input = format!("{} sk-abcdefghijklmnop", "a ".repeat(36));
        let out = clean(&input);
        assert!(!out.contains("abcdefghij"), "{out}");
    }
}
