// apps/worker/src/forecastTrigger.ts
// Call this once a GridScan is fully completed (all pins settled).
// Wire it next to wherever you currently mark a scan COMPLETED or after the last settlePin.

import { processForecastAfterScan } from "./forecastAfterScan";

export async function maybeForecast(scanId: string) {
  try {
    await processForecastAfterScan(scanId);
    console.log("[forecast] wrote rows for scan", scanId);
  } catch (err) {
    console.warn("[forecast] failed for scan", scanId, err);
  }
}

// Example call site (add inside the worker after a scan reaches COMPLETED):
//
// if (updatedScan.status === "COMPLETED" && updatedScan.completedPins === updatedScan.totalPins) {
//   await maybeForecast(updatedScan.id);
// }
