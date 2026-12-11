import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { native, type RecentFile } from "../lib/native";

const KEY = "nutch.stash.v1";
interface StashValue { files: RecentFile[]; add: (paths: string[]) => Promise<number>; remove: (path: string) => void; clear: () => void }
const StashContext = createContext<StashValue | null>(null);

function savedPaths(): string[] {
  try { const value = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; } catch { return []; }
}

/** Files dropped onto Nutch, held until dragged out or removed. Only paths are kept, never copies. */
export function StashProvider({ children }: { children: ReactNode }) {
  const [files, setFiles] = useState<RecentFile[]>([]);
  useEffect(() => { void native.stashFiles(savedPaths()).then(setFiles).catch(() => undefined); }, []);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(files.map((file) => file.path))); } catch { /* Stash is best-effort. */ } }, [files]);
  const add = useCallback(async (paths: string[]) => {
    const added = await native.stashFiles(paths).catch(() => [] as RecentFile[]);
    setFiles((current) => [...added, ...current.filter((file) => !added.some((item) => item.path === file.path))].slice(0, 50));
    return added.length;
  }, []);
  const remove = useCallback((path: string) => setFiles((current) => current.filter((file) => file.path !== path)), []);
  const clear = useCallback(() => setFiles([]), []);
  return <StashContext.Provider value={{ files, add, remove, clear }}>{children}</StashContext.Provider>;
}

export function useStash() {
  const value = useContext(StashContext);
  if (!value) throw new Error("useStash must be used inside StashProvider");
  return value;
}
