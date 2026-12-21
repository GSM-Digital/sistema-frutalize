"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  removeReceiptPhoto,
  uploadReceiptPhoto,
} from "@/app/dashboard/inventory-actions";
import {
  receiptPhotoMaxBytes,
  receiptPhotoMaxCount,
} from "@/lib/inventory/receipt-photo";

async function preparePhoto(file: File) {
  const source = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(
      1,
      1920 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Não foi possível preparar a foto.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.84),
    );
    if (!blob || blob.size > receiptPhotoMaxBytes)
      throw new Error("A foto ficou muito grande. Escolha outra imagem.");
    return blob;
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function ReceiptPhoto({
  requestId,
  photoIds,
  uploading,
  onChange,
}: {
  requestId: string;
  photoIds: string[];
  uploading: boolean;
  onChange: (photoIds: string[], uploading: boolean) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [previews, setPreviews] = useState<{ id: string; url: string }[]>([]);
  const previewsRef = useRef<{ id: string; url: string }[]>([]);
  const idsRef = useRef(photoIds);
  const busyRef = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    idsRef.current = photoIds;
  }, [photoIds]);
  useEffect(() => {
    return () =>
      previewsRef.current.forEach((preview) =>
        URL.revokeObjectURL(preview.url),
      );
  }, []);

  async function selectPhoto(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (!files.length || busyRef.current) return;
    if (idsRef.current.length + files.length > receiptPhotoMaxCount) {
      setError(`Use no máximo ${receiptPhotoMaxCount} fotos por item.`);
      return;
    }
    busyRef.current = true;
    setError("");
    onChange(idsRef.current, true);

    const errors: string[] = [];
    try {
      for (const file of files) {
        try {
          const prepared = await preparePhoto(file);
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
      aria-label="Fotos da conferência"
    >
      <span className="field-label mb-0">Fotos do item *</span>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={uploading || photoIds.length >= receiptPhotoMaxCount}
          onClick={() => camera.current?.click()}
        >
          Tirar foto
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={uploading || photoIds.length >= receiptPhotoMaxCount}
          onClick={() => gallery.current?.click()}
        >
          Escolher da galeria
        </button>
      </div>
      <input
        hidden
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(event) => void selectPhoto(event.currentTarget)}
      />
      <input
        hidden
        ref={gallery}
        type="file"
        accept="image/*"
        multiple
        onChange={(event) => void selectPhoto(event.currentTarget)}
      />
      {previews.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {previews.map((preview, index) => (
            <div
              key={preview.id}
              className="min-w-0 rounded-lg border border-line p-2"
            >
              <Image
                src={preview.url}
                alt={`Foto ${index + 1} da conferência deste item`}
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
      <small className="text-muted" role="status">
        {uploading
          ? "Processando fotos"
          : photoIds.length
            ? `${photoIds.length} ${photoIds.length === 1 ? "foto anexada" : "fotos anexadas"}. Você pode adicionar outras ou excluir uma foto.`
            : "Adicione ao menos uma foto. Você pode selecionar várias da galeria."}
      </small>
      {error && (
        <small className="form-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
