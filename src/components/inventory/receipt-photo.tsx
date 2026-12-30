"use client";

import Image from "next/image";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { LaborProgress } from "@/components/feedback/labor-progress";
import { useEffect, useRef, useState } from "react";
import {
  removeReceiptPhoto,
  uploadReceiptPhoto,
} from "@/app/dashboard/inventory-actions";
import { PhotoCapture } from "@/components/inventory/photo-capture";
import { preparePhoto } from "@/lib/inventory/prepare-photo";
import { receiptPhotoMaxCount } from "@/lib/inventory/receipt-photo";

export function ReceiptPhoto({
  requestId,
  photoIds,
  uploading,
  onChange,
  label = "Fotos do item *",
  emptyHint = "Adicione ao menos uma foto.",
}: {
  requestId: string;
  photoIds: string[];
  uploading: boolean;
  onChange: (photoIds: string[], uploading: boolean) => void;
  label?: string;
  emptyHint?: string;
}) {
  const [previews, setPreviews] = useState<{ id: string; url: string }[]>([]);
  const previewsRef = useRef<{ id: string; url: string }[]>([]);
  const idsRef = useRef(photoIds);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [uploadStep, setUploadStep] = useState(0);
  const [uploadCounter, setUploadCounter] = useState({ current: 1, total: 1 });

  useEffect(() => {
    idsRef.current = photoIds;
  }, [photoIds]);
  useEffect(() => {
    return () =>
      previewsRef.current.forEach((preview) =>
        URL.revokeObjectURL(preview.url),
      );
  }, []);

  async function selectPhoto(files: File[]) {
    if (!files.length || busyRef.current) return;
    if (idsRef.current.length + files.length > receiptPhotoMaxCount) {
      setError(`Use no máximo ${receiptPhotoMaxCount} fotos por item.`);
      return;
    }
    busyRef.current = true;
    setError("");
    onChange(idsRef.current, true);

    const errors: string[] = [];
    setUploadCounter({ current: 1, total: files.length });
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index]!;
        setUploadCounter({ current: index + 1, total: files.length });
        setUploadStep(0);
        try {
          const prepared = await preparePhoto(file);
          setUploadStep(1);
          const data = new FormData();
          data.set("request_id", requestId);
          data.set("photo", prepared, "conferencia.jpg");
          const result = await uploadReceiptPhoto(data);
          if (result.error || !result.photoId) {
            errors.push(result.error ?? "Não foi possível enviar uma foto.");
            continue;
          }
          const next = [
            ...previewsRef.current,
            { id: result.photoId, url: URL.createObjectURL(prepared) },
          ];
          previewsRef.current = next;
          setPreviews(next);
          idsRef.current = [...idsRef.current, result.photoId];
          onChange(idsRef.current, true);
        } catch {
          errors.push(
            "Não foi possível adicionar uma foto. Escolha um JPG ou PNG.",
          );
        }
      }
    } finally {
      busyRef.current = false;
      onChange(idsRef.current, false);
      if (errors.length) setError(errors.join(" "));
    }
  }

  async function removePhoto(photoId: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setError("");
    onChange(idsRef.current, true);
    try {
      const result = await removeReceiptPhoto(requestId, photoId);
      if (result.error) {
        setError(result.error);
        return;
      }
      const preview = previewsRef.current.find((item) => item.id === photoId);
      if (preview) URL.revokeObjectURL(preview.url);
      const next = previewsRef.current.filter((item) => item.id !== photoId);
      previewsRef.current = next;
      setPreviews(next);
      idsRef.current = idsRef.current.filter((id) => id !== photoId);
    } finally {
      busyRef.current = false;
      onChange(idsRef.current, false);
    }
  }

  return (
    <div
      className="my-3 grid gap-2"
      role="group"
      aria-label={label.replace(" *", "")}
    >
      <span className="field-label mb-0">{label}</span>
      <div className="flex flex-wrap gap-2">
        <PhotoCapture
          disabled={uploading || photoIds.length >= receiptPhotoMaxCount}
          multiple
          onSelect={(files) => void selectPhoto(files)}
        />
      </div>
      {previews.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {previews.map((preview, index) => (
            <div
              key={preview.id}
              className="min-w-0 rounded-lg border border-line p-2"
            >
              <Image
                src={preview.url}
                alt={`Foto ${index + 1}`}
                width={240}
                height={180}
                className="h-32 w-full rounded-md object-cover"
                unoptimized
              />
              <button
                type="button"
                className="mt-2 text-sm font-semibold text-red-700 dark:text-red-400"
                disabled={uploading}
                aria-label={`Excluir foto ${index + 1}`}
                onClick={() => void removePhoto(preview.id)}
              >
                Excluir foto
              </button>
            </div>
          ))}
        </div>
      )}
      {uploading ? (
        <LaborProgress
          steps={[
            `Preparando foto ${uploadCounter.current} de ${uploadCounter.total}`,
            `Enviando foto ${uploadCounter.current} de ${uploadCounter.total}`,
          ]}
          activeIndex={uploadStep}
          estimate="Costuma levar alguns segundos"
        />
      ) : (
        <small className="text-muted" role="status">
          {photoIds.length
            ? `${photoIds.length} ${photoIds.length === 1 ? "foto anexada" : "fotos anexadas"}. Você pode adicionar outras ou excluir uma foto.`
            : emptyHint}
        </small>
      )}
      {error && (
        <ErrorAlert
          className="form-error"
          message={error}
          action="enviar foto do recebimento"
        />
      )}
    </div>
  );
}
