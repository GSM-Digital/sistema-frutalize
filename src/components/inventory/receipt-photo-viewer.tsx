"use client";

import Image from "next/image";
import { useId, useRef, useState } from "react";

export function ReceiptPhotoViewer({
  photoId,
  lotCode,
}: {
  photoId: string;
  lotCode: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [status, setStatus] = useState<
    "closed" | "loading" | "ready" | "failed"
  >("closed");

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="text-link mt-3 inline-block"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          setStatus("loading");
        }}
      >
        Ver foto da conferência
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
            Foto da conferência
          </h4>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => dialog.current?.close()}
          >
            Fechar
          </button>
        </div>
        {status === "loading" && (
          <p className="muted mt-4 text-sm" role="status">
            Carregando foto…
          </p>
        )}
        {status === "failed" && (
          <p className="notice mt-4" role="alert">
            Não foi possível abrir a foto. Feche e tente novamente.
          </p>
        )}
        {(status === "loading" || status === "ready") && (
          <Image
            src={`/dashboard/gestao/documento/${photoId}`}
            alt={`Foto da conferência do lote ${lotCode}`}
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
