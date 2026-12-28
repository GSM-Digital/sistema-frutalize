import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countSupportReports,
  parseSupportQueueQuery,
  supportQueueHref,
  supportSearchFilter,
  supportStatusFilterValues,
} from "../src/lib/support/queue";
import {
  canManageSupport,
  reportStatuses,
  supportQueueBucket,
  supportQueueStatuses,
} from "../src/lib/support/types";
import {
  dashboardHomeGroups,
  dashboardSidebarGroups,
  supportArea,
} from "../src/lib/navigation";

test("o fluxo de suporte usa as quatro situações pedidas", () => {
  assert.deepEqual(supportQueueStatuses, {
    todo: "A fazer",
    in_review: "Em análise",
    in_progress: "Em andamento",
    done: "Finalizados",
  });
  assert.equal(reportStatuses.todo, "A fazer");
  assert.equal(supportQueueBucket("discarded"), "done");
});

test("novos filtros da fila começam em todas as situações e aceitam busca", () => {
  assert.deepEqual(parseSupportQueueQuery({}), {
    status: "all",
    q: "",
    page: 1,
    from: 0,
    to: 24,
    pattern: "%%",
    ascending: false,
  });
  assert.equal(
    parseSupportQueueQuery({ status: "in_review" }).status,
    "in_review",
  );
  assert.equal(parseSupportQueueQuery({ status: "discarded" }).status, "all");
  assert.equal(parseSupportQueueQuery({ q: "  lote  " }).q, "lote");
  assert.deepEqual(supportStatusFilterValues("all"), null);
  assert.deepEqual(supportStatusFilterValues("done"), ["done", "discarded"]);
  assert.deepEqual(supportStatusFilterValues("todo"), ["todo"]);
});

test("os contadores agrupam descartados em finalizados", () => {
  assert.deepEqual(
    countSupportReports([
      { status: "todo" },
      { status: "todo" },
      { status: "in_review" },
      { status: "in_progress" },
      { status: "done" },
      { status: "discarded" },
    ]),
    { all: 6, todo: 2, in_review: 1, in_progress: 1, done: 2 },
  );
});

test("a busca textual escapa aspas e cobre os campos do chamado", () => {
  assert.equal(
    supportSearchFilter('%"lote"%'),
    [
      'description.ilike."%\\"lote\\"%"',
      'author_name.ilike."%\\"lote\\"%"',
      'author_email.ilike."%\\"lote\\"%"',
      'source_path.ilike."%\\"lote\\"%"',
      'resolution_note.ilike."%\\"lote\\"%"',
      'error_context->>error_message.ilike."%\\"lote\\"%"',
      'error_context->>action.ilike."%\\"lote\\"%"',
    ].join(","),
  );
  assert.equal(
    supportQueueHref({ status: "todo", q: "caixa", ascending: true }, "done"),
    "/dashboard/suporte?status=done&q=caixa&ordem=asc",
  );
});

test("somente administradores gerenciam a fila de suporte", () => {
  assert.equal(canManageSupport("admin"), true);
  assert.equal(canManageSupport("manager"), false);
  assert.equal(canManageSupport("collaborator"), false);
  assert.equal(canManageSupport(null), false);
});

test("Suporte fica numa seção própria entre cadastros e equipe", () => {
  const labels = dashboardSidebarGroups.map((group) => group.label);
  assert.equal(
    labels.indexOf("Suporte"),
    labels.indexOf("Cadastros de estoque") + 1,
  );
  assert.equal(labels.indexOf("Equipe"), labels.indexOf("Suporte") + 1);
  assert.deepEqual(
    dashboardSidebarGroups.find((group) => group.label === "Suporte")?.links,
    [supportArea],
  );
  assert.equal(supportArea.href, "/dashboard/suporte");
  assert.deepEqual(
    dashboardHomeGroups("admin").map((group) => group.label),
    [
      "Geral",
      "Operação",
      "Estoque e financeiro",
      "Cadastros de estoque",
      "Suporte",
      "Equipe",
    ],
  );
  assert.ok(
    dashboardHomeGroups("admin")
      .find((group) => group.label === "Suporte")
      ?.links.some((card) => card.href === "/dashboard/suporte"),
  );
});
