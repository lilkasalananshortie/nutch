import { useCallback, useEffect, useRef, useState, type MouseEvent, type WheelEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { register, unregister } from "@tauri-apps/plugin-global-shortcut";
import { useBattery } from "../../hooks/useBattery";
import { useMediaSession } from "../../hooks/useMediaSession";
import { useNotchGeometry, type NotchView } from "../../hooks/useNotchGeometry";
import { usePlanner } from "../../hooks/usePlanner";
import { agentName, useAgentActivity } from "../../hooks/useAgentActivity";
import { native, type Presence } from "../../lib/native";
import { useFocus } from "../../stores/focus";
import { useLiveActivity } from "../../stores/liveActivity";
import { useNotifications } from "../../stores/notifications";
import { useSettings } from "../../stores/settings";
import { useTimer } from "../../stores/timer";
import { FocusPanel } from "../FocusPanel";
import { NotificationPanel } from "../NotificationPanel";
import { PlannerPanel } from "../PlannerPanel";
import { QuickNotesPanel } from "../QuickNotesPanel";
import { SearchPanel } from "../SearchPanel";
import { SettingsPanel } from "../SettingsPanel";
import { Onboarding } from "../Onboarding";
import { DiagnosticsPanel } from "../DiagnosticsPanel";
import { TimerPanel } from "../TimerPanel";
import { QuickCapture } from "../QuickCapture";
import { TodayPanel } from "../TodayPanel";
import { ShelfPanel, type ShelfTab } from "../ShelfPanel";
import { useStash } from "../../stores/stash";
import { findUpdate } from "../../lib/updates";
import { CollapsedNotch } from "./CollapsedNotch";
import { ExpandedNotch } from "./ExpandedNotch";

const REMINDER_STATE_KEY = "nutch.reminder-state.v1";
function loadReminderState(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(REMINDER_STATE_KEY) ?? "{}") as Record<string, number>; } catch { return {}; }
}

