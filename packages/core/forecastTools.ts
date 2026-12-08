// packages/core/forecastTools.ts
// Drop these two tools into the TOOLS array in agentTools.ts

import type { Tool } from "./agentTools";

export const FORECAST_TOOLS: Tool[] = [
  {
    name: "get_forecast_and_drift",
    description: "Return receipt-backed rank/SoLV quantiles, layout probabilities, spatial neighbor lag, and top drivers for a client query and grid window. Every number links to the scan IDs and evidence hashes that produced it.",
    inputSchema: {
      type: "object",
      properties: {
        client_id: { type: "string", description: "Account / user id" },
        query: { type: "string", description: "The keyword / query" },
        horizon_days: { type: "integer", default: 7, description: "Forecast horizon" },
        grid_filter: {
          type: "object",
          description: "Optional row/col or bounding box",
          properties: {
            row: { type: "integer" },
            col: { type: "integer" },
          },
        },
      },
      required: ["client_id", "query"],
    },
  },
  {
    name: "propose_intervention_and_verify",
    description: "Propose a GBP/citation/review action paired with a scheduled re-scan so the agent can later compare predicted trajectory vs actual receipts.",
    inputSchema: {
      type: "object",
      properties: {
        client_id: { type: "string" },
        query: { type: "string" },
        intervention_type: {
          type: "string",
          enum: ["gbp_attribute", "service_alignment", "review_push", "citation_update", "landing_page"],
        },
        details: { type: "object" },
        verify_after_days: { type: "integer", default: 7 },
        target_pins: { type: "array", items: { type: "string" }, description: "Pin IDs or row:col" },
      },
      required: ["client_id", "query", "intervention_type"],
    },
  },
];
