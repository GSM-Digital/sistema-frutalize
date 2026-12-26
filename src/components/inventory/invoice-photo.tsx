"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  extractInvoiceNumber,
  removeInvoicePhoto,
  uploadInvoicePhoto,
} from "@/app/dashboard/inventory-actions";
import { PhotoCapture } from "@/components/inventory/photo-capture";
import { invoiceNumbersMatch } from "@/lib/inventory/invoice-number";
import {
  invoicePhotoJpegQuality,
  invoicePhotoMaxEdge,
  preparePhoto,
} from "@/lib/inventory/prepare-photo";

export function InvoicePhoto({
  requestId,
  photoId,
  reference,
  uploading,
  pendingNumber,
  onPhotoChange,
  onPendingNumber,
  onConfirmNumber,
}: {
  requestId: string;
  photoId: string;
  reference: string;
  uploading: boolean;
  pendingNumber: string;
  onPhotoChange: (photoId: string, uploading: boolean) => void;
  onPendingNumber: (value: string) => void;
  onConfirmNumber: (value: string) => void;
}) {
  const [preview, setPreview] = useState("");
  const previewRef = useRef("");
  const photoIdRef = useRef(photoId);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const confirmInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    photoIdRef.current = photoId;
  }, [photoId]);
  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  async function selectPhoto(files: File[]) {
    const file = files[0];
    if (!file || busyRef.current) return;
    busyRef.current = true;
    setError("");
    onPendingNumber("");
    onPhotoChange(photoIdRef.current, true);
    try {
      let prepared: Blob;
      try {
        prepared = await preparePhoto(file, {
          maxEdge: invoicePhotoMaxEdge,
          quality: invoicePhotoJpegQuality,
        });
      } catch {
        prepared = await preparePhoto(file);
      }
      if (photoIdRef.current) {
        const removed = await removeInvoicePhoto(requestId, photoIdRef.current);
        if (removed.error) {
          setError(removed.error);
          return;
        }
        photoIdRef.current = "";
        onPhotoChange("", true);
      }
      const data = new FormData();
      data.set("request_id", requestId);
      data.set("photo", prepared, "nota-fiscal.jpg");
      const uploaded = await uploadInvoicePhoto(data);
      if ("error" in uploaded) {
        setError(uploaded.error);
        return;
      }
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      const url = URL.createObjectURL(prepared);
      previewRef.current = url;
      setPreview(url);
      photoIdRef.current = uploaded.photoId;
      onPhotoChange(uploaded.photoId, true);

      setReading(true);
      const extractData = new FormData();
      extractData.set("photo", prepared, "nota-fiscal.jpg");
      const extracted = await extractInvoiceNumber(extractData);
      if ("error" in extracted) {
        setError(extracted.error);
        return;
      }
      if (!extracted.invoiceNumber) {
        setError(
          "Não foi possível ler o número da nota. Digite o número manualmente.",
        );
        return;
      }
      onPendingNumber(extracted.invoiceNumber);
    } catch {
      setError("Não foi possível adicionar a foto. Escolha um JPG ou PNG.");
    } finally {
      busyRef.current = false;
      setReading(false);
      onPhotoChange(photoIdRef.current, false);
    }
  }

  async function removePhoto() {
    if (!photoIdRef.current || busyRef.current) return;
    busyRef.current = true;
    setError("");
    onPhotoChange(photoIdRef.current, true);
    try {
      const result = await removeInvoicePhoto(requestId, photoIdRef.current);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      previewRef.current = "";
      setPreview("");
      photoIdRef.current = "";
      onPendingNumber("");
      onPhotoChange("", false);
    } finally {
      busyRef.current = false;
      onPhotoChange(photoIdRef.current, false);
    }
  }

  const busy = uploading || reading;

  return (
    <div
      className="receipt-invoice-photo"
      role="group"
      aria-label="Foto da nota fiscal"
    >
      <PhotoCapture
        disabled={busy}
        onSelect={(files) => void selectPhoto(files)}
      />
      {preview && (
        <div className="receipt-invoice-preview">
          <Image
            src={preview}
            alt="Foto da nota fiscal"
            width={160}
            height={120}
            className="h-20 w-28 rounded-md object-cover"
            unoptimized
          />
          <button
            type="button"
            className="text-sm font-semibold text-red-700 dark:text-red-400"
            disabled={busy}
            onClick={() => void removePhoto()}
          >
            Excluir foto
          </button>
        </div>
      )}
      <small className="text-muted" role="status">
        {reading
          ? "Lendo o número da nota na foto…"
          : uploading
            ? "Processando foto da nota"
            : photoId
              ? "Foto da nota anexada. Confirme o número antes de registrar."
              : "Tire uma foto da nota para ler o número, ou digite manualmente."}
      </small>
      {pendingNumber && (
        <div className="notice receipt-invoice-confirm" role="status">
          <p>
            Confirmar número da NF: <strong>{pendingNumber}</strong>
          </p>
          <label className="sr-only" htmlFor="invoice-number-confirm">
            Ajustar número da nota fiscal
          </label>
          <input
            key={pendingNumber}
            ref={confirmInput}
            id="invoice-number-confirm"
            maxLength={80}
            defaultValue={pendingNumber}
          />
          <div className="receipt-invoice-confirm-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const value = confirmInput.current?.value.trim() ?? "";
                if (value) onConfirmNumber(value);
              }}
            >
              Confirmar número
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onPendingNumber("")}
            >
              Digitar manualmente
            </button>
          </div>
          {reference && !invoiceNumbersMatch(reference, pendingNumber) && (
            <p className="muted text-sm">
              O campo atual será substituído somente depois da confirmação.
            </p>
          )}
        </div>
      )}
      {error && (
        <small className="form-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
