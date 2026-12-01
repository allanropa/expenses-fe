import type { RecurringPayment } from "../../types";
import { multiplyAmount, sumAmounts } from "../../utils/amounts";

type RecurringTotal = {
  currency: string;
  income: string;
  expense: string;
  net: string;
};

export function recurringTotals(payments: ReadonlyArray<RecurringPayment>): RecurringTotal[] {
  const groups = new Map<string, RecurringPayment[]>();
  for (const payment of payments) {
    if (!payment.is_active || payment.frequency !== "monthly") continue;
    const key = payment.currency;
    groups.set(key, [...(groups.get(key) ?? []), payment]);
  }
  return Array.from(groups.values(), (items) => {
    const income = sumAmounts(
      items.filter((item) => item.transaction_type === "income").map((item) => item.amount),
    );
    const expense = sumAmounts(
      items.filter((item) => item.transaction_type === "expense").map((item) => item.amount),
    );
    return {
      currency: items[0].currency,
      income,
      expense,
      net: sumAmounts([income, multiplyAmount(expense, "-1", expense.split(".")[1]?.length ?? 0)]),
    };
  });
}
