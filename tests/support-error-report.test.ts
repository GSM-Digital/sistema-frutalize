import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildErrorReportDescription,
  isSupportSourcePath,
  parseSupportErrorContext,
  sanitizeSupportValue,
} from "../src/lib/support/error-context";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("o contexto do erro remove senhas, tokens e outros segredos", () => {
  assert.deepEqual(
    sanitizeSupportValue({
      email: "pessoa@empresa.com",
      password: "nao-deve-sair",
      token_hash: "abc",
      nested: { pin_hash: "1234", lote: "L-10" },
    }),
    {
      email: "pessoa@empresa.com",
      nested: { lote: "L-10" },
    },
  );
});

test("o relato automático monta descrição com ação, mensagem e comentário opcional", () => {
  const context = parseSupportErrorContext({
    action: "criar convite",
    error_message:
      "Este e-mail já possui cadastro ativo na equipe. Utilize outro e-mail.",
    path: "/dashboard/gestao/staff",
    occurred_at: "2026-12-28T20:00:00.000Z",
    details: { email: "pessoa@empresa.com", password: "secreta" },
  });
  assert.ok(context);
  assert.equal(
    context?.details && "password" in (context.details as object),
    false,
  );
  const description = buildErrorReportDescription(
    context!,
    "Tentei convidar de novo.",
  );
  assert.match(description, /Relato automático de erro/);
  assert.match(description, /criar convite/);
  assert.match(description, /cadastro ativo na equipe/);
  assert.match(description, /Tentei convidar de novo/);
});

test("a origem do relato aceita as telas autenticadas do sistema", () => {
  assert.equal(isSupportSourcePath("/dashboard/gestao/staff"), true);
  assert.equal(isSupportSourcePath("/terminal"), true);
  assert.equal(isSupportSourcePath("/primeiro-acesso"), true);
  assert.equal(isSupportSourcePath("/dashboard?token=teste"), false);
});

test("a interface mostra Reportar problema junto do erro e o suporte exibe o contexto", () => {
  const alert = source("src/components/feedback/error-alert.tsx");
  const dialog = source("src/components/support/report-dialog.tsx");
  const form = source("src/app/suporte/relatar/report-form.tsx");
  const action = source("src/app/suporte/relatar/actions.ts");
  const supportPage = source("src/app/dashboard/suporte/page.tsx");
  const inviteForm = source("src/components/operations/workspace.tsx");

  assert.match(alert, /Reportar problema/);
  assert.match(alert, /errorMessage: message/);
  assert.match(dialog, /errorContext/);
  assert.match(form, /Enviar relato do erro/);
  assert.match(form, /Comentário \(opcional\)/);
  assert.match(action, /error_context/);
  assert.match(action, /buildErrorReportDescription/);
  assert.match(supportPage, /SupportErrorContext/);
  assert.match(supportPage, /Detalhes técnicos|error_context/);
  assert.match(inviteForm, /criar convite/);
  assert.match(inviteForm, /ErrorAlert/);
});
