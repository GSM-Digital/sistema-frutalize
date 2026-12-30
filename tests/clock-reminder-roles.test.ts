import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as accessControl from "../src/lib/access-control";
import * as reminder from "../src/lib/time-clock/reminder";

type Element = { type: string; props: Record<string, unknown> };

const source = readFileSync(
  new URL("../src/app/dashboard/layout.tsx", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2017,
    jsx: ts.JsxEmit.ReactJSX,
    esModuleInterop: true,
  },
}).outputText;

async function renderLayout(role: string, pathname = "/dashboard") {
  const redirects: string[] = [];
  const jsx = (type: string, props: Record<string, unknown>): Element => ({
    type,
    props,
  });
  const modules: Record<string, unknown> = {
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "next/link": { default: "Link" },
    "next/image": { default: "Image" },
    "next/server": { connection: async () => {} },
    "next/navigation": {
      redirect: (destination: string) => {
        redirects.push(destination);
        throw new Error("redirect:" + destination);
      },
    },
    "next/headers": {
      headers: async () => new Headers({ "x-frutalize-path": pathname }),
    },
    "@/lib/access-control": accessControl,
    "@/lib/time-clock/reminder": reminder,
    "@/components/time-clock/clock-pending-banner": {
      ClockPendingBanner: "ClockPendingBanner",
    },
    "@/lib/auth": {
      getDashboardAccess: async () => ({
        status: "ready",
        user: { id: "user-" + role, email: role + "@example.com" },
        member: { role, display_name: role },
        supabase: {
          from: () => ({
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        },
      }),
    },
    "@/components/inventory/dashboard-shell": {
      DashboardShell: "DashboardShell",
    },
    "@/components/inventory/navigation": { Navigation: "Navigation" },
    "@/components/inventory/sidebar-controls": {
      SidebarControls: "SidebarControls",
    },
    "@/components/staff-presence": { StaffPresence: "StaffPresence" },
    "@/components/time-clock/clock-reminder": {
      ClockReminder: "ClockReminder",
    },
    "@/components/tour/tour-root": {
      TourRoot: "TourRoot",
      TourHeader: "TourHeader",
    },
    "./actions": { logout: async () => {} },
  };
  const loaded = {
    exports: {} as {
      default: (props: { children: unknown }) => Promise<Element>;
    },
  };
  runInNewContext(compiled, {
    module: loaded,
    exports: loaded.exports,
    require: (name: string) => {
      if (!(name in modules)) throw new Error("Unexpected import: " + name);
      const mod = modules[name] as Record<string, unknown>;
      return { __esModule: true, ...mod };
    },
  });
  const tree = await loaded.exports.default({ children: "conteúdo da página" });
  const reminders: Element[] = [];
  const banners: Element[] = [];
  function visit(node: unknown) {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const element = node as Element;
    if (element.type === "ClockReminder") reminders.push(element);
    if (element.type === "ClockPendingBanner") banners.push(element);
    visit(element.props?.children);
  }
  visit(tree);
  return {
    reminders: reminders.map((element) => element.props.userId),
    banners: banners.map((element) => element.props.userId),
    redirects,
    tree,
  };
}

test("administrador não recebe o pop-up de lembrete de ponto", async () => {
  const result = await renderLayout("admin");
  assert.deepEqual(result.reminders, []);
  assert.deepEqual(result.banners, []);
  assert.deepEqual(result.redirects, []);
});

for (const [role, label] of [
  ["collaborator", "colaborador"],
  ["manager", "gestor"],
] as const) {
  test(label + " recebe o pop-up de lembrete de ponto", async () => {
    const result = await renderLayout(role);
    assert.deepEqual(result.reminders, ["user-" + role]);
    assert.deepEqual(result.banners, ["user-" + role]);
    assert.deepEqual(result.redirects, []);
  });
}

test("administrador continua acessando a tela de Ponto", async () => {
  const result = await renderLayout("admin", "/dashboard/ponto");
  assert.deepEqual(result.redirects, []);
  assert.equal(result.tree.type, "TourRoot");
  assert.equal(
    (result.tree.props.children as { type: string }).type,
    "DashboardShell",
  );
  assert.deepEqual(result.reminders, []);
  assert.deepEqual(result.banners, []);
});
