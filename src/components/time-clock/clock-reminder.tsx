"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getTodayClockInStatus } from "@/app/dashboard/ponto/actions";
import { Icon } from "@/components/inventory/icon";
import { useOverlayFocus } from "@/components/use-overlay-focus";
import {
  hasSeenClockReminder,
  isTimeClockPath,
  saoPauloDate,
  shouldRemindClockIn,
  shouldOfferClockReminder,
  shouldRunClockReminderCheck,
  timeClockPath,
  type ClockReminderCheckTrigger,
} from "@/lib/time-clock/reminder";

import {
  clearClockPendingBanner,
  dismissClockReminder,
  reminderStorage as browserStorage,
  subscribeClockReminder,
} from "@/lib/time-clock/reminder-storage";

export function ClockReminder({ userId }: { userId: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const overlay = useRef<HTMLDivElement>(null);
  const lastCheckedDate = useRef<string | null>(null);
  const requestId = useRef(0);
  const [open, setOpen] = useState(false);
  const [nextPunchLabel, setNextPunchLabel] = useState("Entrada");
  if (open && isTimeClockPath(pathname)) setOpen(false);
  const dialogOpen = open && !isTimeClockPath(pathname);

  const dismissToday = useCallback(() => {
    dismissClockReminder(userId);
    setOpen(false);
  }, [userId]);

  useEffect(() => {
    return subscribeClockReminder((change) => {
      if (!change || !change.userId || change.userId === userId) {
        requestId.current += 1;
        setOpen(false);
      }
    });
  }, [userId]);

  const evaluate = useCallback(
    async (trigger: ClockReminderCheckTrigger) => {
      const visibilityState = document.visibilityState;
      if (
        !shouldRunClockReminderCheck({
          trigger,
          visibilityState,
          lastCheckedDate: lastCheckedDate.current,
        })
      )
        return;

      const today = saoPauloDate();
      const seenToday = hasSeenClockReminder(browserStorage(), userId, today);
      if (seenToday || isTimeClockPath(pathname)) {
        lastCheckedDate.current = today;
        return;
      }

      const currentRequest = ++requestId.current;
      try {
        const status = await getTodayClockInStatus();
        if (currentRequest !== requestId.current) return;
        lastCheckedDate.current = status.date || today;
        const currentPath = window.location.pathname;
        if (status.ok && status.clockedIn && status.user.id === userId)
          clearClockPendingBanner(userId, status.date);
        const remind =
          status.ok &&
          status.user.id === userId &&
          shouldRemindClockIn(status.user, saoPauloDate(), status);
        const offer = shouldOfferClockReminder({
          pathname: currentPath,
          hasClockedInToday: !remind,
          seenToday: hasSeenClockReminder(
            browserStorage(),
            userId,
            status.date || today,
          ),
        });
        if (status.nextPunchLabel) setNextPunchLabel(status.nextPunchLabel);
        setOpen(offer);
      } catch {
        if (currentRequest !== requestId.current) return;
        lastCheckedDate.current = today;
        setOpen(false);
      }
    },
    [pathname, userId],
  );

  useEffect(() => {
    queueMicrotask(() => {
      void evaluate("enter");
    });
  }, [evaluate]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void evaluate("visibility");
    };
    const onFocus = () => {
      void evaluate("focus");
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, [evaluate]);

  useEffect(() => {
    if (!dialogOpen) return;
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      dismissToday();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.documentElement.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [dialogOpen, dismissToday]);

  useOverlayFocus(overlay, dialogOpen);

  if (!dialogOpen || typeof document === "undefined") return null;

  return createPortal(
    <div ref={overlay} className="clock-reminder-overlay">
      <section
        className="clock-reminder-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="clock-reminder-title"
        aria-describedby="clock-reminder-description"
        tabIndex={-1}
      >
        <span className="clock-reminder-icon" aria-hidden="true">
          <Icon name="clock" size={28} />
        </span>
        <h2 id="clock-reminder-title">Hora de bater o ponto</h2>
        <p id="clock-reminder-description">
          Ainda não há registro de entrada hoje. A próxima batida sugerida é{" "}
          {nextPunchLabel}. Bata o ponto agora para registrar sua chegada.
        </p>
        <div className="clock-reminder-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              dismissToday();
              router.push(timeClockPath);
            }}
          >
            Bater ponto agora
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={dismissToday}
          >
            Agora não
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
