import assert from "node:assert/strict";
import test from "node:test";
import { APICallError } from "ai";
import {
  extractInvoiceNumberFromImage,
  invoiceExtractionErrorLog,
  invoiceExtractionGenerateOptions,
  invoiceExtractionInstructions,
  invoiceExtractionModelId,
  invoiceExtractionProviderOptions,
  invoiceExtractionUserPrompt,
} from "../src/lib/inventory/extract-invoice-number";

const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xdb]);

test("invoice photo reading uses Gemini 3.8 Flash with thinkingLevel low", () => {
  const options = invoiceExtractionGenerateOptions(jpegBytes);
  assert.equal(invoiceExtractionModelId, "gemini-3.8-flash");
  assert.deepEqual(invoiceExtractionProviderOptions, {
    google: { thinkingConfig: { thinkingLevel: "low" } },
  });
  assert.equal(
    options.providerOptions.google.thinkingConfig.thinkingLevel,
    "low",
  );
  assert.notEqual(
    options.providerOptions.google.thinkingConfig.thinkingLevel,
    "minimal",
  );
  assert.equal(options.maxRetries, 0);
  assert.match(invoiceExtractionInstructions, /NFC-e/);
  assert.match(invoiceExtractionInstructions, /cupom fiscal/i);
  assert.match(invoiceExtractionInstructions, /recibo/i);
  assert.match(invoiceExtractionUserPrompt, /NFC-e/);
  const file = options.messages[0]?.content.find(
    (part) => part.type === "file",
  );
  assert.equal(file?.type, "file");
  if (file?.type === "file") {
    assert.equal(file.mediaType, "image/jpeg");
    assert.equal(file.data, jpegBytes);
  }
});

test("invoice photo reading extracts NF-e, NFC-e and receipt numbers", async (t) => {
  const originalKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  t.after(() => {
    if (originalKey === undefined)
      delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = originalKey;
  });
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = "test-key";

  const cases = [
    ["NF-e 123.456", "123.456"],
    ["NFC-e n 000482911", "000482911"],
    ["NFC-e nº 000482911", "000482911"],
    ["Cupom Fiscal 55441", "55441"],
    ["Recibo nº 7788", "7788"],
  ] as const;

  for (const [printed, expected] of cases) {
    let captured:
      ReturnType<typeof invoiceExtractionGenerateOptions> | undefined;
    const invoiceNumber = await extractInvoiceNumberFromImage(
      jpegBytes,
      async (options) => {
        captured = options;
        return { output: { invoice_number: printed } };
      },
    );
    assert.equal(invoiceNumber, expected);
    assert.equal(
      captured?.providerOptions.google.thinkingConfig.thinkingLevel,
      "low",
    );
    assert.equal(captured?.messages[0]?.content[1]?.type, "file");
  }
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
