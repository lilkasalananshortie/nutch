import { useEffect, useRef, useState } from "react";
import { native, type AgentSession } from "../lib/native";

export const agentName = (agent: AgentSession["agent"]) => agent === "claude" ? "Claude" : "Codex";

/** Polls Claude Code and Codex transcripts; calls onFinished once when a running turn ends cleanly. */
export function useAgentActivity(onFinished: (session: AgentSession) => void) {
  const [running, setRunning] = useState<AgentSession[]>([]);
  const previous = useRef<Map<string, AgentSession["state"]> | null>(null);
  const finished = useRef(onFinished);
  finished.current = onFinished;

  useEffect(() => {
    let active = true;
    const poll = () => native.agentActivity().then((sessions) => {
      if (!active) return;
      const before = previous.current;
      // The first poll only records state, so Nutch never announces turns that ended before it started.
      if (before) for (const session of sessions) if (session.state === "done" && before.get(session.id) === "running") finished.current(session);
      previous.current = new Map(sessions.map((session) => [session.id, session.state]));
      setRunning(sessions.filter((session) => session.state === "running"));
    }).catch(() => undefined);
    void poll();
    const timer = window.setInterval(poll, 3_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  return running;
}
