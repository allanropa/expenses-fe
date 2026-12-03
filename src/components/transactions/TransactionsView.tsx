import { FormEvent, useState } from "react";
import { money } from "../../utils/formatters";
import { sumByCurrency } from "../../utils/amounts";
import { toISODateString } from "../../utils/formatters";
import {
  ActionMenu,
  CategoryPicker,
  ErrorMessage,
  Modal,
  MoneyInput,
  PaginationControls,
} from "../common";
import { useModal } from "../../hooks";
import type { Transaction } from "../../types";
import { RecurringPaymentsPanel } from "./RecurringPaymentsPanel";
import type { TransactionListParams } from "../../resources/transactions";
import {
  useAccounts,
  useAddCardPurchase,
  useCards,
  useCategories,
  useCreateTransaction,
  useDeleteTransaction,
  useTransactions,
  useUpdateTransaction,
} from "../../queries";

type FormState = {
  kind: string;
  transaction_type: string;
  amount: string;
  currency: string;
  transaction_date: string;
  account_id: string;
  card_id: string;
  category_id: string;
  category_ids: string[];
  installments_count: string;
  description: string;
  counts_toward_budget: boolean;
};

export function TransactionsView() {
  const [tab, setTab] = useState<"transactions" | "recurring">("transactions");
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [budgetFilter, setBudgetFilter] = useState("");
  const [dateFromFilter, setDateFromFilter] = useState("");
  const [dateToFilter, setDateToFilter] = useState("");
  const filters: TransactionListParams = {
    limit: pageSize,
    offset: page * pageSize,
    ...(dateFromFilter ? { date_from: dateFromFilter } : {}),
    ...(dateToFilter ? { date_to: dateToFilter } : {}),
    ...(categoryFilter ? { category_id: Number(categoryFilter) } : {}),
    ...(sourceFilter.startsWith("account:")
      ? { account_id: Number(sourceFilter.slice("account:".length)) }
      : {}),
    ...(sourceFilter.startsWith("card:")
      ? { card_id: Number(sourceFilter.slice("card:".length)) }
      : {}),
    ...(typeFilter ? { transaction_type: typeFilter } : {}),
    ...(budgetFilter ? { counts_toward_budget: budgetFilter === "true" } : {}),
  };
  const transactions = useTransactions(filters);
  const accounts = useAccounts();
  const cards = useCards();
  const categories = useCategories();
  const createTransaction = useCreateTransaction();
  const addPurchase = useAddCardPurchase();
  const removeTransaction = useDeleteTransaction();
  const updateTransaction = useUpdateTransaction();

  const accountList = accounts.data ?? [];
  const cardList = cards.data ?? [];
  const categoryList = categories.data ?? [];
  const list = transactions.data ?? [];
  const orderedList = [...list].sort((a, b) => {
    const dateComparison = b.transaction_date.localeCompare(a.transaction_date);
    const createdComparison = (b.created_at ?? "").localeCompare(a.created_at ?? "");
    return dateComparison || createdComparison || b.id - a.id;
  });
  const addModal = useModal();
  const detailModal = useModal();
  const editModal = useModal();
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [editCategoryIds, setEditCategoryIds] = useState<string[]>([]);
  const [editDescription, setEditDescription] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editCountsTowardBudget, setEditCountsTowardBudget] = useState(true);
  const detailTransaction = list.find((item) => `${item.entry_type}-${item.id}` === detailKey);
  const editTransaction = list.find((item) => `${item.entry_type}-${item.id}` === editKey);

  function resetFilters() {
    setCategoryFilter("");
    setSourceFilter("");
    setTypeFilter("");
    setBudgetFilter("");
    setDateFromFilter("");
    setDateToFilter("");
    setPage(0);
  }

  function sourceName(item: Transaction): string | null {
    if (item.card_id !== null) {
      return cardList.find((c) => c.id === item.card_id)?.name ?? `Tarjeta #${item.card_id}`;
    }
    if (item.account_id !== null) {
      return (
        accountList.find((a) => a.id === item.account_id)?.name ?? `Cuenta #${item.account_id}`
      );
    }
    return null;
  }

  function destinationName(item: Transaction): string | null {
    if (item.entry_type !== "transfer" || item.destination_account_id == null) return null;
    return (
      accountList.find((account) => account.id === item.destination_account_id)?.name ??
      `Cuenta #${item.destination_account_id}`
    );
  }

  const defaults: FormState = {
    kind: "debit",
    transaction_type: "expense",
    amount: "",
    currency: accountList[0]?.currency ?? "COP",
    transaction_date: toISODateString(),
    account_id: accountList[0] ? String(accountList[0].id) : "",
    card_id: cardList[0] ? String(cardList[0].id) : "",
    category_id: (() => {
      const expenseCategory = categoryList.find((c) => c.kind !== "income");
      return expenseCategory ? String(expenseCategory.id) : "";
    })(),
    category_ids: (() => {
      const expenseCategory = categoryList.find((c) => c.kind !== "income");
      return expenseCategory ? [String(expenseCategory.id)] : [];
    })(),
    installments_count: "1",
    description: "",
    counts_toward_budget: true,
  };
  const [draft, setDraft] = useState<FormState | null>(null);
  const form = draft ?? defaults;
  const selectableCategories = categoryList.filter((category) =>
    form.kind === "credit"
      ? category.kind !== "income"
      : form.transaction_type === "income"
        ? category.kind !== "expense"
        : category.kind !== "income",
  );

  function categoriesFor(kind: string, transactionType: string) {
    return categoryList.filter((category) =>
      kind === "credit"
        ? category.kind !== "income"
        : transactionType === "income"
          ? category.kind !== "expense"
          : category.kind !== "income",
    );
  }
  const setForm = (next: FormState) => setDraft(next);

  function submit(event: FormEvent) {
    event.preventDefault();
    const onSuccess = () => {
      setDraft({ ...form, amount: "", description: "" });
      addModal.closeModal();
    };

    if (form.kind === "credit") {
      addPurchase.mutate(
        {
          id: form.card_id,
          body: {
            card_id: Number(form.card_id),
            category_id: Number(form.category_ids[0] ?? form.category_id),
            amount: form.amount,
            currency: form.currency,
            purchase_date: form.transaction_date,
            installments_count: Number(form.installments_count),
            description: form.description,
            counts_toward_budget: form.counts_toward_budget,
          },
        },
        { onSuccess },
      );
    } else {
      createTransaction.mutate(
        {
          transaction_type: form.transaction_type,
          amount: form.amount,
          currency: form.currency,
          transaction_date: form.transaction_date,
          account_id: Number(form.account_id),
          category_id: Number(form.category_ids[0] ?? form.category_id),
          category_ids: form.category_ids.map(Number),
          description: form.description,
          counts_toward_budget: form.counts_toward_budget,
        },
        { onSuccess },
      );
    }
  }

  const selectedCard = cardList.find((c) => c.id === Number(form.card_id));
  const cardCurrencies = selectedCard?.currencies.map((item) => item.currency) ?? [];

  const totals = sumByCurrency(
    list.filter((item) => item.transaction_type === "expense"),
    (item) => item.currency,
    (item) => item.amount,
  );

  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Movimientos</p>
          <h2>Transacciones</h2>
        </div>
        <button onClick={addModal.openModal}>Agregar movimiento</button>
      </header>

      <div className="list-tabs" role="tablist" aria-label="Movimientos">
        <button
          role="tab"
          aria-selected={tab === "transactions"}
          onClick={() => setTab("transactions")}
        >
          Transacciones
        </button>
        <button role="tab" aria-selected={tab === "recurring"} onClick={() => setTab("recurring")}>
          Recurrentes
        </button>
      </div>
      {tab === "recurring" && <RecurringPaymentsPanel />}

      {tab === "transactions" && (
        <section className="summary-strip">
          <strong>{list.length} movimientos</strong>
          {Object.entries(totals).map(([currency, amount]) => (
            <span key={currency}>
              Gastos {currency}: {money(amount, currency)}
            </span>
          ))}
        </section>
      )}

      {tab === "transactions" && (
        <section className="card transaction-filters" aria-label="Filtros de movimientos">
          <h3>Filtrar movimientos</h3>
          <div className="filter-grid">
            <label>
              Desde
              <input
                type="date"
                value={dateFromFilter}
                onChange={(event) => {
                  setDateFromFilter(event.target.value);
                  setPage(0);
                }}
              />
            </label>
            <label>
              Hasta
              <input
                type="date"
                value={dateToFilter}
                onChange={(event) => {
                  setDateToFilter(event.target.value);
                  setPage(0);
                }}
              />
            </label>
            <label>
              Categoría
              <select
                value={categoryFilter}
                onChange={(event) => {
                  setCategoryFilter(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">Todas las categorías</option>
                {categoryList.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Presupuesto
              <select
                value={budgetFilter}
                onChange={(event) => {
                  setBudgetFilter(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">Todos</option>
                <option value="true">Cuenta para presupuesto</option>
                <option value="false">No cuenta para presupuesto</option>
              </select>
            </label>
            <label>
              Cuenta o tarjeta
              <select
                value={sourceFilter}
                onChange={(event) => {
                  setSourceFilter(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">Todas las cuentas y tarjetas</option>
                {accountList.map((account) => (
                  <option key={`account-${account.id}`} value={`account:${account.id}`}>
                    Cuenta: {account.name}
                  </option>
                ))}
                {cardList.map((card) => (
                  <option key={`card-${card.id}`} value={`card:${card.id}`}>
                    Tarjeta: {card.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tipo
              <select
                value={typeFilter}
                onChange={(event) => {
                  setTypeFilter(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">Todos los tipos</option>
                <option value="expense">Gasto</option>
                <option value="income">Ingreso</option>
                <option value="payment">Pago</option>
              </select>
            </label>
          </div>
          <button className="filter-reset" type="button" onClick={resetFilters}>
            Restablecer filtros
          </button>
        </section>
      )}

      {tab === "transactions" && (
        <div className="split-grid">
          <Modal
            open={addModal.open}
            title="Agregar movimiento"
            onClose={() => addModal.closeModal()}
          >
            <ErrorMessage
              error={
                createTransaction.error ??
                addPurchase.error ??
                accounts.error ??
                cards.error ??
                categories.error
              }
            />
            <form className="stack" onSubmit={submit}>
              <label>
                Medio
                <select
                  value={form.kind}
                  onChange={(event) => {
                    const kind = event.target.value;
                    const nextCategories = categoriesFor(kind, form.transaction_type);
                    const nextCategoryIds = form.category_ids.filter((id) =>
                      nextCategories.some((category) => String(category.id) === id),
                    );
                    setForm({
                      ...form,
                      kind: kind,
                      currency:
                        kind === "credit"
                          ? (selectedCard?.currencies[0]?.currency ?? form.currency)
                          : (accountList.find((a) => a.id === Number(form.account_id))?.currency ??
                            form.currency),
                      transaction_type: kind === "credit" ? "expense" : form.transaction_type,
                      category_id: nextCategoryIds[0] ?? String(nextCategories[0]?.id ?? ""),
                      category_ids:
                        nextCategoryIds.length > 0
                          ? nextCategoryIds
                          : nextCategories[0]
                            ? [String(nextCategories[0].id)]
                            : [],
                    });
                  }}
                >
                  <option value="debit">Débito / cuenta</option>
                  <option value="credit">Crédito / tarjeta</option>
                </select>
              </label>

              {form.kind === "debit" ? (
                <>
                  <label>
                    Tipo
                    <select
                      value={form.transaction_type}
                      onChange={(event) =>
                        (() => {
                          const nextCategories = categoriesFor(form.kind, event.target.value);
                          setForm({
                            ...form,
                            transaction_type: event.target.value,
                            category_id: String(nextCategories[0]?.id ?? ""),
                            category_ids: nextCategories[0] ? [String(nextCategories[0].id)] : [],
                          });
                        })()
                      }
                    >
                      <option value="expense">Gasto</option>
                      <option value="income">Ingreso</option>
                    </select>
                  </label>
                  <label>
                    Cuenta
                    <select
                      required
                      value={form.account_id}
                      onChange={(event) => {
                        const account = accountList.find(
                          (a) => a.id === Number(event.target.value),
                        );
                        setForm({
                          ...form,
                          account_id: event.target.value,
                          currency: account?.currency ?? form.currency,
                        });
                      }}
                    >
                      {accountList.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name} ({account.currency})
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label>
                    Tarjeta
                    <select
                      required
                      value={form.card_id}
                      onChange={(event) => {
                        const card = cardList.find((c) => c.id === Number(event.target.value));
                        setForm({
                          ...form,
                          card_id: event.target.value,
                          currency: card?.currencies[0]?.currency ?? form.currency,
                        });
                      }}
                    >
                      {cardList.map((card) => (
                        <option key={card.id} value={card.id}>
                          {card.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Moneda
                    <select
                      required
                      value={form.currency}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          currency: event.target.value,
                        })
                      }
                    >
                      {cardCurrencies.map((currency) => (
                        <option key={currency}>{currency}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Cuotas
                    <input
                      type="number"
                      min="1"
                      value={form.installments_count}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          installments_count: event.target.value,
                        })
                      }
                    />
                  </label>
                </>
              )}

              <label>
                Monto
                <MoneyInput
                  required
                  currency={form.currency}
                  aria-label="Monto"
                  value={form.amount}
                  onChange={(event) => setForm({ ...form, amount: event.target.value })}
                />
              </label>

              <label>
                Categoría
                <CategoryPicker
                  categories={selectableCategories}
                  selected={form.category_ids}
                  onChange={(category_ids) =>
                    setForm({ ...form, category_id: category_ids[0] ?? "", category_ids })
                  }
                />
              </label>

              <label>
                Fecha
                <input
                  required
                  type="date"
                  value={form.transaction_date}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      transaction_date: event.target.value,
                    })
                  }
                />
              </label>

              <label>
                Descripción
                <input
                  value={form.description}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      description: event.target.value,
                    })
                  }
                />
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={!form.counts_toward_budget}
                  onChange={(event) =>
                    setForm({ ...form, counts_toward_budget: !event.target.checked })
                  }
                />
                No contar para presupuesto
              </label>

              <button>Guardar movimiento</button>
            </form>
          </Modal>

          <section className="card transaction-list-card">
            <h3>Movimientos recientes</h3>
            {transactions.isPending && !transactions.error ? (
              <p className="muted">Cargando movimientos...</p>
            ) : transactions.error ? (
              <ErrorMessage error={transactions.error} />
            ) : list.length === 0 ? (
              <p className="muted">No hay movimientos registrados.</p>
            ) : (
              orderedList.map((item) => (
                <div className="list-item" key={item.id}>
                  <div>
                    <strong>
                      {item.description ||
                        (item.transaction_type === "transfer"
                          ? "Transferencia"
                          : item.transaction_type)}
                      {item.entry_type === "transfer" && (
                        <span className="chip">Transferencia</span>
                      )}
                      {(item.transaction_type === "payment" || item.is_payment_component) && (
                        <span className="chip">Pago</span>
                      )}
                      {item.category_id !== null && (
                        <span className="chip category-chip">
                          {categoryList.find((category) => category.id === item.category_id)
                            ?.name ?? `Categoría #${item.category_id}`}
                        </span>
                      )}
                    </strong>
                    <small>
                      {item.transaction_date} · {item.currency}
                      {sourceName(item) ? ` · ${sourceName(item)}` : ""}
                      {destinationName(item) ? ` → ${destinationName(item)}` : ""}
                    </small>
                  </div>
                  <b className={item.transaction_type === "income" ? "positive" : "negative"}>
                    {item.transaction_type === "income" ? "+" : "-"}
                    {money(item.amount, item.currency)}
                    {item.original_amount != null && item.original_currency && (
                      <small> ≈ {money(item.original_amount, item.original_currency)}</small>
                    )}
                  </b>
                  <ActionMenu
                    onDetails={() => {
                      setDetailKey(`${item.entry_type}-${item.id}`);
                      detailModal.openModal();
                    }}
                    onEdit={
                      item.entry_type === "transaction"
                        ? () => {
                            setEditKey(`${item.entry_type}-${item.id}`);
                            const categoryIds =
                              (item.category_ids ?? []).length > 0
                                ? (item.category_ids ?? [])
                                : item.category_id === null
                                  ? []
                                  : [item.category_id];
                            setEditCategoryIds(categoryIds.map(String));
                            setEditDescription(item.description ?? "");
                            setEditDate(item.transaction_date);
                            setEditCountsTowardBudget(item.counts_toward_budget);
                            updateTransaction.reset();
                            editModal.openModal();
                          }
                        : undefined
                    }
                    onDelete={
                      item.entry_type === "transaction" && item.transaction_type !== "payment"
                        ? () => removeTransaction.mutate(item.id)
                        : undefined
                    }
                  />
                </div>
              ))
            )}
            <PaginationControls
              page={page}
              pageSize={pageSize}
              itemCount={list.length}
              onPageChange={setPage}
              onPageSizeChange={(nextPageSize) => {
                setPage(0);
                setPageSize(nextPageSize);
              }}
            />
          </section>
        </div>
      )}
      <Modal
        open={detailModal.open}
        title="Detalle del movimiento"
        onClose={() => detailModal.closeModal()}
      >
        {detailTransaction && (
          <TransactionDetails
            transaction={detailTransaction}
            accountName={
              detailTransaction.account_id === null
                ? null
                : (accountList.find((a) => a.id === detailTransaction.account_id)?.name ??
                  `Cuenta #${detailTransaction.account_id}`)
            }
            cardName={
              detailTransaction.card_id === null
                ? null
                : (cardList.find((c) => c.id === detailTransaction.card_id)?.name ??
                  `Tarjeta #${detailTransaction.card_id}`)
            }
            categoryName={
              detailTransaction.category_id === null
                ? null
                : (categoryList.find((c) => c.id === detailTransaction.category_id)?.name ??
                  `Categoría #${detailTransaction.category_id}`)
            }
            destinationName={destinationName(detailTransaction)}
          />
        )}
      </Modal>
      <Modal open={editModal.open} title="Editar movimiento" onClose={() => editModal.closeModal()}>
        <ErrorMessage error={updateTransaction.error} />
        {editTransaction && editTransaction.credit_purchase_id === null && (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              updateTransaction.mutate(
                { id: editTransaction.id, body: { transaction_date: editDate } },
                { onSuccess: () => editModal.closeModal() },
              );
            }}
          >
            <label>
              Fecha del movimiento
              <input
                required
                type="date"
                value={editDate}
                onChange={(event) => setEditDate(event.target.value)}
              />
            </label>
            <p className="muted">
              Cambiar esta fecha no modifica el pago ni otros movimientos asociados.
            </p>
            <button
              disabled={
                updateTransaction.isPending || editDate === editTransaction.transaction_date
              }
            >
              Guardar fecha
            </button>
          </form>
        )}
        {editTransaction && editTransaction.transaction_type !== "payment" && (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (editCategoryIds.length === 0) return;
              updateTransaction.mutate(
                {
                  id: editTransaction.id,
                  body: {
                    category_id: Number(editCategoryIds[0]),
                    category_ids: editCategoryIds.map(Number),
                    description: editDescription || null,
                    counts_toward_budget: editCountsTowardBudget,
                  },
                },
                { onSuccess: () => editModal.closeModal() },
              );
            }}
          >
            <label>
              Categoría
              <CategoryPicker
                categories={categoryList.filter((category) =>
                  editTransaction.transaction_type === "income"
                    ? category.kind !== "expense"
                    : category.kind !== "income",
                )}
                selected={editCategoryIds}
                onChange={setEditCategoryIds}
              />
            </label>
            <label>
              Descripción
              <input
                value={editDescription}
                onChange={(event) => setEditDescription(event.target.value)}
              />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={!editCountsTowardBudget}
                onChange={(event) => setEditCountsTowardBudget(!event.target.checked)}
              />
              No contar para presupuesto
            </label>
            <button disabled={editCategoryIds.length === 0 || updateTransaction.isPending}>
              Guardar cambios
            </button>
          </form>
        )}
      </Modal>
    </>
  );
}

function TransactionDetails({
  transaction,
  accountName,
  cardName,
  categoryName,
  destinationName,
}: {
  transaction: Transaction;
  accountName: string | null;
  cardName: string | null;
  categoryName: string | null;
  destinationName: string | null;
}) {
  const typeLabel = transaction.is_payment_component
    ? "Pago"
    : ((
        {
          expense: "Gasto",
          income: "Ingreso",
          payment: "Pago",
          transfer: "Transferencia",
        } as Record<string, string>
      )[transaction.transaction_type] ?? transaction.transaction_type);
  const methodLabel =
    transaction.entry_type === "transfer"
      ? "Transferencia entre cuentas"
      : transaction.payment_method === "credit"
        ? "Tarjeta"
        : "Cuenta";
  const source = cardName ?? accountName ?? "Sin cuenta ni tarjeta";
  return (
    <section className="detail-panel">
      <div className="detail-heading">
        <div>
          <p className="eyebrow">{typeLabel}</p>
          <h3>{transaction.description || typeLabel}</h3>
          <p className="muted">{transaction.transaction_date}</p>
        </div>
      </div>
      <div className="detail-grid">
        <div>
          <small>Monto</small>
          <strong>{money(transaction.amount, transaction.currency)}</strong>
        </div>
        {transaction.original_amount != null && transaction.original_currency && (
          <div>
            <small>Monto original</small>
            <strong>{money(transaction.original_amount, transaction.original_currency)}</strong>
          </div>
        )}
        <div>
          <small>Medio</small>
          <strong>{methodLabel}</strong>
        </div>
        <div>
          <small>Fuente</small>
          <strong>
            {source}
            {destinationName ? ` → ${destinationName}` : ""}
          </strong>
        </div>
      </div>
      <h4>Relacionado con</h4>
      <div className="row">
        <span>{transaction.entry_type === "transfer" ? "Tipo" : "Categoría"}</span>
        <b>{categoryName ?? "Transferencia entre cuentas"}</b>
      </div>
      {transaction.notes && (
        <>
          <h4>Notas</h4>
          <p>{transaction.notes}</p>
        </>
      )}
    </section>
  );
}
