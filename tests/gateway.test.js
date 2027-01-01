import { describe, expect, it } from "vitest";
import { gatewayStatus, geminiGateway, openaiGateway, readEnv } from "../src/lib/gateway.js";

describe("Netlify AI gateway env", () => {
  it("reads the first non-empty name", () => {
    const getEnv = (name) => ({ OPENAI_API_KEY: "", NETLIFY_AI_GATEWAY_KEY: "gw" }[name]);
    expect(readEnv(getEnv, ["OPENAI_API_KEY", "NETLIFY_AI_GATEWAY_KEY"])).toBe("gw");
  });

  it("builds OpenAI gateway options from injected vars", () => {
    const getEnv = (name) =>
      ({
        OPENAI_API_KEY: "sk-netlify",
        OPENAI_BASE_URL: "https://api.netlify.com/v1/ai",
      })[name];
    expect(openaiGateway(getEnv)).toEqual({
      apiKey: "sk-netlify",
      baseURL: "https://api.netlify.com/v1/ai",
    });
  });

  it("marks suggest and illustrate from gateway keys", () => {
    expect(gatewayStatus(() => "")).toEqual({ suggest: false, illustrate: false });
    expect(gatewayStatus((name) => (name === "NETLIFY_AI_GATEWAY_KEY" ? "gw" : ""))).toEqual({
      suggest: true,
      illustrate: true,
    });
  });

  it("does not invent a Gemini base URL", () => {
    expect(geminiGateway(() => "").baseURL).toBeUndefined();
  });
});
