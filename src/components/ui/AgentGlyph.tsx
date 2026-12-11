import { useEffect, useState } from "react";
import type { AgentSession } from "../../lib/native";

// The same glyph cycle Claude Code shows while it works, played forward then back.
const CLAUDE_FRAMES = ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢"];

function ClaudeGlyph({ animate }: { animate: boolean }) {
  const [frame, setFrame] = useState(4);
  useEffect(() => {
    if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setFrame(4); return; }
    const timer = window.setInterval(() => setFrame((value) => (value + 1) % CLAUDE_FRAMES.length), 130);
    return () => window.clearInterval(timer);
  }, [animate]);
  return <span className="agent-glyph agent-glyph-claude" aria-hidden="true">{CLAUDE_FRAMES[frame]}</span>;
}

// Codex: a terminal prompt whose cursor blinks while it works.
function CodexGlyph({ animate }: { animate: boolean }) {
  return <svg className={`agent-glyph agent-glyph-codex ${animate ? "is-live" : ""}`} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8 20 7.4v9.2l-8 4.6-8-4.6V7.4l8-4.6ZM8.5 9.5 11 12l-2.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /><path className="codex-cursor" d="M12.5 15h3" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></svg>;
}

export function AgentGlyph({ agent, animate = true }: { agent: AgentSession["agent"]; animate?: boolean }) {
  return agent === "claude" ? <ClaudeGlyph animate={animate} /> : <CodexGlyph animate={animate} />;
}
