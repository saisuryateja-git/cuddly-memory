import { test } from "node:test";
import assert from "node:assert/strict";
import { violations } from "../lib/guardrails.ts";
import { cartHash, statusAt, isOpen } from "../lib/orders.ts";

const dish = { isVeg: true, isEgg: false, jainFriendly: false, allergens: ["Peanut"] };
test("allergen and diet traps", () => {
  assert.deepEqual(violations({ diet: "veg", allergens: ["peanut"] }, dish), ["allergen:peanut"]);
  assert.deepEqual(violations({ diet: "jain", allergens: [] }, dish), ["diet:jain"]);
});
test("cart changes invalidate approval", () => {
  const a = { dishId: "d1", qty: 1, price: 100 };
  assert.notEqual(cartHash([a], "x"), cartHash([{ ...a, qty: 2 }], "x"));
});
test("lifecycle and overnight hours", () => {
  assert.equal(statusAt(new Date(0), new Date(130_000)), "PREPARING");
  assert.equal(isOpen("18:00", "02:00", new Date("2026-12-27T00:30:00+05:30")), true);
});
