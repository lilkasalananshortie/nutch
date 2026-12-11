import { BatteryStatus } from "../BatteryStatus";
import { Clock } from "../Clock";
import { Icon } from "../ui/Icon";
import { agentName } from "../../hooks/useAgentActivity";
import type { AgentSession, AppSettings, BatteryStatus as Battery, MediaStatus } from "../../lib/native";
import type { LiveActivity } from "../../stores/liveActivity";

// Short-lived alerts (reminders, volume feedback, agent finished) take over the left slot so they get seen.
const URGENT_PRIORITY = 70;

function CompactMedia({ media, privacyMode }: { media: MediaStatus; privacyMode: boolean }) {
  const progress = media.durationSeconds > 0 ? Math.min(100, media.positionSeconds / media.durationSeconds * 100) : 0;
  return <div className="compact-media" aria-label={privacyMode ? "Media playing" : `Now playing ${media.title}${media.artist ? ` by ${media.artist}` : ""}`}>
    <span className="compact-media-art">{media.artworkDataUrl ? <img src={media.artworkDataUrl} alt="" /> : <Icon name="music" size="small" />}</span>
    <span className="compact-media-copy"><strong title={privacyMode ? "Media playing" : media.title}>{privacyMode ? "Media playing" : media.title || "Unknown title"}</strong><small title={privacyMode ? "" : media.artist}>{privacyMode ? "" : media.artist || media.source || "Now playing"}</small></span>
    {media.playing && <span className="equalizer" aria-label="Playing"><i /><i /><i /></span>}
    <span className="compact-media-progress" aria-hidden="true"><i style={{ width: `${progress}%` }} /></span>
  </div>;
}

function ActivityLabel({ activity, privacyMode }: { activity: LiveActivity; privacyMode: boolean }) {
  return <><span className="context-mark" /><span className="collapsed-activity"><strong>{privacyMode ? "Activity" : activity.title}</strong>{activity.detail && !privacyMode && <small>{activity.detail}</small>}</span></>;
}

function AgentChip({ agents }: { agents: AgentSession[] }) {
  const label = agents.length === 1 ? agentName(agents[0].agent) : `${agents.length} agents`;
  return <span className={`agent-chip agent-${agents.length === 1 ? agents[0].agent : "many"}`} role="status" aria-label={`${label} working${agents.length === 1 ? ` in ${agents[0].project}` : ""}`} title={agents.map((a) => `${agentName(a.agent)} · ${a.project}`).join("\n")}>{agents.length === 1 ? <Icon name={agents[0].agent} size="small" /> : <span className="agent-icons"><Icon name="claude" size="small" /><Icon name="codex" size="small" /></span>}<span>{label}</span></span>;
}

export function CollapsedNotch({ format, battery, unreadCount, activity, media, agents, minimalIdle, privacyMode }: { format: AppSettings["timeFormat"]; battery: Battery | null; unreadCount: number; activity: LiveActivity | null; media: MediaStatus | null; agents: AgentSession[]; minimalIdle: boolean; privacyMode: boolean }) {
  const hasMedia = !!media?.available;
  const otherActivity = activity && activity.kind !== "media" ? activity : null;
  const urgent = otherActivity && otherActivity.priority >= URGENT_PRIORITY ? otherActivity : null;
  // Background media keeps the left slot; a running Focus or Timer moves to the right as a small pill.
  const left = urgent ? <ActivityLabel activity={urgent} privacyMode={privacyMode} /> : hasMedia ? <CompactMedia media={media} privacyMode={privacyMode} /> : otherActivity ? <ActivityLabel activity={otherActivity} privacyMode={privacyMode} /> : <span className="context-mark idle-mark" />;
  const sidePill = !urgent && hasMedia && otherActivity ? otherActivity : null;
  const right = agents.length > 0 ? <AgentChip agents={agents} /> : sidePill ? <span className="side-pill"><span className="context-mark" />{privacyMode ? "Active" : `${sidePill.title}${sidePill.detail ? ` ${sidePill.detail}` : ""}`}</span> : null;
  return <div className="collapsed-content">
    <div className="collapsed-context">{left}</div>
    <div className="collapsed-time"><Clock format={format} /></div>
    <div className="collapsed-status">{right}{!minimalIdle && unreadCount > 0 && <span className="unread-pill" aria-label={`${unreadCount} unread notifications`}>{Math.min(unreadCount, 9)}</span>}{!minimalIdle && !right && <BatteryStatus battery={battery} />}</div>
  </div>;
}
