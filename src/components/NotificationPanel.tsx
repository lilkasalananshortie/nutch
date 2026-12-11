import { useEffect, useState } from "react";
import { native, type WindowsNotification } from "../lib/native";
import { useNotifications } from "../stores/notifications";
import { useSettings } from "../stores/settings";
import { Icon } from "./ui/Icon";

function relativeTime(timestamp: number) { const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000)); if (minutes < 1) return "Now"; if (minutes < 60) return `${minutes}m`; const hours = Math.floor(minutes / 60); if (hours < 24) return `${hours}h`; return `${Math.floor(hours / 24)}d`; }

function WindowsInbox() {
  const { settings, update } = useSettings();
  const [state, setState] = useState<{ source: "api" | "database"; items: WindowsNotification[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const load = () => native.windowsNotifications().then((value) => { if (active) { setState(value); setError(null); } }).catch((reason) => { if (active) setError(String(reason)); });
    void load();
    const timer = window.setInterval(load, 15_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  if (error) return <div className="notifications-empty"><strong>Windows notifications unavailable</strong><small>{error}</small></div>;
  if (!state) return <p className="shelf-hint">Loading…</p>;
  return <>{state.items.length === 0 && <div className="notifications-empty"><span><Icon name="notifications" size="normal" /></span><strong>No Windows notifications</strong><small>Notifications in Windows Notification Center appear here.</small></div>}{state.items.filter((item) => !settings.mutedApps.includes(item.app)).map((item) => <article className="notification-card" key={item.id}><span className="notification-icon">{item.app.slice(0, 1).toUpperCase() || "W"}</span><div><header><strong>{settings.privacyMode ? item.app : item.title}</strong><time>{relativeTime(item.arrivedAt)}</time><button className="mute-app" onClick={() => void update({ mutedApps: [...settings.mutedApps, item.app] })} aria-label={`Mute ${item.app}`} title={`Mute ${item.app}`}>Mute</button></header><p>{settings.privacyMode ? "Hidden by Privacy mode" : `${item.app}${item.body ? ` · ${item.body}` : ""}`}</p></div></article>)}{state.source === "database" && <p className="notification-caption">Best-effort: read from Windows' notification history because the official API is not available to this build.</p>}</>;
}

export function NotificationPanel({ onBack }: { onBack: () => void }) {
  const { notifications, markAllRead, clearAll } = useNotifications();
  const [tab, setTab] = useState<"nutch" | "windows">("nutch");
  useEffect(() => markAllRead(), [markAllRead]);
  return <section className="notification-panel"><header className="panel-header notification-header"><button className="back-button" onClick={onBack} aria-label="Back to system controls"><Icon name="back" size="small" /></button><div><h1>Notifications</h1><p>{tab === "nutch" ? "Nutch alerts" : "From Windows"}</p></div>{tab === "nutch" && notifications.length > 0 && <button className="clear-button" onClick={clearAll}>Clear</button>}</header>
    <div className="segmented shelf-tabs" role="tablist" aria-label="Notification source"><button role="tab" aria-selected={tab === "nutch"} className={tab === "nutch" ? "selected" : ""} onClick={() => setTab("nutch")}>Nutch</button><button role="tab" aria-selected={tab === "windows"} className={tab === "windows" ? "selected" : ""} onClick={() => setTab("windows")}>Windows</button></div>
    <div className="notification-list shelf-body">{tab === "windows" ? <WindowsInbox /> : <>{notifications.length === 0 && <div className="notifications-empty"><span><Icon name="notifications" size="normal" /></span><strong>All caught up</strong><small>Nutch alerts will appear here.</small></div>}{notifications.map((item) => <article className="notification-card" key={item.id}><span className="notification-icon">N</span><div><header><strong>{item.title}</strong><time>{relativeTime(item.createdAt)}</time></header><p>{item.body}</p></div></article>)}</>}</div>{tab === "nutch" && <p className="notification-caption">Windows respects your notification permission. This inbox only contains alerts created by Nutch.</p>}</section>;
}
