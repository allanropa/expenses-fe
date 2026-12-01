import { describe, expect, it } from "vitest";
import type { RecurringPayment } from "../../types";
import { recurringTotals } from "./recurringTotals";

function payment(overrides: Partial<RecurringPayment>): RecurringPayment {
  return {
    id: 1,
    transaction_type: "income",
    source_account_id: null,
    destination_account_id: 1,
    card_id: null,
    amount: "0",
    currency: "USD",
    category_id: 1,
    description: null,
    frequency: "monthly",
    weekday: null,
    day_of_month: 1,
    month: 1,
    start_date: "2026-01-01",
    end_date: null,
    is_active: true,
    ...overrides,
  };
}

describe("recurringTotals", () => {
  it("sums monthly entries exactly by currency and excludes other frequencies", () => {
    const totals = recurringTotals([
      payment({ amount: "0.10" }),
      payment({ amount: "0.20" }),
      payment({ transaction_type: "expense", amount: "0.35" }),
      payment({ amount: "50", frequency: "weekly" }),
      payment({ amount: "100", frequency: "yearly" }),
      payment({ transaction_type: "expense", amount: "10", currency: "COP" }),
      payment({ amount: "999", is_active: false }),
    ]);
    expect(totals).toEqual([
      { currency: "USD", income: "0.30", expense: "0.35", net: "-0.05" },
      { currency: "COP", income: "0.00", expense: "10.00", net: "-10.00" },
    ]);
  });

  it("returns no totals for an empty list", () => {
    expect(recurringTotals([])).toEqual([]);
  });
});
