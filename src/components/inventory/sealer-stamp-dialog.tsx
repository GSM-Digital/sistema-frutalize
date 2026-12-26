"use client";

import { useEffect, useRef, useState } from "react";
import {
  sealerConfirmLabel,
  sealerConfirmRemaining,
  sealerConfirmSeconds,
  sealerDialogCanClose,
  sealerStampLines,
  type SealerStamp,
} from "@/lib/inventory/sealer-stamp";
import styles from "./stock-board.module.css";

export function SealerStampBlock({
  stamp,
  compact = false,
  onOpen,
}: {
  stamp: Pick<SealerStamp, "manufacturedOn" | "expiresOn" | "lotCode">;
  compact?: boolean;
  onOpen?: () => void;
}) {
  const [fab, val, lot] = sealerStampLines(stamp);
  const text = `${fab}\n${val}\n${lot}`;
  const stampLabel = `Datador ${fab}, ${val}, ${lot}`;

  if (compact && onOpen) {
    return (
      <button
        className={`${styles.stampCompact} ${styles.stampTrigger}`}
        type="button"
        data-sealer-stamp=""
        aria-label={`Abrir ${stampLabel}`}
        draggable={false}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onDragStart={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onClick={(event) => {
          event.stopPropagation();
          onOpen();
        }}
      >
        {text}
      </button>
    );
  }

  return (
    <pre
      className={compact ? styles.stampCompact : styles.stampPreview}
      aria-label={stampLabel}
    >
      {text}
    </pre>
  );
}

export function SealerStampDialog({
  stamp,
  requireRead,
  onClose,
}: {
  stamp: SealerStamp;
  requireRead: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [remaining, setRemaining] = useState(
    requireRead ? sealerConfirmSeconds : 0,
  );
  const locked = requireRead && !sealerDialogCanClose(remaining);

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  useEffect(() => {
    if (!requireRead) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setRemaining(sealerConfirmRemaining(startedAt, Date.now()));
    }, 200);
    return () => window.clearInterval(timer);
  }, [requireRead, stamp.lotCode]);

  function closeIfAllowed() {
    if (locked) return;
    dialog.current?.close();
    onClose();
  }

  return (
    <dialog
      className={`${styles.dialog} ${styles.stampDialog}`}
      ref={dialog}
      aria-labelledby="sealer-stamp-heading"
      aria-describedby="sealer-stamp-help"
      onCancel={(event) => {
        event.preventDefault();
        closeIfAllowed();
      }}
    >
      <header>
        <h2 id="sealer-stamp-heading">Configure o datador da seladora</h2>
        <p className="muted">
          {stamp.productName}
          {stamp.fruitLotCode ? ` · ${stamp.fruitLotCode}` : ""}
        </p>
      </header>
      <p id="sealer-stamp-help">
        Ajuste o datador da seladora exatamente com estes valores antes de selar
        as embalagens.
      </p>
      <SealerStampBlock stamp={stamp} />
      {stamp.sequenceOverflow && (
        <p className="notice" role="status">
          Este é o {stamp.lotCode.slice(3)}º lote do dia. Confira se o datador
          aceita o código completo {stamp.lotCode}.
        </p>
      )}
      {locked && (
        <p className="muted text-sm" role="status">
          Leia o carimbo com atenção. O botão Seguir libera em {remaining}{" "}
          {remaining === 1 ? "segundo" : "segundos"}.
        </p>
      )}
      <footer>
        <button
          className="btn btn-primary"
          type="button"
          disabled={locked}
          onClick={closeIfAllowed}
        >
          {sealerConfirmLabel(remaining)}
        </button>
      </footer>
    </dialog>
  );
}
