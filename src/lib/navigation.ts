export const fruitStockArea = {
  href: "/dashboard/lotes",
  label: "Estoque de frutas",
  shortLabel: "Estoque",
  icon: "inventory",
  description: "Consulte lotes de frutas, saldos, validades e locais.",
} as const;

export const productionBoardArea = {
  href: "/dashboard/esteira",
  label: "Esteira de produção",
  shortLabel: "Esteira",
  icon: "production",
  description: "Mova os lotes entre as etapas, do estoque ao congelamento.",
} as const;

export const dashboardAreas = [
  {
    href: "/dashboard/recebimentos/novo",
    label: "Receber mercadoria",
    shortLabel: "Receber",
    icon: "receive",
    description: "Registre a entrada de frutas, embalagens e outros materiais.",
  },
  {
    href: "/dashboard/assistente",
    label: "Assistente",
    shortLabel: "Assistente",
    icon: "bot",
    description: "Pergunte à Liza sobre a Frutalize e organize seus lembretes.",
  },
  fruitStockArea,
  productionBoardArea,
] as const;

export const teamNavigationLink = {
  href: "/dashboard/gestao/staff",
  label: "Equipes e usuários",
  shortLabel: "Equipe",
  icon: "users",
} as const;

export const stockItemsNavigationLink = {
  href: "/dashboard/cadastros/produtos",
  label: "Itens de estoque",
  shortLabel: "Itens",
  icon: "product",
} as const;

export const stockPackagingNavigationLink = {
  href: "/dashboard/cadastros/apresentacoes",
  label: "Tamanhos e embalagens",
  shortLabel: "Embalagens",
  icon: "variant",
} as const;

export const managementMenuLinks = [
  stockItemsNavigationLink,
  stockPackagingNavigationLink,
  teamNavigationLink,
] as const;

export const dashboardSidebarLinks = [
  {
    href: "/dashboard",
    label: "Início",
    shortLabel: "Início",
    icon: "overview",
  },
  ...dashboardAreas,
  ...managementMenuLinks,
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
    label: dashboardAreas[1].label,
    icon: dashboardAreas[1].icon,
    href: dashboardAreas[1].href,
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
