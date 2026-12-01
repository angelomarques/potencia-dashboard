export type StarterCategory = { slug: string; name: string };
export type StarterInstitution = { slug: string; name: string; roleNote: string };

export const STARTER_CATEGORIES: StarterCategory[] = [
  { slug: "housing", name: "Moradia" },
  { slug: "groceries", name: "Mercado" },
  { slug: "utilities", name: "Contas da casa" },
  { slug: "transportation", name: "Transporte" },
  { slug: "health", name: "Saúde" },
  { slug: "dining", name: "Lazer e restaurantes" },
  { slug: "shopping", name: "Compras pessoais" },
  { slug: "education", name: "Educação e livros" },
  { slug: "subscriptions", name: "Assinaturas e digital" },
  { slug: "investments", name: "Investimentos e poupança" },
  { slug: "miscellaneous", name: "Diversos" },
  { slug: "potencia", name: "Despesas Potencia" },
  { slug: "loans", name: "Empréstimos e dívidas" },
  { slug: "family", name: "Reembolsos familiares" },
];

export const STARTER_INSTITUTIONS: StarterInstitution[] = [
  {
    slug: "bb",
    name: "Banco do Brasil",
    roleNote: "Conta principal, salário e débitos fixos",
  },
  {
    slug: "inter",
    name: "Banco Inter",
    roleNote: "Investimentos e entradas de freelance",
  },
  {
    slug: "c6",
    name: "Banco C6",
    roleNote: "Cartão e despesas no débito",
  },
  {
    slug: "santander",
    name: "Banco Santander",
    roleNote: "Cartão digital e compras",
  },
  {
    slug: "nubank",
    name: "Nubank",
    roleNote: "Conta corrente e cartão",
  },
  {
    slug: "paypal",
    name: "PayPal",
    roleNote: "Recebimentos internacionais e carteira digital",
  },
];

export function starterCategoryId(userId: string, slug: string): string {
  return `cat_${userId}_${slug}`;
}

export function starterInstitutionId(userId: string, slug: string): string {
  return `ins_${userId}_${slug}`;
}
