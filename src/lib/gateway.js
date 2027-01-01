const OPENAI_KEY = ["OPENAI_API_KEY", "NETLIFY_AI_GATEWAY_KEY"];
const OPENAI_BASE = ["OPENAI_BASE_URL", "NETLIFY_AI_GATEWAY_BASE_URL"];
const GEMINI_KEY = ["GEMINI_API_KEY", "NETLIFY_AI_GATEWAY_KEY"];
const GEMINI_BASE = ["GOOGLE_GEMINI_BASE_URL", "NETLIFY_AI_GATEWAY_BASE_URL"];

export function readEnv(getEnv, names) {
  const lookup = typeof getEnv === "function" ? getEnv : () => "";
  for (const name of names) {
    const value = String(lookup(name) || "").trim();
    if (value) return value;
  }
  return "";
}

export function openaiGateway(getEnv) {
  return {
    apiKey: readEnv(getEnv, OPENAI_KEY),
    baseURL: readEnv(getEnv, OPENAI_BASE) || undefined,
  };
}

export function geminiGateway(getEnv) {
  return {
    apiKey: readEnv(getEnv, GEMINI_KEY),
    baseURL: readEnv(getEnv, GEMINI_BASE) || undefined,
  };
}

export function gatewayStatus(getEnv) {
  const openai = openaiGateway(getEnv);
  const gemini = geminiGateway(getEnv);
  return {
    suggest: Boolean(openai.apiKey),
    illustrate: Boolean(gemini.apiKey),
  };
}
