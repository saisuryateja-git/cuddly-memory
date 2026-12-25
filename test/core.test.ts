import { test } from "node:test";
import assert from "node:assert/strict";
import { violations, normalizeAllergen, needsHighValueAck } from "../lib/guardrails.ts";
import { cartHash, statusAt, isOpen, orderStatus, canCancel, etaMinutes } from "../lib/orders.ts";

const dish = { isVeg: true, isEgg: false, jainFriendly: false, allergens: ["Peanut"] };
test("allergen and diet traps", () => {
  assert.deepEqual(violations({ diet: "veg", allergens: ["peanut"] }, dish), ["allergen:peanut"]);
  assert.deepEqual(violations({ diet: "jain", allergens: [] }, dish), ["diet:jain"]);
});
test("allergen names in a request are honoured even when not in the profile", () => {
  assert.equal(normalizeAllergen("No Peanuts"), "peanut");
  assert.equal(normalizeAllergen("tree nuts"), "tree_nut");
  assert.deepEqual(violations({ diet: "nonveg", allergens: [] }, dish, ["peanuts"]), ["allergen:peanut"]);
  assert.deepEqual(violations({ diet: "veg", allergens: [] }, { isVeg: false, isEgg: false, jainFriendly: false, allergens: [] }), ["diet:veg"]);
  assert.deepEqual(violations({ diet: "veg", allergens: [] }, { isVeg: true, isEgg: false, jainFriendly: true, allergens: ["egg"] }), ["diet:veg"]);
  assert.deepEqual(violations({ diet: "eggetarian", allergens: [] }, { isVeg: false, isEgg: true, jainFriendly: false, allergens: [] }), []);
});
test("cart changes invalidate approval", () => {
  const a = { dishId: "d1", qty: 1, price: 100 };
  assert.notEqual(cartHash([a], "x"), cartHash([{ ...a, qty: 2 }], "x"));
  assert.notEqual(cartHash([a], "x"), cartHash([a], "y"));
  // Approval made with "no peanuts" cannot be used by a place_order call that forgets it.
  assert.notEqual(cartHash([a], "x"), cartHash([a], "x", ["peanut"]));
  assert.equal(cartHash([a], "x", ["Peanuts"]), cartHash([a], "x", ["peanut"]));
});
test("high value orders need a second confirmation", () => {
  assert.equal(needsHighValueAck(2000), false);
  assert.equal(needsHighValueAck(2001), true);
});
test("lifecycle and overnight hours", () => {
  assert.equal(statusAt(new Date(0), new Date(130_000)), "PREPARING");
  assert.equal(isOpen("18:00", "02:00", new Date("2026-12-27T00:30:00+05:30")), true);
  const placed = new Date(0);
  assert.equal(orderStatus(placed, null, new Date(250_000)), "DELIVERED");
  assert.equal(orderStatus(placed, new Date(30_000), new Date(40_000)), "CANCELLED");
  assert.equal(canCancel(placed, null, new Date(179_000)), true);
  assert.equal(canCancel(placed, null, new Date(180_000)), false);
  assert.equal(canCancel(placed, new Date(10_000), new Date(20_000)), false);
});
test("eta adds prep and travel time", () => {
  assert.equal(etaMinutes(10, 12.97, 77.59, 12.97, 77.59), 10);
  assert.ok(etaMinutes(10, 12.97, 77.59, 13.0, 77.59) > 10);
});
