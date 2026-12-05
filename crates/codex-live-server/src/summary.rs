//! Merges per-source snapshots into the wire [`Summary`].

use crate::source::{SessionSource, SnapshotRequest};
use crate::time::iso_from_ms;
use codex_live_types::{AgentState, BotSummary, Counts, Liveness, Summary, SCHEMA_VERSION};
use std::collections::BTreeMap;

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

    let mut counts = Counts {
        agents: agents.len() as u32,
        threads_total,
        ..Counts::default()
    };
    let mut bots: BTreeMap<String, BotSummary> = BTreeMap::new();
    for a in &agents {
        let s = &mut counts.by_state;
        match a.state {
            AgentState::Working => s.working += 1,
            AgentState::Thinking => s.thinking += 1,
            AgentState::Idle => s.idle += 1,
            AgentState::Done => s.done += 1,
            AgentState::Error => s.error += 1,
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
