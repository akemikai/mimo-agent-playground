/**
 * Tool registry — schemas exposed to MiMo + executors that run server-side.
 * Each tool is intentionally small and side-effect-free (or read-only) so the
 * agent loop is safe to run from a public URL.
 */

export type ToolSchema = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export const TOOL_SCHEMAS: ToolSchema[] = [
  {
    type: "function",
    function: {
      name: "get_weather",
      description:
        "Get the current weather for a city (temperature in Celsius, wind, conditions). Uses Open-Meteo, no API key needed.",
      parameters: {
        type: "object",
        properties: {
          city: {
            type: "string",
            description: "City name, e.g. 'Jakarta', 'Tokyo', 'San Francisco'.",
          },
        },
        required: ["city"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calculator",
      description:
        "Evaluate a mathematical expression. Supports + - * / ( ) ^ % and the functions sqrt, sin, cos, tan, log, ln, abs, min, max, pow.",
      parameters: {
        type: "object",
        properties: {
          expression: {
            type: "string",
            description: "Math expression, e.g. 'sqrt(144) + 7^2' or '(120 * 0.85) / 3'.",
          },
        },
        required: ["expression"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_datetime",
      description:
        "Get the current date and time in a given timezone (IANA, e.g. 'Asia/Jakarta', 'America/New_York', 'UTC').",
      parameters: {
        type: "object",
        properties: {
          timezone: {
            type: "string",
            description: "IANA timezone name. Default 'UTC' if unsure.",
          },
        },
        required: ["timezone"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description:
        "Fetch a public URL and return the first ~6KB of its plain-text content. Useful for reading a news article, a docs page, or a small JSON endpoint. Only use for trusted, public URLs.",
      parameters: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description: "Full https:// URL.",
          },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "wikipedia_search",
      description:
        "Search Wikipedia and return the top result's title and a short summary extract. Good for facts, people, places, events.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search query.",
          },
        },
        required: ["query"],
      },
    },
  },
];

// ---------- executors ----------

async function getWeather(city: string) {
  const geo = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
    { cache: "no-store" }
  );
  const geoJson = await geo.json();
  const place = geoJson?.results?.[0];
  if (!place) return { error: `City not found: ${city}` };

  const w = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`,
    { cache: "no-store" }
  );
  const wj = await w.json();
  const c = wj?.current;
  if (!c) return { error: "Weather lookup failed" };

  const codeMap: Record<number, string> = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing rime fog",
    51: "Light drizzle",
    61: "Light rain",
    63: "Moderate rain",
    65: "Heavy rain",
    71: "Light snow",
    80: "Rain showers",
    95: "Thunderstorm",
  };

  return {
    city: `${place.name}${place.admin1 ? ", " + place.admin1 : ""}, ${place.country}`,
    temperature_c: c.temperature_2m,
    humidity_pct: c.relative_humidity_2m,
    wind_kmh: c.wind_speed_10m,
    conditions: codeMap[c.weather_code] ?? `code ${c.weather_code}`,
    observed_at: c.time,
    timezone: wj.timezone,
  };
}

function calculator(expression: string) {
  // Whitelist-based evaluator. Reject anything that isn't safe math.
  const cleaned = expression.replace(/\s+/g, "").replace(/\^/g, "**");
  if (!/^[0-9+\-*/().,%a-zA-Z]+$/.test(cleaned)) {
    return { error: "Expression contains disallowed characters." };
  }
  const allowed = ["sqrt", "sin", "cos", "tan", "log", "ln", "abs", "min", "max", "pow", "pi", "e", "PI", "E"];
  const tokens = cleaned.match(/[a-zA-Z]+/g) ?? [];
  for (const t of tokens) {
    if (!allowed.includes(t)) return { error: `Unknown identifier: ${t}` };
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const fn = new Function(
      "sqrt",
      "sin",
      "cos",
      "tan",
      "log",
      "ln",
      "abs",
      "min",
      "max",
      "pow",
      "pi",
      "e",
      "PI",
      "E",
      `"use strict"; return (${cleaned});`
    );
    const value = fn(
      Math.sqrt,
      Math.sin,
      Math.cos,
      Math.tan,
      Math.log10,
      Math.log,
      Math.abs,
      Math.min,
      Math.max,
      Math.pow,
      Math.PI,
      Math.E,
      Math.PI,
      Math.E
    );
    if (typeof value !== "number" || !isFinite(value)) {
      return { error: "Result is not a finite number." };
    }
    return { expression, result: value };
  } catch (e: any) {
    return { error: `Eval failed: ${e?.message ?? "unknown"}` };
  }
}

function getDatetime(timezone: string) {
  try {
    const d = new Date();
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "long",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "long",
      timeZoneName: "short",
      hour12: false,
    });
    return {
      timezone,
      iso_utc: d.toISOString(),
      formatted: fmt.format(d),
    };
  } catch (e: any) {
    return { error: `Invalid timezone: ${timezone}` };
  }
}

async function fetchUrl(url: string) {
  if (!/^https:\/\//i.test(url)) return { error: "Only https:// URLs allowed." };
  try {
    const r = await fetch(url, {
      cache: "no-store",
      headers: { "User-Agent": "MiMoAgentPlayground/1.0 (+https://100t.xiaomimimo.com)" },
      signal: AbortSignal.timeout(10000),
    });
    const ct = r.headers.get("content-type") ?? "";
    const text = await r.text();
    const trimmed = text.length > 6000 ? text.slice(0, 6000) + "\n…[truncated]" : text;
    // Strip HTML tags for readability when content is HTML.
    const clean = ct.includes("html")
      ? trimmed
          .replace(/<script[\s\S]*?<\/script>/gi, "")
          .replace(/<style[\s\S]*?<\/style>/gi, "")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 6000)
      : trimmed;
    return { url, status: r.status, content_type: ct, content: clean };
  } catch (e: any) {
    return { error: `Fetch failed: ${e?.message ?? "unknown"}` };
  }
}

async function wikipediaSearch(query: string) {
  try {
    const s = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=1&origin=*`,
      { cache: "no-store" }
    );
    const sj = await s.json();
    const top = sj?.query?.search?.[0];
    if (!top) return { error: `No Wikipedia results for: ${query}` };
    const sum = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(top.title)}`,
      { cache: "no-store" }
    );
    const sj2 = await sum.json();
    return {
      title: sj2.title,
      description: sj2.description,
      extract: sj2.extract,
      url: sj2?.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(top.title)}`,
    };
  } catch (e: any) {
    return { error: `Wikipedia error: ${e?.message ?? "unknown"}` };
  }
}

export async function executeTool(
  name: string,
  args: Record<string, any>
): Promise<unknown> {
  try {
    switch (name) {
      case "get_weather":
        return await getWeather(String(args.city ?? ""));
      case "calculator":
        return calculator(String(args.expression ?? ""));
      case "get_datetime":
        return getDatetime(String(args.timezone ?? "UTC"));
      case "fetch_url":
        return await fetchUrl(String(args.url ?? ""));
      case "wikipedia_search":
        return await wikipediaSearch(String(args.query ?? ""));
      default:
        return { error: `Unknown tool: ${name}` };
    }
  } catch (e: any) {
    return { error: `Tool '${name}' threw: ${e?.message ?? "unknown"}` };
  }
}
