import assert from "node:assert/strict";
import test from "node:test";
import { APICallError, NoObjectGeneratedError } from "ai";
import { defaultModels, geminiFallbackModel } from "../src/lib/agent/provider";
import {
  extractInvoiceFromImage,
  extractInvoiceNumberFromImage,
  invoiceExtractionErrorLog,
  invoiceExtractionGenerateOptions,
  invoiceExtractionInstructions,
  invoiceExtractionThinkingOptions,
  invoiceExtractionUserPrompt,
  invoiceNumberFromModelText,
  resolveInvoiceExtractionTargets,
} from "../src/lib/inventory/extract-invoice-number";

const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xdb]);

function restoreEnv(
  t: test.TestContext,
  keys: Array<
    | "GOOGLE_GENERATIVE_AI_API_KEY"
    | "LLM_MODEL"
    | "LLM_PROVIDER"
    | "GROQ_API_KEY"
  >,
) {
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  t.after(() => {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test("invoice photo reading uses the Liza image part and Gemini thinking low", () => {
  const options = invoiceExtractionGenerateOptions(jpegBytes);
  assert.deepEqual(
    invoiceExtractionThinkingOptions("gemini", "gemini-3.8-flash"),
    {
      google: { thinkingConfig: { thinkingLevel: "low" } },
    },
  );
  assert.equal(
    options.providerOptions?.google.thinkingConfig.thinkingLevel,
    "low",
  );
  assert.equal(options.maxRetries, 0);
  assert.match(invoiceExtractionInstructions, /NFC-e/);
  assert.match(invoiceExtractionUserPrompt, /NFC-e/);
  const image = options.messages[0]?.content.find(
    (part) => part.type === "image",
  );
  assert.equal(image?.type, "image");
  if (image?.type === "image") {
    assert.equal(image.mediaType, "image/jpeg");
    assert.equal(image.image, jpegBytes);
  }
});

test("invoice extraction respects LLM_MODEL and falls back to Gemini lite", () => {
  assert.deepEqual(
    resolveInvoiceExtractionTargets({
      GOOGLE_GENERATIVE_AI_API_KEY: "test-key",
    }).map((target) => target.modelId),
    [defaultModels.gemini, geminiFallbackModel],
  );
  assert.deepEqual(
    resolveInvoiceExtractionTargets({
      GOOGLE_GENERATIVE_AI_API_KEY: "test-key",
      LLM_MODEL: "gemini-3.5-flash-lite",
    }).map((target) => target.modelId),
    ["gemini-3.5-flash-lite"],
  );
  assert.equal(
    invoiceExtractionThinkingOptions("gemini", "custom-gemini"),
    undefined,
  );
});

test("invoice photo reading extracts NF-e, NFC-e and receipt numbers", async (t) => {
  restoreEnv(t, ["GOOGLE_GENERATIVE_AI_API_KEY", "LLM_MODEL", "LLM_PROVIDER"]);
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = "test-key";
  delete process.env.LLM_MODEL;
  delete process.env.LLM_PROVIDER;

  const cases = [
    ["NF-e 123.456", "123.456"],
    ["NFC-e n 000482911", "000482911"],
    ["NFC-e nº 000482911", "000482911"],
    ["Cupom Fiscal 55441", "55441"],
    ["Recibo nº 7788", "7788"],
  ] as const;

  for (const [printed, expected] of cases) {
    const invoiceNumber = await extractInvoiceNumberFromImage(
      jpegBytes,
      async (request) => {
        assert.equal(request.structured, true);
        assert.equal(request.modelId, defaultModels.gemini);
        assert.equal(request.options.messages[0]?.content[1]?.type, "image");
        return { output: { invoice_number: printed } };
      },
    );
    assert.equal(invoiceNumber, expected);
  }
});

test("invoice extraction retries the fallback model after a 503", async (t) => {
  restoreEnv(t, ["GOOGLE_GENERATIVE_AI_API_KEY", "LLM_MODEL", "LLM_PROVIDER"]);
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = "test-key";
  delete process.env.LLM_MODEL;
  delete process.env.LLM_PROVIDER;

  const models: string[] = [];
  const invoiceNumber = await extractInvoiceNumberFromImage(
    jpegBytes,
    async (request) => {
      models.push(`${request.modelId}:${request.structured ? "json" : "text"}`);
      if (request.modelId === defaultModels.gemini)
        throw new APICallError({
          message: "High demand",
          url: "https://example.com",
          requestBodyValues: {},
          statusCode: 503,
        });
      return { output: { invoice_number: "000482911" } };
    },
  );
  assert.equal(invoiceNumber, "000482911");
  assert.deepEqual(models, [
    `${defaultModels.gemini}:json`,
    `${geminiFallbackModel}:json`,
  ]);
});

test("invoice extraction recovers from NoObjectGeneratedError text", async (t) => {
  restoreEnv(t, ["GOOGLE_GENERATIVE_AI_API_KEY", "LLM_MODEL", "LLM_PROVIDER"]);
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = "test-key";
  delete process.env.LLM_MODEL;
  delete process.env.LLM_PROVIDER;

  const invoiceNumber = await extractInvoiceNumberFromImage(
    jpegBytes,
    async () => {
      throw new NoObjectGeneratedError({
        message: "No object generated: could not parse the response.",
        text: '{"invoice_number":"000482911"}',
        response: {
          id: "resp",
          timestamp: new Date(),
          modelId: defaultModels.gemini,
        },
        usage: {
          inputTokens: 1,
          inputTokenDetails: {
            noCacheTokens: 1,
            cacheReadTokens: undefined,
            cacheWriteTokens: undefined,
          },
          outputTokens: 1,
          outputTokenDetails: {
            textTokens: 1,
            reasoningTokens: undefined,
          },
          totalTokens: 2,
        },
        finishReason: "stop",
      });
    },
  );
  assert.equal(invoiceNumber, "000482911");
});

test("invoice extraction falls back to plain text when structured output is empty", async (t) => {
  restoreEnv(t, ["GOOGLE_GENERATIVE_AI_API_KEY", "LLM_MODEL", "LLM_PROVIDER"]);
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = "test-key";
  delete process.env.LLM_MODEL;
  delete process.env.LLM_PROVIDER;

  const calls: boolean[] = [];
  const invoiceNumber = await extractInvoiceNumberFromImage(
    jpegBytes,
    async (request) => {
      calls.push(request.structured);
      if (request.structured)
        return { output: { invoice_number: "" }, text: "" };
      return { text: "NFC-e nº 000482911" };
    },
  );
  assert.equal(invoiceNumber, "000482911");
  assert.deepEqual(calls, [true, false]);
});

test("invoice photo reading extracts supplier, items and totals", async (t) => {
  restoreEnv(t, ["GOOGLE_GENERATIVE_AI_API_KEY", "LLM_MODEL", "LLM_PROVIDER"]);
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = "test-key";
  delete process.env.LLM_MODEL;
  delete process.env.LLM_PROVIDER;

  const invoice = await extractInvoiceFromImage(jpegBytes, async () => ({
    output: {
      invoice_number: "NFC-e n 000482911",
      issued_on: "20/12/2026",
      supplier_name: "Sítio Boa Fruta",
      supplier_cnpj: "04.252.011/0001-10",
      items: [
        {
          description: "Tamarindo",
          quantity: "18,5",
          unit: "KG",
          total: "74,00",
        },
      ],
      total: "74,00",
    },
  }));

  assert.equal(invoice.invoice_number, "000482911");
  assert.equal(invoice.issued_on, "2026-12-20");
  assert.equal(invoice.supplier.name, "Sítio Boa Fruta");
  assert.equal(invoice.items[0]?.description, "Tamarindo");
  assert.equal(invoice.items[0]?.quantity, "18,5");
});

test("invoiceNumberFromModelText reads JSON numbers and labeled text", () => {
  assert.equal(
    invoiceNumberFromModelText('{"invoice_number":482911}'),
    "482911",
  );
  assert.equal(invoiceNumberFromModelText("NFC-e n 000482911"), "000482911");
});

test("invoice extraction logs API failures without leaking secrets or image bytes", () => {
  const error = new APICallError({
    message:
      "Invalid thinkingLevel minimal for key AIzaSyDummyKeyValue1234567890abcd",
    url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash",
    requestBodyValues: {
      image: "A".repeat(120),
    },
    statusCode: 400,
  });
  const logged = invoiceExtractionErrorLog(error);
  assert.equal(logged.status, 400);
  assert.equal(logged.name, "AI_APICallError");
  assert.match(logged.message, /thinkingLevel minimal/);
  assert.doesNotMatch(logged.message, /AIzaSyDummyKeyValue1234567890abcd/);
  assert.doesNotMatch(JSON.stringify(logged), /A{80,}/);
});
