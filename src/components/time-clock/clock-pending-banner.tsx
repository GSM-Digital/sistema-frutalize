"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getTodayClockInStatus } from "@/app/dashboard/ponto/actions";
import { Icon } from "@/components/inventory/icon";
import {
  isTimeClockPath,
  saoPauloDate,
  shouldShowClockPendingBanner,
  timeClockPath,
} from "@/lib/time-clock/reminder";
import {
  clearClockPendingBanner,
  hasDismissedClockReminder,
  subscribeClockReminder,
} from "@/lib/time-clock/reminder-storage";

export function ClockPendingBanner({ userId }: { userId: string }) {
  const pathname = usePathname();
  const [visibleFor, setVisibleFor] = useState<string | null>(null);
  const onTimeClock = isTimeClockPath(pathname);

  useEffect(() => {
    let active = true;
    let request = 0;

    async function check() {
      const current = ++request;
      const today = saoPauloDate();
      if (onTimeClock || !hasDismissedClockReminder(userId, today)) {
        setVisibleFor(null);
        return;
      }
      try {
        const status = await getTodayClockInStatus();
        if (!active || current !== request) return;
        if (status.ok && status.clockedIn && status.user.id === userId)
          clearClockPendingBanner(userId, status.date);
        const now = saoPauloDate();
        const visible =
          status.ok &&
          status.user.id === userId &&
          shouldShowClockPendingBanner({
            user: status.user,
            today: now,
            pathname: window.location.pathname,
            dismissedToday: hasDismissedClockReminder(userId, now),
            status,
          });
        setVisibleFor(visible ? userId + ":" + now : null);
      } catch {
        if (active && current === request) setVisibleFor(null);
      }
    }

    queueMicrotask(() => {
      if (active) void check();
    });

    const unsubscribe = subscribeClockReminder((change) => {
      if (change?.userId && change.userId !== userId) return;
      if (change?.type === "recorded") {
        request += 1;
        setVisibleFor(null);
      }
      void check();
    });
    const onFocus = () => void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(onVisible, 60_000);

    return () => {
      active = false;
      request += 1;
      unsubscribe();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
    };
  }, [pathname, userId, onTimeClock]);

  if (onTimeClock || visibleFor !== userId + ":" + saoPauloDate()) return null;

  return (
    <section
      className="clock-pending-banner"
      aria-label="Aviso de ponto"
      role="status"
    >
      <div className="clock-pending-banner-inner">
        <div className="clock-pending-banner-message">
          <span className="clock-pending-banner-icon" aria-hidden="true">
            <Icon name="clock" size={22} />
          </span>
          <p>Você ainda não bateu o ponto hoje</p>
        </div>
        <Link href={timeClockPath} className="btn clock-pending-banner-action">
          Bater ponto
        </Link>
      </div>
    </section>
  );
}
