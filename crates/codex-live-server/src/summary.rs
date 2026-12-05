//! Merges per-source snapshots into the wire [`Summary`].

use crate::source::{SessionSource, SnapshotRequest};
use crate::time::iso_from_ms;
use codex_live_types::active::active_ids;
use codex_live_types::{
    Agent, AgentState, Attention, BotSummary, Counts, Liveness, Provider, SessionOrigin, Summary,
    TokenSource, Tokens, SCHEMA_VERSION,
};
use std::collections::{BTreeMap, HashSet};

pub const GROK_CLOUD_HUB_ID: &str = "grok:cloud-hub";
pub const CODEX_CLOUD_HUB_ID: &str = "codex:cloud-hub";

pub fn build_summary(sources: &[Box<dyn SessionSource>], req: &SnapshotRequest) -> Summary {
    let mut agents = Vec::new();
    let mut processes = Vec::new();
    let mut statuses = Vec::new();
    let mut rate = None;
    let mut threads_total = 0;

    let mut limits = Vec::new();
    for source in sources {
        let snap = source.snapshot(req);
        if !snap.present {
            continue;
        }
        agents.extend(snap.agents);
        processes.extend(snap.processes);
        statuses.push(snap.status);
        threads_total += snap.threads_total;
        if let Some((at, limit)) = snap.rate_limits {
            limits.push((at, limit));
        }
    }
    limits.sort_by_key(|a| std::cmp::Reverse(a.0));
    if let Some((at, limit)) = limits.first() {
        rate = Some((*at, limit.clone()));
    }
    agents.sort_by(|a, b| {
        b.last_activity_ms
            .cmp(&a.last_activity_ms)
            .then_with(|| a.id.cmp(&b.id))
    });
    fold_cloud_groups(&mut agents, req);

    let (counts, bots) = fill_counts(&agents, threads_total);

    let mut rate_limits: Vec<_> = limits.into_iter().map(|(_, limit)| limit).collect();
    rate_limits.sort_by_key(|limit| limit.provider as u8);
    let weekly = rate.as_ref().and_then(|(_, r)| r.weekly.as_ref());
    Summary {
        schema_version: SCHEMA_VERSION,
        updated_at: iso_from_ms(req.now_ms),
        updated_at_ms: req.now_ms,
        weekly_limit_percent: weekly.map(|w| w.used_percent),
        weekly_reset_at: weekly.and_then(|w| w.resets_at.clone()),
        rate_limits,
        counts,
        bots,
        processes,
        agents,
        sources: statuses,
    }
}

/// Drops agents that are not working right now. Rate limits, weekly usage, and
/// source health stay, so the header still shows the account limit.
pub fn restrict_active(mut summary: Summary, now_ms: i64, window_ms: i64) -> Summary {
    let ids = active_ids(&summary.agents, now_ms, window_ms);
    summary.agents.retain(|agent| ids.contains(&agent.id));
    for agent in &mut summary.agents {
        agent.children.retain(|id| ids.contains(id));
    }
    let threads_total = summary.counts.threads_total;
    let (counts, bots) = fill_counts(&summary.agents, threads_total);
    summary.counts = counts;
    summary.bots = bots;
    let pids: HashSet<u32> = summary
        .agents
        .iter()
        .filter_map(|agent| agent.pid)
        .collect();
    summary
        .processes
        .retain(|process| pids.contains(&process.pid));
    summary.agents.retain(|agent| {
        (agent.id != GROK_CLOUD_HUB_ID && agent.id != CODEX_CLOUD_HUB_ID)
            || !agent.children.is_empty()
    });
    summary
}

/// One top-level cloud bot per provider; each recent cloud run is a helper underneath.
fn fold_cloud_groups(agents: &mut Vec<Agent>, req: &SnapshotRequest) {
    let window_ms = req.window_ms.max(0);
    let mut rest = Vec::new();
    let mut grok = Vec::new();
    let mut codex = Vec::new();
    for agent in agents.drain(..) {
        if agent.id == GROK_CLOUD_HUB_ID || agent.id == CODEX_CLOUD_HUB_ID {
            continue;
        }
        if agent.source != SessionOrigin::Cloud || agent.parent_id.is_some() {
            rest.push(agent);
            continue;
        }
        if agent.plain_activity.eq_ignore_ascii_case("archived") {
            continue;
        }
        if req.now_ms.saturating_sub(agent.last_activity_ms) > window_ms {
            continue;
        }
        match agent.provider {
            Provider::Grok => grok.push(agent),
            Provider::Codex => codex.push(agent),
            _ => rest.push(agent),
        }
    }
    push_cloud_hub(&mut rest, grok, GROK_CLOUD_HUB_ID, "Grok Build", Provider::Grok);
    push_cloud_hub(&mut rest, codex, CODEX_CLOUD_HUB_ID, "Codex Cloud", Provider::Codex);
    *agents = rest;
}

