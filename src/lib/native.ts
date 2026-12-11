import { invoke } from "@tauri-apps/api/core";

export interface BatteryStatus {
  available: boolean;
  percentage: number | null;
  charging: boolean;
  pluggedIn: boolean;
}

export interface VolumeStatus {
  volume: number;
  muted: boolean;
}

export interface DisplayInfo {
  id: string;
  name: string;
  width: number;
  height: number;
  scaleFactor: number;
  primary: boolean;
}

export interface MediaStatus {
  available: boolean;
  title: string;
  artist: string;
  album: string;
  source: string;
  playing: boolean;
  positionSeconds: number;
  durationSeconds: number;
  artworkDataUrl: string | null;
  canToggle: boolean;
  canNext: boolean;
  canPrevious: boolean;
}

export interface SystemStats {
  cpuPercent: number;
  memoryPercent: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
}

export interface QuickNote {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
  private: boolean;
}

export interface PlannerItem {
  id: string;
  title: string;
  description: string;
  scheduledAt: number | null;
  reminderAt: number | null;
  completed: boolean;
  createdAt: number;
  updatedAt: number;
  tags?: string[];
  durationMinutes?: number | null;
  subtasks?: PlannerSubtask[];
}

export interface PlannerSubtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface RecentFile {
  path: string;
  name: string;
  sizeBytes: number;
  modifiedAt: number;
  isImage: boolean;
}

export interface CodexWindow {
  usedPercent: number;
  windowMinutes: number;
  resetsAt: number;
}

export interface AgentUsage {
  codex: { primary: CodexWindow | null; secondary: CodexWindow | null; planType: string | null; capturedAt: string } | null;
  claude: { tokensToday: number; outputTokensToday: number; messagesToday: number } | null;
}

export interface AgentSession {
  id: string;
  agent: "claude" | "codex";
  project: string;
  state: "running" | "waiting" | "done" | "stale";
  detail: string;
}

export interface Presence {
  fullscreen: boolean;
  microphone: string[];
  camera: string[];
}

export interface WindowsNotification {
  id: string;
  app: string;
  title: string;
  body: string;
  arrivedAt: number;
}

export interface AppSettings {
  timeFormat: "12h" | "24h";
  hoverToExpand: boolean;
  clickToExpand: boolean;
  topOffset: number;
  launchAtStartup: boolean;
  monitorId: string;
  showMedia: boolean;
  showSystemStats: boolean;
  notificationsEnabled: boolean;
  displayStyle: "notch" | "island";
  mouseWheelVolume: boolean;
  minimalIdleMode: boolean;
  doNotDisturb: boolean;
  presentationMode: boolean;
  fullscreenBehavior: "show" | "minimal" | "hide";
  onboardingCompleted: boolean;
  privacyMode: boolean;
  profile: "default" | "work" | "study" | "gaming" | "presentation";
  clipboardHistory: boolean;
  claudeDailyTokenBudget: number;
  mutedApps: string[];
  showPrivacyDots: boolean;
  showDownloads: boolean;
  showMeetings: boolean;
  idleNotifications: boolean;
  showVisualizer: boolean;
  showLyrics: boolean;
  idleMedia: boolean;
  idleAgents: boolean;
  idleFocusTimer: boolean;
  idleBattery: boolean;
  idleUnread: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  timeFormat: "12h",
  hoverToExpand: true,
  clickToExpand: true,
  topOffset: 6,
  launchAtStartup: false,
  monitorId: "primary",
  showMedia: true,
  showSystemStats: false,
  notificationsEnabled: false,
  displayStyle: "island",
  mouseWheelVolume: true,
  minimalIdleMode: false,
  doNotDisturb: false,
  presentationMode: false,
  fullscreenBehavior: "show",
  onboardingCompleted: false,
  privacyMode: false,
  profile: "default",
  clipboardHistory: false,
  claudeDailyTokenBudget: 0,
  mutedApps: [],
  showPrivacyDots: true,
  showDownloads: true,
  showMeetings: true,
  idleNotifications: true,
  showVisualizer: true,
  showLyrics: false,
  idleMedia: true,
  idleAgents: true,
  idleFocusTimer: true,
  idleBattery: true,
  idleUnread: true,
};

