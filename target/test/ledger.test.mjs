import test from "node:test";
import assert from "node:assert/strict";
import { addEntry, total, formatCurrency, groupByCategory, summarise } from "../lib/ledger.mjs";

test("adds entries with a default category", () => {
  const ledger = addEntry([], { amount: 10 });
  assert.equal(ledger[0].category, "misc");
});

test("groups an empty-string category under misc", () => {
  const ledger = addEntry([], { amount: 10, category: "" });
  assert.equal(ledger[0].category, "misc");
  const groups = groupByCategory(ledger);
  assert.ok(groups.misc);
  assert.equal(Object.keys(groups).length, 1);
});

test("rejects an entry without a numeric amount", () => {
  assert.throws(() => addEntry([], { amount: "10" }), TypeError);
});

test("totals three lines of 0.315 without drift", () => {
  const ledger = [{ amount: 0.315 }, { amount: 0.315 }, { amount: 0.315 }];
  assert.equal(total(ledger), 0.95);
});

test("groups entries by category", () => {
  const groups = groupByCategory([
    { amount: 10, category: "travel" },
    { amount: 5, category: "travel" },
    { amount: 2, category: "food" }
  ]);
  assert.equal(groups.travel.total, 15);
  assert.equal(groups.food.total, 2);
});

test("formats amounts with Indian thousands separators", () => {
  assert.equal(formatCurrency(1234567.89), "₹12,34,567.89");
  assert.equal(formatCurrency(12.5), "₹12.50");
});

test("returns a clear message for undefined input", () => {
  assert.equal(formatCurrency(undefined), "formatCurrency requires a number");
});

test("summarise prints a total and one line per category", () => {
  const text = summarise([{ amount: 10, category: "travel" }, { amount: 2.5, category: "food" }]);
  assert.equal(text, "Total: ₹12.50\ntravel: ₹10.00\nfood: ₹2.50");
});
