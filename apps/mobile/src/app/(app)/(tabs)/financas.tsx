import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Field,
  Heading,
  Screen,
  Subcopy,
} from "../../../components/ui";
import {
  createFinanceTransaction,
  currentMonth,
  deleteFinanceTransaction,
  fetchFinance,
  formatBrl,
  formatPercent,
  parseBrlToCents,
  payFinanceTransaction,
  updateFinanceTransaction,
  type FinanceScreen,
  type FinanceTransaction,
} from "../../../lib/finance-api";
import { useAuthenticatedSession } from "../../../lib/session-context";
import { colors, space } from "../../../lib/theme";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const HEALTH: Record<string, string> = {
  on_track: "On track",
  over_budget: "Over budget",
  budget_exceeded: "Budget exceeded",
};

const GOAL: Record<string, string> = {
  upcoming: "Upcoming",
  in_progress: "In progress",
  achieved: "Achieved",
  behind: "Behind target",
};

const TYPE_LABEL: Record<string, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  opening_balance: "Opening balance",
};

type Section = "visao" | "lancamentos" | "orcamento" | "metas";

type FinanceFetchPhase =
  | { kind: "idle" }
  | { kind: "boot" }
  | { kind: "refreshing" };

type BillChildrenReveal =
  | { state: "hidden" }
  | { state: "shown"; children: FinanceTransaction[] };

function billChildrenReveal(
  isBill: boolean,
  billId: string,
  openBillIds: ReadonlySet<string>,
  children: FinanceTransaction[],
): BillChildrenReveal {
  if (!isBill || !openBillIds.has(billId)) {
    return { state: "hidden" };
  }
  return { state: "shown", children };
}

function buildLedgerGrouping(ledger: FinanceTransaction[]) {
  const billIds = new Set(
    ledger.filter((tx) => tx.entryKind === "bill").map((tx) => tx.id),
  );
  const childrenByParent = new Map<string, FinanceTransaction[]>();
  const topLevel: FinanceTransaction[] = [];
  for (const tx of ledger) {
    if (tx.entryKind !== "bill" && tx.parentId && billIds.has(tx.parentId)) {
      const list = childrenByParent.get(tx.parentId) ?? [];
      list.push(tx);
      childrenByParent.set(tx.parentId, list);
    } else {
      topLevel.push(tx);
    }
  }
  return { childrenByParent, topLevel };
}

function childRecurrenceLabel(child: FinanceTransaction): string | null {
  if (child.installmentIndex && child.installmentCount) {
    return `${child.installmentIndex}/${child.installmentCount}`;
  }
  if (child.recurrence === "monthly") {
    return child.recurrenceEndOn
      ? `monthly until ${child.recurrenceEndOn.split("-").reverse().join("/")}`
      : "monthly";
  }
  if (child.recurrence === "yearly") {
    return child.recurrenceEndOn
      ? `yearly until ${child.recurrenceEndOn.split("-").reverse().join("/")}`
      : "yearly";
  }
  return null;
}

