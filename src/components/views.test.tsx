// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "../queryClient";
import { SessionProvider } from "../session";
import type { Session } from "../types";
import { AccountsView } from "./accounts/AccountsView";
import { BudgetsView } from "./budgets/BudgetsView";
import { CardsView } from "./cards/CardsView";
import { DashboardView } from "./dashboard/DashboardView";
import { LoansView } from "./loans/LoansView";
import { SettingsView } from "./settings/SettingsView";
import { TransactionsView } from "./transactions/TransactionsView";
import { RecurringPaymentsPanel } from "./transactions/RecurringPaymentsPanel";

const session: Session = {
  user: { id: 1, email: "ana@example.com", display_name: "Ana" },
  csrf_token: "tok",
};

const emptyDashboard = {
  period: { start: "2026-10-01", end: "2026-10-31" },
  income_by_currency: {},
  consumption_by_currency: {},
  difference_by_currency: {},
  accounts: [],
  card_debt: [],
  loan_debt: [],
  budgets: [],
  recent_transactions: [],
};

function responseFor(url: string): unknown {
  if (url.startsWith("http://localhost:8000/api/dashboard")) return emptyDashboard;
  if (url.endsWith("/api/settings"))
    return { reporting_currency: "COP", timezone: "America/Bogota" };
  return [];
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(responseFor(url)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderView(view: ReactNode) {
  return render(
    <QueryClientProvider client={createQueryClient(false)}>
      <SessionProvider session={session}>{view}</SessionProvider>
    </QueryClientProvider>,
  );
}

describe("views render their heading", () => {
  it.each([
    ["dashboard", <DashboardView />, "Tu posición financiera"],
    ["transactions", <TransactionsView />, "Transacciones"],
    ["accounts", <AccountsView />, "Cuentas"],
    ["cards", <CardsView />, "Tarjetas"],
    ["loans", <LoansView />, "Préstamos"],
    ["budgets", <BudgetsView />, "Presupuestos"],
    ["settings", <SettingsView />, "Configuración"],
  ])("%s", async (_name, view, heading) => {
    renderView(view);
    expect(await screen.findByRole("heading", { level: 2, name: heading })).toBeTruthy();
  });
});

it("filters the spending chart without changing the dashboard totals", async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      let body: unknown = [];
      if (url.includes("/api/dashboard"))
        body = {
          ...emptyDashboard,
          consumption_by_currency: { COP: "30" },
          spending_by_category: [
            {
              category_name: "Comida",
              currency: "COP",
              amount: url.includes("spending_") ? "10" : "30",
            },
          ],
        };
      else if (url.includes("/api/accounts?archived=true"))
        body = [{ id: 3, name: "Cuenta antigua", currency: "COP", is_archived: true }];
      else if (url.endsWith("/api/cards"))
        body = [{ id: 4, name: "Visa", is_archived: false, currencies: [] }];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  renderView(<DashboardView />);
  await screen.findByText("Cuenta: Cuenta antigua (archivada)");
  expect(
    screen.getByRole("img", { name: "Gastos por categoría en COP" }).querySelector("circle"),
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Medio de pago"), { target: { value: "debit" } });
  fireEvent.change(screen.getByLabelText("Cuenta o tarjeta"), { target: { value: "account:3" } });
  await waitFor(() =>
    expect(
      calls.some(
        (url) => url.includes("spending_method=debit") && url.includes("spending_account_id=3"),
      ),
    ).toBe(true),
  );
  expect(screen.queryByRole("option", { name: "Tarjeta: Visa" })).toBeNull();
  expect(screen.getByText("Consumo del periodo").parentElement?.textContent).toContain("30");
});

it("can exclude recurring transactions from the spending chart", async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify(emptyDashboard), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  renderView(<DashboardView />);
  await screen.findByRole("heading", { level: 2, name: "Tu posición financiera" });

  fireEvent.click(screen.getByLabelText("Incluir transacciones recurrentes"));

  await waitFor(() =>
    expect(calls.some((url) => url.includes("spending_include_recurring=false"))).toBe(true),
  );
});

it("orders transactions by movement date before creation time", async () => {
  const transaction = {
    entry_type: "transaction",
    transaction_type: "expense",
    amount: "1",
    currency: "COP",
    original_amount: null,
    original_currency: null,
    account_id: 1,
    card_id: null,
    credit_purchase_id: null,
    category_id: null,
    category_ids: [],
    destination_account_id: null,
    payment_method: "debit",
    notes: null,
    status: "active",
    is_recurring: false,
    is_payment_component: false,
    payment_component_type: null,
    payment_component_id: null,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.includes("/api/transactions")
              ? [
                  {
                    ...transaction,
                    id: 1,
                    description: "Registrado después",
                    transaction_date: "2026-10-01",
                    created_at: "2026-10-20T12:00:00",
                  },
                  {
                    ...transaction,
                    id: 2,
                    description: "Fecha más reciente",
                    transaction_date: "2026-10-10",
                    created_at: "2026-10-10T12:00:00",
                  },
                ]
              : [],
          ),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ),
  );
  renderView(<TransactionsView />);
  const recent = await screen.findByText("Fecha más reciente");
  const older = screen.getByText("Registrado después");
  expect(recent.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("orders recent movements by movement date before creation time", async () => {
  const entry = {
    entry_type: "transaction",
    transaction_type: "expense",
    amount: "1",
    currency: "COP",
    original_amount: null,
    original_currency: null,
    payment_method: "cash",
    category_id: null,
    source: "Cuenta",
    destination: null,
    is_recurring: false,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.includes("/api/dashboard")
              ? {
                  ...emptyDashboard,
                  recent_transactions: [
                    {
                      ...entry,
                      id: 1,
                      description: "Fecha anterior",
                      transaction_date: "2026-10-01",
                      created_at: "2026-10-20T12:00:00",
                    },
                    {
                      ...entry,
                      id: 2,
                      description: "Fecha reciente",
                      transaction_date: "2026-10-10",
                      created_at: "2026-10-10T12:00:00",
                    },
                  ],
                }
              : [],
          ),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ),
  );
  renderView(<DashboardView />);
  const recent = await screen.findByText("Fecha reciente");
  const older = screen.getByText("Fecha anterior");
  expect(recent.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("filters transactions by date range", async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify(responseFor(url)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  renderView(<TransactionsView />);
  await screen.findByRole("heading", { level: 2, name: "Transacciones" });

  fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2026-01-01" } });
  fireEvent.change(screen.getByLabelText("Hasta"), { target: { value: "2026-01-31" } });

  await waitFor(() =>
    expect(
      calls.some(
        (url) =>
          url.includes("date_from=2026-01-01") && url.includes("date_to=2026-01-31"),
      ),
    ).toBe(true),
  );

  const callsBeforeReset = calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Restablecer filtros" }));

  expect((screen.getByLabelText("Desde") as HTMLInputElement).value).toBe("");
  expect((screen.getByLabelText("Hasta") as HTMLInputElement).value).toBe("");
  await waitFor(() =>
    expect(
      calls
        .slice(callsBeforeReset)
        .some((url) => url.includes("/api/transactions?limit=20&offset=0")),
    ).toBe(true),
  );
});

describe("add buttons open their dialog", () => {
  it.each([
    ["Agregar cuenta", <AccountsView />],
    ["Transferir", <AccountsView />],
    ["Agregar tarjeta", <CardsView />],
    ["Agregar préstamo", <LoansView />],
    ["Agregar presupuesto", <BudgetsView />],
  ])("%s", async (label, view) => {
    renderView(view);
    fireEvent.click(await screen.findByRole("button", { name: label }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

it("allows selecting a card and its currency for recurring expenses", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const data = url.endsWith("/api/cards")
        ? [
            {
              id: 1,
              name: "Visa",
              currencies: [{ currency: "COP" }, { currency: "USD" }],
            },
          ]
        : [];
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  renderView(<RecurringPaymentsPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Agregar recurrente" }));
  await waitFor(() =>
    expect((screen.getByRole("option", { name: "Tarjeta" }) as HTMLOptionElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.change(screen.getByLabelText("Medio de pago"), { target: { value: "card" } });
  expect(screen.getByLabelText("Tarjeta")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Moneda"), { target: { value: "USD" } });
  expect((screen.getByLabelText("Moneda") as HTMLSelectElement).value).toBe("USD");
});

describe("loan closing", () => {
  const jsonHeaders = { "Content-Type": "application/json" };
  const loan = {
    id: 1,
    name: "Casa",
    principal_amount: "100000",
    outstanding_principal: "80000",
    currency: "COP",
    annual_effective_rate: "0.1",
    monthly_rate: "0.008",
    term_months: 12,
    start_date: "2026-01-01",
    first_payment_date: "2026-02-01",
    record_as_income: true,
    status: "active",
    installments: [],
  };

  function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
  }

  async function openConfiguration() {
    renderView(<LoansView />);
    await screen.findByText("Casa");
    fireEvent.click(screen.getByLabelText("Acciones"));
    fireEvent.click(screen.getByRole("button", { name: "Configurar" }));
    await screen.findByLabelText("Nombre");
  }

  it("only allows the loan name to be edited", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.split("?")[0].endsWith("/api/loans")) return json([loan]);
        if (url.endsWith("/api/loans/1")) return json(loan);
        return json([]);
      }),
    );
    await openConfiguration();
    expect(screen.getByLabelText("Nombre")).toBeTruthy();
    expect(screen.queryByLabelText("Interés efectivo anual (%)")).toBeNull();
    expect(screen.queryByLabelText("Plazo en meses")).toBeNull();
    expect(screen.queryByLabelText("Fecha de inicio")).toBeNull();
    expect(screen.queryByLabelText("Primera cuota")).toBeNull();
    expect(screen.queryByLabelText("Registrar como ingreso")).toBeNull();
  });

  it("shows the close confirmation and closes the loan successfully", async () => {
    let closed = false;
    const calls: { url: string; method?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method });
        if (url.split("?")[0].endsWith("/api/loans") && !closed) return json([loan]);
        if (url.endsWith("/api/loans/1/close")) {
          closed = true;
          return json({ ...loan, status: "archived" });
        }
        if (url.endsWith("/api/loans/1")) return json(loan);
        return json([]);
      }),
    );
    await openConfiguration();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar préstamo" }));
    const confirmation = await screen.findByRole("dialog", { name: "Cerrar préstamo" });
    expect(confirmation.textContent).toContain("cuotas pendientes se eliminarán");
    expect(confirmation.textContent).toContain("pagos existentes y los registros financieros");
    expect(confirmation.textContent).toContain("no se puede deshacer");

    fireEvent.click(screen.getByRole("button", { name: "Confirmar cierre" }));
    await waitFor(() =>
      expect(calls.some((call) => call.url.endsWith("/api/loans/1/close"))).toBe(true),
    );
    expect(await screen.findByText("Préstamo cerrado correctamente.")).toBeTruthy();
    expect(await screen.findByText("No hay préstamos registrados.")).toBeTruthy();
  });

  it("keeps the confirmation open and shows a failed close request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.split("?")[0].endsWith("/api/loans")) return json([loan]);
        if (url.endsWith("/api/loans/1")) return json(loan);
        if (url.endsWith("/api/loans/1/close")) {
          return json({ detail: "No se pudo cerrar el préstamo." }, 422);
        }
        return json([]);
      }),
    );
    await openConfiguration();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar préstamo" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cierre" }));
    expect(await screen.findByText("No se pudo cerrar el préstamo.")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Cerrar préstamo" })).toBeTruthy();
  });
});

