import { canAccessDashboard } from "./staff-access";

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
    label: "Assistente",
    icon: "bot",
    href: "/dashboard/assistente",
  },
];

/** Segue os perfis com acesso ao painel operacional. */
export function mobileBarItems(role?: string | null): MobileBarItem[] {
  if (!canAccessDashboard(role)) return [];
  return mobileBar.map((item) => ({ ...item }));
}

export function isNavActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === href;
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
