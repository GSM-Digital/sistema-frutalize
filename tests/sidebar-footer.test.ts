import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  applySidebarFooterAction,
  sidebarMenuButtonVisible,
  type SidebarFooterState,
} from "../src/lib/sidebar-footer";

const expandedClosed: SidebarFooterState = {
  collapsed: false,
  menuOpen: false,
};
const expandedOpen: SidebarFooterState = {
  collapsed: false,
  menuOpen: true,
};
const collapsedClosed: SidebarFooterState = {
  collapsed: true,
  menuOpen: false,
};

test("o botão Menu só aparece com o menu lateral expandido", () => {
  assert.equal(sidebarMenuButtonVisible(false), true);
  assert.equal(sidebarMenuButtonVisible(true), false);
});

test("o hambúrguer só recolhe ou expande o menu lateral", () => {
  assert.deepEqual(
    applySidebarFooterAction(expandedClosed, { type: "toggle-sidebar" }),
    collapsedClosed,
  );
  assert.deepEqual(
    applySidebarFooterAction(collapsedClosed, { type: "toggle-sidebar" }),
    expandedClosed,
  );
  assert.deepEqual(
    applySidebarFooterAction(expandedOpen, { type: "toggle-sidebar" }),
    collapsedClosed,
  );
});

test("o botão Menu abre e fecha o popup sem alterar o menu lateral", () => {
  assert.deepEqual(
    applySidebarFooterAction(expandedClosed, { type: "toggle-menu" }),
    expandedOpen,
  );
  assert.deepEqual(
    applySidebarFooterAction(expandedOpen, { type: "toggle-menu" }),
    expandedClosed,
  );
});

test("com o menu lateral recolhido o popup do Menu permanece fechado", () => {
  assert.deepEqual(
    applySidebarFooterAction(collapsedClosed, { type: "toggle-menu" }),
    collapsedClosed,
  );
  assert.deepEqual(
    applySidebarFooterAction(
      { collapsed: true, menuOpen: true },
      { type: "toggle-menu" },
    ),
    collapsedClosed,
  );
});

test("hover não abre o popup; Escape e fechar encerram o menu da conta", () => {
  assert.deepEqual(
    applySidebarFooterAction(expandedClosed, { type: "hover" }),
    expandedClosed,
  );
  assert.deepEqual(
    applySidebarFooterAction(expandedOpen, { type: "hover" }),
    expandedOpen,
  );
  assert.deepEqual(
    applySidebarFooterAction(expandedOpen, { type: "escape" }),
    expandedClosed,
  );
  assert.deepEqual(
    applySidebarFooterAction(expandedOpen, { type: "close-menu" }),
    expandedClosed,
  );
});

test("o rodapé da sidebar separa hambúrguer e botão Menu sem hover", async () => {
  const source = await readFile(
    new URL(
      "../src/components/inventory/sidebar-controls.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const css = await readFile(
    new URL("../src/app/globals.css", import.meta.url),
    "utf8",
  );

  assert.match(source, /className="sidebar-toggle"/);
  assert.match(source, /className="sidebar-menu-button"/);
  assert.match(source, /onClick=\{toggleSidebar\}/);
  assert.match(source, /onClick=\{toggleMenu\}/);
  assert.doesNotMatch(
    source,
    /onMouseEnter|onMouseLeave|startHover|hoverTimer/,
  );
  assert.doesNotMatch(source, /sidebar-toggle-label/);
  assert.match(
    css,
    /\.sidebar-controls-row\s*\{[^}]*justify-content:\s*space-between/,
  );
  assert.match(css, /\.sidebar-collapsed \.sidebar-menu-button/);
});
