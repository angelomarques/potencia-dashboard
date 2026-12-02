export type StarterCategory = { slug: string; name: string };
export type StarterInstitution = { slug: string; name: string; roleNote: string };

export const STARTER_CATEGORIES: StarterCategory[] = [
  { slug: "housing", name: "Housing" },
  { slug: "groceries", name: "Groceries" },
  { slug: "utilities", name: "Utilities" },
  { slug: "transportation", name: "Transportation" },
  { slug: "health", name: "Health" },
  { slug: "dining", name: "Dining & leisure" },
  { slug: "shopping", name: "Personal shopping" },
  { slug: "education", name: "Education & books" },
  { slug: "subscriptions", name: "Subscriptions & digital" },
  { slug: "investments", name: "Investments & savings" },
  { slug: "miscellaneous", name: "Miscellaneous" },
  { slug: "potencia", name: "Potencia expenses" },
  { slug: "loans", name: "Loans & debt" },
  { slug: "family", name: "Family reimbursements" },
];

export const STARTER_INSTITUTIONS: StarterInstitution[] = [
  {
    slug: "bb",
    name: "Banco do Brasil",
    roleNote: "Main account, salary, and fixed debits",
  },
  {
    slug: "inter",
    name: "Banco Inter",
    roleNote: "Investments and freelance income",
  },
  {
    slug: "c6",
    name: "Banco C6",
    roleNote: "Card and debit expenses",
  },
  {
    slug: "santander",
    name: "Banco Santander",
    roleNote: "Digital card and purchases",
  },
  {
    slug: "nubank",
    name: "Nubank",
    roleNote: "Checking account and card",
  },
  {
    slug: "paypal",
    name: "PayPal",
    roleNote: "International receipts and digital wallet",
  },
];

export function starterCategoryId(userId: string, slug: string): string {
  return `cat_${userId}_${slug}`;
}

export function starterInstitutionId(userId: string, slug: string): string {
  return `ins_${userId}_${slug}`;
}
