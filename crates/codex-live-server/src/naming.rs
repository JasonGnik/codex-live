//! Bot display names from a session's working directory.

use std::path::{Component, Path};

const BOT_NAMES: &[(&str, &str)] = &[
    ("career-agent", "Career Agent"),
    ("redwood-rag-work", "Redwood RAG"),
    ("dyson-swarm", "Dyson Swarm"),
    ("music-makers", "Music Makers"),
    ("smb-outreach", "SMB Outreach"),
    ("kardashev-clock", "Kardashev Clock"),
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BotName {
    pub bot: String,
    pub worktree: Option<String>,
}

/// First folder under `workspace` -> mapped display name (else the folder name);
/// cwd outside `workspace` -> its basename. `worktree` is the remaining path, if any.
pub fn bot_name(cwd: &str, workspace: &Path) -> BotName {
    let cwd_path = Path::new(cwd);
    if let Ok(rest) = cwd_path.strip_prefix(workspace) {
        let parts: Vec<String> = rest
            .components()
            .filter_map(|c| match c {
                Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
                _ => None,
            })
            .collect();
        if let Some((first, tail)) = parts.split_first() {
            let bot = BOT_NAMES
                .iter()
                .find(|(dir, _)| dir == first)
                .map(|(_, name)| (*name).to_string())
                .unwrap_or_else(|| first.clone());
            let worktree = (!tail.is_empty()).then(|| tail.join("/"));
            return BotName { bot, worktree };
        }
    }
    let bot = cwd_path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| cwd.to_string());
    BotName {
        bot,
        worktree: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn name(cwd: &str) -> (String, Option<String>) {
        let b = bot_name(cwd, Path::new("/workspace"));
        (b.bot, b.worktree)
    }

    #[test]
    fn maps_known_folders() {
        for (dir, want) in BOT_NAMES {
            assert_eq!(name(&format!("/workspace/{dir}")).0, *want);
        }
    }

    #[test]
    fn exposes_worktree() {
        assert_eq!(
            name("/workspace/career-agent/wt-sidebar-gaps"),
            ("Career Agent".into(), Some("wt-sidebar-gaps".into()))
        );
        assert_eq!(
            name("/workspace/redwood-rag-work/a/b"),
            ("Redwood RAG".into(), Some("a/b".into()))
        );
    }

    #[test]
    fn unknown_folder_uses_folder_name() {
        assert_eq!(
            name("/workspace/kc-repo/wt-x"),
            ("kc-repo".into(), Some("wt-x".into()))
        );
    }

    #[test]
    fn outside_workspace_uses_basename() {
        assert_eq!(name("/tmp"), ("tmp".into(), None));
        assert_eq!(name("/home/box/proj"), ("proj".into(), None));
        assert_eq!(name("/workspacex/foo"), ("foo".into(), None));
    }
}