export const native = {
  battery: () => invoke<BatteryStatus>("get_battery_status"),
  volume: () => invoke<VolumeStatus>("get_master_volume"),
  setVolume: (value: number) => invoke<VolumeStatus>("set_master_volume", { value: Math.round(Math.max(0, Math.min(100, value))) }),
  setMuted: (muted: boolean) => invoke<VolumeStatus>("set_mute_state", { muted }),
  startAudioEvents: () => invoke<void>("start_audio_events"),
  media: () => invoke<MediaStatus>("get_media_status"),
  controlMedia: (action: "toggle" | "next" | "previous") => invoke<boolean>("control_media", { action }),
  systemStats: () => invoke<SystemStats>("get_system_stats"),
  notes: () => invoke<QuickNote[]>("list_notes"),
  saveNote: (note: QuickNote) => invoke<QuickNote>("save_note", { note }),
  deleteNote: (id: string) => invoke<void>("delete_note", { id }),
  planner: () => invoke<PlannerItem[]>("list_planner_items"),
  savePlannerItem: (item: PlannerItem) => invoke<PlannerItem>("save_planner_item", { item }),
  deletePlannerItem: (id: string) => invoke<void>("delete_planner_item", { id }),
  monitors: () => invoke<DisplayInfo[]>("list_monitors"),
  loadSettings: () => invoke<AppSettings>("load_settings"),
  saveSettings: (settings: AppSettings) => invoke<void>("save_settings", { settings }),
  setGeometry: (width: number, height: number, topOffset: number, monitorId: string) => invoke<void>("set_notch_geometry", { width, height, topOffset, monitorId }),
  reposition: (topOffset: number, monitorId: string) => invoke<void>("reposition_notch", { topOffset, monitorId }),
  quit: () => invoke<void>("quit_nutch"),
  exportBackup: (destination: string) => invoke<void>("export_backup", { destination }),
  restoreBackup: (source: string) => invoke<void>("restore_backup", { source }),
  recentFiles: (kind: "screenshots" | "downloads") => invoke<RecentFile[]>("list_recent_files", { kind }),
  setClipboardWatch: (enabled: boolean) => invoke<void>("set_clipboard_watch", { enabled }),
  presence: () => invoke<Presence>("get_presence"),
  setFullscreenHide: (enabled: boolean) => invoke<void>("set_fullscreen_hide", { enabled }),
  openAgentProject: (id: string) => invoke<void>("open_agent_project", { id }),
  savePaste: (extension: "png" | "txt", data: number[]) => invoke<string>("save_paste", { extension, data }),
  stashFiles: (paths: string[]) => invoke<RecentFile[]>("stash_files", { paths }),
  openFile: (path: string, reveal = false) => invoke<boolean>("open_file", { path, reveal }),
  activeDownloads: () => invoke<{ name: string; sizeBytes: number }[]>("active_downloads"),
  nextMeeting: () => invoke<{ title: string; startsAt: number; location: string } | null>("next_meeting"),
  claudeHookInstalled: () => invoke<boolean>("claude_hook_installed"),
  setClaudeHook: (enabled: boolean) => invoke<boolean>("set_claude_hook", { enabled }),
  audioPeak: () => invoke<number>("get_audio_peak"),
  radios: () => invoke<{ kind: "wifi" | "bluetooth"; on: boolean }[]>("get_radios"),
  setRadio: (kind: "wifi" | "bluetooth", on: boolean) => invoke<{ kind: "wifi" | "bluetooth"; on: boolean }[]>("set_radio", { kind, on }),
  openCustomizer: () => invoke<void>("open_customizer"),
  agentActivity: () => invoke<AgentSession[]>("get_agent_activity"),
  agentUsage: (since: string) => invoke<AgentUsage>("get_agent_usage", { since }),
  windowsNotifications: () => invoke<{ source: "api" | "database"; items: WindowsNotification[] }>("get_windows_notifications"),
};
