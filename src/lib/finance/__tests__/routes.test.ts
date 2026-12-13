import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/server", () => ({
  getSession: vi.fn(),
}));

vi.mock("@/lib/finance/repo", () => ({
  createCategory: vi.fn(),
  createInstitution: vi.fn(),
  createProjectIncome: vi.fn(),
  createTransactions: vi.fn(),
  deleteCategory: vi.fn(),
  deleteInstitution: vi.fn(),
  deleteProjectIncome: vi.fn(),
  deleteTransaction: vi.fn(),
  draftOf: vi.fn(),
  ensureFinanceDefaults: vi.fn(),
  financeStorageConfigured: vi.fn(),
  getTransaction: vi.fn(),
  listInstitutions: vi.fn(),
  listProjectIncomes: vi.fn(),
  loadFinanceScreen: vi.fn(),
  markTransactionPaid: vi.fn(),
  replaceBudgets: vi.fn(),
  replaceIncomeGoals: vi.fn(),
  updateCategory: vi.fn(),
  updateInstitution: vi.fn(),
  updateTransaction: vi.fn(),
}));

import { getSession } from "@/lib/auth/server";
import {
  createProjectIncome,
  deleteProjectIncome,
  financeStorageConfigured,
  listInstitutions,
  listProjectIncomes,
  markTransactionPaid,
} from "@/lib/finance/repo";
import { DELETE, GET, POST } from "@/app/api/finance/[[...segments]]/route";

describe("finance pay API route", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockResolvedValue({
      user: { id: "user_1" },
    } as Awaited<ReturnType<typeof getSession>>);
    vi.mocked(financeStorageConfigured).mockReturnValue(true);
    vi.mocked(markTransactionPaid).mockReset();
    vi.mocked(markTransactionPaid).mockResolvedValue({
      id: "txn_1",
      occurredOn: "2026-03-10",
      description: "Luz",
      categoryId: "cat_1",
      type: "expense",
      amountCents: 4250,
      institutionId: null,
      paymentMethod: "boleto",
      status: "completed",
      notes: null,
      installmentIndex: null,
      installmentCount: null,
      recurrence: "none",
      recurrenceEndOn: null,
      owedBackCents: 0,
      owedBackPending: false,
      scope: "personal",
      revenueStream: null,
      transferDirection: null,
      entryKind: "transaction",
      parentId: null,
      projectId: null,
      projectIncomeId: null,
      createdAt: 1,
      updatedAt: 2,
    });
  });

  it("accepts an empty body and empty object without overriding amountCents", async () => {
    const emptyRes = await POST(
      new NextRequest("http://localhost/api/finance/transactions/txn_1/pay", {
        method: "POST",
      }),
      { params: Promise.resolve({ segments: ["transactions", "txn_1", "pay"] }) },
    );
    expect(emptyRes.status).toBe(200);
    expect(markTransactionPaid).toHaveBeenCalledWith("user_1", "txn_1", undefined);

    const objRes = await POST(
      new NextRequest("http://localhost/api/finance/transactions/txn_1/pay", {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ segments: ["transactions", "txn_1", "pay"] }) },
    );
    expect(objRes.status).toBe(200);
    expect(markTransactionPaid).toHaveBeenLastCalledWith("user_1", "txn_1", undefined);
  });

  it("forwards a valid actual amountCents", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/finance/transactions/txn_1/pay", {
        method: "POST",
        body: JSON.stringify({ amountCents: 4250 }),
      }),
      { params: Promise.resolve({ segments: ["transactions", "txn_1", "pay"] }) },
    );
    expect(res.status).toBe(200);
    expect(markTransactionPaid).toHaveBeenCalledWith("user_1", "txn_1", 4250);
  });

  it("rejects negative, fractional, and malformed payloads with 400", async () => {
    for (const body of [
      JSON.stringify({ amountCents: -10 }),
      JSON.stringify({ amountCents: 12.5 }),
      JSON.stringify({ amountCents: null }),
      "{bad",
    ]) {
      const res = await POST(
        new NextRequest("http://localhost/api/finance/transactions/txn_1/pay", {
          method: "POST",
          body,
        }),
        { params: Promise.resolve({ segments: ["transactions", "txn_1", "pay"] }) },
      );
      expect(res.status).toBe(400);
    }
    expect(markTransactionPaid).not.toHaveBeenCalled();
  });

  it("handles GET, POST, and DELETE for /api/finance/project-incomes", async () => {
    vi.mocked(listProjectIncomes).mockResolvedValue([]);
    vi.mocked(listInstitutions).mockResolvedValue([]);
    const getRes = await GET(
      new NextRequest("http://localhost/api/finance/project-incomes?project=lawa"),
      { params: Promise.resolve({ segments: ["project-incomes"] }) },
    );
    expect(getRes.status).toBe(200);
    expect(listProjectIncomes).toHaveBeenCalledWith("user_1", "lawa");

    vi.mocked(createProjectIncome).mockResolvedValue({
      schedule: {
        id: "pinc_1",
        projectId: "app_lawa",
        projectSlug: "lawa",
        projectName: "Lawa",
        description: "Lawa retainer",
        amountCents: 300_000,
        startOn: "2026-05-10",
        endOn: "2026-07-10",
        monthCount: 3,
        totalAmountCents: 900_000,
        scope: "company",
        revenueStream: "freelance",
        institutionId: null,
        paymentMethod: "pix",
        notes: null,
        receivedCount: 0,
        pendingCount: 3,
        receivedCents: 0,
        pendingCents: 900_000,
        createdAt: 1,
        updatedAt: 1,
      },
      transactions: [],
    });

    const postRes = await POST(
      new NextRequest("http://localhost/api/finance/project-incomes", {
        method: "POST",
        body: JSON.stringify({
          projectId: "app_lawa",
          description: "Lawa retainer",
          amountCents: 300_000,
          startOn: "2026-05-10",
          monthCount: 3,
        }),
      }),
      { params: Promise.resolve({ segments: ["project-incomes"] }) },
    );
    expect(postRes.status).toBe(201);
    expect(createProjectIncome).toHaveBeenCalledWith("user_1", {
      projectId: "app_lawa",
      description: "Lawa retainer",
      amountCents: 300_000,
      startOn: "2026-05-10",
      monthCount: 3,
      scope: "company",
      revenueStream: "freelance",
      institutionId: null,
      paymentMethod: "pix",
      notes: null,
    });

    vi.mocked(deleteProjectIncome).mockResolvedValue({ deletedPendingCount: 3 });
    const delRes = await DELETE(
      new NextRequest("http://localhost/api/finance/project-incomes/pinc_1", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ segments: ["project-incomes", "pinc_1"] }) },
    );
    expect(delRes.status).toBe(200);
    expect(deleteProjectIncome).toHaveBeenCalledWith("user_1", "pinc_1");
  });
});
