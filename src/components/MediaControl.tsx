import type { CSSProperties } from "react";
import type { MediaStatus } from "../lib/native";
import { Icon } from "./ui/Icon";
import { useArtTint } from "../hooks/useArtTint";
import { lineAt, useAudioPeak, useLyrics } from "../hooks/useMediaExtras";
import { useSettings } from "../stores/settings";

function transportIcon(kind: "previous" | "play" | "pause" | "next") {
  if (kind === "previous") return <path d="M6 5h2v14H6V5Zm3 7 9-7v14l-9-7Z" />;
  if (kind === "next") return <path d="M16 5h2v14h-2V5ZM6 5l9 7-9 7V5Z" />;
  if (kind === "pause") return <path d="M7 5h4v14H7V5Zm6 0h4v14h-4V5Z" />;
  return <path d="m8 5 11 7-11 7V5Z" />;
}

function TransportButton({ kind, disabled, onClick, label }: { kind: "previous" | "play" | "pause" | "next"; disabled: boolean; onClick: () => void; label: string }) {
  return <button className={`transport-button ${kind === "play" || kind === "pause" ? "is-primary" : ""}`} disabled={disabled} onClick={onClick} aria-label={label}><svg viewBox="0 0 24 24" aria-hidden="true">{transportIcon(kind)}</svg></button>;
}

// Five bars driven by the speaker level; the fixed offsets keep them from moving in lockstep.
const BAR_SHAPE = [0.55, 0.9, 1, 0.75, 0.5];
function Visualizer({ peak }: { peak: number }) {
  const level = Math.min(1, Math.sqrt(peak) * 1.3);
  return <span className="media-visualizer" aria-hidden="true">{BAR_SHAPE.map((shape, index) => <i key={index} style={{ transform: `scaleY(${Math.max(0.15, level * shape * (0.8 + 0.2 * Math.sin(Date.now() / 160 + index * 1.7)))})` }} />)}</span>;
}

export function MediaControl({ media, error, onControl }: { media: MediaStatus | null; error: boolean; onControl: (action: "toggle" | "next" | "previous") => void }) {
  const tint = useArtTint(media?.available ? media.artworkDataUrl : null);
  const { settings } = useSettings();
  const playing = !!media?.available && media.playing;
  const peak = useAudioPeak(playing && settings.showVisualizer);
  const lyrics = useLyrics(settings.showLyrics && !settings.privacyMode && !!media?.available, media?.title ?? "", media?.artist ?? "", media?.durationSeconds ?? 0);
  if (error) return <section className="media-card media-empty"><span>Media session unavailable</span></section>;
  if (!media?.available) return <section className="media-card media-empty"><span>No media playing</span><small>Start playback in a supported Windows app</small></section>;
  const progress = media.durationSeconds > 0 ? Math.min(100, media.positionSeconds / media.durationSeconds * 100) : 0;
  const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  return <section className="media-card media-hero" aria-label="Windows media controls" style={tint ? { "--art-tint": tint } as CSSProperties : undefined}>
    <div className="media-top"><div className="media-art">{media.artworkDataUrl ? <img src={media.artworkDataUrl} alt="" /> : <Icon name="music" size="large" />}</div>
    <div className="media-details"><span className="media-eyebrow">{playing && settings.showVisualizer && <Visualizer peak={peak} />}{media.playing ? "Now playing" : "Paused"}{media.source ? ` · ${media.source}` : ""}</span><strong title={media.title}>{media.title || "Unknown title"}</strong><span title={media.artist}>{media.artist || "Windows media"}</span>{lyrics.length > 0 && <span className="media-lyric">{lineAt(lyrics, media.positionSeconds) || "♪"}</span>}</div></div>
    <div className="media-progress"><i style={{ width: `${progress}%` }} /></div>
    {media.durationSeconds > 0 && <div className="media-times"><span>{clock(media.positionSeconds)}</span><span>{clock(media.durationSeconds)}</span></div>}
    <div className="transport-controls"><TransportButton kind="previous" disabled={!media.canPrevious} onClick={() => onControl("previous")} label="Previous track" /><TransportButton kind={media.playing ? "pause" : "play"} disabled={!media.canToggle} onClick={() => onControl("toggle")} label={media.playing ? "Pause" : "Play"} /><TransportButton kind="next" disabled={!media.canNext} onClick={() => onControl("next")} label="Next track" /></div>
  </section>;
}
