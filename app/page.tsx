"use client";

import { useEffect, useRef, useState } from "react";

type AgentEvent =
  | { type: "reasoning"; hop: number; text: string }
  | { type: "assistant"; hop: number; text: string }
  | { type: "tool_call"; hop: number; id: string; name: string; arguments: string }
  | { type: "tool_result"; hop: number; id: string; name: string; result: unknown; ms: number }
  | { type: "usage"; hop: number; usage: any }
  | { type: "error"; message: string }
  | { type: "done"; hops: number };

type Turn = {
  role: "user" | "assistant";
  text: string;
  events?: AgentEvent[];
  running?: boolean;
};

const PRESETS: { label: string; prompt: string }[] = [
  {
    label: "🌦 Weather + math",
    prompt:
      "What's the temperature right now in Tokyo and Jakarta? Calculate the difference in Fahrenheit.",
  },
  {
    label: "🕐 Time across cities",
    prompt:
      "If it's 9am in San Francisco, what time is it in Singapore, Berlin, and Shanghai right now?",
  },
  {
    label: "🔬 Research a topic",
    prompt:
      "Look up the James Webb Space Telescope on Wikipedia and tell me 3 interesting facts.",
  },
  {
    label: "📈 Multi-step reasoning",
    prompt:
      "If the population of Indonesia is X, and Singapore is Y, how many times bigger is Indonesia? Use Wikipedia for both, then calculate.",
  },
  {
    label: "🌐 Read a URL",
    prompt:
      "Fetch https://en.wikipedia.org/wiki/Xiaomi and summarize what the company does in 2 sentences.",
  },
];

export default function Page() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns]);

  async function send(prompt: string) {
    if (!prompt.trim() || running) return;
    setRunning(true);

    const userTurn: Turn = { role: "user", text: prompt };
    const assistantTurn: Turn = { role: "assistant", text: "", events: [], running: true };
    setTurns((t) => [...t, userTurn, assistantTurn]);
    setInput("");

    const messagesForApi = [
      ...turns.map((t) => ({ role: t.role, content: t.text })),
      { role: "user", content: prompt },
    ];

    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: messagesForApi }),
      });
      if (!r.body) throw new Error("No response body.");
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          const trim = line.trim();
          if (!trim) continue;
          let evt: AgentEvent;
          try {
            evt = JSON.parse(trim) as AgentEvent;
          } catch {
            continue;
          }
          setTurns((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            if (!last || last.role !== "assistant") return prev;
            last.events = [...(last.events ?? []), evt];
            if (evt.type === "assistant") {
              last.text = evt.text;
            }
            if (evt.type === "done" || evt.type === "error") {
              last.running = false;
            }
            return copy;
          });
        }
      }
    } catch (e: any) {
      setTurns((prev) => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        if (last && last.role === "assistant") {
          last.events = [...(last.events ?? []), { type: "error", message: e?.message ?? "Network error" }];
          last.running = false;
        }
        return copy;
      });
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className="relative mx-auto flex max-w-4xl flex-col px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-accent2 text-lg font-bold">
            M
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              MiMo Agent Playground
            </h1>
            <p className="text-xs text-muted sm:text-sm">
              Watch <span className="text-[#e8e9ee]">mimo-v2-pro</span> reason, plan, and call tools live. Built on the official MiMo API.
            </p>
          </div>
        </div>
      </header>

      {turns.length === 0 && (
        <section className="mb-6 rounded-2xl border border-border bg-panel/60 p-5">
          <h2 className="mb-3 text-sm font-medium text-[#e8e9ee]">Try a demo prompt</h2>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => send(p.prompt)}
                disabled={running}
                className="rounded-full border border-border bg-bg/60 px-3 py-1.5 text-xs text-[#cfd1dc] transition hover:border-accent hover:text-white disabled:opacity-40"
              >
                {p.label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">
            Tools available: <span className="text-[#cfd1dc]">get_weather</span>,{" "}
            <span className="text-[#cfd1dc]">calculator</span>,{" "}
            <span className="text-[#cfd1dc]">get_datetime</span>,{" "}
            <span className="text-[#cfd1dc]">fetch_url</span>,{" "}
            <span className="text-[#cfd1dc]">wikipedia_search</span>
          </p>
        </section>
      )}

      <div ref={scrollRef} className="mb-4 flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
        {turns.map((t, i) => (
          <TurnView key={i} turn={t} />
        ))}
      </div>

      <form
        className="sticky bottom-0 mt-auto flex gap-2 rounded-2xl border border-border bg-panel/80 p-2 backdrop-blur"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask MiMo something that needs tools…"
          className="flex-1 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted"
          disabled={running}
        />
        <button
          type="submit"
          disabled={running || !input.trim()}
          className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-[#ff7028] disabled:bg-border disabled:text-muted"
        >
          {running ? "Thinking…" : "Send"}
        </button>
      </form>

      <footer className="mt-6 text-center text-xs text-muted">
        Powered by{" "}
        <a className="text-[#cfd1dc] hover:text-white" href="https://platform.xiaomimimo.com" target="_blank" rel="noreferrer">
          Xiaomi MiMo
        </a>{" "}
        · Submitted to the{" "}
        <a className="text-[#cfd1dc] hover:text-white" href="https://100t.xiaomimimo.com" target="_blank" rel="noreferrer">
          MiMo 100T Token Plan
        </a>
      </footer>
    </main>
  );
}

