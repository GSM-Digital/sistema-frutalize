import { saoPauloDate } from "./reminder";

export type WorkScheduleWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type WorkScheduleDay = {
  weekday: WorkScheduleWeekday;
  works: boolean;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number;
};

export type WorkScheduleRow = {
  weekday: number;
  works: boolean;
  start_time: string | null;
  end_time: string | null;
  break_minutes: number;
};

export type WorkSchedulePayloadRow = {
  weekday: WorkScheduleWeekday;
  works: boolean;
  start_time: string | null;
  end_time: string | null;
  break_minutes: number;
};

/** Segunda a domingo, no padrão de horário de funcionamento do Google Meu Negócio. */
export const workScheduleWeekdayOrder: readonly WorkScheduleWeekday[] = [
  1, 2, 3, 4, 5, 6, 0,
];

export const workScheduleBusinessDays: readonly WorkScheduleWeekday[] = [
  1, 2, 3, 4, 5,
];

export const workScheduleWeekdayLabels: Record<
  WorkScheduleWeekday,
  { full: string; short: string }
> = {
  0: { full: "Domingo", short: "Dom" },
  1: { full: "Segunda-feira", short: "Seg" },
  2: { full: "Terça-feira", short: "Ter" },
  3: { full: "Quarta-feira", short: "Qua" },
  4: { full: "Quinta-feira", short: "Qui" },
  5: { full: "Sexta-feira", short: "Sex" },
  6: { full: "Sábado", short: "Sáb" },
};

export const workScheduleBreakOptions: readonly {
  minutes: number;
  label: string;
}[] = [
  { minutes: 0, label: "Nenhum" },
  { minutes: 15, label: "15 min" },
  { minutes: 30, label: "30 min" },
  { minutes: 45, label: "45 min" },
  { minutes: 60, label: "1h" },
  { minutes: 90, label: "1h30" },
  { minutes: 120, label: "2h" },
  { minutes: 150, label: "2h30" },
  { minutes: 180, label: "3h" },
];

export const defaultWorkingDayTemplate = {
  startTime: "08:00",
  endTime: "18:00",
  breakMinutes: 60,
} as const;

export function isWorkScheduleWeekday(
  value: number,
): value is WorkScheduleWeekday {
  return Number.isInteger(value) && value >= 0 && value <= 6;
}

/** Normaliza "HH:MM" ou "HH:MM:SS" para "HH:MM". Retorna null se inválido. */
export function normalizeTimeHHMM(
  value: string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(trimmed);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return `${match[1]}:${match[2]}`;
}

export function timeToMinutes(hhmm: string | null | undefined): number | null {
  const normalized = normalizeTimeHHMM(hhmm);
  if (!normalized) return null;
  const [hours, minutes] = normalized.split(":").map(Number);
  return hours * 60 + minutes;
}

export function calculateDayWorkMinutes(
  day: Pick<
    WorkScheduleDay,
    "works" | "startTime" | "endTime" | "breakMinutes"
  >,
): number {
  if (!day.works) return 0;
  const start = timeToMinutes(day.startTime);
  const end = timeToMinutes(day.endTime);
  if (start === null || end === null || end <= start) return 0;
  const breakMinutes = Number.isFinite(day.breakMinutes)
    ? Math.max(0, Math.trunc(day.breakMinutes))
    : 0;
  return Math.max(0, end - start - breakMinutes);
}

export function calculateWeeklyWorkMinutes(
  days: readonly Pick<
    WorkScheduleDay,
    "works" | "startTime" | "endTime" | "breakMinutes"
  >[],
): number {
  return days.reduce((total, day) => total + calculateDayWorkMinutes(day), 0);
}

