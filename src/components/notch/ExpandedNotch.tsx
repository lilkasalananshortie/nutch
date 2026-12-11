import { BatteryStatus } from "../BatteryStatus";
import { Clock } from "../Clock";
import { VolumeControl } from "../VolumeControl";
import { MediaControl } from "../MediaControl";
import { SystemStats } from "../SystemStats";
import { Icon, type IconName } from "../ui/Icon";
import { AgentGlyph } from "../ui/AgentGlyph";
import { QuickToggles } from "../QuickToggles";
import { useSystemStats } from "../../hooks/useSystemStats";
import { useSystemVolume } from "../../hooks/useSystemVolume";
import { useSettings } from "../../stores/settings";
import { useLiveActivity } from "../../stores/liveActivity";
import { useFocus } from "../../stores/focus";
import { useTimer } from "../../stores/timer";
import { agentName } from "../../hooks/useAgentActivity";
import type { AgentSession, AppSettings, BatteryStatus as Battery, MediaStatus, PlannerItem } from "../../lib/native";

interface ExpandedNotchProps {
  format: AppSettings["timeFormat"];
  battery: Battery | null;
  media: MediaStatus | null;
  mediaError: boolean;
  unreadCount: number;
  plannerItems: PlannerItem[];
  agents: AgentSession[];
  onAgent: (id: string) => void;
  onSettings: () => void;
  onNotes: () => void;
  onNotifications: () => void;
  onPlanner: () => void;
  onSearch: () => void;
  onFocus: () => void;
  onTimer: () => void;
  onToday: () => void;
  onShelf: () => void;
  onVolumeActivity: (status: { volume: number; muted: boolean }) => void;
  onMediaControl: (action: "toggle" | "next" | "previous") => void;
}

function countdown(ms: number) { const total = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; }

function Chip({ label, value, live, onClick }: { label: string; value: string; live?: boolean; onClick: () => void }) {
  return <button className={`glance-chip ${live ? "is-live" : ""}`} onClick={onClick}><small>{label}</small><strong>{value}</strong></button>;
}

function DockButton({ icon, label, onClick, badge }: { icon: IconName; label: string; onClick: () => void; badge?: number }) {
  return <button className="dock-button" onClick={onClick} aria-label={badge ? `${label}, ${badge} unread` : label} title={label}><Icon name={icon} size="small" />{!!badge && <b>{Math.min(badge, 9)}</b>}</button>;
}

export function ExpandedNotch({ format, battery, media, mediaError, unreadCount, plannerItems, agents, onAgent, onSettings, onNotes, onNotifications, onPlanner, onSearch, onFocus, onTimer, onToday, onShelf, onVolumeActivity, onMediaControl }: ExpandedNotchProps) {
  const volume = useSystemVolume(true, onVolumeActivity);
  const { settings } = useSettings();
  const { activities, current: activity, cycle, togglePinned } = useLiveActivity();
  const system = useSystemStats(settings.showSystemStats);
  const { session: focus } = useFocus();
  const { session: timer } = useTimer();
  const next = plannerItems.filter((item) => !item.completed && item.scheduledAt !== null && item.scheduledAt >= Date.now()).sort((a, b) => (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0))[0];
  return <div className="expanded-content obsidian-surface">
    <header className="obsidian-header"><Clock format={format} expanded /><BatteryStatus battery={battery} expanded /></header>
    {activities.length > 1 && activity && <div className="activity-stack"><button onClick={cycle} aria-label="Cycle active activities"><span>{activities.length} active</span><strong>{activity.title}</strong></button><button onClick={() => togglePinned(activity.id)} aria-label={activity.pinned ? "Unpin activity" : "Pin activity"}>{activity.pinned ? "Pinned" : "Pin"}</button></div>}
    {agents.length > 0 && <div className="agent-strip" role="status">{agents.map((session) => <button type="button" key={session.id} className={`agent-chip agent-${session.agent} ${session.state === "waiting" ? "is-waiting" : ""}`} onClick={() => onAgent(session.id)} aria-label={`${agentName(session.agent)} ${session.state === "waiting" ? "needs you" : session.detail} in ${session.project}. Open project folder`}><AgentGlyph agent={session.agent} animate={session.state !== "waiting"} /><span>{session.state === "waiting" ? `${agentName(session.agent)} needs you` : session.detail}</span><small>{session.project}</small></button>)}</div>}
    {settings.showMedia && (media?.available || mediaError) && <MediaControl media={media} error={mediaError} onControl={onMediaControl} />}
    <VolumeControl status={volume.status} error={volume.error} onVolume={(value) => void volume.setVolume(value)} onMute={() => void volume.toggleMute()} dragging={volume.dragging} />
    {settings.showSystemStats && <SystemStats stats={system.stats} error={system.error} />}
    <div className="glance-row">
      <Chip label="Focus" value={focus ? countdown(focus.remainingMs) : "Start"} live={!!focus && !focus.paused} onClick={onFocus} />
      <Chip label="Timer" value={timer ? countdown(timer.remainingMs) : "Set"} live={!!timer && !timer.paused} onClick={onTimer} />
      <Chip label="Next task" value={next?.scheduledAt ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(next.scheduledAt) : "Today"} onClick={onToday} />
    </div>
    <QuickToggles />
    <nav className="obsidian-dock" aria-label="Nutch tools">
      <DockButton icon="notes" label="Notes" onClick={onNotes} />
      <DockButton icon="planner" label="Planner" onClick={onPlanner} />
      <DockButton icon="shelf" label="Shelf: screenshots, downloads and clipboard" onClick={onShelf} />
      <DockButton icon="search" label="Search" onClick={onSearch} />
      <DockButton icon="today" label="Today and agents" onClick={onToday} />
      <DockButton icon="notifications" label="Alerts" onClick={onNotifications} badge={unreadCount} />
      <DockButton icon="settings" label="Settings" onClick={onSettings} />
    </nav>
  </div>;
}
