import { listen } from "@tauri-apps/api/event";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { native } from "../lib/native";
import { useSettings } from "./settings";

export interface ClipEntry { id: string; text: string; copiedAt: number }
interface ClipboardContextValue { entries: ClipEntry[]; clear: () => void; remove: (id: string) => void }

const MAX_ENTRIES = 30;
const ClipboardContext = createContext<ClipboardContextValue | null>(null);

// Memory-only clipboard bank: it is cleared on quit and never saved or backed up.
export function ClipboardProvider({ children }: { children: ReactNode }) {
  const { settings, ready } = useSettings();
  const [entries, setEntries] = useState<ClipEntry[]>([]);
  const enabled = ready && settings.clipboardHistory;

  useEffect(() => {
    void native.setClipboardWatch(enabled).catch(() => undefined);
    if (!enabled) { setEntries([]); return; }
    let unlisten: (() => void) | undefined;
    let active = true;
    void listen<string>("clipboard-text", ({ payload }) => {
      setEntries((current) => [{ id: crypto.randomUUID(), text: payload, copiedAt: Date.now() }, ...current.filter((entry) => entry.text !== payload)].slice(0, MAX_ENTRIES));
    }).then((fn) => { if (active) unlisten = fn; else fn(); });
    return () => { active = false; unlisten?.(); };
  }, [enabled]);

  return <ClipboardContext.Provider value={{ entries, clear: () => setEntries([]), remove: (id) => setEntries((current) => current.filter((entry) => entry.id !== id)) }}>{children}</ClipboardContext.Provider>;
}

export function useClipboardBank() {
  const value = useContext(ClipboardContext);
  if (!value) throw new Error("useClipboardBank must be used inside ClipboardProvider");
  return value;
}