export function Notch() {
  const { settings, ready } = useSettings();
  const { battery } = useBattery();
  const media = useMediaSession(settings.showMedia);
  const planner = usePlanner();
  const focus = useFocus();
  const timer = useTimer();
  const { current: activity, activities, push, upsert, remove } = useLiveActivity();
  const { notifications, unreadCount, addNotification } = useNotifications();
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<NotchView>("main");
  const [shelfTab, setShelfTab] = useState<ShelfTab>("screenshots");
  const [dropping, setDropping] = useState(false);
  const stash = useStash();
  const downloads = useRef<Map<string, number>>(new Map());
  const showDownloads = useRef(settings.showDownloads);
  showDownloads.current = settings.showDownloads;
  const collapseTimer = useRef(0);
  const lowBatteryAlerted = useRef(false);
  const reminded = useRef<Record<string, number>>(loadReminderState());

  useEffect(() => {
    if (ready && !settings.onboardingCompleted) { setView("onboarding"); setExpanded(true); }
  }, [ready, settings.onboardingCompleted]);

  const announce = (id: string, title: string, body: string, detail: string) => {
    addNotification(title, body);
    push({ id, kind: "ai", title, detail, priority: 92, expiresAt: Date.now() + 12_000 });
    if (settings.notificationsEnabled && !settings.doNotDisturb && !settings.presentationMode) {
      try { sendNotification({ title: `Nutch · ${title}`, body }); } catch { /* Native notification is best-effort. */ }
    }
  };
  const agents = useAgentActivity({
    onFinished: (session) => announce(`agent-done-${session.id}`, `${agentName(session.agent)} finished`, `${session.project} is ready for you.`, session.project),
    onWaiting: (session) => announce(`agent-wait-${session.id}`, `${agentName(session.agent)} needs you`, `${session.project} is waiting for your approval.`, session.project),
  });
  // Files dragged onto Nutch go to the Shelf stash.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter" || payload.type === "over") { setDropping(true); return; }
      setDropping(false);
      if (payload.type !== "drop" || payload.paths.length === 0) return;
      void stash.add(payload.paths).then((count) => {
        if (count === 0) return;
        push({ id: "stash-added", kind: "interaction", title: "Added to Shelf", detail: `${count} ${count === 1 ? "file" : "files"}`, priority: 75, expiresAt: Date.now() + 4_000 });
        cancelCollapse(); setShelfTab("stash"); setView("shelf"); setExpanded(true);
      });
    }).then((fn) => { unlisten = fn; });
    return () => unlisten?.();
  }, [stash.add, push]);

  // Browser downloads in progress show as a live activity, then a reminder when they finish.
  useEffect(() => {
    const poll = () => native.activeDownloads().then((active) => {
      const now = new Map(active.map((item) => [item.name, item.sizeBytes]));
      for (const name of downloads.current.keys()) if (!now.has(name)) {
        const label = /^Unconfirmed \d+/.test(name) ? "Download finished" : name;
        addNotification("Download finished", label);
        push({ id: `download-done-${name}`, kind: "interaction", title: "Download finished", detail: label, priority: 80, expiresAt: Date.now() + 8_000 });
      }
      downloads.current = now;
      if (active.length === 0 || !showDownloads.current) { remove("download"); return; }
      const total = active.reduce((sum, item) => sum + item.sizeBytes, 0);
      const megabytes = total >= 1024 ** 3 ? `${(total / 1024 ** 3).toFixed(1)} GB` : `${Math.max(0.1, total / 1024 ** 2).toFixed(1)} MB`;
      upsert({ id: "download", kind: "interaction", title: active.length === 1 ? "Downloading" : `${active.length} downloads`, detail: `${active.length === 1 ? active[0].name : "In progress"} · ${megabytes}`, priority: 35, source: "download" });
    }).catch(() => undefined);
    const timer = window.setInterval(poll, 2_000);
    return () => window.clearInterval(timer);
  }, [addNotification, push, upsert, remove]);
  // Next calendar event: a countdown from 15 minutes out, urgent in the last minute.
  useEffect(() => {
    let meeting: { title: string; startsAt: number } | null = null;
    const show = () => {
      const minutes = meeting ? Math.ceil((meeting.startsAt - Date.now()) / 60_000) : Infinity;
      if (!meeting || !settings.showMeetings || minutes > 15 || minutes < 0) { remove("meeting"); return; }
      const title = settings.privacyMode ? "Meeting" : meeting.title || "Meeting";
      upsert({ id: "meeting", kind: "interaction", title: minutes <= 1 ? "Starting now" : `In ${minutes} min`, detail: title, priority: minutes <= 1 ? 85 : 45, source: "meeting" });
    };
    const load = () => native.nextMeeting().then((value) => { meeting = value; show(); }).catch(() => undefined);
    void load();
    const loader = window.setInterval(load, 5 * 60_000);
    const ticker = window.setInterval(show, 15_000);
    return () => { window.clearInterval(loader); window.clearInterval(ticker); };
  }, [upsert, remove, settings.privacyMode, settings.showMeetings]);
  // New notifications flash in the idle bar so they are seen without opening Nutch.
  const quiet = settings.doNotDisturb || settings.presentationMode;
  const seenNutch = useRef<string | null>(null);
  useEffect(() => {
    const latest = notifications[0];
    const first = seenNutch.current === null;
    seenNutch.current = latest?.id ?? "";
    if (first || !latest || latest.read || quiet || !settings.idleNotifications) return;
    // Agent and download reminders already show their own activity.
    if (/finished|needs you/.test(latest.title)) return;
    push({ id: `notif-${latest.id}`, kind: "interaction", title: latest.title, detail: latest.body, priority: 78, source: "notification", expiresAt: Date.now() + 6_000 });
  }, [notifications, quiet, settings.idleNotifications, push]);
  const seenWindows = useRef<Set<string> | null>(null);
  useEffect(() => {
    const poll = () => native.windowsNotifications().then(({ items }) => {
      const before = seenWindows.current;
      seenWindows.current = new Set(items.map((item) => item.id));
      if (!before || quiet || !settings.idleNotifications) return;
      const fresh = items.filter((item) => !before.has(item.id) && !settings.mutedApps.includes(item.app) && Date.now() - item.arrivedAt < 60_000);
      const newest = fresh.sort((a, b) => b.arrivedAt - a.arrivedAt)[0];
      if (!newest) return;
      push({ id: `win-${newest.id}`, kind: "interaction", title: newest.app, detail: newest.title || newest.body, priority: 78, source: "notification", expiresAt: Date.now() + 6_000 });
    }).catch(() => undefined);
    void poll();
    const timer = window.setInterval(poll, 8_000);
    return () => window.clearInterval(timer);
  }, [quiet, settings.mutedApps, settings.idleNotifications, push]);
  // One quiet update check shortly after start.
  useEffect(() => {
    const timer = window.setTimeout(() => void findUpdate().then((found) => { if (found) addNotification("Update available", `Nutch ${found.version} is ready. Install it from Settings.`); }), 20_000);
    return () => window.clearTimeout(timer);
  }, [addNotification]);
  const openAgent = (id: string) => void native.openAgentProject(id).catch(() => undefined);
  const [presence, setPresence] = useState<Presence>({ fullscreen: false, microphone: [], camera: [] });
  useEffect(() => {
    let active = true;
    const poll = () => native.presence().then((value) => { if (active) setPresence(value); }).catch(() => undefined);
    void poll();
    const timer = window.setInterval(poll, 2_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  useEffect(() => { void native.setFullscreenHide(settings.fullscreenBehavior === "hide").catch(() => undefined); }, [settings.fullscreenBehavior]);
  // Minimal idle (or a fullscreen app in minimal mode) keeps the clock plus agents and alerts.
  const quietIdle = settings.minimalIdleMode || (presence.fullscreen && settings.fullscreenBehavior === "minimal");
  const idle = { media: settings.idleMedia && !quietIdle, agents: settings.idleAgents, focusTimer: settings.idleFocusTimer && !quietIdle, battery: settings.idleBattery && !quietIdle, unread: settings.idleUnread && !quietIdle };
  const wide = (idle.media && media.media?.available) || (idle.agents && agents.length > 0) || (activity !== null && activity.priority >= 70);
  const collapsedWidth = wide ? 360 : (idle.battery && battery?.available) || (idle.unread && unreadCount > 0) || activity || presence.microphone.length > 0 || presence.camera.length > 0 ? 248 : 220;
  useNotchGeometry(expanded, view, settings.topOffset, settings.monitorId, settings.displayStyle, collapsedWidth, settings.showMedia && (media.media?.available || media.error), settings.showSystemStats, settings.showLyrics, agents.length + (activities.length > 1 ? 1 : 0));

  const cancelCollapse = useCallback(() => window.clearTimeout(collapseTimer.current), []);
  const collapseSoon = useCallback((delay = 650) => {
    cancelCollapse();
    collapseTimer.current = window.setTimeout(() => { setView("main"); setExpanded(false); }, delay);
  }, [cancelCollapse]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWindow().onFocusChanged(({ payload }) => { if (!payload && expanded) collapseSoon(180); }).then((fn) => { unlisten = fn; });
    return () => unlisten?.();
  }, [expanded, collapseSoon]);
  useEffect(() => () => cancelCollapse(), [cancelCollapse]);

  useEffect(() => {
    if (media.media?.available && media.media.playing) upsert({ id: "media", kind: "media", title: media.media.title, detail: media.media.artist || "Now Playing", priority: 30 });
    else remove("media");
  }, [media.media, upsert, remove]);

  useEffect(() => {
    if (focus.session) upsert({ id: "focus", kind: "focus", title: "Focus", detail: `${Math.ceil(focus.session.remainingMs / 60_000)} min`, priority: 40 });
    else remove("focus");
  }, [focus.session, upsert, remove]);

  useEffect(() => {
    if (timer.session) upsert({ id: "timer", kind: "timer", title: "Timer", detail: `${Math.ceil(timer.session.remainingMs / 60_000)} min`, priority: 45 });
    else remove("timer");
  }, [timer.session, upsert, remove]);

  useEffect(() => {
    const checkReminders = () => {
      const now = Date.now();
      let shown = 0;
      for (const item of planner.items) {
        if (shown >= 3 || item.completed || !item.reminderAt || item.reminderAt > now || reminded.current[item.id] === item.reminderAt) continue;
        // Recover reminders missed while Nutch was closed or Windows was asleep,
        // but avoid surfacing stale items from an old planning horizon.
        if (now - item.reminderAt > 7 * 24 * 60 * 60_000) { reminded.current[item.id] = item.reminderAt; continue; }
        const missed = now - item.reminderAt > 90_000;
        const scheduled = item.scheduledAt ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(item.scheduledAt) : null;
        const body = missed ? `Missed reminder${scheduled ? ` from ${scheduled}` : ""}.` : scheduled ? `Due ${scheduled}.` : "Reminder is due now.";
        addNotification(item.title, body);
        push({ id: `reminder-${item.id}`, kind: "reminder", title: item.title, detail: missed ? "Missed planner reminder" : "Planner reminder", priority: 90, expiresAt: now + 8_000 });
        reminded.current[item.id] = item.reminderAt;
        shown += 1;
      }
      try { localStorage.setItem(REMINDER_STATE_KEY, JSON.stringify(reminded.current)); } catch { /* Recovery state is best-effort. */ }
    };
    checkReminders();
    const timer = window.setInterval(checkReminders, 30_000);
    return () => window.clearInterval(timer);
  }, [planner.items, addNotification, push]);

  useEffect(() => {
    const percentage = battery?.percentage;
    if (!settings.notificationsEnabled || percentage === null || percentage === undefined || battery?.pluggedIn) { lowBatteryAlerted.current = false; return; }
    if (percentage <= 15 && !lowBatteryAlerted.current) {
      lowBatteryAlerted.current = true;
      const body = `${percentage}% remaining. Connect a charger soon.`;
      addNotification("Low battery", body);
      push({ id: "battery-low", kind: "battery", title: "Battery low", detail: `${percentage}% remaining`, priority: 90, expiresAt: Date.now() + 7_000 });
      try { sendNotification({ title: "Nutch · Low battery", body }); } catch { /* Native notification is best-effort. */ }
    } else if (percentage > 20) lowBatteryAlerted.current = false;
  }, [battery, settings.notificationsEnabled, addNotification, push]);

  const onVolumeActivity = useCallback((status: { volume: number; muted: boolean }) => {
    if (settings.doNotDisturb || settings.presentationMode) return;
    push({ id: "volume", kind: "volume", title: status.muted ? "Muted" : "Volume", detail: status.muted ? "System audio muted" : `${status.volume}%`, priority: 70, expiresAt: Date.now() + 2_000 });
  }, [push, settings.doNotDisturb, settings.presentationMode]);
  const onWheel = useCallback((event: WheelEvent<HTMLElement>) => {
    if (!settings.mouseWheelVolume || expanded || view !== "main") return;
    event.preventDefault();
    void native.volume().then((status) => native.setVolume(status.volume + (event.deltaY < 0 ? 3 : -3))).then(onVolumeActivity).catch(() => undefined);
  }, [expanded, onVolumeActivity, settings.mouseWheelVolume, view]);
  const handleEnter = () => { cancelCollapse(); if (!ready) return; if (settings.hoverToExpand) setExpanded(true); };
  const handleClick = (event: MouseEvent) => { if (!ready || !settings.clickToExpand || view !== "main") return; if (!expanded) setExpanded(true); else if (event.currentTarget === event.target) setExpanded(false); };
  const openView = (next: NotchView) => { cancelCollapse(); setView(next); setExpanded(true); };

  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail === "search") openView("search");
      if (detail === "capture") openView("capture");
      if (detail === "shelf") { setShelfTab("stash"); openView("shelf"); }
    };
    window.addEventListener("nutch:shortcut", listener);
    return () => window.removeEventListener("nutch:shortcut", listener);
  }, []);

  useEffect(() => {
    let active = true;
    const registerShortcuts = async () => {
      try {
        await register("Alt+Space", () => { if (active) window.dispatchEvent(new CustomEvent("nutch:shortcut", { detail: "search" })); });
        await register("Alt+N", () => { if (active) window.dispatchEvent(new CustomEvent("nutch:shortcut", { detail: "capture" })); });
      } catch { /* Another application may own a shortcut; Nutch remains usable from the rail. */ }
      try { await register("Alt+S", () => { if (active) window.dispatchEvent(new CustomEvent("nutch:shortcut", { detail: "shelf" })); }); } catch { /* Shelf stays reachable from the dock. */ }
    };
    void registerShortcuts();
    return () => { active = false; void unregister("Alt+Space").catch(() => undefined); void unregister("Alt+N").catch(() => undefined); void unregister("Alt+S").catch(() => undefined); };
  }, []);

  return <main className={`notch-shell ${expanded ? "expanded" : "collapsed"} view-${view} display-${settings.displayStyle} ${ready ? "ready" : ""} ${dropping ? "is-drop-target" : ""}`} onMouseEnter={() => { cancelCollapse(); handleEnter(); }} onMouseLeave={() => { if (view === "main") collapseSoon(); }} onClick={handleClick} onContextMenu={(event) => { event.preventDefault(); void native.openCustomizer().catch(() => undefined); }} onWheel={onWheel} aria-label="Nutch system controls. Right-click to customize the idle bar">
    {!expanded && <CollapsedNotch format={settings.timeFormat} battery={battery} unreadCount={unreadCount} activity={activity} media={media.media} agents={agents} onAgent={openAgent} privacy={settings.showPrivacyDots ? presence : { ...presence, microphone: [], camera: [] }} idle={idle} privacyMode={settings.privacyMode} />}
    {expanded && view === "main" && <ExpandedNotch format={settings.timeFormat} battery={battery} media={media.media} mediaError={media.error} unreadCount={unreadCount} onVolumeActivity={onVolumeActivity} onMediaControl={(action) => void media.control(action)} onSettings={() => openView("settings")} onNotes={() => openView("notes")} onNotifications={() => openView("notifications")} onPlanner={() => openView("planner")} onSearch={() => openView("search")} onFocus={() => openView("focus")} onTimer={() => openView("timer")} plannerItems={planner.items} agents={agents} onAgent={openAgent} onToday={() => openView("today")} onShelf={() => { setShelfTab("screenshots"); openView("shelf"); }} />}
    {expanded && view === "settings" && <SettingsPanel onBack={() => setView("main")} onSetup={() => openView("onboarding")} onDiagnostics={() => openView("diagnostics")} />}
    {expanded && view === "onboarding" && <Onboarding onComplete={() => { setView("main"); setExpanded(false); }} />}
    {expanded && view === "diagnostics" && <DiagnosticsPanel onBack={() => setView("settings")} />}
    {expanded && view === "notes" && <QuickNotesPanel onBack={() => setView("main")} />}
    {expanded && view === "notifications" && <NotificationPanel onBack={() => setView("main")} />}
    {expanded && view === "planner" && <PlannerPanel onBack={() => setView("main")} />}
    {expanded && view === "search" && <SearchPanel onBack={() => setView("main")} onNotes={() => setView("notes")} onPlanner={() => setView("planner")} onSettings={() => setView("settings")} onFocus={() => setView("focus")} onTimer={() => setView("timer")} onCapture={() => setView("capture")} />}
    {expanded && view === "focus" && <FocusPanel onBack={() => setView("main")} />}
    {expanded && view === "timer" && <TimerPanel onBack={() => setView("main")} />}
    {expanded && view === "capture" && <QuickCapture onBack={() => setView("main")} />}
    {expanded && view === "today" && <TodayPanel onBack={() => setView("main")} />}
    {expanded && view === "shelf" && <ShelfPanel initialTab={shelfTab} onBack={() => setView("main")} />}
  </main>;
}