describe("errors are shown to the user", () => {
  const jsonHeaders = { "Content-Type": "application/json" };

  it("shows the backend message when accounts fail to load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ detail: "Base de datos no disponible" }), {
            status: 500,
            headers: jsonHeaders,
          }),
      ),
    );
    renderView(<AccountsView />);
    expect(await screen.findByText("Base de datos no disponible")).toBeTruthy();
  });

  it("shows the backend message inside the dialog when creating an account fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          return new Response(JSON.stringify({ detail: "Nombre duplicado" }), {
            status: 400,
            headers: jsonHeaders,
          });
        }
        return new Response("[]", { status: 200, headers: jsonHeaders });
      }),
    );
    renderView(<AccountsView />);
    fireEvent.click(await screen.findByRole("button", { name: "Agregar cuenta" }));
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Caja" } });
    fireEvent.submit(screen.getByRole("dialog").querySelector("form") as HTMLFormElement);
    expect(await screen.findByText("Nombre duplicado")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("transaction currency", () => {
  const jsonHeaders = { "Content-Type": "application/json" };
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: jsonHeaders });
  const account = {
    id: 1,
    name: "Caja USD",
    account_type: "cash",
    currency: "USD",
    current_balance: "0",
    opening_balance: "0",
    opening_balance_date: "2026-10-01",
    description: null,
    is_archived: false,
  };
  const card = {
    id: 2,
    name: "Visa",
    issuing_bank: null,
    statement_closing_day: 15,
    description: null,
    is_archived: false,
    currencies: [
      { currency: "COP", credit_limit: null, outstanding_debt: "0", available_credit: null },
    ],
    interest_rates: [],
  };
  const category = { id: 3, name: "Comida", kind: "expense", is_archived: false };

  function mockApi() {
    const posted: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          posted.push({ url, body: JSON.parse(String(init.body)) });
          return json({});
        }
        if (url.split("?")[0].endsWith("/api/accounts")) return json([account]);
        if (url.split("?")[0].endsWith("/api/cards")) return json([card]);
        if (url.endsWith("/api/categories")) return json([category]);
        return json([]);
      }),
    );
    return posted;
  }

  it("uses the account currency for a debit entry, not the card currency", async () => {
    const posted = mockApi();
    renderView(<TransactionsView />);
    fireEvent.click(screen.getByRole("button", { name: "Agregar movimiento" }));
    await screen.findByRole("option", { name: "Caja USD (USD)" });
    fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "10" } });
    fireEvent.submit(
      screen.getByRole("button", { name: "Guardar movimiento" }).closest("form") as HTMLFormElement,
    );
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].url).toMatch(/\/api\/transactions$/);
    expect(posted[0].body.currency).toBe("USD");
    expect(posted[0].body.account_id).toBe(1);
  });

  it("uses the card currency when the entry is switched to credit", async () => {
    const posted = mockApi();
    renderView(<TransactionsView />);
    fireEvent.click(screen.getByRole("button", { name: "Agregar movimiento" }));
    await screen.findByRole("option", { name: "Caja USD (USD)" });
    fireEvent.change(screen.getByLabelText("Medio"), { target: { value: "credit" } });
    fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "10" } });
    fireEvent.submit(
      screen.getByRole("button", { name: "Guardar movimiento" }).closest("form") as HTMLFormElement,
    );
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].url).toMatch(/\/api\/cards\/2\/purchases$/);
    expect(posted[0].body.currency).toBe("COP");
  });
});