fn push_cloud_hub(
    rest: &mut Vec<Agent>,
    mut members: Vec<Agent>,
    hub_id: &str,
    bot: &str,
    provider: Provider,
) {
    if members.is_empty() {
        return;
    }
    members.sort_by(|a, b| {
        a.started_at
            .cmp(&b.started_at)
            .then_with(|| a.id.cmp(&b.id))
    });
    let mut child_ids = Vec::new();
    for mut member in members {
        let title_bot = member.bot.clone();
        member.parent_id = Some(hub_id.to_string());
        member.depth = 1;
        member.children.clear();
        member.nickname = cloud_helper_nickname(&title_bot, provider)
            .or(member.nickname.take())
            .or_else(|| cloud_title_nickname(&member));
        member.bot = bot.to_string();
        child_ids.push(member.id.clone());
        rest.push(member);
    }
    let refs: Vec<&Agent> = rest
        .iter()
        .filter(|agent| agent.parent_id.as_deref() == Some(hub_id))
        .collect();
    let hub = synthesize_cloud_hub(hub_id, bot, provider, &refs, child_ids);
    rest.push(hub);
}

fn cloud_title_nickname(agent: &Agent) -> Option<String> {
    agent.goal.clone().filter(|title| !title.is_empty())
}

fn cloud_helper_nickname(bot: &str, provider: Provider) -> Option<String> {
    let base = match provider {
        Provider::Grok => "Grok Build",
        Provider::Codex => "Codex Cloud",
        _ => return None,
    };
    if bot == base {
        return None;
    }
    let prefix = format!("{base} · ");
    if let Some(rest) = bot.strip_prefix(&prefix) {
        return (!rest.is_empty()).then(|| rest.to_string());
    }
    (!bot.is_empty()).then(|| bot.to_string())
}

fn synthesize_cloud_hub(
    hub_id: &str,
    bot: &str,
    provider: Provider,
    children: &[&Agent],
    child_ids: Vec<String>,
) -> Agent {
    let pick = |pred: fn(&Agent) -> bool| -> Option<&Agent> {
        children
            .iter()
            .copied()
            .filter(|a| pred(a))
            .max_by_key(|a| a.last_activity_ms)
    };
    let lead = pick(|a| matches!(a.state, AgentState::Working | AgentState::Thinking))
        .or_else(|| pick(|a| a.attention == Attention::Error || a.state == AgentState::Error))
        .or_else(|| children.iter().copied().max_by_key(|a| a.last_activity_ms));
    let (state, status, plain_activity, attention, current_activity, liveness) =
        if let Some(lead) = lead {
            (
                lead.state,
                lead.status.clone(),
                lead.plain_activity.clone(),
                lead.attention,
                lead.current_activity.clone(),
                if children.iter().any(|a| a.liveness == Liveness::Live) {
                    Liveness::Live
                } else if children.iter().any(|a| a.liveness == Liveness::Recent) {
                    Liveness::Recent
                } else {
                    Liveness::Inactive
                },
            )
        } else {
            (
                AgentState::Done,
                AgentState::Done.as_status().to_string(),
                "Finished".into(),
                Attention::None,
                "finished".into(),
                Liveness::Inactive,
            )
        };
    let last_activity_ms = children
        .iter()
        .map(|a| a.last_activity_ms)
        .max()
        .unwrap_or(0);
    let started_at = children
        .iter()
        .map(|a| a.started_at.as_str())
        .min()
        .unwrap_or("")
        .to_string();
    let ended_at = if matches!(state, AgentState::Working | AgentState::Thinking) {
        None
    } else {
        children
            .iter()
            .filter_map(|a| a.ended_at.as_deref())
            .max()
            .map(str::to_string)
    };
    Agent {
        id: hub_id.to_string(),
        parent_id: None,
        provider,
        source: SessionOrigin::Cloud,
        color: None,
        server: None,
        bot: bot.to_string(),
        nickname: None,
        state,
        status,
        current_activity,
        plain_activity,
        steps: Vec::new(),
        attention,
        recent_log: Vec::new(),
        tokens: sum_tokens(children),
        model: None,
        started_at,
        ended_at,
        liveness,
        pid: None,
        cwd: String::new(),
        worktree: None,
        reasoning_effort: None,
        git_branch: None,
        pr_url: None,
        goal: None,
        agent_path: None,
        depth: 0,
        children: child_ids,
        last_activity_at: iso_from_ms(last_activity_ms),
        last_activity_ms,
    }
}

