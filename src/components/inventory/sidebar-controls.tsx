"use client";

import { useOverlayFocus } from "@/components/use-overlay-focus";
import {
  applySidebarFooterAction,
  sidebarCollapsedStorageKey,
  sidebarMenuButtonVisible,
  type SidebarFooterState,
} from "@/lib/sidebar-footer";
import { useEffect, useRef, useState } from "react";
import { AccountMenu, type AccountMenuProfile } from "./account-menu";

export function SidebarControls({ account }: { account: AccountMenuProfile }) {
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useOverlayFocus(controls, menuOpen, false);

  useEffect(() => {
    const saved =
      window.localStorage.getItem(sidebarCollapsedStorageKey) === "true";
    document
      .querySelector(".app-shell")
      ?.classList.toggle("sidebar-collapsed", saved);
    const frame = window.requestAnimationFrame(() => setCollapsed(saved));
    const desktop = window.matchMedia("(min-width: 1024px)");
    function closeOnMobile() {
      if (desktop.matches) return;
      setMenuOpen(false);
    }
    desktop.addEventListener("change", closeOnMobile);
    return () => {
      window.cancelAnimationFrame(frame);
      desktop.removeEventListener("change", closeOnMobile);
      document
        .querySelector(".app-shell")
        ?.classList.remove("sidebar-collapsed");
    };
  }, []);

  function persistCollapsed(next: boolean) {
    setCollapsed(next);
    window.localStorage.setItem(sidebarCollapsedStorageKey, String(next));
    document
      .querySelector(".app-shell")
      ?.classList.toggle("sidebar-collapsed", next);
  }

  function currentState(): SidebarFooterState {
    return { collapsed, menuOpen };
  }

  function toggleSidebar() {
    const next = applySidebarFooterAction(currentState(), {
      type: "toggle-sidebar",
    });
    persistCollapsed(next.collapsed);
    setMenuOpen(next.menuOpen);
  }

  function toggleMenu() {
    const next = applySidebarFooterAction(currentState(), {
      type: "toggle-menu",
    });
    setMenuOpen(next.menuOpen);
  }

  function dismissMenu(restoreFocus = false) {
    const next = applySidebarFooterAction(currentState(), {
      type: "close-menu",
    });
    setMenuOpen(next.menuOpen);
    if (!restoreFocus) return;
    if (sidebarMenuButtonVisible(collapsed)) menuButton.current?.focus();
    else toggleButton.current?.focus();
  }

  const menuButtonVisible = sidebarMenuButtonVisible(collapsed);

  return (
    <div
      ref={controls}
      className={`sidebar-controls${menuOpen ? " sidebar-controls-open" : ""}`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && menuOpen) {
          event.preventDefault();
          dismissMenu(true);
        }
      }}
      onBlur={(event) => {
        // Safari pode deixar relatedTarget vazio ao clicar em um link do menu.
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          dismissMenu();
      }}
    >
      {menuOpen && (
        <button
          type="button"
          className="sidebar-account-backdrop"
          aria-label="Fechar menu"
          tabIndex={-1}
          onClick={() => dismissMenu()}
        />
      )}
      <div className="sidebar-controls-row">
        <button
          ref={toggleButton}
          type="button"
          className="sidebar-toggle"
          aria-label={
            collapsed ? "Expandir menu lateral" : "Recolher menu lateral"
          }
          aria-expanded={!collapsed}
          onClick={toggleSidebar}
        >
          <span aria-hidden="true">☰</span>
        </button>
        <button
          ref={menuButton}
          type="button"
          className="sidebar-menu-button"
          data-tour="account-menu"
          hidden={!menuButtonVisible}
          aria-expanded={menuOpen}
          aria-haspopup="true"
          onClick={toggleMenu}
        >
          Menu
        </button>
      </div>
      {menuOpen && (
        <div
          className="sidebar-account-menu"
          role="group"
          aria-label="Opções da conta"
        >
          <AccountMenu account={account} onClose={() => dismissMenu()} />
        </div>
      )}
    </div>
  );
}