describe("transaction details", () => {
  const jsonHeaders = { "Content-Type": "application/json" };
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: jsonHeaders });
  const account = {
    id: 1,
    name: "Caja USD",
    account_type: "cash",
    currency: "USD",
    current_balance: "0",
    opening_balance: "0",
    opening_balance_date: "2026-10-01",
    description: null,
    is_archived: false,
  };
  const category = { id: 3, name: "Comida", kind: "expense", is_archived: false };
  const expense = {
    id: 5,
    transaction_type: "expense",
    amount: "25.00",
    currency: "COP",
    original_amount: "6.00",
    original_currency: "USD",
    transaction_date: "2026-10-19",
    account_id: 1,
    card_id: null,
    credit_purchase_id: null,
    category_id: 3,
    payment_method: "debit",
    description: "Almuerzo",
    notes: "Con amigos",
    status: "posted",
  };
  const payment = {
    ...expense,
    id: 6,
    transaction_type: "payment",
    description: "Pago tarjeta",
    notes: null,
    original_amount: null,
    original_currency: null,
    account_id: 1,
  };

  function mockTransactions(transactions: unknown[]) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.split("?")[0].endsWith("/api/transactions")) return json(transactions);
        if (url.split("?")[0].endsWith("/api/accounts")) return json([account]);
        if (url.endsWith("/api/categories")) return json([category]);
        return json([]);
      }),
    );
  }

  it("shows the category, account, original amount, and notes of an expense", async () => {
    mockTransactions([expense]);
    renderView(<TransactionsView />);
    await screen.findByText("Almuerzo");
    fireEvent.click(screen.getByLabelText("Acciones"));
    fireEvent.click(screen.getByRole("button", { name: "Ver detalles" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Detalle del movimiento");
    expect(dialog.textContent).toContain("Comida");
    expect(dialog.textContent).toContain("Caja USD");
    expect(dialog.textContent).toContain("Monto original");
    expect(dialog.textContent).toContain("Con amigos");
  });

  it("offers details but not delete for a payment", async () => {
    mockTransactions([payment]);
    renderView(<TransactionsView />);
    await screen.findByText("Pago tarjeta");
    fireEvent.click(screen.getByLabelText("Acciones"));
    expect(screen.getByRole("button", { name: "Ver detalles" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Anular" })).toBeNull();
  });
});

describe("transaction source in details", () => {
  const jsonHeaders = { "Content-Type": "application/json" };
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: jsonHeaders });
  const card = {
    id: 2,
    name: "Visa",
    issuing_bank: null,
    statement_closing_day: 15,
    description: null,
    is_archived: false,
    currencies: [
      { currency: "COP", credit_limit: null, outstanding_debt: "0", available_credit: null },
    ],
    interest_rates: [],
  };
  const base = {
    id: 7,
    transaction_type: "expense",
    amount: "40.00",
    currency: "COP",
    original_amount: null,
    original_currency: null,
    transaction_date: "2026-10-19",
    account_id: null,
    card_id: 2,
    credit_purchase_id: null,
    category_id: 3,
    payment_method: "credit",
    description: "Cena",
    notes: null,
    status: "posted",
  };

  function mockTransactions(transactions: unknown[]) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.split("?")[0].endsWith("/api/transactions")) return json(transactions);
        if (url.split("?")[0].endsWith("/api/cards")) return json([card]);
        if (url.endsWith("/api/categories"))
          return json([{ id: 3, name: "Comida", kind: "expense", is_archived: false }]);
        return json([]);
      }),
    );
  }

  async function openDetails(description: string) {
    renderView(<TransactionsView />);
    await screen.findByText(description);
    fireEvent.click(screen.getByLabelText("Acciones"));
    fireEvent.click(screen.getByRole("button", { name: "Ver detalles" }));
    return screen.getByRole("dialog");
  }

  it("shows the card of a credit transaction and no account row", async () => {
    mockTransactions([base]);
    const dialog = await openDetails("Cena");
    expect(dialog.textContent).toContain("Tarjeta");
    expect(dialog.textContent).toContain("Visa");
    expect(dialog.textContent).not.toContain("Cuenta");
  });

  it("allows editing a card transaction description and category", async () => {
    mockTransactions([{ ...base, entry_type: "transaction", is_recurring: false }]);
    renderView(<TransactionsView />);
    await screen.findByText("Cena");
    fireEvent.click(screen.getByLabelText("Acciones"));
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect((screen.getByLabelText("Descripción") as HTMLInputElement).value).toBe("Cena");
    expect(screen.getByRole("button", { name: "Quitar Comida" })).toBeTruthy();
  });

  it("shows the account ID when the account is not in the loaded list", async () => {
    mockTransactions([
      { ...base, account_id: 9, card_id: null, payment_method: "debit", description: "Taxi" },
    ]);
    const dialog = await openDetails("Taxi");
    expect(dialog.textContent).toContain("Cuenta #9");
  });
});

