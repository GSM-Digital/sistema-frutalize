import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  allocateDispatchLots,
  dispatchPriceSourceLabel,
} from "../src/lib/inventory/dispatch";
import { dispatchInput } from "../src/lib/inventory/validation";
import { businessDate } from "../src/lib/inventory/validation";

test("a alocação do despacho usa primeiro o lote com validade mais próxima", () => {
  const allocations = allocateDispatchLots(
    [
      {
        id: "lot-b",
        variantId: "variant",
        code: "POLPA-B",
        quantity: 8,
        unit: "pct",
        expiresOn: "2027-02-01",
        locationName: "Freezer 1",
      },
      {
        id: "lot-a",
        variantId: "variant",
        code: "POLPA-A",
        quantity: 5,
        unit: "pct",
        expiresOn: "2027-01-10",
        locationName: "Freezer 1",
      },
    ],
    7,
  );
  assert.deepEqual(allocations, [
    {
      lotId: "lot-a",
      code: "POLPA-A",
      quantity: 5,
      expiresOn: "2027-01-10",
    },
    {
      lotId: "lot-b",
      code: "POLPA-B",
      quantity: 2,
      expiresOn: "2027-02-01",
    },
  ]);
  assert.equal(
    allocateDispatchLots(
      [
        {
          id: "lot-a",
          variantId: "variant",
          code: "POLPA-A",
          quantity: 5,
          unit: "pct",
          expiresOn: "2027-01-10",
          locationName: "Freezer 1",
        },
      ],
      6,
    ),
    null,
  );
});

test("o despacho descreve a origem do preço unitário", () => {
  assert.equal(dispatchPriceSourceLabel("saved"), "Preço salvo no Financeiro");
  assert.equal(
    dispatchPriceSourceLabel("suggested"),
    "Preço calculado (custo + margem)",
  );
  assert.equal(
    dispatchPriceSourceLabel("missing"),
    "Sem preço salvo — confira o valor",
  );
});

test("o despacho valida cliente, pagamento e itens", () => {
  const today = businessDate();
  const variantId = randomUUID();
  const customerId = randomUUID();
  const form = new FormData();
  form.set("request_id", randomUUID());
  form.set("customer_id", customerId);
  form.set("destination", "Cantinho Frio");
  form.set("dispatched_on", today);
  form.set("notes", "");
  form.set("paid", "false");
  form.set("due_on", today);
  form.set("payment_method", "");
  form.set("account_id", randomUUID());
  form.set("payment_notes", "15 dias");
  form.set(
    "items",
    JSON.stringify([
      {
        variant_id: variantId,
        quantity: "10",
        unit: "pct",
        unit_price: "4,50",
      },
    ]),
  );
  const parsed = dispatchInput(form);
  assert.equal(parsed.p_customer_id, customerId);
  assert.equal(parsed.p_data.customer_id, customerId);
  assert.equal(parsed.p_data.destination, "Cantinho Frio");
  assert.equal(parsed.p_data.paid, false);
  assert.equal(parsed.p_data.due_on, today);
  assert.equal(parsed.p_data.items[0]?.unit_price, 4.5);
  assert.equal(parsed.p_data.items[0]?.quantity, 10);
  assert.equal("account_id" in parsed.p_data, false);

  form.set("paid", "true");
  form.set("paid_on", today);
  form.set("due_on", "");
  assert.throws(() => dispatchInput(form), /forma de pagamento/);
  form.set("payment_method", "Pix");
  const paidDispatch = dispatchInput(form);
  assert.equal(paidDispatch.p_data.payment_method, "Pix");
  assert.equal("account_id" in paidDispatch.p_data, false);

  form.set("customer_id", "");
  assert.throws(() => dispatchInput(form), /Selecione uma opção válida/);
});
