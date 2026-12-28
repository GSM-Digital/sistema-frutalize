import assert from "node:assert/strict";
import test from "node:test";
import { APICallError, RetryError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { agentFlags } from "../src/lib/agent/config";
import { knowledgeTopicIds, readKnowledge } from "../src/lib/agent/knowledge";
import { agentSkillIds, readSkill } from "../src/lib/agent/skills";
import {
  defaultModels,
  modelErrorMessage,
  resolveProvider,
  withGeminiFallback,
} from "../src/lib/agent/provider";
import {
  DEFAULT_AGENT_NAME,
  agentName,
  buildSystemPrompt,
} from "../src/lib/agent/system-prompt";
import {
  containsPin,
  moveStockSchema,
  preparationSchema,
  receiveDeliverySchema,
  toDeliveryPayload,
} from "../src/lib/agent/tools/schemas";
import { allowedToolNames } from "../src/lib/agent/tools/tool-access";

test("a sobrecarga inicial usa o Gemini de reserva até o fim do turno", async () => {
  const overload = new APICallError({
    message: "High demand",
    url: "https://example.com",
    requestBodyValues: {},
    statusCode: 503,
  });
  const primary = new MockLanguageModelV4({
    doStream: async () => {
      throw overload;
    },
  });
  const fallback = new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream({ start: (controller) => controller.close() }),
    }),
  });
  const model = withGeminiFallback(primary, fallback);
  await model.doStream({ prompt: [] });
  await model.doStream({ prompt: [] });
  assert.equal(primary.doStreamCalls.length, 1);
  assert.equal(fallback.doStreamCalls.length, 2);

  const started = new MockLanguageModelV4({
    doStream: async () => {
      if (started.doStreamCalls.length > 1) throw overload;
      return {
        stream: new ReadableStream({
          start: (controller) => controller.close(),
        }),
      };
    },
  });
  const existingTurn = withGeminiFallback(started, fallback);
  await existingTurn.doStream({ prompt: [] });
  await assert.rejects(
    async () => existingTurn.doStream({ prompt: [] }),
    overload,
  );
  assert.equal(fallback.doStreamCalls.length, 2);
  assert.match(
    modelErrorMessage(
      new RetryError({
        message: "Retries failed",
        reason: "maxRetriesExceeded",
        errors: [overload],
      }),
    ),
    /temporariamente indisponível/,
  );
});

test("generateText também usa o Gemini de reserva após 404 ou 503", async () => {
  const missing = new APICallError({
    message: "models/gemini-3.8-flash is not found",
    url: "https://example.com",
    requestBodyValues: {},
    statusCode: 404,
  });
  const generated = {
    content: [{ type: "text" as const, text: "ok" }],
    finishReason: { unified: "stop" as const, raw: undefined },
    usage: {
      inputTokens: {
        total: 1,
        noCache: 1,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: {
        total: 1,
        text: 1,
        reasoning: undefined,
      },
    },
    warnings: [],
  };
  const primary = new MockLanguageModelV4({
    doGenerate: async () => {
      throw missing;
    },
  });
  const fallback = new MockLanguageModelV4({
    doGenerate: generated,
  });
  const model = withGeminiFallback(primary, fallback);
  const result = await model.doGenerate({
    prompt: [],
  });
  assert.equal(result.content[0]?.type, "text");
  assert.equal(primary.doGenerateCalls.length, 1);
  assert.equal(fallback.doGenerateCalls.length, 1);
});

test("usa o Gemini de reserva quando a primeira conexão demora", async () => {
  const primary = new MockLanguageModelV4({
    doStream: ({ abortSignal }) =>
      new Promise((_, reject) => {
        abortSignal?.addEventListener(
          "abort",
          () => reject(abortSignal.reason),
          { once: true },
        );
      }),
  });
  const fallback = new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream({ start: (controller) => controller.close() }),
    }),
  });
  const model = withGeminiFallback(primary, fallback, 5);
  await model.doStream({ prompt: [] });
  assert.equal(primary.doStreamCalls[0].abortSignal?.aborted, true);
  assert.equal(fallback.doStreamCalls[0].abortSignal?.aborted, undefined);
});

test("provider and flags come from env with safe defaults", () => {
  assert.deepEqual(agentFlags({}), {
    enabled: true,
    writeEnabled: true,
    requireConfirmation: true,
  });
  assert.equal(
    agentFlags({ AGENT_REQUIRE_CONFIRMATION: "false" }).requireConfirmation,
    true,
  );
  assert.equal(
    agentFlags({ AGENT_WRITE_ENABLED: "false" }).writeEnabled,
    false,
  );
  const gemini = resolveProvider({ GOOGLE_GENERATIVE_AI_API_KEY: "x" });
  assert.equal(gemini.provider, "gemini");
  assert.equal(gemini.modelId, "gemini-3.8-flash");
  const groq = resolveProvider({
    LLM_PROVIDER: "groq",
    LLM_MODEL: "custom-model",
  });
  assert.equal(groq.modelId, "custom-model");
  assert.equal(groq.keyName, "GROQ_API_KEY");
  assert.equal(
    resolveProvider({ LLM_PROVIDER: "claude" }).modelId,
    defaultModels.claude,
  );
  assert.throws(
    () => resolveProvider({ LLM_PROVIDER: "outro" }),
    /LLM_PROVIDER/,
  );
});

