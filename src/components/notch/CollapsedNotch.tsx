import { BatteryStatus } from "../BatteryStatus";
import { Clock } from "../Clock";
import { AgentGlyph } from "../ui/AgentGlyph";
import { chooseSlots } from "./idleSlots";
import { Icon, type IconName } from "../ui/Icon";
import { agentName } from "../../hooks/useAgentActivity";
import type { AgentSession, AppSettings, Presence, BatteryStatus as Battery, MediaStatus } from "../../lib/native";
import type { LiveActivity } from "../../stores/liveActivity";


function CompactMedia({ media, privacyMode }: { media: MediaStatus; privacyMode: boolean }) {
  const progress = media.durationSeconds > 0 ? Math.min(100, media.positionSeconds / media.durationSeconds * 100) : 0;
  return <div className="compact-media" aria-label={privacyMode ? "Media playing" : `Now playing ${media.title}${media.artist ? ` by ${media.artist}` : ""}`}>
    <span className="compact-media-art">{media.artworkDataUrl ? <img src={media.artworkDataUrl} alt="" /> : <Icon name="music" size="small" />}</span>
    <span className="compact-media-copy"><strong title={privacyMode ? "Media playing" : media.title}>{privacyMode ? "Media playing" : media.title || "Unknown title"}</strong><small title={privacyMode ? "" : media.artist}>{privacyMode ? "" : media.artist || media.source || "Now playing"}</small></span>
    {media.playing && <span className="equalizer" aria-label="Playing"><i /><i /><i /></span>}
    <span className="compact-media-progress" aria-hidden="true"><i style={{ width: `${progress}%` }} /></span>
  </div>;
}

const SOURCE_ICONS: Record<string, IconName> = { download: "download", meeting: "today", notification: "notifications" };

function ActivityLabel({ activity, privacyMode }: { activity: LiveActivity; privacyMode: boolean }) {
  return <>{activity.source && SOURCE_ICONS[activity.source] ? <span className="activity-icon"><Icon name={SOURCE_ICONS[activity.source]} size="small" /></span> : <span className="context-mark" />}<span className="collapsed-activity"><strong>{privacyMode ? (activity.source === "notification" ? "New notification" : "Activity") : activity.title}</strong>{activity.detail && !privacyMode && <small>{activity.detail}</small>}</span></>;
}

function AgentChip({ agents, onAgent }: { agents: AgentSession[]; onAgent: (id: string) => void }) {
  const waiting = agents.find((a) => a.state === "waiting");
  const lead = waiting ?? agents[0];
  const label = waiting ? `${agentName(waiting.agent)} needs you` : agents.length === 1 ? agentName(lead.agent) : `${agents.length} agents`;
  return <button type="button" className={`agent-chip agent-${agents.length === 1 || waiting ? lead.agent : "many"} ${waiting ? "is-waiting" : ""}`} aria-label={`${label} · ${lead.detail} in ${lead.project}. Open project folder`} title={agents.map((a) => `${agentName(a.agent)} · ${a.project} · ${a.state === "waiting" ? "needs you" : a.detail}`).join("\n")} onClick={(event) => { event.stopPropagation(); onAgent(lead.id); }}>{agents.length === 1 || waiting ? <AgentGlyph agent={lead.agent} animate={!waiting} /> : <span className="agent-icons"><AgentGlyph agent="claude" /><AgentGlyph agent="codex" /></span>}<span>{label}</span></button>;
}

export function CollapsedNotch({ format, battery, unreadCount, activity, media, agents, onAgent, privacy, minimalIdle, privacyMode }: { format: AppSettings["timeFormat"]; battery: Battery | null; unreadCount: number; activity: LiveActivity | null; media: MediaStatus | null; agents: AgentSession[]; onAgent: (id: string) => void; privacy: Presence; minimalIdle: boolean; privacyMode: boolean }) {
  const hasMedia = !!media?.available;
  const slots = chooseSlots(activity, hasMedia, agents.length, minimalIdle);
  const left = slots.left.type === "activity" ? <ActivityLabel activity={slots.left.activity} privacyMode={privacyMode} /> : slots.left.type === "media" ? <CompactMedia media={media!} privacyMode={privacyMode} /> : <span className="context-mark idle-mark" />;
  const pill = slots.right.type === "pill" ? slots.right.activity : null;
  const right = slots.right.type === "agents" ? <AgentChip agents={agents} onAgent={onAgent} /> : pill ? <span className="side-pill"><span className="context-mark" />{privacyMode ? "Active" : `${pill.title}${pill.detail ? ` ${pill.detail}` : ""}`}</span> : null;
  if (minimalIdle) return <div className="collapsed-content minimal"><div className="collapsed-context" /><div className="collapsed-time"><Clock format={format} /></div><div className="collapsed-status" /></div>;
  return <div className="collapsed-content">
    <div className="collapsed-context">{left}</div>
    <div className="collapsed-time"><Clock format={format} />{privacy.microphone.length > 0 && <span className="privacy-dot mic" role="img" aria-label={`Microphone in use by ${privacy.microphone.join(", ")}`} title={`Microphone · ${privacy.microphone.join(", ")}`} />}{privacy.camera.length > 0 && <span className="privacy-dot cam" role="img" aria-label={`Camera in use by ${privacy.camera.join(", ")}`} title={`Camera · ${privacy.camera.join(", ")}`} />}</div>
    <div className="collapsed-status">{right}{!minimalIdle && unreadCount > 0 && <span className="unread-pill" aria-label={`${unreadCount} unread notifications`}>{Math.min(unreadCount, 9)}</span>}{slots.right.type === "battery" && <BatteryStatus battery={battery} />}</div>
  </div>;
}