describe("transaction source in the list", () => {
  const jsonHeaders = { "Content-Type": "application/json" };
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: jsonHeaders });
  const card = {
    id: 2,
    name: "Visa",
    issuing_bank: null,
    statement_closing_day: 15,
    description: null,
    is_archived: false,
    currencies: [
      { currency: "COP", credit_limit: null, outstanding_debt: "0", available_credit: null },
    ],
    interest_rates: [],
  };
  const base = {
    id: 7,
    transaction_type: "expense",
    amount: "40.00",
    currency: "COP",
    original_amount: null,
    original_currency: null,
    transaction_date: "2026-10-19",
    account_id: null,
    card_id: 2,
    credit_purchase_id: null,
    category_id: 3,
    payment_method: "credit",
    description: "Cena",
    notes: null,
    status: "posted",
  };

  function mockTransactions(transactions: unknown[]) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.split("?")[0].endsWith("/api/transactions")) return json(transactions);
        if (url.split("?")[0].endsWith("/api/cards")) return json([card]);
        if (url.endsWith("/api/categories"))
          return json([{ id: 3, name: "Comida", kind: "expense", is_archived: false }]);
        return json([]);
      }),
    );
  }

  it("shows the card name next to the date and currency", async () => {
    mockTransactions([base]);
    renderView(<TransactionsView />);
    expect(await screen.findByText("2026-10-19 · COP · Visa")).toBeTruthy();
  });

  it("shows the account ID when the account is not in the loaded list", async () => {
    mockTransactions([
      { ...base, account_id: 9, card_id: null, payment_method: "debit", description: "Taxi" },
    ]);
    renderView(<TransactionsView />);
    expect(await screen.findByText("2026-10-19 · COP · Cuenta #9")).toBeTruthy();
  });
});
