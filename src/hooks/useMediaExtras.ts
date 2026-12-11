import { useEffect, useState } from "react";
import { native } from "../lib/native";

/** Speaker peak level 0..1, sampled ~11 times a second while active. */
export function useAudioPeak(active: boolean) {
  const [peak, setPeak] = useState(0);
  useEffect(() => {
    if (!active) { setPeak(0); return; }
    let alive = true;
    const timer = window.setInterval(() => void native.audioPeak().then((value) => { if (alive) setPeak(value); }).catch(() => undefined), 90);
    return () => { alive = false; window.clearInterval(timer); };
  }, [active]);
  return peak;
}

export interface LyricLine { at: number; text: string }

/** Parses "[mm:ss.xx] words" lines from an LRC file. */
export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const match = /^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/.exec(raw.trim());
    if (match) lines.push({ at: Number(match[1]) * 60 + Number(match[2]), text: match[3] });
  }
  return lines.sort((a, b) => a.at - b.at);
}

export function lineAt(lines: LyricLine[], seconds: number) {
  let current: LyricLine | null = null;
  for (const line of lines) { if (line.at > seconds) break; current = line; }
  return current?.text ?? "";
}

const cache = new Map<string, LyricLine[]>();

/** Synced lyrics from lrclib.net. Only runs when the user turned lyrics on. */
export function useLyrics(enabled: boolean, title: string, artist: string, duration: number) {
  const [lines, setLines] = useState<LyricLine[]>([]);
  useEffect(() => {
    if (!enabled || !title || !artist) { setLines([]); return; }
    const key = `${artist}\u0000${title}`;
    const cached = cache.get(key);
    if (cached) { setLines(cached); return; }
    const controller = new AbortController();
    const query = new URLSearchParams({ track_name: title, artist_name: artist, ...(duration > 0 ? { duration: String(Math.round(duration)) } : {}) });
    fetch(`https://lrclib.net/api/get?${query}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((body: { syncedLyrics?: string | null } | null) => { const parsed = parseLrc(body?.syncedLyrics ?? ""); cache.set(key, parsed); setLines(parsed); })
      .catch(() => setLines([]));
    return () => controller.abort();
  }, [enabled, title, artist, duration]);
  return lines;
}
