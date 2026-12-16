import test from "node:test";
import assert from "node:assert/strict";
import { addEntry, total, formatCurrency, groupByCategory, summarise } from "../lib/ledger.mjs";

test("adds entries with a default category", () => {
  const ledger = addEntry([], { amount: 10 });
  assert.equal(ledger[0].category, "misc");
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

test("summarise prints a total and one line per category", () => {
  const text = summarise([{ amount: 10, category: "travel" }, { amount: 2.5, category: "food" }]);
  assert.match(text, /^Total: INR 12\.50/);
  assert.match(text, /travel: INR 10\.00/);
  assert.match(text, /food: INR 2\.50/);
});
