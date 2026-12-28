import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  inviteAuthErrorMessage,
  inviteEmailStatusMessage,
  inviteFormIssueMessage,
  validateInviteForm,
} from "../src/lib/staff/invite-errors";
import { isUuid } from "../src/lib/inventory/validation";

const commandId = randomUUID();

test("e-mail já cadastrado na equipe gera mensagem específica e acionável", () => {
  assert.equal(
    inviteEmailStatusMessage({
      status: "active_staff",
      display_name: "Thiago Santos Barreto",
      role: "admin",
    }),
    "Este e-mail já possui cadastro ativo na equipe (Thiago Santos Barreto), como administrador. Utilize outro e-mail.",
  );
  assert.equal(
    inviteEmailStatusMessage({ status: "active_staff" }),
    "Este e-mail já possui cadastro ativo na equipe. Utilize outro e-mail.",
  );
});

test("convite diferencia pendência, bloqueio, cliente e conta já existente", () => {
  assert.match(
    inviteEmailStatusMessage({
      status: "pending_invite",
      display_name: "Pessoa Pendente",
    }) ?? "",
    /convite pendente/,
  );
  assert.match(
    inviteEmailStatusMessage({
      status: "blocked_staff",
      display_name: "Pessoa Bloqueada",
    }) ?? "",
    /cadastro bloqueado/,
  );
  assert.match(
    inviteEmailStatusMessage({
      status: "customer_account",
      display_name: "Cliente Portal",
    }) ?? "",
    /cliente do portal/,
  );
  assert.match(
    inviteEmailStatusMessage({ status: "existing_account" }) ?? "",
    /já possui uma conta/,
  );
  assert.equal(inviteEmailStatusMessage({ status: "available" }), null);
});

test("validação do convite aponta o campo com problema", () => {
  const base = {
    email: "nova.pessoa@empresa.com",
    name: "Nova Pessoa",
    department: "Produção",
    jobTitle: "Operação",
    reason: "Entrada na equipe",
    actorRole: "admin",
    invitedRole: "collaborator",
    commandId,
    isUuid,
  };
  assert.equal(validateInviteForm(base), null);
  assert.equal(
    validateInviteForm({ ...base, email: "email-invalido" }),
    "email",
  );
  assert.equal(
    inviteFormIssueMessage("email"),
    "Informe um e-mail válido, no formato nome@empresa.com.",
  );
  assert.equal(validateInviteForm({ ...base, name: "A" }), "name");
  assert.equal(
    validateInviteForm({ ...base, actorRole: "manager", invitedRole: "admin" }),
    "role",
  );
  assert.equal(
    validateInviteForm({ ...base, actorRole: "manager", reason: "" }),
    "reason",
  );
  assert.equal(
    validateInviteForm({ ...base, actorRole: "admin", reason: "" }),
    null,
  );
});

test("falha do provedor de convite não volta à mensagem genérica antiga", () => {
  assert.equal(
    inviteAuthErrorMessage(
      { message: "A user with this email address has already been registered" },
      "link",
    ),
    "Este e-mail já possui cadastro ativo na equipe. Utilize outro e-mail.",
  );
  assert.match(
    inviteAuthErrorMessage(
      { message: "Unable to validate email address: invalid format" },
      "link",
    ),
    /e-mail válido/,
  );
  assert.doesNotMatch(
    inviteAuthErrorMessage({ message: "unexpected" }, "link"),
    /Confira o e-mail informado/,
  );
});
