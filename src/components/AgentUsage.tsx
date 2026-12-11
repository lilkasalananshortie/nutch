import { useEffect, useState } from "react";
import { native, type AgentUsage as Usage, type CodexWindow } from "../lib/native";
import { useSettings } from "../stores/settings";

function compact(value: number) { return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value); }
function windowLabel(minutes: number) { return minutes >= 1440 ? `${Math.round(minutes / 1440)}-day` : `${Math.round(minutes / 60)}-hour`; }
function resetLabel(seconds: number) { const ms = seconds * 1000 - Date.now(); if (ms <= 0) return "reset due"; const hours = Math.floor(ms / 3_600_000); return hours >= 48 ? `resets in ${Math.floor(hours / 24)}d` : hours >= 1 ? `resets in ${hours}h` : `resets in ${Math.ceil(ms / 60_000)}m`; }

function Meter({ used, label, detail }: { used: number; label: string; detail: string }) {
  const clamped = Math.max(0, Math.min(100, used));
  return <div className="agent-meter"><div className="today-row"><strong>{label}</strong><small>{Math.round(100 - clamped)}% left</small></div><div className="agent-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)}><span style={{ width: `${clamped}%` }} /></div><small>{detail}</small></div>;
}

function CodexMeter({ window: limit }: { window: CodexWindow }) {
  return <Meter used={limit.usedPercent} label={`Codex · ${windowLabel(limit.windowMinutes)}`} detail={`${Math.round(limit.usedPercent)}% used · ${resetLabel(limit.resetsAt)}`} />;
}

export function AgentUsage() {
  const { settings } = useSettings();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () => { const midnight = new Date(); midnight.setHours(0, 0, 0, 0); void native.agentUsage(midnight.toISOString()).then((value) => { if (active) { setUsage(value); setError(false); } }).catch(() => { if (active) setError(true); }); };
    load();
    const timer = window.setInterval(load, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const budget = settings.claudeDailyTokenBudget;
  const claude = usage?.claude;
  const codex = usage?.codex;
  return <div className="today-section"><span>AGENTS</span>
    {error && <small>Agent usage could not be read.</small>}
    {!error && !usage && <small>Reading usage…</small>}
    {usage && !claude && !codex && <small>No Claude Code or Codex activity found on this PC.</small>}
    {codex?.primary && <CodexMeter window={codex.primary} />}
    {codex?.secondary && <CodexMeter window={codex.secondary} />}
    {codex && <small className="agent-note">Codex {codex.planType ?? ""} plan · as of last Codex session{codex.capturedAt ? ` (${new Date(codex.capturedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })})` : ""}</small>}
    {claude && (budget > 0
      ? <Meter used={claude.tokensToday / budget * 100} label="Claude Code · today" detail={`${compact(claude.tokensToday)} of ${compact(budget)} tokens · ${compact(Math.max(0, budget - claude.tokensToday))} left`} />
      : <div className="today-row"><strong>Claude Code · today</strong><small>{compact(claude.tokensToday)} tokens · {claude.messagesToday} replies</small></div>)}
    {claude && budget === 0 && <small className="agent-note">Set a daily token budget in Settings to see what's left.</small>}
  </div>;
}
