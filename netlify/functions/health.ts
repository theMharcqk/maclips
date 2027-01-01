import type { Config } from "@netlify/functions";
import { gatewayStatus } from "../../src/lib/gateway.js";
import { getEnv } from "./_shared/env";

export default async () =>
  Response.json(
    {
      ok: true,
      source: "github.com/theMharcqk/maclips",
      branch: "main",
      ai: gatewayStatus(getEnv),
    },
    { headers: { "Cache-Control": "no-store" } },
  );

export const config: Config = {
  path: "/api/health",
  method: "GET",
};