fn sum_tokens(children: &[&Agent]) -> Tokens {
    let mut out = Tokens {
        cached_input: 0,
        uncached_input: 0,
        output: 0,
        reasoning: 0,
        total: 0,
        context_window: None,
        last_turn_input: None,
        source: TokenSource::None,
        new_tokens: 0,
    };
    let mut any_rollout = false;
    for child in children {
        let t = &child.tokens;
        if t.source == TokenSource::Rollout {
            any_rollout = true;
        }
        out.cached_input = out.cached_input.saturating_add(t.cached_input);
        out.uncached_input = out.uncached_input.saturating_add(t.uncached_input);
        out.output = out.output.saturating_add(t.output);
        out.reasoning = out.reasoning.saturating_add(t.reasoning);
        out.total = out.total.saturating_add(t.total);
        out.new_tokens = out.new_tokens.saturating_add(t.new_tokens);
    }
    if any_rollout {
        out.source = TokenSource::Rollout;
    }
    out
}

fn fill_counts(agents: &[Agent], threads_total: u32) -> (Counts, Vec<BotSummary>) {
    let mut counts = Counts {
        agents: agents.len() as u32,
        threads_total,
        ..Counts::default()
    };
    let mut bots: BTreeMap<String, BotSummary> = BTreeMap::new();
    for a in agents {
        let s = &mut counts.by_state;
        match a.state {
            AgentState::Working => s.working += 1,
            AgentState::Thinking => s.thinking += 1,
            AgentState::Idle => s.idle += 1,
            AgentState::Done => s.done += 1,
            AgentState::Error => s.error += 1,
            AgentState::Unknown => s.idle += 1,
        }
        let live = a.liveness == Liveness::Live;
        counts.live += u32::from(live);
        counts.recent += u32::from(a.liveness == Liveness::Recent);
        let bot = bots.entry(a.bot.clone()).or_insert_with(|| BotSummary {
            bot: a.bot.clone(),
            agents: 0,
            live: 0,
        });
        bot.agents += 1;
        bot.live += u32::from(live);
    }
    let mut bots: Vec<BotSummary> = bots.into_values().collect();
    bots.sort_by(|a, b| b.live.cmp(&a.live).then_with(|| a.bot.cmp(&b.bot)));
    (counts, bots)
}

#[cfg(test)]
mod tests {
    use super::*;
    use codex_live_types::Attention;

    fn cloud_child(id: &str, bot: &str, ms: i64) -> Agent {
        Agent {
            id: format!("grok:{id}"),
            parent_id: None,
            provider: Provider::Grok,
            source: SessionOrigin::Cloud,
            color: None,
            server: None,
            bot: bot.to_string(),
            nickname: None,
            state: AgentState::Done,
            status: "done".into(),
            current_activity: "finished".into(),
            plain_activity: "Finished".into(),
            steps: vec![],
            attention: Attention::Finished,
            recent_log: vec![],
            tokens: Tokens {
                cached_input: 0,
                uncached_input: 0,
                output: 0,
                reasoning: 0,
                total: 0,
                context_window: None,
                last_turn_input: None,
                source: TokenSource::None,
                new_tokens: 0,
            },
            model: None,
            started_at: "2026-12-05T10:00:00.000Z".into(),
            ended_at: Some("2026-12-05T11:00:00.000Z".into()),
            liveness: Liveness::Inactive,
            pid: None,
            cwd: String::new(),
            worktree: None,
            reasoning_effort: None,
            git_branch: None,
            pr_url: None,
            goal: None,
            agent_path: None,
            depth: 0,
            children: vec![],
            last_activity_at: iso_from_ms(ms),
            last_activity_ms: ms,
        }
    }

    #[test]
    fn twelve_grok_cloud_agents_fold_to_one_bot() {
        let req = SnapshotRequest {
            now_ms: 1_000_000_000_000,
            window_ms: 24 * 3_600_000,
            recent_ms: 600_000,
            idle_after_secs: 120,
            subagent_live_ms: 120_000,
        };
        let mut agents: Vec<Agent> = (0..12)
            .map(|i| {
                cloud_child(
                    &format!("bc-{i}"),
                    &format!("Grok Build · Task {i}"),
                    req.now_ms - i * 60_000,
                )
            })
            .collect();
        fold_cloud_groups(&mut agents, &req);
        let (_, bots) = fill_counts(&agents, 0);
        let grok_rows: Vec<_> = bots.iter().filter(|row| row.bot == "Grok Build").collect();
        assert_eq!(grok_rows.len(), 1, "expected a single Grok Build bot row");
        assert_eq!(grok_rows[0].agents, 13, "hub plus twelve helpers");
        let hub = agents
            .iter()
            .find(|agent| agent.id == GROK_CLOUD_HUB_ID)
            .expect("hub");
        assert!(hub.parent_id.is_none());
        assert_eq!(hub.children.len(), 12);
        assert!(
            agents
                .iter()
                .filter(|agent| agent.parent_id.as_deref() == Some(GROK_CLOUD_HUB_ID))
                .count()
                == 12
        );
        let titles: HashSet<_> = agents
            .iter()
            .filter_map(|agent| agent.nickname.as_deref())
            .collect();
        assert!(titles.contains("Task 0"));
    }
}
