"use client";

import Image from "next/image";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { useId, useRef, useState } from "react";

export function ReceiptPhotoViewer({
  photoIds,
  lotCode,
  label = "da conferência",
  title = "Fotos da conferência",
}: {
  photoIds: string[];
  lotCode: string;
  label?: string;
  title?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [status, setStatus] = useState<
    "closed" | "loading" | "ready" | "failed"
  >("closed");
  const [selected, setSelected] = useState(0);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="text-link receipt-photo-trigger"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          setStatus("loading");
        }}
      >
        Ver {photoIds.length === 1 ? "foto" : "fotos"} {label}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => {
          setStatus("closed");
          trigger.current?.focus({ preventScroll: true });
        }}
        className="fixed inset-0 m-auto max-h-[94dvh] w-[94vw] max-w-3xl overflow-auto rounded-xl border border-line bg-surface p-4 text-inherit backdrop:bg-black/55"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 id={titleId} className="font-semibold">
            {title}
          </h4>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => dialog.current?.close()}
          >
            Fechar
          </button>
        </div>
        {photoIds.length > 1 && (
          <div
            className="mt-3 flex flex-wrap gap-2"
            aria-label="Selecionar foto"
          >
            {photoIds.map((id, index) => (
              <button
                key={id}
                type="button"
                className={`btn ${index === selected ? "btn-primary" : "btn-secondary"}`}
                onClick={() => {
                  setSelected(index);
                  setStatus("loading");
                }}
              >
                Foto {index + 1}
              </button>
            ))}
          </div>
        )}
        {status === "loading" && (
          <p className="muted mt-4 text-sm" role="status">
            Carregando foto…
          </p>
        )}
        {status === "failed" && (
          <ErrorAlert
            className="notice mt-4"
            message="Não foi possível abrir a foto. Feche e tente novamente."
            action="abrir foto do recebimento"
          />
        )}
        {(status === "loading" || status === "ready") && (
          <Image
            key={photoIds[selected]}
            src={`/dashboard/gestao/documento/${photoIds[selected]}`}
            alt={`Foto ${selected + 1} ${label} do lote ${lotCode}`}
            width={640}
            height={480}
            loading="eager"
            className={`mx-auto mt-4 h-auto max-h-[75dvh] w-auto max-w-full rounded-lg object-contain ${status === "loading" ? "hidden" : ""}`}
            unoptimized
            onLoad={() => setStatus("ready")}
            onError={() => setStatus("failed")}
          />
        )}
      </dialog>
    </>
  );
}