test("the agent knows the authenticated user and forbids PIN and invented numbers", () => {
  assert.equal(agentName({}), DEFAULT_AGENT_NAME);
  assert.equal(agentName({ AGENT_NAME: "Teste" }), "Teste");
  const prompt = buildSystemPrompt({
    name: agentName({}),
    userName: "Usuário",
    role: "admin",
    requireConfirmation: false,
    writeEnabled: true,
    privateBrainAvailable: false,
    today: "hoje",
  });
  assert.match(prompt, /Seu nome é Liza/);
  assert.match(prompt, /Sou a Liza, assistente da Frutalize/);
  assert.match(prompt, /Frutalize Cérebro no GitHub ainda não está conectado/);
  assert.match(prompt, /Você conversa com Usuário/);
  assert.match(prompt, /Nunca peça, aceite ou repita PIN/);
  assert.match(prompt, /Nunca invente números/);
  assert.match(prompt, /Modo livre/);
  assert.match(prompt, /criar_lancamento_financeiro direto/);
  assert.match(prompt, /peça confirmação antes de gravar/);
  const managerPrompt = buildSystemPrompt({
    name: agentName({}),
    userName: "Usuário",
    role: "manager",
    requireConfirmation: false,
    writeEnabled: true,
    privateBrainAvailable: false,
    today: "hoje",
  });
  assert.match(
    managerPrompt,
    /Financeiro, as contas e os pagamentos não estão disponíveis/,
  );
  assert.doesNotMatch(managerPrompt, /criar_lancamento_financeiro direto/);
  for (const id of agentSkillIds) assert.ok(readSkill(id).passos.length > 0);
  assert.match(prompt, /ler_skill/);
  assert.match(prompt, /receber-mercadoria/);
  for (const id of knowledgeTopicIds)
    assert.ok(readKnowledge(id).rules.length > 0);
});

test("admin can use operational tools while other roles stay restricted", () => {
  const admin = allowedToolNames("admin", { writeEnabled: true });
  assert.ok(admin.includes("consultar_cerebro"));
  assert.ok(admin.includes("ler_conhecimento"));
  assert.ok(admin.includes("receber_mercadoria"));
  assert.ok(admin.includes("criar_lancamento_financeiro"));
  assert.ok(admin.includes("listar_lancamentos_financeiros"));
  assert.ok(admin.includes("consultar_saldos_estoque"));
  const collaborator = allowedToolNames("collaborator", { writeEnabled: true });
  assert.ok(!collaborator.includes("receber_mercadoria"));
  assert.ok(!collaborator.includes("criar_lancamento_financeiro"));
  assert.ok(!collaborator.includes("consultar_saldos_estoque"));
  assert.ok(!collaborator.includes("preparar_fruta"));
  assert.ok(!admin.includes("preparar_fruta"));
  assert.ok(collaborator.includes("ler_skill"));
  assert.ok(!collaborator.includes("consultar_cerebro"));
  const manager = allowedToolNames("manager", { writeEnabled: true });
  assert.ok(manager.includes("receber_mercadoria"));
  assert.ok(manager.includes("salvar_catalogo"));
  assert.ok(manager.includes("buscar_fornecedores_e_catalogo"));
  assert.ok(!manager.includes("criar_lancamento_financeiro"));
  assert.ok(!manager.includes("listar_lancamentos_financeiros"));
  assert.ok(!manager.includes("consultar_modulo"));
  assert.ok(!manager.includes("consultar_cerebro"));
  const readOnly = allowedToolNames("admin", { writeEnabled: false });
  assert.ok(!readOnly.includes("receber_mercadoria"));
  assert.ok(readOnly.includes("consultar_saldos_estoque"));
});

test("schemas match receive_delivery and never accept a PIN", () => {
  const input = receiveDeliverySchema.parse({
    supplier_id: "11111111-1111-4111-8111-111111111111",
    reference: "NF-1",
    items: [
      {
        variant_id: "22222222-2222-4222-8222-222222222222",
        location_id: "33333333-3333-4333-8333-333333333333",
        quantity: 10,
        unit: "kg",
        total_cost: 100,
        expires_on: "2099-01-01",
        inspection_notes: "Conferido",
      },
    ],
  });
  const payload = toDeliveryPayload(input);
  assert.equal(payload.items[0].net_weight_kg, "");
  assert.equal(payload.items[0].manufactured_on, "");
  assert.equal(payload.items[0].expiry_source, "internal");
  assert.ok(payload.received_at);
  assert.throws(() =>
    receiveDeliverySchema.parse({
      ...input,
      items: [{ ...input.items[0], unit: "saco" }],
    }),
  );
  assert.equal(
    toDeliveryPayload(
      receiveDeliverySchema.parse({
        ...input,
        items: [{ ...input.items[0], expires_on: undefined }],
      }),
    ).items[0].expiry_source,
    "not_applicable",
  );
  assert.throws(() =>
    moveStockSchema.parse({
      lot_id: "11111111-1111-4111-8111-111111111111",
      kind: "external_dispatch",
      quantity: 1,
    }),
  );
  const prep = preparationSchema.parse({
    action: "start",
    lotId: "11111111-1111-4111-8111-111111111111",
    quantity: 1,
    pin: "1234",
  });
  assert.equal("pin" in prep, false, "o schema descarta o PIN");
  assert.equal(containsPin({ a: { pin: "1234" } }), true);
});
