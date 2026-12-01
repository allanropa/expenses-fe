// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { SessionProvider } from "../../session";
import { CardsView } from "./CardsView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("compares principal rather than total paid with card debt", async () => {
  const card = {
    id: 1,
    name: "Visa",
    statement_closing_day: 15,
    currencies: [{ currency: "COP", outstanding_debt: "25" }],
  };
  const posts: RequestInit[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      let body: unknown = [];
      if (url.endsWith("/api/cards")) body = [card];
      if (url.endsWith("/api/cards/1")) body = card;
      if (url.endsWith("/api/accounts"))
        body = [{ id: 1, name: "Cuenta", currency: "COP", current_balance: "100" }];
      if (url.endsWith("/api/categories")) body = [{ id: 1, name: "Gastos", kind: "expense" }];
      if (url.endsWith("/api/cards/1/payments") && init.method === "POST") {
        posts.push(init);
        body = {};
      }
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  render(
    <QueryClientProvider client={createQueryClient(false)}>
      <SessionProvider
        session={{
          user: { id: 1, email: "ana@example.com", display_name: "Ana" },
          csrf_token: "tok",
        }}
      >
        <CardsView />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("Visa");
  fireEvent.click(screen.getByLabelText("Acciones"));
  fireEvent.click(screen.getByRole("button", { name: "Pagar" }));
  await screen.findByLabelText("Total pagado");
  fireEvent.change(screen.getByLabelText("Cuenta origen"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "5" } });
  fireEvent.change(screen.getByLabelText("Total pagado"), { target: { value: "31" } });
  expect(screen.getByText("El abono supera la deuda pendiente.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Registrar pago" }).hasAttribute("disabled")).toBe(
    true,
  );
  fireEvent.change(screen.getByLabelText("Total pagado"), { target: { value: "30" } });
  expect(screen.queryByText("El abono supera la deuda pendiente.")).toBeNull();
  expect(screen.getByRole("button", { name: "Registrar pago" }).hasAttribute("disabled")).toBe(
    false,
  );
  fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(JSON.parse(String(posts[0].body))).toMatchObject({
    obligation_amount: "25.00",
    total_paid: "30.00",
    extra_charges: [{ amount: "5" }],
  });
});
