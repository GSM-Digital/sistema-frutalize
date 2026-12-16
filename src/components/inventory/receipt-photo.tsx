"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { uploadReceiptPhoto } from "@/app/dashboard/inventory-actions";
import { receiptPhotoMaxBytes } from "@/lib/inventory/receipt-photo";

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
  photoId,
  uploading,
  onChange,
}: {
  requestId: string;
  photoId: string;
  uploading: boolean;
  onChange: (photoId: string, uploading: boolean) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    const frame = requestAnimationFrame(() => setPreview(url));
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(url);
    };
  }, [photo]);

  async function selectPhoto(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file || uploading) return;
    setError("");
    onChange(photoId, true);

    let savedId = photoId;
    try {
      const prepared = await preparePhoto(file);
      const data = new FormData();
      data.set("request_id", requestId);
      data.set("photo", prepared, "conferencia.jpg");
      const result = await uploadReceiptPhoto(data);
      if (result.error) {
        setError(result.error);
      } else if (result.photoId) {
        savedId = result.photoId;
        setPhoto(prepared);
      }
    } catch {
      setError(
        "Não foi possível adicionar a foto. Tente tirar outra ou escolher um JPG ou PNG.",
      );
    } finally {
      onChange(savedId, false);
    }
  }

  return (
    <div
      className="my-3 grid gap-2"
      role="group"
      aria-label="Foto da conferência"
    >
      <span className="field-label mb-0">Foto do item *</span>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={uploading}
          onClick={() => camera.current?.click()}
        >
          Tirar foto
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={uploading}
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
        onChange={(event) => void selectPhoto(event.currentTarget)}
      />
      {preview && (
        <Image
          src={preview}
          alt="Foto da conferência deste item"
          width={240}
          height={180}
          className="h-auto max-h-48 w-auto max-w-full rounded-lg object-contain"
          unoptimized
        />
      )}
      <small className="text-muted" role="status">
        {uploading
          ? "Enviando foto…"
          : photoId
            ? "Foto anexada."
            : "Foto obrigatória."}
      </small>
      {error && (
        <small className="form-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
