import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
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
} from "../../../lib/finance-api";
import { useAuthenticatedSession } from "../../../lib/session-context";
import { colors, space } from "../../../lib/theme";

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

const HEALTH: Record<string, string> = {
  on_track: "No alvo",
  over_budget: "Acima do orçamento",
  budget_exceeded: "Orçamento estourado",
};

const GOAL: Record<string, string> = {
  upcoming: "Agendado",
  in_progress: "Em andamento",
  achieved: "Atingida",
  behind: "Abaixo da meta",
};

const TYPE_LABEL: Record<string, string> = {
  income: "Receita",
  expense: "Despesa",
  transfer: "Transferência",
  opening_balance: "Saldo inicial",
};

type Section = "visao" | "lancamentos" | "orcamento" | "metas";

function shiftMonth(yearMonth: string, delta: number): string {
  const [year, month] = yearMonth.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function FinancasScreen() {
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const [month, setMonth] = useState(currentMonth);
  const [scope, setScope] = useState<"all" | "personal" | "company">("all");
  const [section, setSection] = useState<Section>("visao");
  const [screen, setScreen] = useState<FinanceScreen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(
    async (nextMonth = month, nextScope = scope) => {
      setLoading(true);
      const result = await fetchFinance(cookieHeader, nextMonth, nextScope);
      setLoading(false);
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
    [cookieHeader, signOut],
  );

  useEffect(() => {
    void load(month, scope);
  }, [load, month, scope]);

  const overview = screen?.report.overview;
  const monthNumber = Number(month.slice(5, 7));
  const year = month.slice(0, 4);

  async function saveTransaction() {
    const amountCents = parseBrlToCents(amount);
    if (!description.trim() || amountCents == null) {
      setError("Informe a descrição e um valor como 12,34");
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

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: space.md, paddingBottom: 32 }}>
        <Heading testID="finance-title">Finanças</Heading>
        <Subcopy>
          {MONTHS[monthNumber - 1]} {year}. Pessoal e empresa, em reais.
        </Subcopy>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Button label="Mês anterior" variant="ghost" onPress={() => {
            const next = shiftMonth(month, -1);
            setMonth(next);
            void load(next, scope);
          }} />
          <Button label="Próximo" variant="ghost" onPress={() => {
            const next = shiftMonth(month, 1);
            setMonth(next);
            void load(next, scope);
          }} />
        </View>
        <View style={{ flexDirection: "row", gap: space.sm }} testID="finance-scope">
          {(["all", "personal", "company"] as const).map((value) => (
            <Pressable
              key={value}
              onPress={() => {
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
                {value === "all" ? "Tudo" : value === "personal" ? "Pessoal" : "Empresa"}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {(
            [
              ["visao", "Visão"],
              ["lancamentos", "Lançamentos"],
              ["orcamento", "Orçamento"],
              ["metas", "Metas"],
            ] as const
          ).map(([id, label]) => (
            <Pressable key={id} onPress={() => setSection(id)} testID={`finance-tab-${id}`}>
              <Badge tone={section === id ? "primary" : "muted"}>{label}</Badge>
            </Pressable>
          ))}
        </View>
        <ErrorBanner message={error} />
        {loading && !screen ? <Subcopy>Carregando…</Subcopy> : null}
        {screen && !screen.storageConfigured ? (
          <Subcopy>O banco ainda não está configurado.</Subcopy>
        ) : null}

        {section === "visao" && overview ? (
          <View testID="finance-overview" style={{ gap: space.sm }}>
            <Card>
              <Text style={{ color: colors.muted }}>Receitas</Text>
              <Text testID="finance-income" style={{ fontSize: 22, fontWeight: "700" }}>{formatBrl(overview.incomeCents)}</Text>
            </Card>
            <Card>
              <Text style={{ color: colors.muted }}>Despesas</Text>
              <Text testID="finance-expenses" style={{ fontSize: 22, fontWeight: "700" }}>{formatBrl(overview.expenseCents)}</Text>
              <Subcopy>
                Pagas {formatBrl(overview.paidExpenseCents)} · Pendentes {formatBrl(overview.pendingExpenseCents)}
              </Subcopy>
            </Card>
            <Card>
              <Text style={{ color: colors.muted }}>Saldo</Text>
              <Text testID="finance-net" style={{ fontSize: 22, fontWeight: "700" }}>{formatBrl(overview.netCents)}</Text>
              <Subcopy>
                Poupança {formatPercent(overview.savingsRate)} · Orçamento {formatPercent(overview.budgetUsed)}
              </Subcopy>
              <Subcopy>A receber {formatBrl(overview.owedBackCents)}</Subcopy>
            </Card>
            {screen.report.categoryRows.map((row) => (
              <Card key={row.categoryId ?? row.name}>
                <Text style={{ fontWeight: "700" }}>{row.name}</Text>
                <Subcopy>
                  Real {formatBrl(row.actualCents)} · {formatPercent(row.shareOfExpenses)} das despesas · orçado {formatBrl(row.budgetCents)} · {HEALTH[row.health]}
                </Subcopy>
              </Card>
            ))}
            {screen.report.institutions.map((row) => (
              <Card key={row.institutionId ?? row.name}>
                <Text style={{ fontWeight: "700" }}>{row.name}</Text>
                <Subcopy>{row.roleNote}</Subcopy>
                <Subcopy>
                  Entradas {formatBrl(row.inflowCents)} · Saídas {formatBrl(row.cashOutCents)} · Pendente {formatBrl(row.pendingCents)} · Saldo {formatBrl(row.netCents)} · {formatPercent(row.activityShare)} da atividade
                </Subcopy>
              </Card>
            ))}
          </View>
        ) : null}

        {section === "lancamentos" ? (
          <View testID="finance-ledger" style={{ gap: space.sm }}>
            <Field label="Descrição" value={description} onChangeText={setDescription} testID="finance-description" />
            <Field label="Valor (R$)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" testID="finance-amount" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {screen?.categories.map((category) => (
                <Pressable key={category.id} onPress={() => setCategoryId(category.id)}>
                  <Badge tone={categoryId === category.id ? "primary" : "muted"}>{category.name}</Badge>
                </Pressable>
              ))}
            </ScrollView>
            <Button
              label={editing ? "Salvar lançamento" : "Adicionar despesa"}
              loading={loading}
              onPress={() => void saveTransaction()}
            />
            {screen?.report.ledger.map((tx) => (
              <Card key={tx.id}>
                <Text style={{ fontWeight: "700" }}>{tx.description}</Text>
                <Subcopy>
                  {tx.occurredOn.split("-").reverse().join("/")} · {TYPE_LABEL[tx.type]} · {tx.status === "pending" ? "Pendente" : "Pago"}
                  {tx.installmentIndex && tx.installmentCount ? ` · ${tx.installmentIndex}/${tx.installmentCount}` : ""}
                  {tx.owedBackPending ? ` · a receber ${formatBrl(tx.owedBackCents)}` : ""}
                </Subcopy>
                <Text style={{ fontWeight: "700" }}>{formatBrl(tx.type === "expense" ? -tx.amountCents : tx.amountCents)}</Text>
                <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
                  {tx.status === "pending" ? (
                    <Button label="Marcar pago" variant="ghost" onPress={() => void payFinanceTransaction(cookieHeader, tx.id).then(() => load())} />
                  ) : null}
                  <Button
                    label="Editar"
                    variant="ghost"
                    onPress={() => {
                      setEditing(tx.id);
                      setDescription(tx.description);
                      setAmount((tx.amountCents / 100).toFixed(2).replace(".", ","));
                      setCategoryId(tx.categoryId ?? "");
                    }}
                  />
                  <Button label="Excluir" variant="danger" onPress={() => void deleteFinanceTransaction(cookieHeader, tx.id).then(() => load())} />
                </View>
              </Card>
            ))}
            {screen && screen.report.ledger.length === 0 ? <Subcopy>Nenhum lançamento neste mês.</Subcopy> : null}
          </View>
        ) : null}

        {section === "orcamento" ? (
          <View testID="finance-budget" style={{ gap: space.sm }}>
            {screen?.report.categoryRows.map((row) => (
              <Card key={row.categoryId ?? row.name}>
                <Text style={{ fontWeight: "700" }}>{row.name}</Text>
                <Subcopy>
                  Orçado {formatBrl(row.budgetCents)} · Real {formatBrl(row.actualCents)} · Variação {formatBrl(row.varianceCents)} · {formatPercent(row.usedRatio)} do orçamento · {HEALTH[row.health]}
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
                  Meta {formatBrl(row.targetCents)} · Real {formatBrl(row.actualCents)} · Diferença {formatBrl(row.gapCents)} · {formatPercent(row.achievedRatio)} · {GOAL[row.status]}
                </Subcopy>
              </Card>
            ))}
            {screen ? (
              <Subcopy>
                Ano: meta {formatBrl(screen.report.incomeGoals.annual.targetCents)} · realizado {formatBrl(screen.report.incomeGoals.annual.actualCents)}
              </Subcopy>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
