import { NextRequest } from "next/server";
import { TOOL_SCHEMAS, executeTool } from "@/app/lib/tools";

export const runtime = "nodejs";
export const maxDuration = 60;

const BASE_URL = process.env.MIMO_BASE_URL || "https://api.xiaomimimo.com/v1";
const API_KEY = process.env.MIMO_API_KEY || "";
const MODEL = process.env.MIMO_MODEL || "mimo-v2-pro";
const MAX_TOOL_HOPS = 6;

type ChatMsg = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: any[];
  tool_call_id?: string;
  name?: string;
  reasoning_content?: string | null;
};

type AgentEvent =
  | { type: "reasoning"; hop: number; text: string }
  | { type: "assistant"; hop: number; text: string }
  | { type: "tool_call"; hop: number; id: string; name: string; arguments: string }
  | { type: "tool_result"; hop: number; id: string; name: string; result: unknown; ms: number }
  | { type: "usage"; hop: number; usage: any }
  | { type: "error"; message: string }
  | { type: "done"; hops: number };

const SYSTEM_PROMPT = `You are MiMo, an AI assistant developed by Xiaomi. You are running inside the MiMo Agent Playground — a public demo that showcases tool-using agents powered by mimo-v2-pro.

You have access to several tools. Use them whenever the user asks for something that requires up-to-date or factual information you cannot reliably know from training (weather, current time, math, fetching URLs, looking things up on Wikipedia). Chain tools when a question needs multiple lookups (e.g. weather in two cities, or "what time is it where X lives").

Be concise. After tool calls, summarize the result for the user in plain language. If a tool returns an error, explain it briefly and try a reasonable alternative when possible.

Today's date: ${new Date().toUTCString()}. Your knowledge cutoff is December 2024.`;

export async function POST(req: NextRequest) {
  if (!API_KEY) {
    return new Response(
      JSON.stringify({ error: "MIMO_API_KEY not configured on server." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  let body: { messages: ChatMsg[] };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const userHistory = (body.messages ?? []).filter(
    (m) => m.role === "user" || m.role === "assistant"
  );
  if (userHistory.length === 0) {
    return new Response(JSON.stringify({ error: "messages[] required." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Build the conversation we'll send to MiMo.
  const convo: ChatMsg[] = [
    { role: "system", content: SYSTEM_PROMPT },
    ...userHistory.map((m) => ({ role: m.role, content: m.content ?? "" } as ChatMsg)),
  ];

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enc = new TextEncoder();
      const send = (e: AgentEvent) =>
        controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));

      try {
        for (let hop = 0; hop < MAX_TOOL_HOPS; hop++) {
          const r = await fetch(`${BASE_URL}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${API_KEY}`,
            },
            body: JSON.stringify({
              model: MODEL,
              messages: convo,
              tools: TOOL_SCHEMAS,
              tool_choice: "auto",
              temperature: 0.6,
              top_p: 0.95,
              max_completion_tokens: 4000,
            }),
          });

          if (!r.ok) {
            const errText = await r.text();
            send({ type: "error", message: `MiMo API ${r.status}: ${errText.slice(0, 500)}` });
            break;
          }

          const data = await r.json();
          const choice = data?.choices?.[0];
          const msg = choice?.message;
          if (!msg) {
            send({ type: "error", message: "Empty response from MiMo." });
            break;
          }

          if (data.usage) send({ type: "usage", hop, usage: data.usage });

          if (msg.reasoning_content) {
            send({ type: "reasoning", hop, text: String(msg.reasoning_content) });
          }

          const toolCalls = msg.tool_calls ?? [];
          const content = msg.content ?? "";

          // Append assistant turn (with tool_calls if present) to convo.
          convo.push({
            role: "assistant",
            content: content,
            tool_calls: toolCalls.length ? toolCalls : undefined,
          });

          if (content && content.trim()) {
            send({ type: "assistant", hop, text: String(content) });
          }

          if (toolCalls.length === 0) {
            send({ type: "done", hops: hop + 1 });
            break;
          }

          // Execute tools in parallel.
          const exec = await Promise.all(
            toolCalls.map(async (tc: any) => {
              const id = tc.id;
              const name = tc.function?.name;
              const argsStr = tc.function?.arguments ?? "{}";
              send({ type: "tool_call", hop, id, name, arguments: argsStr });

              let args: Record<string, any> = {};
              try {
                args = JSON.parse(argsStr);
              } catch {
                args = {};
              }
              const t0 = Date.now();
              const result = await executeTool(name, args);
              const ms = Date.now() - t0;
              send({ type: "tool_result", hop, id, name, result, ms });
              return { id, name, result };
            })
          );

          // Append tool messages.
          for (const e of exec) {
            convo.push({
              role: "tool",
              tool_call_id: e.id,
              name: e.name,
              content: JSON.stringify(e.result).slice(0, 8000),
            });
          }

          if (hop === MAX_TOOL_HOPS - 1) {
            send({
              type: "error",
              message: `Reached max tool hop limit (${MAX_TOOL_HOPS}).`,
            });
          }
        }
      } catch (e: any) {
        send({ type: "error", message: `Server error: ${e?.message ?? "unknown"}` });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
