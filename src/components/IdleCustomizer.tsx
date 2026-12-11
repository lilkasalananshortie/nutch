import { getCurrentWindow } from "@tauri-apps/api/window";
import type { AppSettings } from "../lib/native";
import type { LiveActivity } from "../stores/liveActivity";
import { useSettings } from "../stores/settings";
import { CollapsedNotch } from "./notch/CollapsedNotch";
import { Toggle } from "./SettingsPanel";

type IdleKey = "idleMedia" | "idleAgents" | "idleFocusTimer" | "idleBattery" | "idleUnread" | "idleNotifications" | "showPrivacyDots" | "showDownloads" | "showMeetings";
const GROUPS: { title: string; items: { key: IdleKey; label: string; hint: string }[] }[] = [
  { title: "Left side", items: [
    { key: "idleMedia", label: "Music and media", hint: "Spotify, browsers and other players" },
    { key: "idleFocusTimer", label: "Focus and timers", hint: "Countdown while one runs" },
    { key: "showDownloads", label: "Downloads", hint: "Browser downloads in progress" },
    { key: "showMeetings", label: "Next meeting", hint: "Countdown from 15 minutes out" },
  ] },
  { title: "Right side", items: [
    { key: "idleAgents", label: "Claude and Codex", hint: "Animated icon while an agent works" },
    { key: "idleBattery", label: "Battery", hint: "Charge level when nothing else shows" },
    { key: "idleUnread", label: "Unread count", hint: "Badge for notifications you have not seen" },
  ] },
  { title: "Alerts and privacy", items: [
    { key: "idleNotifications", label: "Notifications", hint: "New Windows and Nutch alerts flash in the bar" },
    { key: "showPrivacyDots", label: "Mic and camera", hint: "Orange and green dots while an app uses them" },
  ] },
];
const PRESETS: { name: string; values: Record<IdleKey, boolean> }[] = [
  { name: "Everything", values: { idleMedia: true, idleAgents: true, idleFocusTimer: true, idleBattery: true, idleUnread: true, idleNotifications: true, showPrivacyDots: true, showDownloads: true, showMeetings: true } },
  { name: "Work", values: { idleMedia: false, idleAgents: true, idleFocusTimer: true, idleBattery: false, idleUnread: true, idleNotifications: true, showPrivacyDots: true, showDownloads: true, showMeetings: true } },
  { name: "Minimal", values: { idleMedia: false, idleAgents: true, idleFocusTimer: false, idleBattery: false, idleUnread: false, idleNotifications: true, showPrivacyDots: true, showDownloads: false, showMeetings: false } },
];

/** The values the bar uses now. The old Minimal idle switch hides media, timers, battery and the badge. */
function effective(settings: AppSettings): Record<IdleKey, boolean> {
  const quiet = settings.minimalIdleMode;
  return { idleMedia: settings.idleMedia && !quiet, idleAgents: settings.idleAgents, idleFocusTimer: settings.idleFocusTimer && !quiet, idleBattery: settings.idleBattery && !quiet, idleUnread: settings.idleUnread && !quiet, idleNotifications: settings.idleNotifications, showPrivacyDots: settings.showPrivacyDots, showDownloads: settings.showDownloads, showMeetings: settings.showMeetings };
}

const SAMPLE_AGENT = [{ id: "claude:preview", agent: "claude" as const, project: "Nutch", state: "running" as const, detail: "Editing Notch.tsx" }];
const SAMPLE_MEDIA = { available: true, title: "Midnight City", artist: "M83", album: "", source: "Spotify", playing: true, positionSeconds: 80, durationSeconds: 240, artworkDataUrl: null, canToggle: true, canNext: true, canPrevious: true };

export function IdleCustomizer() {
  const { settings, update } = useSettings();
  const values = effective(settings);
  // Writing every value at once turns the old Minimal switch into explicit choices.
  const set = (patch: Partial<Record<IdleKey, boolean>>) => void update({ ...values, ...patch, minimalIdleMode: false });
  const close = () => void getCurrentWindow().close();
  const preset = PRESETS.find((item) => (Object.keys(item.values) as IdleKey[]).every((key) => item.values[key] === values[key]))?.name;
  const notification: LiveActivity = { id: "preview-notification", kind: "interaction", title: "Discord", detail: "New message from Sam", priority: 78, source: "notification", createdAt: 0 };
  const idle = { media: values.idleMedia, agents: values.idleAgents, focusTimer: values.idleFocusTimer, battery: values.idleBattery, unread: values.idleUnread };
  const privacy = { fullscreen: false, microphone: values.showPrivacyDots ? ["Discord"] : [], camera: values.showPrivacyDots ? ["Teams"] : [] };
  const preview = (activity: LiveActivity | null) => <div className="customizer-bar notch-shell collapsed display-notch ready"><CollapsedNotch format={settings.timeFormat} battery={{ available: true, percentage: 82, charging: false, pluggedIn: false }} unreadCount={3} activity={activity} media={SAMPLE_MEDIA} agents={SAMPLE_AGENT} onAgent={() => undefined} privacy={privacy} idle={idle} privacyMode={settings.privacyMode} /></div>;
  return <div className="customizer" onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
    <header className="customizer-header" data-tauri-drag-region>
      <div data-tauri-drag-region><h1>Customize idle bar</h1><p>What Nutch shows while it is closed. Changes apply right away.</p></div>
      <button type="button" className="customizer-close" onClick={close} aria-label="Close" autoFocus>×</button>
    </header>
    <section className="customizer-preview" aria-label="Preview">
      <small>Preview</small>
      {preview(null)}
      {values.idleNotifications && <><small>When a notification arrives</small>{preview(notification)}</>}
    </section>
    <div className="segmented customizer-presets" role="group" aria-label="Presets">{PRESETS.map((item) => <button key={item.name} type="button" className={preset === item.name ? "selected" : ""} onClick={() => set(item.values)}>{item.name}</button>)}</div>
    <div className="customizer-groups">{GROUPS.map((group) => <section key={group.title}><h2>{group.title}</h2>{group.items.map((item) => <div key={item.key} className="setting-row"><span><strong>{item.label}</strong><small>{item.hint}</small></span><Toggle label={item.label} checked={values[item.key]} onChange={(value) => set({ [item.key]: value })} /></div>)}</section>)}</div>
  </div>;
}
