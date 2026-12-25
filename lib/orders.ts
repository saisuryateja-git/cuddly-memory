import { createHash } from "node:crypto";
import { normalizeAllergen } from "./guardrails.ts";
export type Line = { dishId: string; qty: number; price: number };

// Fingerprint of what the user approved: lines, delivery address and "no X" rules.
export function cartHash(lines: Line[], address: string, extraAllergens: string[] = []): string {
  const rows = lines.map((l) => `${l.dishId}:${l.qty}:${l.price}`).sort();
  const extra = [...new Set(extraAllergens.map(normalizeAllergen))].filter(Boolean).sort();
  return createHash("sha256").update(JSON.stringify([rows, address, extra])).digest("hex");
}

export const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof STEPS)[number] | "CANCELLED";
export const SECONDS_PER_STEP = 60;

export function statusAt(placedAt: Date, now = new Date(), secondsPerStep = SECONDS_PER_STEP) {
  const i = Math.floor((now.getTime() - placedAt.getTime()) / 1000 / secondsPerStep);
  return STEPS[Math.max(0, Math.min(i, STEPS.length - 1))];
}

export function orderStatus(placedAt: Date, cancelledAt: Date | null, now = new Date()): OrderStatus {
  if (cancelledAt) return "CANCELLED";
  return statusAt(placedAt, now, SECONDS_PER_STEP);
}

// Cancellation is allowed only before OUT_FOR_DELIVERY (the fourth status).
export function canCancel(placedAt: Date, cancelledAt: Date | null, now = new Date()): boolean {
  if (cancelledAt) return false;
  const cutoff = placedAt.getTime() + 3 * SECONDS_PER_STEP * 1000;
  return now.getTime() < cutoff;
}

// Times are "HH:MM" in IST and may cross midnight.
export function isOpen(opens: string, closes: string, now = new Date()): boolean {
  const t = now.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  return opens <= closes ? t >= opens && t < closes : t >= opens || t < closes;
}

// Haversine distance at an assumed 20 km/h, plus prep time.
export function etaMinutes(prep: number, lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(lat2 - lat1) / 2) ** 2 +
    Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return Math.ceil(prep + ((2 * 6371 * Math.asin(Math.sqrt(h))) / 20) * 60);
}
