export const sidebarCollapsedStorageKey = "frutalize-sidebar-collapsed";

export type SidebarFooterState = {
  collapsed: boolean;
  menuOpen: boolean;
};

export type SidebarFooterAction =
  | { type: "toggle-sidebar" }
  | { type: "toggle-menu" }
  | { type: "close-menu" }
  | { type: "hover" }
  | { type: "escape" };

export function sidebarMenuButtonVisible(collapsed: boolean) {
  return !collapsed;
}

export function applySidebarFooterAction(
  state: SidebarFooterState,
  action: SidebarFooterAction,
): SidebarFooterState {
  switch (action.type) {
    case "toggle-sidebar": {
      const collapsed = !state.collapsed;
      return {
        collapsed,
        menuOpen: collapsed ? false : state.menuOpen,
      };
    }
    case "toggle-menu":
      if (state.collapsed) return { ...state, menuOpen: false };
      return { ...state, menuOpen: !state.menuOpen };
    case "close-menu":
    case "escape":
      return { ...state, menuOpen: false };
    case "hover":
      return state;
  }
}
