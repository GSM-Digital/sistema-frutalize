"use client";

import Image from "next/image";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { LaborProgress } from "@/components/feedback/labor-progress";
import { useEffect, useRef, useState } from "react";
import {
  extractInvoice,
  removeInvoicePhoto,
  uploadInvoicePhoto,
} from "@/app/dashboard/inventory-actions";
import { PhotoCapture } from "@/components/inventory/photo-capture";
import { invoiceHasUsefulData } from "@/lib/inventory/invoice-receipt";
import type { ExtractedInvoice } from "@/lib/inventory/invoice-receipt";
import {
  invoicePhotoJpegQuality,
  invoicePhotoMaxEdge,
  preparePhoto,
} from "@/lib/inventory/prepare-photo";

export function InvoicePhoto({
  requestId,
  photoId,
  uploading,
  onPhotoChange,
  onExtracted,
}: {
  requestId: string;
  photoId: string;
  uploading: boolean;
  onPhotoChange: (photoId: string, uploading: boolean) => void;
  onExtracted: (invoice: ExtractedInvoice) => void;
}) {
  const [preview, setPreview] = useState("");
  const previewRef = useRef("");
  const photoIdRef = useRef(photoId);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [filled, setFilled] = useState(false);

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
    setStepIndex(0);
    setError("");
    setFilled(false);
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
      setStepIndex(1);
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

      setStepIndex(2);
      setReading(true);
      const extractData = new FormData();
      extractData.set("photo", prepared, "nota-fiscal.jpg");
      const extracted = await extractInvoice(extractData);
      if ("error" in extracted) {
        setError(extracted.error);
        return;
      }
      if (!invoiceHasUsefulData(extracted.invoice)) {
        setError(
          "Não foi possível ler os dados da nota. Preencha os campos manualmente.",
        );
        return;
      }
      onExtracted(extracted.invoice);
      setFilled(true);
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
    setFilled(false);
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
          {!busy && (
            <button
              type="button"
              className="text-sm font-semibold text-red-700 dark:text-red-400"
              onClick={() => void removePhoto()}
            >
              Excluir foto
            </button>
          )}
        </div>
      )}
      {busy ? (
        <LaborProgress
          steps={[
            "Preparando a imagem da nota",
            "Enviando foto com segurança",
            "Lendo a nota e preenchendo o recebimento",
          ]}
          activeIndex={stepIndex}
          estimate="Costuma levar 5 a 15 segundos"
        />
      ) : (
        <small className="text-muted" role="status">
          {filled
            ? "Dados da nota preenchidos. Revise os campos antes de registrar."
            : photoId
              ? "Foto da nota anexada. Confira os campos preenchidos."
              : "Tire uma foto da nota para preencher o recebimento, ou digite manualmente."}
        </small>
      )}
      {error && (
        <ErrorAlert
          className="form-error"
          message={error}
          action="ler a foto da nota"
        />
      )}
    </div>
  );
}
