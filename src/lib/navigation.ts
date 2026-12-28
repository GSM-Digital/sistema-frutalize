import type { IconName } from "@/components/inventory/icon";

/** Papéis que enxergam o dashboard. O layout libera admin, gestor e colaborador. */
export const dashboardNavRoles = ["admin"] as const;

/** Áreas operacionais liberadas também para gestor e colaborador. */
export const collaboratorNavRoles = [
  "admin",
  "manager",
  "collaborator",
] as const;

/** Recebimento, despacho e cadastros operacionais do gestor. */
export const managerNavRoles = ["admin", "manager"] as const;

export type DashboardNavLink = {
  href: string;
  label: string;
  shortLabel: string;
  icon: IconName;
  description?: string;
  /** Quando omitido, o atalho segue `dashboardNavRoles`. */
  roles?: readonly string[];
  /** Quando `false`, o atalho fica no menu e some dos cards da Início. */
  home?: boolean;
};

export type DashboardNavGroup = {
  label: string;
  links: readonly DashboardNavLink[];
};

export type DashboardHomeCard = DashboardNavLink & { description: string };

export type DashboardHomeGroup = {
  label: string;
  links: DashboardHomeCard[];
};

const homeHref = "/dashboard";

export const stockArea = {
  href: "/dashboard/lotes",
  label: "Estoque",
  shortLabel: "Estoque",
  icon: "inventory",
  description: "Consulte lotes, saldos, validades e movimentações.",
  roles: collaboratorNavRoles,
} as const;

export const productionBoardArea = {
  href: "/dashboard/esteira",
  label: "Esteira de produção",
  shortLabel: "Esteira",
  icon: "kanban",
  description: "Mova os lotes entre as etapas, do estoque ao congelamento.",
  roles: collaboratorNavRoles,
} as const;

export const timeClockArea = {
  href: "/dashboard/ponto",
  label: "Ponto",
  shortLabel: "Ponto",
  icon: "clock",
  description:
    "Registre a entrada e a saída com localização e foto na Frutalize.",
  roles: collaboratorNavRoles,
} as const;

const receivingArea = {
  href: "/dashboard/recebimentos/novo",
  label: "Receber mercadoria",
  shortLabel: "Receber",
  icon: "receive",
  description: "Registre a entrada de frutas, embalagens e outros materiais.",
  roles: managerNavRoles,
} as const;

export const dispatchArea = {
  href: "/dashboard/despachos/novo",
  label: "Despachar mercadoria",
  shortLabel: "Despachar",
  icon: "dispatch",
  description:
    "Envie polpas prontas ao cliente, baixe o estoque e registre a venda.",
  roles: managerNavRoles,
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
  label: "Liza",
  shortLabel: "Liza",
  icon: "bot",
  description: "Pergunte à Liza sobre a Frutalize e organize seus lembretes.",
  home: false,
  roles: collaboratorNavRoles,
} as const;

export const supportArea = {
  href: "/dashboard/suporte",
  label: "Suporte",
  shortLabel: "Suporte",
  icon: "support",
  description:
    "Acompanhe os problemas reportados, atualize a situação e registre a resolução.",
} as const;

export const teamNavigationLink = {
  href: "/dashboard/gestao/staff",
  label: "Usuários",
  shortLabel: "Usuários",
  icon: "users",
  description: "Gerencie equipes, convites, papéis e o acesso de cada pessoa.",
} as const;

export const stockItemsNavigationLink = {
  href: "/dashboard/cadastros/itens",
  label: "Itens cadastrados",
  shortLabel: "Itens",
  icon: "product",
  description: "Cadastre frutas, insumos e materiais comprados para o estoque.",
  roles: managerNavRoles,
} as const;

export const stockProductsNavigationLink = {
  href: "/dashboard/cadastros/produtos",
  label: "Produtos cadastrados",
  shortLabel: "Produtos",
  icon: "sale",
  description:
    "Cadastre as polpas prontas, com embalagem, validade e ficha técnica.",
  roles: managerNavRoles,
} as const;

export const stockPackagingNavigationLink = {
  href: "/dashboard/cadastros/embalagens",
  label: "Embalagens cadastradas",
  shortLabel: "Embalagens",
  icon: "variant",
  description:
    "Cadastre pacotes, caixas e sacolas usados no estoque e na produção.",
  roles: managerNavRoles,
} as const;

export const stockSuppliersNavigationLink = {
  href: "/dashboard/cadastros/fornecedores",
  label: "Fornecedores cadastrados",
  shortLabel: "Fornecedores",
  icon: "supplier",
  description:
    "Cadastre e consulte os fornecedores usados no recebimento de mercadorias.",
  roles: managerNavRoles,
} as const;

export const stockCustomersNavigationLink = {
  href: "/dashboard/cadastros/clientes",
  label: "Clientes cadastrados",
  shortLabel: "Clientes",
  icon: "customer",
  description:
    "Cadastre e consulte os clientes usados no despacho de mercadorias.",
  roles: managerNavRoles,
} as const;

