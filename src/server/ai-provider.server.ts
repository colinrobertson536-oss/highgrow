// The user's own AI provider. Every AI feature sends an OpenAI-style chat
// request here and gets an OpenAI-style chat response back, whichever provider
// is configured in Settings → Connections:
//   - OpenAI, Google Gemini, OpenRouter, Ollama and any other OpenAI-compatible
//     server: sent as-is to <base URL>/chat/completions.
//   - Anthropic: translated to and from the Messages API.
import { getSettings, SETTING_KEYS } from "@/server/settings/settings.server";
import { AI_PRESETS, type AiProviderId } from "@/lib/ai-presets";

type ContentPart =
  { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
};
export type ChatRequest = {
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
};
export type ChatResponse = {
  choices: { message: { role: "assistant"; content: string } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  model?: string;
};

export type AiConfig = {
  provider: AiProviderId;
  baseUrl: string;
  model: string;
  apiKey: string | null;
};

export class AiNotConfiguredError extends Error {
  constructor() {
    super("AI isn't set up yet. Add an AI provider in Settings → Connections.");
    this.name = "AiNotConfiguredError";
  }
}

export async function getAiConfig(): Promise<AiConfig | null> {
  const s = await getSettings([
    SETTING_KEYS.aiProvider,
    SETTING_KEYS.aiBaseUrl,
    SETTING_KEYS.aiModel,
    SETTING_KEYS.aiApiKey,
  ]);
  const provider = (s[SETTING_KEYS.aiProvider] ?? "") as AiProviderId;
  const preset = AI_PRESETS[provider];
  if (!preset) return null;
  const baseUrl = (s[SETTING_KEYS.aiBaseUrl] || preset.baseUrl).replace(/\/+$/, "");
  const model = s[SETTING_KEYS.aiModel] || preset.defaultModel;
  const apiKey = s[SETTING_KEYS.aiApiKey];
  if (!baseUrl || !model) return null;
  if (preset.needsKey && !apiKey) return null;
  return { provider, baseUrl, model, apiKey };
}

/** Pull a readable message out of an error body (OpenAI, Gemini or Anthropic shape). */
function errorMessage(text: string): string {
  try {
    const j = JSON.parse(text) as unknown;
    const first = Array.isArray(j) ? j[0] : j;
    const e = (first as { error?: { message?: string } | string } | null)?.error;
    const msg = typeof e === "string" ? e : e?.message;
    if (msg) return msg;
  } catch {
    /* not JSON */
  }
  return text.slice(0, 160);
}

function friendlyError(status: number, text: string, provider: string): Error {
  const msg = errorMessage(text);
  if (status === 401 || status === 403 || /api[ _-]?key/i.test(msg))
    return new Error(`${provider} rejected the API key. Check it in Settings → Connections.`);
  if (status === 404)
    return new Error(
      `${provider} doesn't know that model or address${msg ? ` (${msg.slice(0, 160)})` : ""}. Check the Model in Settings → Connections.`,
    );
  if (status === 429) return new Error("Rate limit hit — try again in a moment.");
  if (status === 402) return new Error(`${provider} says the account is out of credit.`);
  return new Error(`${provider} error (${status}): ${msg}`);
}

/** One chat completion with the configured provider (or an explicit config, for testing). */
export async function chatCompletion(req: ChatRequest, config?: AiConfig): Promise<ChatResponse> {
  const cfg = config ?? (await getAiConfig());
  if (!cfg) throw new AiNotConfiguredError();
  const label = AI_PRESETS[cfg.provider]?.label ?? "The AI provider";
  if (cfg.provider === "anthropic") return anthropicChat(req, cfg, label);

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  if (cfg.provider === "openrouter") headers["X-Title"] = "Highgrow";
  let resp: Response;
  try {
    resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({ model: cfg.model, ...req }),
    });
  } catch {
    throw new Error(
      cfg.provider === "ollama"
        ? "Couldn't reach Ollama. Make sure the Ollama app is running."
        : `Couldn't reach ${label}. Check your internet connection.`,
    );
  }
  if (!resp.ok) throw friendlyError(resp.status, await resp.text().catch(() => ""), label);
  const json = ((await resp.json().catch(() => ({}))) ?? {}) as ChatResponse;
  // An answer with no choices is passed on as empty text; each feature
  // already reports an empty or unreadable answer in its own words.
  const content = json.choices?.[0]?.message?.content ?? "";
  json.choices = [{ message: { role: "assistant", content } }];
  return json;
}

function dataUrlToImage(url: string) {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(url);
  if (m) return { type: "base64" as const, media_type: m[1], data: m[2] };
  return { type: "url" as const, url };
}

async function anthropicChat(
  req: ChatRequest,
  cfg: AiConfig,
  label: string,
): Promise<ChatResponse> {
  const system = req.messages
    .filter((m) => m.role === "system")
    .map((m) =>
      typeof m.content === "string"
        ? m.content
        : m.content.map((p) => ("text" in p ? p.text : "")).join("\n"),
    )
    .join("\n\n");
  const messages = req.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role,
      content:
        typeof m.content === "string"
          ? m.content
          : m.content.map((p) =>
              p.type === "text"
                ? { type: "text", text: p.text }
                : { type: "image", source: dataUrlToImage(p.image_url.url) },
            ),
    }));
  let resp: Response;
  try {
    resp = await fetch(`${cfg.baseUrl}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": cfg.apiKey ?? "",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: req.max_tokens ?? 4096,
        ...(system ? { system } : {}),
        ...(req.temperature !== undefined ? { temperature: Math.min(1, req.temperature) } : {}),
        messages,
      }),
    });
  } catch {
    throw new Error(`Couldn't reach ${label}. Check your internet connection.`);
  }
  if (!resp.ok) throw friendlyError(resp.status, await resp.text().catch(() => ""), label);
  const json = (await resp.json()) as {
    content?: { type: string; text?: string }[];
    usage?: { input_tokens?: number; output_tokens?: number };
    model?: string;
  };
  const text = (json.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text ?? "")
    .join("");
  const input = json.usage?.input_tokens;
  const output = json.usage?.output_tokens;
  return {
    model: json.model,
    choices: [{ message: { role: "assistant", content: text } }],
    usage: {
      prompt_tokens: input,
      completion_tokens: output,
      total_tokens: input !== undefined && output !== undefined ? input + output : undefined,
    },
  };
}

/** Plain text of the first choice. */
export function chatText(res: ChatResponse): string {
  return res.choices?.[0]?.message?.content ?? "";
}
