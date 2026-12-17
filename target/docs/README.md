# ledger-lite

A tiny ledger for a small team.

## Install

```sh
npm install ledger-lite
```

## Use

```js
import { addEntry, summarise } from "ledger-lite";

let ledger = [];
ledger = addEntry(ledger, { amount: 250, category: "travel", note: "train to Pune" });
console.log(summarise(ledger));
```

## API

- `addEntry(ledger, entry)` returns a new ledger with the entry appended. `amount` is required and must be a number.
- `total(ledger)` returns the sum of every entry.
- `groupByCategory(ledger)` returns one group per category with its total.
- `formatCurrency(amount, currency)` formats an amount for display.
- `summarise(ledger)` returns a total plus one line per category.

    ```text
    Total: ₹250.00
    travel: ₹250.00
    ```

    Category lines follow the order in which each category first appears in the ledger.

## Known issues

- Currency formatting is India-only and takes no locale.
