import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  invoiceFileKind,
  parseReceiptAttachments,
  resolveLotInvoiceAttachment,
} from "../src/lib/inventory/invoice-attachment";

test("invoice files are classified by MIME type and extension", () => {
  assert.equal(
    invoiceFileKind({ mime_type: "image/jpeg", object_name: "invoice/a.jpg" }),
    "image",
  );
  assert.equal(
    invoiceFileKind({ mime_type: "image/png", object_name: "nota.png" }),
    "image",
  );
  assert.equal(
    invoiceFileKind({
      mime_type: "application/pdf",
      object_name: "recibo/nota.pdf",
    }),
    "pdf",
  );
  assert.equal(
    invoiceFileKind({ mime_type: "", object_name: "documento.PDF" }),
    "pdf",
  );
  assert.equal(
    invoiceFileKind({ mime_type: "application/octet-stream", object_name: "" }),
    "other",
  );
});

test("lot invoice prefers the receipt photo and falls back to a PDF document", () => {
  const receiptId = randomUUID();
  const photoId = randomUUID();
  const pdfId = randomUUID();
  const attachments = parseReceiptAttachments([
    {
      id: photoId,
      mime_type: "image/jpeg",
      object_name: `invoice/user/${photoId}.jpg`,
      kind: "invoice",
      receipt_id: receiptId,
      lot_id: null,
    },
    {
      id: pdfId,
      mime_type: "application/pdf",
      object_name: `${receiptId}/user/${pdfId}.pdf`,
      kind: "document",
      receipt_id: receiptId,
      lot_id: null,
    },
  ]);

  assert.equal(
    resolveLotInvoiceAttachment({
      attachments,
      invoicePhotoId: photoId,
      receiptId,
    })?.id,
    photoId,
  );
  assert.equal(
    invoiceFileKind(
      resolveLotInvoiceAttachment({
        attachments,
        invoicePhotoId: photoId,
        receiptId,
      })!,
    ),
    "image",
  );
  assert.equal(
    resolveLotInvoiceAttachment({
      attachments: attachments.filter((attachment) => attachment.id === pdfId),
      invoicePhotoId: null,
      receiptId,
    })?.id,
    pdfId,
  );
  assert.equal(
    invoiceFileKind(
      resolveLotInvoiceAttachment({
        attachments: attachments.filter(
          (attachment) => attachment.id === pdfId,
        ),
        invoicePhotoId: null,
        receiptId,
      })!,
    ),
    "pdf",
  );
  assert.equal(
    resolveLotInvoiceAttachment({
      attachments: [],
      invoicePhotoId: photoId,
      receiptId,
    })?.mime_type,
    "image/jpeg",
  );
});
