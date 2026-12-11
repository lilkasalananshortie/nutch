import { useEffect, useState, type DragEvent } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { native, type RecentFile } from "../lib/native";
import { useSettings } from "../stores/settings";
import { useClipboardBank } from "../stores/clipboard";
import { Icon } from "./ui/Icon";

type ShelfTab = "screenshots" | "downloads" | "clipboard";

function relativeTime(timestamp: number) { const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000)); if (minutes < 1) return "Now"; if (minutes < 60) return `${minutes}m`; const hours = Math.floor(minutes / 60); if (hours < 24) return `${hours}h`; return `${Math.floor(hours / 24)}d`; }
function fileSize(bytes: number) { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`; if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`; return `${(bytes / 1024 ** 3).toFixed(1)} GB`; }
function extension(name: string) { const dot = name.lastIndexOf("."); return dot > 0 ? name.slice(dot + 1, dot + 5).toUpperCase() : "FILE"; }

// The native drag needs a PNG preview; draw a small badge for files that are not images.
const badgeCache = new Map<string, string>();
function badge(label: string) {
  const cached = badgeCache.get(label);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#26262b"; context.beginPath(); context.roundRect(4, 4, 56, 56, 14); context.fill();
  context.fillStyle = "#f2f2f4"; context.font = "700 15px 'Inter Tight', sans-serif"; context.textAlign = "center"; context.textBaseline = "middle"; context.fillText(label, 32, 33);
  const url = canvas.toDataURL("image/png");
  badgeCache.set(label, url);
  return url;
}

function dragFile(event: DragEvent, file: RecentFile) {
  event.preventDefault();
  void startDrag({ item: [file.path], icon: file.isImage ? file.path : badge(extension(file.name)) }).catch(() => undefined);
}

function FileShelf({ kind }: { kind: "screenshots" | "downloads" }) {
  const [files, setFiles] = useState<RecentFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const load = () => native.recentFiles(kind).then((value) => { if (active) { setFiles(value); setError(null); } }).catch((reason) => { if (active) setError(String(reason)); });
    void load();
    const timer = window.setInterval(load, 5_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [kind]);
  if (error) return <p className="inline-error">{error}</p>;
  if (!files) return <p className="shelf-hint">Loading…</p>;
  if (files.length === 0) return <div className="notifications-empty"><span><Icon name="shelf" size="normal" /></span><strong>Nothing here yet</strong><small>{kind === "screenshots" ? "Screenshots saved to Pictures\\Screenshots appear here." : "Finished downloads appear here."}</small></div>;
  if (kind === "screenshots") return <div className="shelf-grid">{files.map((file) => <figure key={file.path} className="shelf-thumb" draggable onDragStart={(event) => dragFile(event, file)} title={`${file.name} — drag into any app`}>{file.isImage ? <img src={convertFileSrc(file.path)} alt={file.name} loading="lazy" draggable={false} /> : <span>{extension(file.name)}</span>}<figcaption>{relativeTime(file.modifiedAt)}</figcaption></figure>)}</div>;
  return <div className="shelf-list">{files.map((file) => <div key={file.path} className="shelf-file" draggable onDragStart={(event) => dragFile(event, file)} title="Drag into any app">{file.isImage ? <img src={convertFileSrc(file.path)} alt="" draggable={false} /> : <span className="shelf-ext">{extension(file.name)}</span>}<div><strong>{file.name}</strong><small>{fileSize(file.sizeBytes)} · {relativeTime(file.modifiedAt)}</small></div></div>)}</div>;
}

function ClipboardShelf() {
  const { settings, update } = useSettings();
  const { entries, remove } = useClipboardBank();
  const [copied, setCopied] = useState<string | null>(null);
  if (!settings.clipboardHistory) return <div className="notifications-empty"><span><Icon name="clipboard" size="normal" /></span><strong>Clipboard bank is off</strong><small>Text you copy is kept in memory only, never saved to disk.</small><button className="secondary-button shelf-enable" onClick={() => void update({ clipboardHistory: true })}>Turn on</button></div>;
  if (entries.length === 0) return <div className="notifications-empty"><span><Icon name="clipboard" size="normal" /></span><strong>Copy something</strong><small>Copied text appears here. Password-manager copies are skipped.</small></div>;
  const copy = async (id: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(id); window.setTimeout(() => setCopied((value) => value === id ? null : value), 1200); } catch { setCopied(null); } };
  return <div className="shelf-list">{entries.map((entry) => <div key={entry.id} className="clip-row"><button className="clip-text" onClick={() => void copy(entry.id, entry.text)} title="Copy again">{settings.privacyMode ? "•••••• hidden by Privacy mode" : entry.text}</button><small>{copied === entry.id ? "Copied" : relativeTime(entry.copiedAt)}</small><button className="clip-remove" onClick={() => remove(entry.id)} aria-label="Remove clip">×</button></div>)}</div>;
}

export function ShelfPanel({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<ShelfTab>("screenshots");
  const { entries, clear } = useClipboardBank();
  return <section className="notification-panel shelf-panel"><header className="panel-header notification-header"><button className="back-button" onClick={onBack} aria-label="Back to system controls"><Icon name="back" size="small" /></button><div><h1>Shelf</h1><p>{tab === "clipboard" ? "Click a clip to copy it again" : "Drag a file into any window"}</p></div>{tab === "clipboard" && entries.length > 0 && <button className="clear-button" onClick={clear}>Clear</button>}</header>
    <div className="segmented shelf-tabs" role="tablist" aria-label="Shelf sections">{(["screenshots", "downloads", "clipboard"] as const).map((value) => <button key={value} role="tab" aria-selected={tab === value} className={tab === value ? "selected" : ""} onClick={() => setTab(value)}>{value === "screenshots" ? "Screenshots" : value === "downloads" ? "Downloads" : "Clipboard"}</button>)}</div>
    <div className="notification-list shelf-body">{tab === "clipboard" ? <ClipboardShelf /> : <FileShelf key={tab} kind={tab} />}</div>
  </section>;
}
