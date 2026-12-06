// AI providers the user can pick in Settings → Connections. Shared by the
// browser (form defaults) and the server (request routing).
export type AiProviderId = "openai" | "anthropic" | "gemini" | "openrouter" | "ollama" | "custom";

export type AiPreset = {
  label: string;
  baseUrl: string;
  defaultModel: string;
  needsKey: boolean;
  keyHelpUrl?: string;
  note: string;
};

export const AI_PRESETS: Record<AiProviderId, AiPreset> = {
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-5-mini",
    needsKey: true,
    keyHelpUrl: "https://platform.openai.com/api-keys",
    note: "Pay per use. A few cents covers hundreds of drafts with a mini model.",
  },
  anthropic: {
    label: "Anthropic (Claude)",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-haiku-5-5",
    needsKey: true,
    keyHelpUrl: "https://console.anthropic.com/settings/keys",
    note: "Pay per use. Haiku is the fast, low-cost model.",
  },
  gemini: {
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-3.8-flash",
    needsKey: true,
    keyHelpUrl: "https://aistudio.google.com/apikey",
    note: "Fast and low-cost, with a free tier. If Google retires a model, put a newer one in Model.",
  },
  openrouter: {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-2.5-flash",
    needsKey: true,
    keyHelpUrl: "https://openrouter.ai/keys",
    note: "One key for many providers' models.",
  },
  ollama: {
    label: "Ollama (free, runs on this computer)",
    baseUrl: "http://127.0.0.1:11434/v1",
    defaultModel: "llama3.2",
    needsKey: false,
    keyHelpUrl: "https://ollama.com/download",
    note: "Free and private, but slower and less accurate. Card scanning needs a vision model.",
  },
  custom: {
    label: "Other OpenAI-compatible server",
    baseUrl: "",
    defaultModel: "",
    needsKey: false,
    note: "Any server that speaks the OpenAI chat completions API.",
  },
};
