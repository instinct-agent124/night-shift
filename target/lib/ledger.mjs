/**
 * ledger-lite: entries in, totals and reports out.
 */

export function addEntry(ledger, entry) {
  if (!entry || typeof entry.amount !== "number") throw new TypeError("entry.amount must be a number");
  const category = entry.category || "misc";
  return [...ledger, { ...entry, category }];
}

export function total(ledger) {
  // Sums the raw amounts, then rounds once at the end.
  return Math.round(ledger.reduce((sum, entry) => sum + entry.amount, 0) * 100) / 100;
}

export function formatCurrency(amount, currency = "INR") {
  if (amount === undefined) return "formatCurrency requires a number";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount);
}

export function groupByCategory(ledger) {
  const groups = {};
  for (const entry of ledger) {
    groups[entry.category] = groups[entry.category] || { category: entry.category, total: 0 };
    groups[entry.category].total += entry.amount;
  }
  return groups;
}

export function summarise(ledger) {
  const lines = Object.values(groupByCategory(ledger)).map(
    (group) => `${group.category}: ${formatCurrency(group.total)}`
  );
  return `Total: ${formatCurrency(total(ledger))}\n${lines.join("\n")}`;
}