function TurnView({ turn }: { turn: Turn }) {
  if (turn.role === "user") {
    return (
      <div className="self-end max-w-[85%] rounded-2xl rounded-tr-md border border-border bg-panel px-4 py-2.5 text-sm">
        {turn.text}
      </div>
    );
  }

  return (
    <div className="self-start w-full max-w-[95%] rounded-2xl rounded-tl-md border border-border bg-panel/40 p-4">
      <AgentTimeline events={turn.events ?? []} running={!!turn.running} />
      {turn.text && (
        <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[#e8e9ee]">
          {turn.text}
        </div>
      )}
    </div>
  );
}

function AgentTimeline({ events, running }: { events: AgentEvent[]; running: boolean }) {
  const [showReasoning, setShowReasoning] = useState(false);
  const reasoningChunks = events.filter((e) => e.type === "reasoning") as Extract<AgentEvent, { type: "reasoning" }>[];
  const toolCalls = events.filter(
    (e) => e.type === "tool_call" || e.type === "tool_result"
  );
  const errors = events.filter((e) => e.type === "error") as Extract<AgentEvent, { type: "error" }>[];

  // Pair tool_call with its result.
  const grouped: Record<string, { call?: any; result?: any }> = {};
  for (const e of toolCalls) {
    if (e.type === "tool_call") {
      grouped[e.id] = { ...(grouped[e.id] ?? {}), call: e };
    } else {
      grouped[e.id] = { ...(grouped[e.id] ?? {}), result: e };
    }
  }
  const orderedIds = toolCalls
    .filter((e) => e.type === "tool_call")
    .map((e: any) => e.id);

  return (
    <div className="flex flex-col gap-2 text-xs">
      {running && (
        <div className="flex items-center gap-2 text-[11px] text-muted">
          <span className="dot-pulse h-1.5 w-1.5 rounded-full bg-accent" />
          MiMo is thinking…
        </div>
      )}

      {reasoningChunks.length > 0 && (
        <div>
          <button
            onClick={() => setShowReasoning((s) => !s)}
            className="text-[11px] text-muted hover:text-[#cfd1dc]"
          >
            {showReasoning ? "▼" : "▶"} 🧠 reasoning ({reasoningChunks.length} step{reasoningChunks.length > 1 ? "s" : ""})
          </button>
          {showReasoning && (
            <div className="mt-1 rounded-lg border border-border/70 bg-bg/60 p-3 font-mono text-[11px] leading-relaxed text-[#a4a7b8]">
              {reasoningChunks.map((r, i) => (
                <div key={i} className={i > 0 ? "mt-2 border-t border-border/50 pt-2" : ""}>
                  <div className="text-muted">hop {r.hop}</div>
                  <div className="whitespace-pre-wrap">{r.text}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {orderedIds.map((id) => {
        const g = grouped[id];
        if (!g?.call) return null;
        const args = safeParseJson(g.call.arguments);
        return (
          <div key={id} className="rounded-lg border border-border/70 bg-bg/40 p-2.5">
            <div className="flex items-center gap-2">
              <span className="rounded bg-accent2/20 px-1.5 py-0.5 font-mono text-[10px] text-accent2">
                tool
              </span>
              <span className="font-mono text-[11px] text-[#e8e9ee]">{g.call.name}</span>
              {g.result ? (
                <span className="ml-auto text-[10px] text-muted">{g.result.ms}ms</span>
              ) : (
                <span className="ml-auto flex items-center gap-1 text-[10px] text-muted">
                  <span className="dot-pulse h-1 w-1 rounded-full bg-accent" /> running
                </span>
              )}
            </div>
            <div className="mt-1.5 font-mono text-[10.5px] leading-relaxed text-[#9b9eae]">
              <span className="text-muted">args</span>{" "}
              <code>{JSON.stringify(args)}</code>
            </div>
            {g.result && (
              <details className="mt-1.5 font-mono text-[10.5px] leading-relaxed text-[#9b9eae]">
                <summary className="cursor-pointer text-muted hover:text-[#cfd1dc]">
                  result
                </summary>
                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-bg/60 p-2 text-[10px] text-[#cfd1dc]">
{JSON.stringify(g.result.result, null, 2)}
                </pre>
              </details>
            )}
          </div>
        );
      })}

      {errors.map((e, i) => (
        <div key={i} className="rounded-lg border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-300">
          {e.message}
        </div>
      ))}
    </div>
  );
}

function safeParseJson(s: string): any {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
