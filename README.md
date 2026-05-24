# MiMo Agent Playground

A live demo of **mimo-v2-pro** acting as a tool-using agent. Built on the official Xiaomi MiMo API ([api.xiaomimimo.com](https://platform.xiaomimimo.com)).

## What it does

You ask a question. MiMo:

1. **Reasons** about what tools it needs (`reasoning_content` is shown live)
2. **Calls tools** in parallel (weather, calculator, datetime, URL fetch, Wikipedia)
3. **Chains** multiple tool hops if the question requires it
4. **Synthesizes** the final answer

Every step is visible in the timeline — reasoning, tool args, raw results, latency.

## Available tools

| Tool | Description |
|------|-------------|
| `get_weather` | Open-Meteo current weather by city |
| `calculator` | Sandboxed math expression evaluator |
| `get_datetime` | Current time in any IANA timezone |
| `fetch_url` | Fetch + extract text from any https:// URL |
| `wikipedia_search` | Top Wikipedia result + summary |

## Run locally

```bash
pnpm install
echo "MIMO_API_KEY=sk-..." > .env.local
pnpm dev
```

## Architecture

- `app/page.tsx` — Chat UI, streaming NDJSON event timeline.
- `app/api/chat/route.ts` — Server-side agent loop. Calls MiMo, executes tools, appends to convo, repeats up to 6 hops. Streams every event as NDJSON.
- `app/lib/tools.ts` — Tool schemas (sent to MiMo) + executors (run server-side).

## Why MiMo for this?

`mimo-v2-pro` is Xiaomi's agentic foundation model — purpose-built for tool calling and multi-step planning. Unlike text-only chat clones, this demo shows the full agent loop: reasoning, tool selection, parallel execution, and synthesis. The `reasoning_content` field gives users a window into how the model decides what to do next.

Submitted to the [MiMo 100T Token Plan](https://100t.xiaomimimo.com).
