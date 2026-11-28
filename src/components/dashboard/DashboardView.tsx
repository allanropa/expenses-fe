import { ReactNode, useState } from "react";
import { ErrorMessage } from "../common";
import { useAccounts, useCards, useCategories, useDashboard } from "../../queries";
import type { Dashboard } from "../../types";
import { money, toISODateString } from "../../utils/formatters";
import { sumAmounts } from "../../utils/amounts";

function currentMonthValue() {
  return toISODateString().slice(0, 7);
}

function monthRange(value: string) {
  const [year, month] = value.split("-").map(Number);
  const today = new Date();
  const first = new Date(year || today.getFullYear(), (month || today.getMonth() + 1) - 1, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  return { start: toISODateString(first), end: toISODateString(last) };
}

function shiftedMonthValue(offset: number) {
  const today = new Date();
  return toISODateString(new Date(today.getFullYear(), today.getMonth() + offset, 1)).slice(0, 7);
}

function piePath(start: number, end: number) {
  const center = 50;
  const radius = 42;
  const startPoint = {
    x: center + radius * Math.cos(start),
    y: center + radius * Math.sin(start),
  };
  const endPoint = {
    x: center + radius * Math.cos(end),
    y: center + radius * Math.sin(end),
  };
  const largeArc = end - start > Math.PI ? 1 : 0;
  return `M ${center} ${center} L ${startPoint.x} ${startPoint.y} A ${radius} ${radius} 0 ${largeArc} 1 ${endPoint.x} ${endPoint.y} Z`;
}

function SpendingByCategory({
  items,
}: {
  items: {
    category_name: string;
    currency: string;
    amount: string | number;
  }[];
}) {
  const currencies = [...new Set(items.map((item) => item.currency))];
  if (currencies.length === 0) {
    return <p className="muted">No hay gastos en este periodo.</p>;
  }
  return (
    <div className="category-charts">
      {currencies.map((currency) => {
        const entries = items.filter((item) => item.currency === currency);
        const total = sumAmounts(entries.map((item) => String(item.amount)));
        let angle = -Math.PI / 2;
        return (
          <div className="category-chart" key={currency}>
            <div className="category-chart-visual">
              <svg
                viewBox="0 0 100 100"
                role="img"
                aria-label={`Gastos por categoría en ${currency}`}
              >
                {entries.map((entry, index) => {
                  const nextAngle = angle + (Number(entry.amount) / Number(total)) * Math.PI * 2;
                  const path = piePath(angle, nextAngle);
                  angle = nextAngle;
                  if (entries.length === 1) {
                    return (
                      <circle
                        className="chart-segment-0"
                        cx="50"
                        cy="50"
                        r="42"
                        key={entry.category_name}
                      />
                    );
                  }
                  return (
                    <path
                      className={`chart-segment chart-segment-${index % 6}`}
                      d={path}
                      key={entry.category_name}
                    />
                  );
                })}
              </svg>
              <strong>{currency}</strong>
            </div>
            <div className="category-legend">
              <div className="row">
                <span>Total {currency}</span>
                <b>{money(total, currency)}</b>
              </div>
              {entries.map((entry, index) => (
                <div className="category-legend-row" key={entry.category_name}>
                  <span className={`chart-dot chart-dot-${index % 6}`} />
                  <span>{entry.category_name}</span>
                  <b>{money(entry.amount, currency)}</b>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SpendingWidget({
  start,
  end,
  items,
}: {
  start: string;
  end: string;
  items: Dashboard["spending_by_category"];
}) {
  const [method, setMethod] = useState<"all" | "debit" | "credit">("all");
  const [source, setSource] = useState("");
  const [budgetFilter, setBudgetFilter] = useState("");
  const accounts = useAccounts();
  const archivedAccounts = useAccounts(true);
  const cards = useCards();
  const archivedCards = useCards(true);
  const params = {
    date_from: start,
    date_to: end,
    ...(method !== "all" ? { spending_method: method } : {}),
    ...(source.startsWith("account:") ? { spending_account_id: source.slice(8) } : {}),
    ...(source.startsWith("card:") ? { spending_card_id: source.slice(5) } : {}),
    ...(budgetFilter ? { spending_counts_toward_budget: budgetFilter === "true" } : {}),
  };
  const filteredActive = method !== "all" || source !== "" || budgetFilter !== "";
  const filtered = useDashboard(params, filteredActive);
  const error =
    accounts.error ??
    archivedAccounts.error ??
    cards.error ??
    archivedCards.error ??
    (filteredActive ? filtered.error : null);
  return (
    <section className="card category-spending-card">
      <h3>Gastos por categoría</h3>
      <div className="category-spending-filters">
        <label>
          Medio de pago
          <select
            value={method}
            onChange={(event) => {
              setMethod(event.target.value as typeof method);
              setSource("");
            }}
          >
            <option value="all">Todos</option>
            <option value="debit">Débito</option>
            <option value="credit">Tarjeta</option>
          </select>
        </label>
        <label>
          Cuenta o tarjeta
          <select value={source} onChange={(event) => setSource(event.target.value)}>
            <option value="">Todas</option>
            {method !== "credit" &&
              [...(accounts.data ?? []), ...(archivedAccounts.data ?? [])].map((account) => (
                <option key={`account:${account.id}`} value={`account:${account.id}`}>
                  Cuenta: {account.name}
                  {account.is_archived ? " (archivada)" : ""}
                </option>
              ))}
            {method !== "debit" &&
              [...(cards.data ?? []), ...(archivedCards.data ?? [])].map((card) => (
                <option key={`card:${card.id}`} value={`card:${card.id}`}>
                  Tarjeta: {card.name}
                  {card.is_archived ? " (archivada)" : ""}
                </option>
              ))}
          </select>
        </label>
        <label>
          Presupuesto
          <select value={budgetFilter} onChange={(event) => setBudgetFilter(event.target.value)}>
            <option value="">Todos</option>
            <option value="true">Cuenta para presupuesto</option>
            <option value="false">No cuenta para presupuesto</option>
          </select>
        </label>
      </div>
      <ErrorMessage error={error} />
      {filteredActive && filtered.isPending ? (
        <p className="muted">Cargando gastos...</p>
      ) : (
        !error && (
          <SpendingByCategory
            items={filteredActive ? (filtered.data?.spending_by_category ?? []) : items}
          />
        )
      )}
    </section>
  );
}

function storedOpenState(key: string) {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(key) !== "false";
}

function CollapsibleCard({
  storageKey,
  title,
  className = "",
  children,
}: {
  storageKey: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => storedOpenState(storageKey));

  function handleToggle(event: React.SyntheticEvent<HTMLDetailsElement>) {
    const nextOpen = event.currentTarget.open;
    setOpen(nextOpen);
    window.localStorage.setItem(storageKey, String(nextOpen));
  }

  return (
    <details
      className={`card collapsible-card ${className}`.trim()}
      open={open}
      onToggle={handleToggle}
    >
      <summary>
        <h3>{title}</h3>
      </summary>
      {children}
    </details>
  );
}

export function DashboardView() {
  const [period, setPeriod] = useState<"current" | "previous" | "custom">("current");
  const [customMonth, setCustomMonth] = useState(currentMonthValue);
  const selectedMonth =
    period === "current"
      ? shiftedMonthValue(0)
      : period === "previous"
        ? shiftedMonthValue(-1)
        : customMonth;
  const periodParams = monthRange(selectedMonth);
  const dashboard = useDashboard({ date_from: periodParams.start, date_to: periodParams.end });
  const categories = useCategories();
  if (dashboard.error) return <ErrorMessage error={dashboard.error} />;
  if (categories.error) return <ErrorMessage error={categories.error} />;
  const data = dashboard.data;
  if (!data) return <p className="muted">Cargando resumen...</p>;

  const totals = (values: Record<string, string>) =>
    Object.entries(values).map(([currency, value]) => (
      <span key={currency}>{money(value, currency)}</span>
    ));

  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Resumen financiero</p>
          <h2>Tu posición financiera</h2>
        </div>
        <div className="dashboard-filter">
          <label>
            Periodo
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value as typeof period)}
            >
              <option value="current">Este mes</option>
              <option value="previous">Mes anterior</option>
              <option value="custom">Personalizado</option>
            </select>
          </label>
          {period === "custom" && (
            <label>
              Mes
              <input
                type="month"
                value={customMonth}
                onChange={(event) => setCustomMonth(event.target.value)}
              />
            </label>
          )}
        </div>
      </header>
      <section className="dashboard-overview">
        <article className="dashboard-consumption metric">
          <span>Consumo del periodo</span>
          <strong>{totals(data.consumption_by_currency)}</strong>
          <small>
            {data.period.start} a {data.period.end}
          </small>
        </article>
        <div className="dashboard-stat-grid">
          <article className="metric">
            <span>Cuentas activas</span>
            <strong>{data.accounts.length}</strong>
          </article>
          <article className="metric">
            <span>Deudas</span>
            <strong>{data.card_debt.length + data.loan_debt.length}</strong>
          </article>
          <article className="metric">
            <span>Presupuestos excedidos</span>
            <strong>
              {data.budgets.filter((item) => Number(item.percentage_used) > 100).length}
            </strong>
          </article>
        </div>
      </section>
      <div className="dashboard-content-grid">
        <div className="dashboard-main">
          {data.recent_transactions.length > 0 ? (
            <CollapsibleCard
              storageKey="dashboard.recent-transactions.open"
              title="Últimos movimientos"
              className="list-card"
            >
              {[...data.recent_transactions]
                .sort((a, b) => {
                  const createdComparison = (b.created_at ?? "").localeCompare(a.created_at ?? "");
                  return (
                    b.transaction_date.localeCompare(a.transaction_date) ||
                    createdComparison ||
                    b.id - a.id
                  );
                })
                .map((item) => (
                  <div className="list-item" key={`${item.entry_type}-${item.id}`}>
                    <div>
                      <strong>
                        {item.description ||
                          (item.entry_type === "transfer"
                            ? "Transferencia"
                            : item.transaction_type)}
                        {item.entry_type === "transfer" && (
                          <span className="chip">Transferencia</span>
                        )}
                        {item.transaction_type === "payment" && <span className="chip">Pago</span>}
                        {item.category_id !== null && (
                          <span className="chip category-chip">
                            {categories.data?.find((category) => category.id === item.category_id)
                              ?.name ?? `Categoría #${item.category_id}`}
                          </span>
                        )}
                      </strong>
                      <small>
                        {item.transaction_date} · {item.currency} ·{" "}
                        {item.source || (item.payment_method === "credit" ? "Tarjeta" : "Cuenta")}
                        {item.destination ? ` → ${item.destination}` : ""}
                      </small>
                    </div>
                    <b className={item.transaction_type === "income" ? "positive" : "negative"}>
                      {item.transaction_type === "income" ? "+" : "-"}
                      {money(item.amount, item.currency)}
                      {item.original_amount != null && item.original_currency && (
                        <small> ≈ {money(item.original_amount, item.original_currency)}</small>
                      )}
                    </b>
                  </div>
                ))}
            </CollapsibleCard>
          ) : (
            <section className="card">
              <h3>Últimos movimientos</h3>
              <p className="muted">No hay movimientos en este periodo.</p>
            </section>
          )}
        </div>
        <aside className="dashboard-sidebar">
          <CollapsibleCard storageKey="dashboard.liquidity.open" title="Liquidez">
            {data.accounts.map((account) => (
              <div className="row" key={account.id}>
                <span>{account.name}</span>
                <b>{money(account.balance, account.currency)}</b>
              </div>
            ))}
          </CollapsibleCard>
          <CollapsibleCard storageKey="dashboard.debt.open" title="Deuda">
            {data.card_debt.length === 0 && data.loan_debt.length === 0 && (
              <p className="muted">No hay deuda registrada.</p>
            )}
            {data.card_debt.map((item, index) => (
              <div className="row" key={`card-${item.card_id}-${item.currency}-${index}`}>
                <span>
                  {item.card_name} · {item.currency}
                </span>
                <b>{money(item.amount, item.currency)}</b>
              </div>
            ))}
            {data.loan_debt.map((item) => (
              <div className="row" key={`loan-${item.id}`}>
                <span>
                  {item.name} · {item.currency}
                </span>
                <b>{money(item.outstanding, item.currency)}</b>
              </div>
            ))}
          </CollapsibleCard>
          {data.budgets.length > 0 && (
            <CollapsibleCard storageKey="dashboard.budgets.open" title="Presupuestos">
              {data.budgets.map((item) => {
                const pct = Math.min(Number(item.percentage_used), 200);
                return (
                  <div key={item.budget_id} className="mb-2">
                    <div className="row">
                      <span>
                        {item.name}
                        <small>
                          {item.percentage_used}% usado · {item.period_start} a {item.period_end}
                        </small>
                      </span>
                      <b>
                        {money(item.actual_spending, item.currency)} /{" "}
                        {money(item.accumulated_budget, item.currency)}
                      </b>
                    </div>
                    <div className="budget-progress">
                      <div style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </CollapsibleCard>
          )}
          <SpendingWidget
            start={periodParams.start}
            end={periodParams.end}
            items={data.spending_by_category ?? []}
          />
        </aside>
      </div>
    </>
  );
}
