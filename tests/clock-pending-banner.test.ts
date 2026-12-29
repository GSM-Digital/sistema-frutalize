import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as reminder from "../src/lib/time-clock/reminder";

type Node = {
  type: string;
  props: Record<string, unknown>;
};

function load(
  path: string,
  modules: Record<string, unknown>,
  globals: Record<string, unknown> = {},
) {
  const source = readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2017,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const loaded = { exports: {} as Record<string, any> };
  runInNewContext(compiled, {
    module: loaded,
    exports: loaded.exports,
    require: (name: string) => {
      if (!(name in modules)) throw new Error("Unexpected import: " + name);
      return {
        __esModule: true,
        ...(modules[name] as Record<string, unknown>),
      };
    },
    ...globals,
  });
  return loaded.exports;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

function find(node: unknown, predicate: (node: Node) => boolean): Node[] {
  if (Array.isArray(node)) return node.flatMap((item) => find(item, predicate));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as Node;
  return [
    ...(predicate(element) ? [element] : []),
    ...find(element.props?.children, predicate),
  ];
}

class Browser {
  data = new Map<string, string>();
  clockedIn = false;
  pathname = "/dashboard";
  role: string;
  userId: string;
  tabs: Tab[] = [];
  constructor(role: string, userId = "user-" + role) {
    this.role = role;
    this.userId = userId;
  }
  storage = {
    getItem: (key: string) => this.data.get(key) ?? null,
    setItem: (key: string, value: string, sender: Tab) => {
      this.data.set(key, value);
      for (const tab of this.tabs)
        if (tab !== sender) tab.dispatchStorage(key, value);
    },
    removeItem: (key: string) => {
      this.data.delete(key);
    },
  };
  tab() {
    const tab = new Tab(this);
    this.tabs.push(tab);
    return tab;
  }
}

class Tab {
  browser: Browser;
  win = new EventTarget() as EventTarget & AnyRecord;
  doc = new EventTarget() as EventTarget & AnyRecord;
  store: AnyRecord;
  constructor(browser: Browser) {
    this.browser = browser;
    this.win.localStorage = {
      getItem: browser.storage.getItem,
      setItem: (key: string, value: string) => {
        browser.storage.setItem(key, value, this);
      },
      removeItem: browser.storage.removeItem,
    };
    this.win.location = {
      get pathname() {
        return browser.pathname;
      },
    };
    this.win.setInterval = () => 1;
    this.win.clearInterval = () => {};
    this.doc.visibilityState = "visible";
    this.doc.documentElement = { style: { overflow: "" } };
    this.doc.body = {};
    this.store = load(
      "src/lib/time-clock/reminder-storage.ts",
      {
        "@/lib/time-clock/reminder": reminder,
      },
      { window: this.win, CustomEvent, EventTarget },
    );
  }
  dispatchStorage(key: string, value: string) {
    const event = Object.assign(new Event("storage"), { key, newValue: value });
    this.win.dispatchEvent(event);
  }
  mount(kind: "popup" | "banner") {
    const states: unknown[] = [];
    const refs: { current: unknown }[] = [];
    let stateIndex = 0;
    let refIndex = 0;
    let effectIndex = 0;
    const effects: {
      deps?: unknown[];
      cleanup?: () => void;
    }[] = [];
    let pending: (() => void)[] = [];
    const { browser } = this;
    const react = {
      useState(initial: unknown) {
        const i = stateIndex++;
        if (!(i in states)) states[i] = initial;
        return [
          states[i],
          (value: unknown) => {
            states[i] =
              typeof value === "function"
                ? (value as (previous: unknown) => unknown)(states[i])
                : value;
          },
        ];
      },
      useRef(initial: unknown) {
        const i = refIndex++;
        if (!refs[i]) refs[i] = { current: initial };
        return refs[i];
      },
      useCallback(callback: unknown) {
        return callback;
      },
      useEffect(callback: () => void | (() => void), deps?: unknown[]) {
        const i = effectIndex++;
        const previous = effects[i];
        if (
          !previous ||
          !deps ||
          !previous.deps ||
          deps.length !== previous.deps.length ||
          deps.some((dep, index) => !Object.is(dep, previous.deps![index]))
        ) {
          pending.push(() => {
            previous?.cleanup?.();
            const cleanup = callback();
            effects[i] = {
              deps,
              cleanup: typeof cleanup === "function" ? cleanup : undefined,
            };
          });
        }
      },
    };
    const jsx = (type: string, props: Record<string, unknown>) => ({
      type,
      props,
    });
    const path =
      kind === "popup"
        ? "src/components/time-clock/clock-reminder.tsx"
        : "src/components/time-clock/clock-pending-banner.tsx";
    const mod = load(
      path,
      {
        react,
        "react/jsx-runtime": { jsx, jsxs: jsx },
        "react-dom": { createPortal: (node: unknown) => node },
        "next/link": { default: "Link" },
        "next/navigation": {
          usePathname: () => browser.pathname,
          useRouter: () => ({
            push: (destination: string) => {
              browser.pathname = destination;
            },
          }),
        },
        "@/app/dashboard/ponto/actions": {
          getTodayClockInStatus: async () => ({
            ok: true,
            date: reminder.saoPauloDate(),
            user: { id: browser.userId, role: browser.role },
            clockedIn: browser.clockedIn,
            nextPunch: browser.clockedIn ? null : "entrada",
            nextPunchLabel: "Entrada",
          }),
        },
        "@/components/inventory/icon": { Icon: "Icon" },
        "@/components/use-overlay-focus": { useOverlayFocus: () => {} },
        "@/lib/time-clock/reminder": reminder,
        "@/lib/time-clock/reminder-storage": this.store,
      },
      { window: this.win, document: this.doc, queueMicrotask },
    );
    const component =
      kind === "popup" ? mod.ClockReminder : mod.ClockPendingBanner;
    let tree: unknown = null;
    const render = async () => {
      // Two renders allow component updates made during rendering to settle.
      for (let i = 0; i < 3; i++) {
        stateIndex = 0;
        refIndex = 0;
        effectIndex = 0;
        tree = component({ userId: browser.userId });
        const run = pending;
        pending = [];
        run.forEach((callback) => callback());
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      return tree;
    };
    return {
      render,
      banner: async () => {
        const result = await render();
        return find(
          result,
          (node) => node.props?.className === "clock-pending-banner",
        )[0];
      },
      unmount: () => effects.forEach((effect) => effect.cleanup?.()),
    };
  }
}

for (const role of ["collaborator", "manager"]) {
  for (const dismissal of ["button", "escape"] as const) {
    test(
      role +
        ": faixa aparece após " +
        (dismissal === "button" ? "Agora não" : "Esc") +
        " e some após a Entrada em outras abas",
      async () => {
        const browser = new Browser(role);
        const first = browser.tab();
        const popup = first.mount("popup");
        const banner = first.mount("banner");
        const other = browser.tab().mount("banner");
        try {
          const dialog = await popup.render();
          assert.equal(
            find(dialog, (node) => node.props?.role === "dialog").length,
            1,
          );
          assert.equal(await banner.banner(), undefined);

          if (dismissal === "button") {
            const button = find(
              dialog,
              (node) =>
                node.type === "button" && node.props.children === "Agora não",
            )[0];
            assert.ok(button);
            (button.props.onClick as () => void)();
          } else {
            const event = Object.assign(new Event("keydown"), {
              key: "Escape",
            });
            first.doc.dispatchEvent(event);
          }
          assert.equal(await popup.render(), null);
          const visible = await banner.banner();
          assert.ok(visible);
          const link = find(visible, (node) => node.type === "Link")[0];
          assert.equal(link.props.href, "/dashboard/ponto");
          assert.equal(link.props.children, "Bater ponto");
          assert.equal(
            find(visible, (node) => node.type === "button").length,
            0,
          );
          assert.ok(await other.banner());
          const key =
            "frutalize_clock_pending_banner:" +
            browser.userId +
            ":" +
            reminder.saoPauloDate();
          assert.equal(browser.data.get(key), "1");

          browser.pathname = "/dashboard/estoque";
          assert.ok(await banner.banner());
          const reloaded = browser.tab().mount("banner");
          assert.ok(await reloaded.banner());
          reloaded.unmount();

          browser.pathname = "/dashboard/ponto";
          assert.equal(await banner.banner(), undefined);
          browser.pathname = "/dashboard";
          assert.ok(await banner.banner());

          browser.clockedIn = true;
          // The recording tab notifies the others through localStorage.
          const recording = browser.tab();
          recording.store.notifyClockInRecorded(browser.userId);
          assert.equal(await banner.banner(), undefined);
          assert.equal(await other.banner(), undefined);
          assert.equal(browser.data.get(key), undefined);
        } finally {
          popup.unmount();
          banner.unmount();
          other.unmount();
        }
      },
    );
  }
}

test("administrador não vê a faixa mesmo se o componente for montado", async () => {
  const browser = new Browser("admin");
  const tab = browser.tab();
  tab.store.dismissClockReminder(browser.userId);
  const banner = tab.mount("banner");
  const popup = tab.mount("popup");
  try {
    assert.equal(await banner.banner(), undefined);
    const fresh = new Browser("admin");
    const freshPopup = fresh.tab().mount("popup");
    assert.equal(await freshPopup.render(), null);
    freshPopup.unmount();
  } finally {
    banner.unmount();
    popup.unmount();
  }
});

test("a faixa consulta o servidor ao voltar para a aba e some se já houve Entrada", async () => {
  const browser = new Browser("collaborator");
  const tab = browser.tab();
  tab.store.dismissClockReminder(browser.userId);
  const banner = tab.mount("banner");
  try {
    assert.ok(await banner.banner());
    browser.clockedIn = true;
    tab.win.dispatchEvent(new Event("focus"));
    assert.equal(await banner.banner(), undefined);
  } finally {
    banner.unmount();
  }
});

test("a dispensa vale somente para o mesmo usuário e a mesma data", () => {
  const browser = new Browser("collaborator");
  const tab = browser.tab();
  tab.store.dismissClockReminder(browser.userId);
  const today = reminder.saoPauloDate();
  assert.equal(
    tab.store.hasDismissedClockReminder(browser.userId, today),
    true,
  );
  assert.equal(
    tab.store.hasDismissedClockReminder("outro-usuario", today),
    false,
  );
  assert.equal(
    tab.store.hasDismissedClockReminder(
      browser.userId,
      reminder.addSaoPauloCalendarDays(today, 1),
    ),
    false,
  );
});

test("decisão única exige papel permitido, data atual e ausência de Entrada", () => {
  const today = "2026-12-29";
  const status = { ok: true, date: today, clockedIn: false };
  for (const role of ["collaborator", "manager"]) {
    const user = { id: "u", role };
    assert.equal(reminder.shouldRemindClockIn(user, today, status), true);
    assert.equal(
      reminder.shouldRemindClockIn(user, today, {
        ...status,
        clockedIn: true,
      }),
      false,
    );
    assert.equal(
      reminder.shouldRemindClockIn(user, today, { ...status, ok: false }),
      false,
    );
    assert.equal(
      reminder.shouldRemindClockIn(user, "2026-12-30", status),
      false,
    );
  }
  assert.equal(
    reminder.shouldRemindClockIn({ id: "u", role: "admin" }, today, status),
    false,
  );
});
