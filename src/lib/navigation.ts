export const stockArea = {
  href: "/dashboard/lotes",
  label: "Estoque",
  shortLabel: "Estoque",
  icon: "inventory",
  description: "Consulte lotes, saldos, validades e movimentações.",
} as const;

export const productionBoardArea = {
  href: "/dashboard/esteira",
  label: "Esteira de produção",
  shortLabel: "Esteira",
  icon: "production",
  description: "Mova os lotes entre as etapas, do estoque ao congelamento.",
} as const;

const receivingArea = {
  href: "/dashboard/recebimentos/novo",
  label: "Receber mercadoria",
  shortLabel: "Receber",
  icon: "receive",
  description: "Registre a entrada de frutas, embalagens e outros materiais.",
} as const;

export const financeArea = {
  href: "/dashboard/financeiro",
  label: "Financeiro",
  shortLabel: "Financeiro",
  icon: "finance",
  description: "Acompanhe o caixa, as vendas, os custos e as contas a pagar.",
} as const;

const assistantArea = {
  href: "/dashboard/assistente",
  label: "Assistente",
  shortLabel: "Assistente",
  icon: "bot",
  description: "Pergunte à Liza sobre a Frutalize e organize seus lembretes.",
} as const;

export const dashboardAreas = [
  receivingArea,
  assistantArea,
  stockArea,
  productionBoardArea,
  financeArea,
] as const;

export const teamNavigationLink = {
  href: "/dashboard/gestao/staff",
  label: "Equipes e usuários",
  shortLabel: "Equipe",
  icon: "users",
} as const;

export const stockItemsNavigationLink = {
  href: "/dashboard/cadastros/itens",
  label: "Itens cadastrados",
  shortLabel: "Itens",
  icon: "product",
} as const;

export const stockProductsNavigationLink = {
  href: "/dashboard/cadastros/produtos",
  label: "Produtos cadastrados",
  shortLabel: "Produtos",
  icon: "sale",
} as const;

export const stockPackagingNavigationLink = {
  href: "/dashboard/cadastros/embalagens",
  label: "Embalagens cadastradas",
  shortLabel: "Embalagens",
  icon: "variant",
} as const;

export const managementMenuLinks = [
  financeArea,
  stockItemsNavigationLink,
  stockProductsNavigationLink,
  stockPackagingNavigationLink,
  teamNavigationLink,
] as const;

export const dashboardSidebarGroups = [
  {
    label: "Geral",
    links: [
      {
        href: "/dashboard",
        label: "Início",
        shortLabel: "Início",
        icon: "overview",
      },
      assistantArea,
    ],
  },
  {
    label: "Operação",
    links: [receivingArea, stockArea, productionBoardArea, financeArea],
  },
  {
    label: "Cadastros de estoque",
    links: [
      stockItemsNavigationLink,
      stockProductsNavigationLink,
      stockPackagingNavigationLink,
    ],
  },
  {
    label: "Equipe",
    links: [teamNavigationLink],
  },
] as const;

// Itens do menu inferior mobile. Lógica pura para ser testada sem React.
export type MobileBarItem = {
  id: "home" | "menu" | "assistant";
  label: string;
  icon: "home" | "overview" | "bot";
  /** Sem href = botão que abre a folha com todas as áreas. */
  href?: string;
};

const mobileBar: MobileBarItem[] = [
  { id: "home", label: "Início", icon: "home", href: "/dashboard" },
  { id: "menu", label: "Menu", icon: "overview" },
  {
    id: "assistant",
    label: assistantArea.label,
    icon: assistantArea.icon,
    href: assistantArea.href,
  },
];

/** Segue a liberação administrativa do layout do dashboard. */
export function mobileBarItems(role?: string | null): MobileBarItem[] {
  if (role !== "admin") return [];
  return mobileBar.map((item) => ({ ...item }));
}

export function isNavActive(pathname: string, href: string) {
  if (href === "/dashboard" || href === "/dashboard/conta")
    return pathname === href;
  if (
    href === teamNavigationLink.href &&
    pathname.startsWith("/dashboard/conta/usuarios/")
  )
    return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Índice do botão destacado: Menu fica ativo com a folha aberta ou em páginas sem atalho. */
export function mobileActiveIndex(
  items: MobileBarItem[],
  pathname: string,
  menuOpen: boolean,
) {
  const menuIndex = items.findIndex((item) => !item.href);
  if (menuOpen) return menuIndex;
  const index = items.findIndex(
    (item) => item.href && isNavActive(pathname, item.href),
  );
  return index < 0 ? menuIndex : index;
}