export function formatDurationMinutes(totalMinutes: number): string {
  const safe = Number.isFinite(totalMinutes)
    ? Math.max(0, Math.trunc(totalMinutes))
    : 0;
  if (safe === 0) return "0h";
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h${String(minutes).padStart(2, "0")}`;
}

export function defaultWorkSchedule(): WorkScheduleDay[] {
  return workScheduleWeekdayOrder.map((weekday) => {
    const isBusinessDay = workScheduleBusinessDays.includes(weekday);
    return {
      weekday,
      works: isBusinessDay,
      startTime: isBusinessDay ? defaultWorkingDayTemplate.startTime : null,
      endTime: isBusinessDay ? defaultWorkingDayTemplate.endTime : null,
      breakMinutes: isBusinessDay ? defaultWorkingDayTemplate.breakMinutes : 0,
    };
  });
}

export function hydrateWorkSchedule(rows: readonly WorkScheduleRow[]): {
  configured: boolean;
  days: WorkScheduleDay[];
} {
  if (rows.length === 0) {
    return { configured: false, days: defaultWorkSchedule() };
  }
  const byWeekday = new Map<number, WorkScheduleRow>();
  for (const row of rows) byWeekday.set(row.weekday, row);

  return {
    configured: true,
    days: workScheduleWeekdayOrder.map((weekday) => {
      const row = byWeekday.get(weekday);
      if (!row || !row.works) {
        return {
          weekday,
          works: false,
          startTime: null,
          endTime: null,
          breakMinutes: 0,
        };
      }
      return {
        weekday,
        works: true,
        startTime: normalizeTimeHHMM(row.start_time),
        endTime: normalizeTimeHHMM(row.end_time),
        breakMinutes: Number.isInteger(row.break_minutes)
          ? Math.max(0, row.break_minutes)
          : 0,
      };
    }),
  };
}

export function copyScheduleToBusinessDays(
  days: readonly WorkScheduleDay[],
  sourceWeekday: WorkScheduleWeekday = 1,
): WorkScheduleDay[] {
  const source = days.find(
    (day) => day.weekday === sourceWeekday && day.works,
  ) ??
    days.find(
      (day) => workScheduleBusinessDays.includes(day.weekday) && day.works,
    ) ??
    days.find((day) => day.works) ?? {
      weekday: 1 as WorkScheduleWeekday,
      works: true,
      startTime: defaultWorkingDayTemplate.startTime,
      endTime: defaultWorkingDayTemplate.endTime,
      breakMinutes: defaultWorkingDayTemplate.breakMinutes,
    };

  return days.map((day) => {
    if (!workScheduleBusinessDays.includes(day.weekday)) return day;
    return {
      weekday: day.weekday,
      works: true,
      startTime: source.startTime ?? defaultWorkingDayTemplate.startTime,
      endTime: source.endTime ?? defaultWorkingDayTemplate.endTime,
      breakMinutes: source.breakMinutes,
    };
  });
}

export function validateWorkScheduleDays(
  days: readonly WorkScheduleDay[],
):
  | { ok: true; days: WorkScheduleDay[]; payload: WorkSchedulePayloadRow[] }
  | { ok: false; error: string } {
  if (days.length !== 7) {
    return { ok: false, error: "Informe todos os 7 dias da semana." };
  }

  const seen = new Set<number>();
  const normalized: WorkScheduleDay[] = [];

  for (const day of days) {
    if (!isWorkScheduleWeekday(day.weekday)) {
      return { ok: false, error: "Dia da semana inválido." };
    }
    if (seen.has(day.weekday)) {
      return { ok: false, error: "Dia da semana duplicado na jornada." };
    }
    seen.add(day.weekday);

    const dayLabel = workScheduleWeekdayLabels[day.weekday].full;

    if (!day.works) {
      normalized.push({
        weekday: day.weekday,
        works: false,
        startTime: null,
        endTime: null,
        breakMinutes: 0,
      });
      continue;
    }

    const startTime = normalizeTimeHHMM(day.startTime);
    const endTime = normalizeTimeHHMM(day.endTime);
    if (!startTime || !endTime) {
      return {
        ok: false,
        error: `Informe entrada e saída em ${dayLabel}.`,
      };
    }

    const startMin = timeToMinutes(startTime)!;
    const endMin = timeToMinutes(endTime)!;
    if (endMin <= startMin) {
      return {
        ok: false,
        error: `O horário de saída precisa ser depois da entrada em ${dayLabel}.`,
      };
    }

    if (
      !Number.isInteger(day.breakMinutes) ||
      day.breakMinutes < 0 ||
      day.breakMinutes > 720
    ) {
      return {
        ok: false,
        error: `Intervalo inválido em ${dayLabel}.`,
      };
    }

    if (endMin - startMin <= day.breakMinutes) {
      return {
        ok: false,
        error: `O intervalo não pode ser maior ou igual ao expediente em ${dayLabel}.`,
      };
    }

    normalized.push({
      weekday: day.weekday,
      works: true,
      startTime,
      endTime,
      breakMinutes: day.breakMinutes,
    });
  }

  const ordered = workScheduleWeekdayOrder.map((weekday) =>
    normalized.find((item) => item.weekday === weekday)!,
  );

  return {
    ok: true,
    days: ordered,
    payload: ordered.map((day) => ({
      weekday: day.weekday,
      works: day.works,
      start_time: day.startTime,
      end_time: day.endTime,
      break_minutes: day.breakMinutes,
    })),
  };
}

export function formatWorkScheduleSummary(
  rows: readonly WorkScheduleRow[],
): string {
  const { configured, days } = hydrateWorkSchedule(rows);
  if (!configured) return "Não configurada";
  const workingDays = days.filter((day) => day.works);
  if (workingDays.length === 0) return "Sem dias de trabalho";
  const totalLabel = formatDurationMinutes(calculateWeeklyWorkMinutes(days));
  const labels = workingDays
    .map((day) => workScheduleWeekdayLabels[day.weekday].short)
    .join(", ");
  return `${totalLabel}/semana (${labels})`;
}

/** Dia da semana (0 = domingo .. 6 = sábado) no fuso America/Sao_Paulo. */
export function saoPauloWeekday(
  dateYmdOrNow: string | Date = new Date(),
): WorkScheduleWeekday {
  const dateYmd =
    typeof dateYmdOrNow === "string"
      ? dateYmdOrNow
      : saoPauloDate(dateYmdOrNow);
  // Meio-dia em UTC-3 corresponde a 15:00Z do mesmo dia civil, imune ao fuso local.
  return new Date(
    `${dateYmd}T12:00:00-03:00`,
  ).getUTCDay() as WorkScheduleWeekday;
}

/**
 * Decide se o dia informado é dia de trabalho segundo a jornada salva do usuário.
 * Sem jornada configurada (lista vazia), mantém o comportamento atual: retorna true.
 */
export function isScheduledWorkday(
  rows: readonly Pick<WorkScheduleRow, "weekday" | "works">[],
  dateYmdOrNow: string | Date = new Date(),
): boolean {
  if (rows.length === 0) return true;
  const weekday = saoPauloWeekday(dateYmdOrNow);
  const entry = rows.find((row) => row.weekday === weekday);
  return entry ? Boolean(entry.works) : false;
}
