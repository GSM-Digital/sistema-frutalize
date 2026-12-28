import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  canRegenerateFirstAccessLink,
  firstAccessInviteUrl,
  firstAccessRegenerationError,
  inviteWhatsAppMessage,
  inviteWhatsAppShareUrl,
  parseInviteOtpType,
} from "../src/lib/invite-share";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const inviteLink =
  "https://frutalize.example/primeiro-acesso/convite?token_hash=" +
  "a".repeat(64);

test("a URL do WhatsApp codifica a mensagem com nome e link de primeiro acesso", () => {
  const named = inviteWhatsAppShareUrl({
    name: "Marina Costa",
    inviteLink,
  });
  const unnamed = inviteWhatsAppShareUrl({ inviteLink });
  const special = inviteWhatsAppShareUrl({
    name: "João & Ana",
    inviteLink: `${inviteLink}&tipo=magiclink`,
  });

  assert.equal(
    inviteWhatsAppMessage({ name: "Marina Costa", inviteLink }),
    `Olá, Marina Costa! Segue o link para o seu primeiro acesso no Sistema Frutalize: ${inviteLink}`,
  );
  assert.equal(
    named,
    `https://wa.me/?text=${encodeURIComponent(
      `Olá, Marina Costa! Segue o link para o seu primeiro acesso no Sistema Frutalize: ${inviteLink}`,
    )}`,
  );
  assert.match(unnamed, /^https:\/\/wa\.me\/\?text=/);
  assert.equal(
    decodeURIComponent(unnamed.slice("https://wa.me/?text=".length)),
    `Olá! Segue o link para o seu primeiro acesso no Sistema Frutalize: ${inviteLink}`,
  );
  assert.equal(special.includes("João"), false);
  assert.equal(
    decodeURIComponent(special.slice("https://wa.me/?text=".length)).includes(
      "João & Ana",
    ),
    true,
  );
  assert.equal(named.includes(" "), false);
  assert.equal(named.includes("&tipo="), false);
});

test("o link gerado aponta para o primeiro acesso e nunca para o login", () => {
  const inviteUrl = firstAccessInviteUrl(
    "https://frutalize.example",
    "b".repeat(64),
  );
  const recoveryUrl = firstAccessInviteUrl(
    "https://frutalize.example",
    "c".repeat(64),
    "magiclink",
  );

  assert.equal(
    inviteUrl,
    `https://frutalize.example/primeiro-acesso/convite?token_hash=${"b".repeat(64)}`,
  );
  assert.equal(new URL(inviteUrl).pathname, "/primeiro-acesso/convite");
  assert.equal(inviteUrl.includes("/login"), false);
  assert.equal(new URL(recoveryUrl).searchParams.get("tipo"), "magiclink");
  assert.equal(parseInviteOtpType("magiclink"), "magiclink");
  assert.equal(parseInviteOtpType("invite"), "invite");
  assert.equal(parseInviteOtpType("email"), "invite");
});

test("o fluxo de convite não oferece envio por e-mail", () => {
  const workspace = source("src/components/operations/workspace.tsx");
  const actions = source("src/app/gestao/actions.ts");
  const forms = source("src/lib/operations/forms.ts");
  const share = source("src/components/invite-link-share.tsx");

  assert.equal(workspace.includes("Enviar por e-mail"), false);
  assert.equal(workspace.includes("inviteMember"), false);
  assert.equal(workspace.includes('value="email"'), false);
  assert.equal(actions.includes("inviteUserByEmail"), false);
  assert.equal(actions.includes("inviteMember"), false);
  assert.equal(forms.includes("convite por e-mail"), false);
  assert.match(workspace, /Criar convite/);
  assert.match(share, /Copiar link/);
  assert.match(share, /Compartilhar no WhatsApp/);
  assert.match(share, /inviteWhatsAppShareUrl/);
});

test("só o cadastro pendente pode gerar novo link de primeiro acesso", () => {
  const pendingPage = source("src/app/dashboard/conta/usuarios/[id]/page.tsx");
  const pendingUi = source("src/components/pending-invite-link.tsx");
  const regenerate = source("src/app/dashboard/conta/usuarios/actions.ts");

  assert.equal(canRegenerateFirstAccessLink(null), true);
  assert.equal(canRegenerateFirstAccessLink(undefined), true);
  assert.equal(canRegenerateFirstAccessLink("2026-12-20T12:00:00.000Z"), false);

  assert.equal(
    firstAccessRegenerationError({
      userFound: true,
      active: true,
      onboardingCompletedAt: null,
      email: "marina.costa@example.invalid",
    }),
    null,
  );
  assert.equal(
    firstAccessRegenerationError({
      userFound: true,
      active: true,
      onboardingCompletedAt: "2026-12-20T12:00:00.000Z",
      email: "marina.costa@example.invalid",
    }),
    "Este cadastro já concluiu o primeiro acesso.",
  );
  assert.equal(
    firstAccessRegenerationError({
      userFound: false,
      onboardingCompletedAt: null,
      email: "marina.costa@example.invalid",
    }),
    "Cadastro não encontrado.",
  );

  assert.match(pendingPage, /canRegenerateFirstAccessLink/);
  assert.match(pendingPage, /PendingInviteLink/);
  assert.match(pendingUi, /Gerar novo link/);
  assert.match(pendingUi, /InviteLinkShare/);
  assert.match(regenerate, /allowConfirmedPending: true/);
  assert.match(regenerate, /firstAccessRegenerationError/);
  assert.equal(regenerate.includes("inviteUserByEmail"), false);
});
