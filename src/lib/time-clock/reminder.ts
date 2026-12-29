export const saoPauloTimeZone = "America/Sao_Paulo";
export const timeClockPath = "/dashboard/ponto";
export const clockReminderSeenPrefix = "frutalize_clock_reminder_seen";

export type ClockReminderStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type ClockReminderCheckTrigger = "enter" | "visibility" | "focus";

/** Data civil YYYY-MM-DD no fuso de Goiânia / Brasília. */
export function saoPauloDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: saoPauloTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addSaoPauloCalendarDays(dateYmd: string, days: number): string {
  const [year, month, day] = dateYmd.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

function addCalendarDays(dateYmd: string, days: number): string {
  return addSaoPauloCalendarDays(dateYmd, days);
}

/**
 * Intervalo [início, fim) do dia civil em America/Sao_Paulo.
 * O Brasil não adota horário de verão desde 2019; o fuso permanece UTC−3.
 */
export function saoPauloDayRange(dateYmd: string): {
  startIso: string;
  endIso: string;
} {
  const start = new Date(`${dateYmd}T00:00:00-03:00`);
  const end = new Date(`${addCalendarDays(dateYmd, 1)}T00:00:00-03:00`);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export function clockReminderSeenKey(userId: string, dateYmd: string): string {
  return `${clockReminderSeenPrefix}:${userId}:${dateYmd}`;
}

export function isTimeClockPath(pathname: string): boolean {
  return pathname === timeClockPath || pathname.startsWith(`${timeClockPath}/`);
}

export function hasSeenClockReminder(
  storage: ClockReminderStorage | null | undefined,
  userId: string,
  dateYmd: string,
): boolean {
  if (!storage || !userId || !dateYmd) return false;
  try {
    return storage.getItem(clockReminderSeenKey(userId, dateYmd)) === "1";
  } catch {
    return false;
  }
}

export function markClockReminderSeen(
  storage: ClockReminderStorage | null | undefined,
  userId: string,
  dateYmd: string,
): void {
  if (!storage || !userId || !dateYmd) return;
  try {
    storage.setItem(clockReminderSeenKey(userId, dateYmd), "1");
  } catch {
    // Navegação privada ou armazenamento bloqueado: o lembrete só deixa de repetir nesta sessão.
  }
}

export function saoPauloDayRolledOver(
  lastCheckedDate: string | null,
  now: Date = new Date(),
): boolean {
  if (!lastCheckedDate) return true;
  return lastCheckedDate !== saoPauloDate(now);
}

export function shouldOfferClockReminder(input: {
  pathname: string;
  hasClockedInToday: boolean;
  seenToday: boolean;
}): boolean {
  if (isTimeClockPath(input.pathname)) return false;
  if (input.hasClockedInToday) return false;
  if (input.seenToday) return false;
  return true;
}

export function shouldRunClockReminderCheck(input: {
  trigger: ClockReminderCheckTrigger;
  visibilityState: string;
  lastCheckedDate: string | null;
  now?: Date;
}): boolean {
  if (input.trigger === "enter") return true;
  if (input.visibilityState !== "visible") return false;
  return saoPauloDayRolledOver(input.lastCheckedDate, input.now);
}

export type ClockReminderUser = {
  id: string;
  role: string | null | undefined;
};

export function canReceiveClockReminder(
  role: string | null | undefined,
): boolean {
  return role === "collaborator" || role === "manager";
}

export type ClockReminderStatus = {
  ok: boolean;
  date: string;
  clockedIn: boolean;
  isWorkdayToday?: boolean;
};

/**
 * Decisão única para o pop-up e para a faixa de ponto pendente.
 * Oculta os dois avisos nos dias de folga da jornada configurada do usuário.
 */
export function shouldRemindClockIn(
  user: ClockReminderUser,
  today: string,
  status: ClockReminderStatus,
): boolean {
  if (!user.id || !canReceiveClockReminder(user.role)) return false;
  if (!today || !status.ok || status.date !== today) return false;
  if (status.isWorkdayToday === false) return false;
  return !status.clockedIn;
}

export function shouldShowClockPendingBanner(input: {
  user: ClockReminderUser;
  today: string;
  pathname: string;
  dismissedToday: boolean;
  status: ClockReminderStatus;
}): boolean {
  if (!input.dismissedToday || isTimeClockPath(input.pathname)) return false;
  return shouldRemindClockIn(input.user, input.today, input.status);
}
