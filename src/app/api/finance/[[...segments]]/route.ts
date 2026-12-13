import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  parseBudgetItems,
  parseCategoryName,
  parseFinanceQuery,
  parseGoalItems,
  parseInstitutionWrite,
  parsePayAmount,
  parseProjectIncomeDraft,
  parseTransactionDraft,
  parseTransactionPatch,
} from "@/lib/finance/parse";
import {
  createCategory,
  createInstitution,
  createProjectIncome,
  createTransactions,
  deleteCategory,
  deleteInstitution,
  deleteProjectIncome,
  deleteTransaction,
  draftOf,
  ensureFinanceDefaults,
  financeStorageConfigured,
  getTransaction,
  listInstitutions,
  listProjectIncomes,
  loadFinanceScreen,
  markTransactionPaid,
  replaceBudgets,
  replaceIncomeGoals,
  updateCategory,
  updateInstitution,
  updateTransaction,
} from "@/lib/finance/repo";
import { FinanceError } from "@/lib/finance/types";

export const dynamic = "force-dynamic";

function errorResponse(err: unknown) {
  if (err instanceof FinanceError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error(err);
  return NextResponse.json({ error: "Internal error" }, { status: 500 });
}

async function requireUser(): Promise<{ userId: string } | NextResponse> {
  const session = await getSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!financeStorageConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  return { userId: session.user.id };
}

function queryFrom(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  return parseFinanceQuery({
    month: searchParams.get("month"),
    year: searchParams.get("year"),
    scope: searchParams.get("scope"),
    asOf: searchParams.get("asOf"),
    project: searchParams.get("project"),
  });
}

async function readOptionalJson(request: NextRequest): Promise<unknown> {
  const raw = await request.text();
  if (!raw.trim()) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    throw new FinanceError("Invalid JSON", 400);
  }
}

async function readJson(request: NextRequest): Promise<unknown> {
  const parsed = await readOptionalJson(request);
  if (parsed === undefined) throw new FinanceError("Invalid JSON", 400);
  return parsed;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ segments?: string[] }> },
) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const segments = (await context.params).segments ?? [];
    if (segments.length === 0 || (segments.length === 1 && segments[0] === "overview")) {
      return NextResponse.json(await loadFinanceScreen(auth.userId, queryFrom(request)));
    }
    if (segments.length === 1 && segments[0] === "categories") {
      const screen = await loadFinanceScreen(auth.userId, queryFrom(request));
      return NextResponse.json({ categories: screen.categories });
    }
    if (segments.length === 1 && segments[0] === "institutions") {
      const screen = await loadFinanceScreen(auth.userId, queryFrom(request));
      return NextResponse.json({ institutions: screen.institutions });
    }
    if (segments.length === 1 && segments[0] === "transactions") {
      const screen = await loadFinanceScreen(auth.userId, queryFrom(request));
      return NextResponse.json({
        transactions: screen.report.ledger,
        billSummaries: screen.report.billSummaries,
      });
    }
    if (segments.length === 1 && segments[0] === "project-incomes") {
      await ensureFinanceDefaults(auth.userId);
      const project = request.nextUrl.searchParams.get("project");
      const [projectIncomes, institutions] = await Promise.all([
        listProjectIncomes(auth.userId, project),
        listInstitutions(auth.userId),
      ]);
      return NextResponse.json({ projectIncomes, institutions });
    }
    return NextResponse.json({ error: "Route not found" }, { status: 404 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ segments?: string[] }> },
) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const segments = (await context.params).segments ?? [];
    if (segments.length === 3 && segments[0] === "transactions" && segments[2] === "pay") {
      const body = await readOptionalJson(request);
      const transaction = await markTransactionPaid(
        auth.userId,
        segments[1],
        parsePayAmount(body),
      );
      return NextResponse.json({ transaction });
    }
    const body = await readJson(request);
    if (segments.length === 1 && segments[0] === "transactions") {
      const created = await createTransactions(auth.userId, parseTransactionDraft(body));
      return NextResponse.json({ transactions: created }, { status: 201 });
    }
    if (segments.length === 1 && segments[0] === "categories") {
      const record = body as { name?: unknown };
      const category = await createCategory(auth.userId, parseCategoryName(record.name));
      return NextResponse.json({ category }, { status: 201 });
    }
    if (segments.length === 1 && segments[0] === "institutions") {
      const parsed = parseInstitutionWrite(body);
      const institution = await createInstitution(auth.userId, parsed.name, parsed.roleNote);
      return NextResponse.json({ institution }, { status: 201 });
    }
    if (segments.length === 1 && segments[0] === "project-incomes") {
      const created = await createProjectIncome(auth.userId, parseProjectIncomeDraft(body));
      return NextResponse.json(created, { status: 201 });
    }
    return NextResponse.json({ error: "Route not found" }, { status: 404 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ segments?: string[] }> },
) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const segments = (await context.params).segments ?? [];
    const body = await readJson(request);
    if (segments.length === 2 && segments[0] === "transactions") {
      const existing = await getTransaction(auth.userId, segments[1]);
      if (!existing) throw new FinanceError("Transaction not found", 404);
      const transaction = await updateTransaction(
        auth.userId,
        segments[1],
        parseTransactionPatch(draftOf(existing), body),
      );
      return NextResponse.json({ transaction });
    }
    if (segments.length === 2 && segments[0] === "categories") {
      const record = body as { name?: unknown };
      const category = await updateCategory(
        auth.userId,
        segments[1],
        parseCategoryName(record.name),
      );
      return NextResponse.json({ category });
    }
    if (segments.length === 2 && segments[0] === "institutions") {
      const parsed = parseInstitutionWrite(body);
      const institution = await updateInstitution(
        auth.userId,
        segments[1],
        parsed.name,
        parsed.roleNote,
      );
      return NextResponse.json({ institution });
    }
    return NextResponse.json({ error: "Route not found" }, { status: 404 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ segments?: string[] }> },
) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const segments = (await context.params).segments ?? [];
    const body = await readJson(request);
    if (segments.length === 1 && segments[0] === "budgets") {
      const parsed = parseBudgetItems(body);
      await replaceBudgets(auth.userId, parsed.yearMonth, parsed.items);
      return NextResponse.json({ ok: true });
    }
    if (segments.length === 1 && segments[0] === "income-goals") {
      const parsed = parseGoalItems(body);
      await replaceIncomeGoals(auth.userId, parsed.year, parsed.items);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Route not found" }, { status: 404 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ segments?: string[] }> },
) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const segments = (await context.params).segments ?? [];
    if (segments.length === 2 && segments[0] === "transactions") {
      await deleteTransaction(auth.userId, segments[1]);
      return NextResponse.json({ ok: true });
    }
    if (segments.length === 2 && segments[0] === "categories") {
      await deleteCategory(auth.userId, segments[1]);
      return NextResponse.json({ ok: true });
    }
    if (segments.length === 2 && segments[0] === "institutions") {
      await deleteInstitution(auth.userId, segments[1]);
      return NextResponse.json({ ok: true });
    }
    if (segments.length === 2 && segments[0] === "project-incomes") {
      const result = await deleteProjectIncome(auth.userId, segments[1]);
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ error: "Route not found" }, { status: 404 });
  } catch (err) {
    return errorResponse(err);
  }
}