export const stockAccountsNavigationLink = {
  href: "/dashboard/cadastros/contas",
  label: "Contas e pagamentos",
  shortLabel: "Contas",
  icon: "wallet",
  description:
    "Cadastre bancos, caixa em espécie e os métodos de pagamento vinculados.",
} as const;

export const managementMenuLinks = [
  financeArea,
  stockItemsNavigationLink,
  stockProductsNavigationLink,
  stockPackagingNavigationLink,
  stockSuppliersNavigationLink,
  stockCustomersNavigationLink,
  stockAccountsNavigationLink,
  supportArea,
  teamNavigationLink,
] as const;

export const dashboardSidebarGroups = [
  {
    label: "Geral",
    links: [
      {
        href: homeHref,
        label: "Início",
        shortLabel: "Início",
        icon: "overview",
        roles: collaboratorNavRoles,
      },
      timeClockArea,
      assistantArea,
    ],
  },
  {
    label: "Operação",
    links: [receivingArea, productionBoardArea, dispatchArea],
  },
  {
    label: "Estoque e financeiro",
    links: [stockArea, financeArea],
  },
  {
    label: "Cadastros de estoque",
    links: [
      stockItemsNavigationLink,
      stockProductsNavigationLink,
      stockPackagingNavigationLink,
      stockSuppliersNavigationLink,
      stockCustomersNavigationLink,
      stockAccountsNavigationLink,
    ],
  },
  {
    label: "Suporte",
    links: [supportArea],
  },
  {
    label: "Equipe",
    links: [teamNavigationLink],
  },
] as const satisfies readonly DashboardNavGroup[];

function linkVisibleForRole(link: DashboardNavLink, role?: string | null) {
  const allowed = link.roles ?? dashboardNavRoles;
  return Boolean(role && allowed.includes(role));
}

function groupLabelForVisibleLinks(
  label: string,
  links: readonly DashboardNavLink[],
) {
  if (label !== "Estoque e financeiro") return label;
  const hasStock = links.some((link) => link.href === stockArea.href);
  const hasFinance = links.some((link) => link.href === financeArea.href);
  if (hasStock && hasFinance) return "Estoque e financeiro";
  if (hasStock) return "Estoque";
  if (hasFinance) return "Financeiro";
  return label;
}

function groupsWithVisibleLinks(
  groups: readonly DashboardNavGroup[],
  role?: string | null,
): DashboardNavGroup[] {
  return groups
    .map((group) => {
      const links = group.links.filter((link) =>
        linkVisibleForRole(link, role),
      );
      return {
        label: groupLabelForVisibleLinks(group.label, links),
        links,
      };
    })
    .filter((group) => group.links.length > 0);
}

/** Grupos do menu lateral já filtrados pelo perfil, sem seção vazia. */
export function dashboardNavGroups(
  role?: string | null,
  groups: readonly DashboardNavGroup[] = dashboardSidebarGroups,
): DashboardNavGroup[] {
  return groupsWithVisibleLinks(groups, role);
}

function homeCardsFromLinks(
  links: readonly DashboardNavLink[],
): DashboardHomeCard[] {
  return links.flatMap((link) =>
    link.href !== homeHref && link.home !== false && link.description
      ? [{ ...link, description: link.description }]
      : [],
  );
}

/**
 * Cards da página Início: mesmas seções e ordem do menu, sem o próprio Início,
 * sem atalhos marcados só para o menu e sem seção ou linha divisória órfã.
 */
export function dashboardHomeGroups(
  role?: string | null,
  groups: readonly DashboardNavGroup[] = dashboardSidebarGroups,
): DashboardHomeGroup[] {
  return dashboardNavGroups(role, groups)
    .map((group) => ({
      label: group.label,
      links: homeCardsFromLinks(group.links),
    }))
    .filter((group) => group.links.length > 0);
}

/** Atalhos da Início em lista plana, na ordem das seções do menu. */
export const dashboardAreas = dashboardHomeGroups("admin").flatMap(
  (group) => group.links,
);

// Itens do menu inferior mobile. Lógica pura para ser testada sem React.
export type MobileBarItem = {
  id: "home" | "menu" | "assistant";
  label: string;
  icon: "home" | "overview" | "bot";
  /** Sem href = botão que abre a folha com todas as áreas. */
  href?: string;
};

const mobileBar: MobileBarItem[] = [
  { id: "home", label: "Início", icon: "home", href: homeHref },
  { id: "menu", label: "Menu", icon: "overview" },
  {
    id: "assistant",
    label: assistantArea.label,
    icon: assistantArea.icon,
    href: assistantArea.href,
  },
];

/** Segue a liberação do layout do dashboard para admin, gestor e colaborador. */
export function mobileBarItems(role?: string | null): MobileBarItem[] {
  if (role !== "admin" && role !== "manager" && role !== "collaborator")
    return [];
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
