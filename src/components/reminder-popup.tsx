"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  reminderDeliveryChanged,
  reminderEndpoint,
  reminderSnoozeMinutes,
  showsReminderPopup,
  type ReminderNotice,
} from "@/lib/agent/reminders";

export function ReminderPopup() {
  const path = usePathname();
  return showsReminderPopup(path) ? <ReminderNotifications /> : null;
}

function ReminderNotifications() {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const responding = useRef(false);
  const [notice, setNotice] = useState<ReminderNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ id: string; message: string } | null>(
    null,
  );

  const refresh = useCallback(async () => {
    if (
      document.visibilityState !== "visible" ||
      responding.current ||
      request.current
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(`${reminderEndpoint}?aviso=1`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) {
        if (!controller.signal.aborted) setNotice(null);
        return;
      }
      if (!response.ok) return;
      const { delivery } = (await response.json()) as {
        delivery: ReminderNotice | null;
      };
      if (!controller.signal.aborted) setNotice(delivery);
    } catch {
      // A próxima consulta tenta novamente após uma falha de conexão.
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) request.current = null;
    }
  }, []);

  useEffect(() => {
    const check = () => void refresh();
    check();
    const interval = window.setInterval(check, 15_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener(reminderDeliveryChanged, check);
    return () => {
      request.current?.abort();
      request.current = null;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener(reminderDeliveryChanged, check);
    };
  }, [refresh]);

  useEffect(() => {
    const popup = dialog.current;
    if (!popup) return;
    if (!notice) {
      if (popup.open) popup.close();
      return;
    }
    function show() {
      if (
        !popup ||
        popup.open ||
        document.visibilityState !== "visible" ||
        document.querySelector("dialog[open]")
      )
        return;
      popup.showModal();
      title.current?.focus();
    }
    show();
    document.addEventListener("close", show, true);
    document.addEventListener("visibilitychange", show);
    return () => {
      document.removeEventListener("close", show, true);
      document.removeEventListener("visibilitychange", show);
    };
  }, [notice]);

  async function respond(action: "read" | "snooze") {
    if (!notice || responding.current) return;
    responding.current = true;
    request.current?.abort();
    request.current = null;
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(reminderEndpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id: notice.id }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error();
      setNotice(null);
      responding.current = false;
      window.dispatchEvent(new Event(reminderDeliveryChanged));
    } catch {
      setError({
        id: notice.id,
        message:
          action === "snooze"
            ? "Não foi possível adiar. Tente novamente."
            : "Não foi possível marcar como lido. Tente novamente.",
      });
    } finally {
      window.clearTimeout(timeout);
      responding.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="assistant-reminder-dialog panel panel-inset"
      aria-labelledby="reminder-popup-title"
      aria-describedby="reminder-popup-message"
      onCancel={(event) => event.preventDefault()}
    >
      <h2
        ref={title}
        tabIndex={-1}
        id="reminder-popup-title"
        className="text-xl font-semibold"
      >
        Lembrete
      </h2>
      <p id="reminder-popup-message" className="mt-3 wrap-anywhere">
        {notice?.title}
      </p>
      {error && error.id === notice?.id && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error.message}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button
          className="btn btn-secondary"
          type="button"
          disabled={busy}
          onClick={() => void respond("snooze")}
        >
          Adiar {reminderSnoozeMinutes} min
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy}
          aria-label="OK, marcar como lido"
          onClick={() => void respond("read")}
        >
          OK
        </button>
      </div>
    </dialog>
  );
}