function BillChildrenList({
  billId,
  reveal,
}: {
  billId: string;
  reveal: BillChildrenReveal;
}) {
  switch (reveal.state) {
    case "hidden":
      return null;
    case "shown":
      break;
    default: {
      const _exhaustive: never = reveal;
      return _exhaustive;
    }
  }
  if (reveal.children.length === 0) {
    return (
      <View testID={`finance-bill-children-${billId}`} style={{ marginTop: space.sm }}>
        <Subcopy>No child transactions on this bill.</Subcopy>
      </View>
    );
  }
  return (
    <View
      testID={`finance-bill-children-${billId}`}
      style={{
        marginTop: space.sm,
        paddingLeft: space.sm,
        borderLeftWidth: 2,
        borderLeftColor: colors.border,
        gap: space.xs,
      }}
    >
      {reveal.children.map((child) => {
        const schedule = childRecurrenceLabel(child);
        const meta = [
          child.occurredOn.split("-").reverse().join("/"),
          child.scope === "company" ? "Company" : "Personal",
          schedule,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <View key={child.id} testID={`finance-bill-child-${child.id}`} style={{ gap: 2 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
              <Text style={{ fontWeight: "600", flex: 1, color: colors.foreground }}>
                {child.description}
              </Text>
              <Text style={{ fontWeight: "600", color: colors.foreground }}>
                {formatBrl(-child.amountCents)}
              </Text>
            </View>
            <Subcopy>{meta}</Subcopy>
          </View>
        );
      })}
    </View>
  );
}

function shiftMonth(yearMonth: string, delta: number): string {
  const [year, month] = yearMonth.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
}

function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

export default function FinancasScreen() {
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const [month, setMonth] = useState(currentMonth);
  const [scope, setScope] = useState<"all" | "personal" | "company">("all");
  const [section, setSection] = useState<Section>("visao");
  const [screen, setScreen] = useState<FinanceScreen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<FinanceFetchPhase>({ kind: "idle" });
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [payingBillId, setPayingBillId] = useState<string | null>(null);
  const [payingAmount, setPayingAmount] = useState("");
  const [openBillIds, setOpenBillIds] = useState<ReadonlySet<string>>(() => new Set());

  const toggleBillExpanded = useCallback((billId: string) => {
    setOpenBillIds((prev) => {
      const next = new Set(prev);
      if (next.has(billId)) {
        next.delete(billId);
      } else {
        next.add(billId);
      }
      return next;
    });
  }, []);

  const applyFinanceResult = useCallback(
    (result: Awaited<ReturnType<typeof fetchFinance>>) => {
      if (!result.ok) {
        if (result.status === 401) {
          signOut();
          return;
        }
        setError(result.error);
        return;
      }
      setError(null);
      setScreen(result.data);
      setCategoryId((current) => current || result.data.categories[0]?.id || "");
    },
    [signOut],
  );

  const load = useCallback(
    async (nextMonth = month, nextScope = scope) => {
      setPhase((current) => (current.kind === "refreshing" ? current : { kind: "boot" }));
      const result = await fetchFinance(cookieHeader, nextMonth, nextScope);
      setPhase({ kind: "idle" });
      applyFinanceResult(result);
    },
    [applyFinanceResult, cookieHeader, month, scope],
  );

  const onRefresh = useCallback(async () => {
    setPhase({ kind: "refreshing" });
    const result = await fetchFinance(cookieHeader, month, scope);
    setPhase({ kind: "idle" });
    applyFinanceResult(result);
  }, [applyFinanceResult, cookieHeader, month, scope]);

  useEffect(() => {
    void load(month, scope);
  }, [load, month, scope]);

  const overview = screen?.report.overview;
  const monthNumber = Number(month.slice(5, 7));
  const year = month.slice(0, 4);
  const ledgerGrouping = screen
    ? buildLedgerGrouping(screen.report.ledger)
    : { childrenByParent: new Map<string, FinanceTransaction[]>(), topLevel: [] as FinanceTransaction[] };
  const { childrenByParent, topLevel: ledgerTopLevel } = ledgerGrouping;

  async function saveTransaction() {
    const amountCents = parseBrlToCents(amount);
    if (!description.trim() || amountCents == null) {
      setError("Enter a description and an amount in BRL, e.g. 12,34");
      return;
    }
    const body = {
      occurredOn: `${month}-01`,
      description: description.trim(),
      categoryId: categoryId || null,
      type: "expense",
      amountCents,
      institutionId: screen?.institutions[0]?.id ?? null,
      paymentMethod: "pix",
      status: "pending",
      scope: scope === "company" ? "company" : "personal",
    };
    const result = editing
      ? await updateFinanceTransaction(cookieHeader, editing, body)
      : await createFinanceTransaction(cookieHeader, body);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDescription("");
    setAmount("");
    setEditing(null);
    await load();
  }

  async function confirmPayBill(id: string) {
    const actualCents = parseBrlToCents(payingAmount);
    if (actualCents == null) {
      setError("Enter an amount in BRL, e.g. 12,34");
      return;
    }
    const result = await payFinanceTransaction(cookieHeader, id, actualCents);
    if (!result.ok) {
      if (result.status === 401) {
        signOut();
        return;
      }
      setError(result.error);
      return;
    }
    setPayingBillId(null);
    setPayingAmount("");
    await load();
  }

  return (
    <Screen>
      <ScrollView
        testID="finance-scroll"
        style={{ flex: 1 }}
        alwaysBounceVertical
        overScrollMode="always"
        contentContainerStyle={{ gap: space.md, paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            testID="finance-refresh-control"
            refreshing={phase.kind === "refreshing"}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <Heading testID="finance-title">Finance</Heading>
        <Subcopy>
          {MONTHS[monthNumber - 1]} {year}. Personal and company, in BRL.
        </Subcopy>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Button label="Previous month" variant="ghost" onPress={() => {
            const next = shiftMonth(month, -1);
            setPayingBillId(null);
            setPayingAmount("");
            setMonth(next);
            void load(next, scope);
          }} />
          <Button label="Next" variant="ghost" onPress={() => {
            const next = shiftMonth(month, 1);
            setPayingBillId(null);
            setPayingAmount("");
            setMonth(next);
            void load(next, scope);
          }} />
        </View>
        <View style={{ flexDirection: "row", gap: space.sm }} testID="finance-scope">
          {(["all", "personal", "company"] as const).map((value) => (
            <Pressable
              key={value}
              onPress={() => {
                setPayingBillId(null);
                setPayingAmount("");
                setScope(value);
                void load(month, value);
              }}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 999,
                backgroundColor: scope === value ? colors.primary : colors.card,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Text style={{ color: scope === value ? "#fff" : colors.foreground, fontWeight: "700", fontSize: 12 }}>
                {value === "all" ? "All" : value === "personal" ? "Personal" : "Company"}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {(
            [
              ["visao", "Overview"],
              ["lancamentos", "Ledger"],
              ["orcamento", "Budget"],
              ["metas", "Goals"],
            ] as const
          ).map(([id, label]) => (
            <Pressable key={id} onPress={() => setSection(id)} testID={`finance-tab-${id}`}>
              <Badge tone={section === id ? "primary" : "muted"}>{label}</Badge>
            </Pressable>
          ))}
        </View>
        <ErrorBanner message={error} />
        {phase.kind === "boot" && !screen ? <Subcopy>Loading…</Subcopy> : null}
        {screen && !screen.storageConfigured ? (
          <Subcopy>The database is not configured yet.</Subcopy>
        ) : null}

        {section === "visao" && overview ? (
          <View testID="finance-overview" style={{ gap: space.sm }}>
            <Card>
              <Text style={{ color: colors.muted }}>Income</Text>
              <Text testID="finance-income" style={{ fontSize: 22, fontWeight: "700" }}>{formatBrl(overview.incomeCents)}</Text>
              <Subcopy>
                Received {formatBrl(overview.receivedIncomeCents)} · Expected {formatBrl(overview.pendingIncomeCents)}
              </Subcopy>
            </Card>
            <Card>
              <Text style={{ color: colors.muted }}>Expenses</Text>
              <Text testID="finance-expenses" style={{ fontSize: 22, fontWeight: "700" }}>{formatBrl(overview.expenseCents)}</Text>
              <Subcopy>
                Paid {formatBrl(overview.paidExpenseCents)} · Pending {formatBrl(overview.pendingExpenseCents)}
              </Subcopy>
            </Card>
            <Card>
              <Text style={{ color: colors.muted }}>Estimated monthly net balance</Text>
              <Text testID="finance-net" style={{ fontSize: 22, fontWeight: "700" }}>{formatBrl(overview.netCents)}</Text>
              <Subcopy>
                Realized {formatBrl(overview.realizedNetCents)} · Monthly estimate (income minus expenses)
              </Subcopy>
              <Subcopy>
                Savings {formatPercent(overview.savingsRate)} · Budget {formatPercent(overview.budgetUsed)}
              </Subcopy>
            </Card>
            <Card>
              <Text style={{ color: colors.muted }}>Estimated overall balance</Text>
              <Text testID="finance-overall-balance" style={{ fontSize: 22, fontWeight: "700" }}>
                {formatBrl(overview.overallBalanceCents)}
              </Text>
              <Subcopy>
                Realized to date {formatBrl(overview.realizedOverallBalanceCents)} · Prior months {formatBrl(overview.priorBalanceCents)}
                {overview.openingBalanceCents > 0 ? ` · Opening ${formatBrl(overview.openingBalanceCents)}` : ""}
              </Subcopy>
              <Subcopy>Owed back {formatBrl(overview.owedBackCents)}</Subcopy>
            </Card>
            <View testID="finance-pending-bills" style={{ gap: space.sm }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
                <Text style={{ fontWeight: "700", fontSize: 16, color: colors.foreground }}>
                  Pending bills
                </Text>
                <Subcopy>
                  {screen.report.pendingBills.length} · Total {formatBrl(overview.pendingExpenseCents)}
                </Subcopy>
              </View>
              {screen.report.pendingBills.length === 0 ? (
                <Card>
                  <Subcopy>No pending bills this month.</Subcopy>
                </Card>
              ) : (
                screen.report.pendingBills.map((tx) => {
                  const categoryName = screen.categories.find((c) => c.id === tx.categoryId)?.name;
                  const institutionName = screen.institutions.find((i) => i.id === tx.institutionId)?.name;
                  const schedule =
                    tx.installmentIndex && tx.installmentCount
                      ? `${tx.installmentIndex}/${tx.installmentCount}`
                      : tx.recurrence === "monthly"
                        ? tx.recurrenceEndOn
                          ? `monthly until ${tx.recurrenceEndOn.split("-").reverse().join("/")}`
                          : "monthly"
                        : tx.recurrence === "yearly"
                          ? tx.recurrenceEndOn
                            ? `yearly until ${tx.recurrenceEndOn.split("-").reverse().join("/")}`
                            : "yearly"
                          : null;
                  const meta = [
                    tx.occurredOn.split("-").reverse().join("/"),
                    categoryName,
                    institutionName,
                    schedule,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const isPaying = payingBillId === tx.id;
                  const isBill = tx.entryKind === "bill";
                  const billChildren = isBill ? childrenByParent.get(tx.id) ?? [] : [];
                  const childrenReveal = billChildrenReveal(isBill, tx.id, openBillIds, billChildren);
                  const expanded = isBill && openBillIds.has(tx.id);
                  const titleBlock = (
                    <View style={{ gap: space.xs }}>
                      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
                        <Text style={{ fontWeight: "700", flex: 1, color: colors.foreground }}>
                          {tx.description}
                        </Text>
                        <Text style={{ fontWeight: "700", color: colors.foreground }}>
                          {formatBrl(tx.amountCents)}
                        </Text>
                      </View>
                      <Subcopy>{meta}</Subcopy>
                    </View>
                  );
                  return (
                    <Card key={tx.id}>
                      <View testID={`finance-pending-bill-${tx.id}`} style={{ gap: space.sm }}>
                        {isBill ? (
                          <Pressable
                            onPress={() => toggleBillExpanded(tx.id)}
                            testID={`finance-bill-toggle-${tx.id}`}
                            accessibilityRole="button"
                            accessibilityState={{ expanded }}
                          >
                            {titleBlock}
                          </Pressable>
                        ) : (
                          titleBlock
                        )}
                        {isBill ? <BillChildrenList billId={tx.id} reveal={childrenReveal} /> : null}
                        {isPaying ? (
                          <View style={{ gap: space.sm }}>
                            <Field
                              label="Amount paid (R$)"
                              value={payingAmount}
                              onChangeText={setPayingAmount}
                              keyboardType="decimal-pad"
                              testID={`finance-pay-amount-${tx.id}`}
                            />
                            <View style={{ flexDirection: "row", gap: space.sm }}>
                              <Button
                                label="Confirm"
                                loading={phase.kind === "boot"}
                                onPress={() => void confirmPayBill(tx.id)}
                              />
                              <Button
                                label="Cancel"
                                variant="ghost"
                                disabled={phase.kind === "boot"}
                                onPress={() => {
                                  setPayingBillId(null);
                                  setPayingAmount("");
                                }}
                              />
                            </View>
                          </View>
                        ) : (
                          <Button
                            label="Mark paid"
                            variant="ghost"
                            onPress={() => {
                              setPayingBillId(tx.id);
                              setPayingAmount(centsToInput(tx.amountCents));
                            }}
                          />
                        )}
                      </View>
                    </Card>
                  );
                })
              )}
            </View>
            {screen.report.categoryRows.map((row) => (
              <Card key={row.categoryId ?? row.name}>
                <Text style={{ fontWeight: "700" }}>{row.name}</Text>
                <Subcopy>
                  Actual {formatBrl(row.actualCents)} · {formatPercent(row.shareOfExpenses)} of expenses · budget {formatBrl(row.budgetCents)} · {HEALTH[row.health]}
                </Subcopy>
              </Card>
            ))}
            {screen.report.institutions.map((row) => (
              <Card key={row.institutionId ?? row.name}>
                <Text style={{ fontWeight: "700" }}>{row.name}</Text>
                <Subcopy>{row.roleNote}</Subcopy>
                <Subcopy>
                  Inflows {formatBrl(row.inflowCents)} · Outflows {formatBrl(row.cashOutCents)} · Pending {formatBrl(row.pendingCents)} · Net {formatBrl(row.netCents)} · {formatPercent(row.activityShare)} of activity
                </Subcopy>
              </Card>
            ))}
          </View>
        ) : null}

        {section === "lancamentos" ? (
          <View testID="finance-ledger" style={{ gap: space.sm }}>
            <Field label="Description" value={description} onChangeText={setDescription} testID="finance-description" />
            <Field label="Amount (R$)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" testID="finance-amount" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {screen?.categories.map((category) => (
                <Pressable key={category.id} onPress={() => setCategoryId(category.id)}>
                  <Badge tone={categoryId === category.id ? "primary" : "muted"}>{category.name}</Badge>
                </Pressable>
              ))}
            </ScrollView>
            <Button
              label={editing ? "Save transaction" : "Add expense"}
              loading={phase.kind === "boot"}
              onPress={() => void saveTransaction()}
            />
            {ledgerTopLevel.map((tx) => {
              const isBill = tx.entryKind === "bill";
              const billSummary = isBill ? screen?.report.billSummaries?.[tx.id] : undefined;
              const displayCents = billSummary ? billSummary.effectiveTotalCents : tx.amountCents;
              const billChildren = isBill ? childrenByParent.get(tx.id) ?? [] : [];
              const childrenReveal = billChildrenReveal(isBill, tx.id, openBillIds, billChildren);
              const expanded = isBill && openBillIds.has(tx.id);
              return (
                <Card key={tx.id}>
                  {isBill ? (
                    <Pressable
                      onPress={() => toggleBillExpanded(tx.id)}
                      testID={`finance-bill-toggle-${tx.id}`}
                      accessibilityRole="button"
                      accessibilityState={{ expanded }}
                    >
                      <View style={{ gap: space.xs }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <Text style={{ fontWeight: "700", color: colors.foreground }}>{tx.description}</Text>
                          <Badge tone="muted">Bill</Badge>
                        </View>
                        <Subcopy>
                          {tx.occurredOn.split("-").reverse().join("/")} · {TYPE_LABEL[tx.type]} · {tx.status === "pending" ? "Pending" : "Paid"}
                          {tx.installmentIndex && tx.installmentCount ? ` · ${tx.installmentIndex}/${tx.installmentCount}` : ""}
                          {tx.recurrence === "yearly" ? " · yearly" : tx.recurrence === "monthly" ? " · monthly" : ""}
                          {billSummary && billSummary.childCount > 0
                            ? ` · ${billSummary.childCount} ${billSummary.childCount === 1 ? "item" : "items"}`
                            : ""}
                          {tx.owedBackPending ? ` · owed back ${formatBrl(tx.owedBackCents)}` : ""}
                        </Subcopy>
                        <Text style={{ fontWeight: "700", color: colors.foreground }}>
                          {formatBrl(tx.type === "expense" ? -displayCents : displayCents)}
                        </Text>
                      </View>
                    </Pressable>
                  ) : (
                    <>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <Text style={{ fontWeight: "700", color: colors.foreground }}>{tx.description}</Text>
                      </View>
                      <Subcopy>
                        {tx.occurredOn.split("-").reverse().join("/")} · {TYPE_LABEL[tx.type]} · {tx.status === "pending" ? "Pending" : "Paid"}
                        {tx.installmentIndex && tx.installmentCount ? ` · ${tx.installmentIndex}/${tx.installmentCount}` : ""}
                        {tx.recurrence === "yearly" ? " · yearly" : tx.recurrence === "monthly" ? " · monthly" : ""}
                        {tx.owedBackPending ? ` · owed back ${formatBrl(tx.owedBackCents)}` : ""}
                      </Subcopy>
                      <Text style={{ fontWeight: "700", color: colors.foreground }}>
                        {formatBrl(tx.type === "expense" ? -displayCents : displayCents)}
                      </Text>
                    </>
                  )}
                  {isBill ? <BillChildrenList billId={tx.id} reveal={childrenReveal} /> : null}
                  <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap", marginTop: space.sm }}>
                    {tx.status === "pending" && !tx.parentId ? (
                      <Button label="Mark paid" variant="ghost" onPress={() => void payFinanceTransaction(cookieHeader, tx.id).then(() => load())} />
                    ) : null}
                    <Button
                      label="Edit"
                      variant="ghost"
                      onPress={() => {
                        setEditing(tx.id);
                        setDescription(tx.description);
                        setAmount(centsToInput(tx.amountCents));
                        setCategoryId(tx.categoryId ?? "");
                      }}
                    />
                    <Button label="Delete" variant="danger" onPress={() => void deleteFinanceTransaction(cookieHeader, tx.id).then(() => load())} />
                  </View>
                </Card>
              );
            })}
            {screen && screen.report.ledger.length === 0 ? <Subcopy>No transactions in this month.</Subcopy> : null}
          </View>
        ) : null}

        {section === "orcamento" ? (
          <View testID="finance-budget" style={{ gap: space.sm }}>
            {screen?.report.categoryRows.map((row) => (
              <Card key={row.categoryId ?? row.name}>
                <Text style={{ fontWeight: "700" }}>{row.name}</Text>
                <Subcopy>
                  Budget {formatBrl(row.budgetCents)} · Actual {formatBrl(row.actualCents)} · Variance {formatBrl(row.varianceCents)} · {formatPercent(row.usedRatio)} of budget · {HEALTH[row.health]}
                </Subcopy>
              </Card>
            ))}
            {screen ? (
              <Subcopy>Total: {HEALTH[screen.report.categoryTotal.health]}</Subcopy>
            ) : null}
          </View>
        ) : null}

        {section === "metas" ? (
          <View testID="finance-goals" style={{ gap: space.sm }}>
            {screen?.report.incomeGoals.months.map((row) => (
              <Card key={row.month}>
                <Text style={{ fontWeight: "700" }}>{MONTHS[row.month - 1]}</Text>
                <Subcopy>
                  Target {formatBrl(row.targetCents)} · Actual {formatBrl(row.actualCents)} · Gap {formatBrl(row.gapCents)} · {formatPercent(row.achievedRatio)} · {GOAL[row.status]}
                </Subcopy>
              </Card>
            ))}
            {screen ? (
              <Subcopy>
                Year: target {formatBrl(screen.report.incomeGoals.annual.targetCents)} · actual {formatBrl(screen.report.incomeGoals.annual.actualCents)}
              </Subcopy>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
