import { useEffect, useRef, useState } from "react";
import { native, type AgentSession } from "../lib/native";

export const agentName = (agent: AgentSession["agent"]) => agent === "claude" ? "Claude" : "Codex";

interface AgentEvents { onFinished: (session: AgentSession) => void; onWaiting: (session: AgentSession) => void }

/** Polls Claude Code and Codex transcripts and reports turns that finish or start waiting on the user. */
export function useAgentActivity(events: AgentEvents) {
  const [active, setActive] = useState<AgentSession[]>([]);
  const previous = useRef<Map<string, AgentSession["state"]> | null>(null);
  const handlers = useRef(events);
  handlers.current = events;

  useEffect(() => {
    let alive = true;
    const poll = () => native.agentActivity().then((sessions) => {
      if (!alive) return;
      const before = previous.current;
      // The first poll only records state, so Nutch never announces turns that ended before it started.
      if (before) for (const session of sessions) {
        const was = before.get(session.id);
        if (session.state === "done" && (was === "running" || was === "waiting")) handlers.current.onFinished(session);
        if (session.state === "waiting" && was === "running") handlers.current.onWaiting(session);
      }
      previous.current = new Map(sessions.map((session) => [session.id, session.state]));
      setActive(sessions.filter((session) => session.state === "running" || session.state === "waiting"));
    }).catch(() => undefined);
    void poll();
    const timer = window.setInterval(poll, 3_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  return active;
}
