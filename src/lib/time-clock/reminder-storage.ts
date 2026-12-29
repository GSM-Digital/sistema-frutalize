import { markClockReminderSeen, saoPauloDate } from "@/lib/time-clock/reminder";

const bannerPrefix = "frutalize_clock_pending_banner";
export const clockReminderChangeKey = "frutalize_clock_reminder_changed";
const eventName = "frutalize-clock-reminder-change";
const memory = new Map<string, string>();

export type ClockReminderChange = {
  userId: string;
  type: "dismissed" | "recorded";
};

export function reminderStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function clockPendingBannerKey(userId: string, date: string): string {
  return [bannerPrefix, userId, date].join(":");
}

export function hasDismissedClockReminder(
  userId: string,
  date = saoPauloDate(),
): boolean {
  const key = clockPendingBannerKey(userId, date);
  if (memory.has(key)) return memory.get(key) === "1";
  try {
    return reminderStorage()?.getItem(key) === "1";
  } catch {
    return false;
  }
}

function setDismissed(userId: string, date: string, dismissed: boolean) {
  const key = clockPendingBannerKey(userId, date);
  try {
    const storage = reminderStorage();
    if (!storage) throw new Error("storage unavailable");
    if (dismissed) storage.setItem(key, "1");
    else storage.removeItem(key);
    memory.delete(key);
  } catch {
    memory.set(key, dismissed ? "1" : "0");
  }
}

function broadcast(change: ClockReminderChange) {
  try {
    reminderStorage()?.setItem(
      clockReminderChangeKey,
      JSON.stringify({
        ...change,
        nonce: String(Date.now()) + ":" + String(Math.random()),
      }),
    );
  } catch {
    // Sem armazenamento persistente, a própria aba ainda recebe o evento.
  }
  window.dispatchEvent(
    new CustomEvent<ClockReminderChange>(eventName, { detail: change }),
  );
}

export function dismissClockReminder(userId: string) {
  const today = saoPauloDate();
  markClockReminderSeen(reminderStorage(), userId, today);
  setDismissed(userId, today, true);
  broadcast({ userId, type: "dismissed" });
}

export function clearClockPendingBanner(userId: string, date: string) {
  setDismissed(userId, date, false);
}

export function notifyClockInRecorded(userId?: string) {
  if (typeof window === "undefined") return;
  if (userId) clearClockPendingBanner(userId, saoPauloDate());
  broadcast({ userId: userId ?? "", type: "recorded" });
}

export function subscribeClockReminder(
  listener: (change: ClockReminderChange | null) => void,
) {
  function onLocal(event: Event) {
    listener((event as CustomEvent<ClockReminderChange>).detail ?? null);
  }
  function onStorage(event: StorageEvent) {
    if (event.key !== null && event.key !== clockReminderChangeKey) return;
    try {
      const value = event.newValue ? JSON.parse(event.newValue) : null;
      listener(
        value &&
          typeof value.userId === "string" &&
          (value.type === "dismissed" || value.type === "recorded")
          ? (value as ClockReminderChange)
          : null,
      );
    } catch {
      listener(null);
    }
  }
  window.addEventListener(eventName, onLocal);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(eventName, onLocal);
    window.removeEventListener("storage", onStorage);
  };
}
