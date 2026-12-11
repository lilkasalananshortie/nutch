import { useEffect, useState, type DragEvent } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { native, type RecentFile } from "../lib/native";
import { useSettings } from "../stores/settings";
import { useClipboardBank } from "../stores/clipboard";
import { useStash } from "../stores/stash";
import { Icon } from "./ui/Icon";

export type ShelfTab = "screenshots" | "downloads" | "stash" | "clipboard";
const TABS: { id: ShelfTab; label: string }[] = [{ id: "screenshots", label: "Shots" }, { id: "downloads", label: "Downloads" }, { id: "stash", label: "Stash" }, { id: "clipboard", label: "Clipboard" }];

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
const open = (file: RecentFile) => void native.openFile(file.path).catch(() => undefined);
const reveal = (file: RecentFile) => void native.openFile(file.path, true).catch(() => undefined);

function FileRows({ files, onRemove }: { files: RecentFile[]; onRemove?: (file: RecentFile) => void }) {
  return <div className="shelf-list">{files.map((file) => <div key={file.path} className="shelf-file" draggable onDragStart={(event) => dragFile(event, file)}>
    <button type="button" className="shelf-open" onClick={() => open(file)} title="Open · or drag into any app">{file.isImage ? <img src={convertFileSrc(file.path)} alt="" draggable={false} /> : <span className="shelf-ext">{extension(file.name)}</span>}<span className="shelf-meta"><strong>{file.name}</strong><small>{fileSize(file.sizeBytes)} · {relativeTime(file.modifiedAt)}</small></span></button>
    <button type="button" className="shelf-action" onClick={() => reveal(file)} aria-label={`Show ${file.name} in folder`} title="Show in folder"><Icon name="folder" size="small" /></button>
    {onRemove && <button type="button" className="shelf-action" onClick={() => onRemove(file)} aria-label={`Remove ${file.name} from stash`} title="Remove from stash">×</button>}
  </div>)}</div>;
}

function Empty({ icon, title, body }: { icon: "shelf" | "clipboard" | "download"; title: string; body: string }) {
  return <div className="notifications-empty"><span><Icon name={icon} size="normal" /></span><strong>{title}</strong><small>{body}</small></div>;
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
  if (files.length === 0) return <Empty icon="shelf" title="Nothing here yet" body={kind === "screenshots" ? "Screenshots saved to Pictures\\Screenshots appear here." : "Finished downloads appear here."} />;
  if (kind === "screenshots") return <div className="shelf-grid">{files.map((file) => <figure key={file.path} className="shelf-thumb" draggable onDragStart={(event) => dragFile(event, file)}>
    <button type="button" className="shelf-thumb-open" onClick={() => open(file)} title={`${file.name} · click to open, drag into any app`}>{file.isImage ? <img src={convertFileSrc(file.path)} alt={file.name} loading="lazy" draggable={false} /> : <span>{extension(file.name)}</span>}</button>
    <figcaption>{relativeTime(file.modifiedAt)}</figcaption>
    <button type="button" className="shelf-thumb-reveal" onClick={() => reveal(file)} aria-label={`Show ${file.name} in folder`} title="Show in folder"><Icon name="folder" size="small" /></button>
  </figure>)}</div>;
  return <FileRows files={files} />;
}

function StashShelf() {
  const { files, add, remove } = useStash();
  // Ctrl+V adds a copied image or text to the stash as a new file.
  useEffect(() => {
    const onPaste = async (event: ClipboardEvent) => {
      const data = event.clipboardData;
      if (!data) return;
      const image = [...data.items].find((item) => item.type.startsWith("image/"))?.getAsFile();
      const text = data.getData("text/plain");
      if (!image && !text) return;
      event.preventDefault();
      const bytes = image ? new Uint8Array(await image.arrayBuffer()) : new TextEncoder().encode(text);
      const path = await native.savePaste(image ? "png" : "txt", Array.from(bytes)).catch(() => null);
      if (path) await add([path]);
    };
    const listener = (event: ClipboardEvent) => void onPaste(event);
    window.addEventListener("paste", listener);
    return () => window.removeEventListener("paste", listener);
  }, [add]);
  if (files.length === 0) return <Empty icon="download" title="Drop or paste files" body="Drag files onto the bar, or press Ctrl+V here, to hold them until you drag them out." />;
  return <FileRows files={files} onRemove={(file) => remove(file.path)} />;
}

function ClipboardShelf() {
  const { settings, update } = useSettings();
  const { entries, remove } = useClipboardBank();
  const [copied, setCopied] = useState<string | null>(null);
  if (!settings.clipboardHistory) return <div className="notifications-empty"><span><Icon name="clipboard" size="normal" /></span><strong>Clipboard bank is off</strong><small>Text you copy is kept in memory only, never saved to disk.</small><button className="secondary-button shelf-enable" onClick={() => void update({ clipboardHistory: true })}>Turn on</button></div>;
  if (entries.length === 0) return <Empty icon="clipboard" title="Copy something" body="Copied text appears here. Password-manager copies are skipped." />;
  const copy = async (id: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(id); window.setTimeout(() => setCopied((value) => value === id ? null : value), 1200); } catch { setCopied(null); } };
  return <div className="shelf-list">{entries.map((entry) => <div key={entry.id} className="clip-row"><button className="clip-text" onClick={() => void copy(entry.id, entry.text)} title="Copy again">{settings.privacyMode ? "•••••• hidden by Privacy mode" : entry.text}</button><small>{copied === entry.id ? "Copied" : relativeTime(entry.copiedAt)}</small><button className="clip-remove" onClick={() => remove(entry.id)} aria-label="Remove clip">×</button></div>)}</div>;
}

export function ShelfPanel({ onBack, initialTab = "screenshots" }: { onBack: () => void; initialTab?: ShelfTab }) {
  const [tab, setTab] = useState<ShelfTab>(initialTab);
  useEffect(() => setTab(initialTab), [initialTab]);
  const clipboard = useClipboardBank();
  const stash = useStash();
  const clear = tab === "clipboard" && clipboard.entries.length > 0 ? clipboard.clear : tab === "stash" && stash.files.length > 0 ? stash.clear : null;
  return <section className="notification-panel shelf-panel"><header className="panel-header notification-header"><button className="back-button" onClick={onBack} aria-label="Back to system controls"><Icon name="back" size="small" /></button><div><h1>Shelf</h1><p>{tab === "clipboard" ? "Click a clip to copy it again" : tab === "stash" ? "Ctrl+V to paste · drag into any window" : "Click to open · drag into any window"}</p></div>{clear && <button className="clear-button" onClick={clear}>Clear</button>}</header>
    <div className="segmented shelf-tabs" role="tablist" aria-label="Shelf sections">{TABS.map((item) => <button key={item.id} role="tab" aria-selected={tab === item.id} className={tab === item.id ? "selected" : ""} onClick={() => setTab(item.id)}>{item.label}{item.id === "stash" && stash.files.length > 0 ? ` ${stash.files.length}` : ""}</button>)}</div>
    <div className="notification-list shelf-body">{tab === "clipboard" ? <ClipboardShelf /> : tab === "stash" ? <StashShelf /> : <FileShelf key={tab} kind={tab} />}</div>
  </section>;
}
