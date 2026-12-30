import assert from "node:assert/strict";
import test from "node:test";
import {
  shouldRemindClockIn,
  shouldShowClockPendingBanner,
} from "../src/lib/time-clock/reminder";
import {
  calculateDayWorkMinutes,
  calculateWeeklyWorkMinutes,
  copyScheduleToBusinessDays,
  defaultWorkSchedule,
  formatDurationMinutes,
  formatWorkScheduleSummary,
  hydrateWorkSchedule,
  isScheduledWorkday,
  saoPauloWeekday,
  validateWorkScheduleDays,
  type WorkScheduleDay,
} from "../src/lib/time-clock/work-schedule";

test("calcula horas líquidas por dia e total semanal descontando o intervalo", () => {
  assert.equal(
    calculateDayWorkMinutes({
      works: true,
      startTime: "08:00",
      endTime: "18:00",
      breakMinutes: 60,
    }),
    540,
  );
  assert.equal(
    calculateDayWorkMinutes({
      works: true,
      startTime: "08:00",
      endTime: "17:30",
      breakMinutes: 90,
    }),
    480,
  );
  assert.equal(
    calculateDayWorkMinutes({
      works: true,
      startTime: "08:00",
      endTime: "12:00",
      breakMinutes: 0,
    }),
    240,
  );
  assert.equal(
    calculateDayWorkMinutes({
      works: false,
      startTime: "08:00",
      endTime: "18:00",
      breakMinutes: 60,
    }),
    0,
  );

  // Semana padrão 44h: seg-sex 8h (08:00-17:00 com 1h intervalo) + sáb 4h (08:00-12:00 sem intervalo)
  const week44: WorkScheduleDay[] = [1, 2, 3, 4, 5, 6, 0].map((weekday) => {
    if (weekday >= 1 && weekday <= 5) {
      return {
        weekday: weekday as WorkScheduleDay["weekday"],
        works: true,
        startTime: "08:00",
        endTime: "17:00",
        breakMinutes: 60,
      };
    }
    if (weekday === 6) {
      return {
        weekday: 6,
        works: true,
        startTime: "08:00",
        endTime: "12:00",
        breakMinutes: 0,
      };
    }
    return {
      weekday: 0,
      works: false,
      startTime: null,
      endTime: null,
      breakMinutes: 0,
    };
  });

  const weekly = calculateWeeklyWorkMinutes(week44);
  assert.equal(weekly, 44 * 60);
  assert.equal(formatDurationMinutes(weekly), "44h");
  assert.equal(formatDurationMinutes(510), "8h30");
  assert.equal(formatDurationMinutes(45), "45 min");
  assert.equal(formatDurationMinutes(0), "0h");
});

test("copia o horário de segunda-feira para todos os dias úteis sem alterar fim de semana", () => {
  const days = defaultWorkSchedule().map((day) => {
    if (day.weekday === 1) {
      return {
        ...day,
        works: true,
        startTime: "07:30",
        endTime: "17:00",
        breakMinutes: 90,
      };
    }
    if (day.weekday === 6) {
      return {
        ...day,
        works: true,
        startTime: "08:00",
        endTime: "12:00",
        breakMinutes: 0,
      };
    }
    return day;
  });

  const copied = copyScheduleToBusinessDays(days, 1);
  for (const weekday of [1, 2, 3, 4, 5]) {
    const day = copied.find((item) => item.weekday === weekday)!;
    assert.equal(day.works, true);
    assert.equal(day.startTime, "07:30");
    assert.equal(day.endTime, "17:00");
    assert.equal(day.breakMinutes, 90);
  }
  const saturday = copied.find((item) => item.weekday === 6)!;
  assert.equal(saturday.startTime, "08:00");
  assert.equal(saturday.endTime, "12:00");
  const sunday = copied.find((item) => item.weekday === 0)!;
  assert.equal(sunday.works, false);
});

test("valida jornada rejeitando saída antes da entrada e intervalo maior ou igual ao expediente", () => {
  const valid = validateWorkScheduleDays(defaultWorkSchedule());
  assert.equal(valid.ok, true);

  const invalidEnd = defaultWorkSchedule().map((day) =>
    day.weekday === 2 ? { ...day, startTime: "18:00", endTime: "08:00" } : day,
  );
  const resEnd = validateWorkScheduleDays(invalidEnd);
  assert.equal(resEnd.ok, false);
  if (!resEnd.ok) assert.match(resEnd.error, /Terça-feira/);

  const invalidBreak = defaultWorkSchedule().map((day) =>
    day.weekday === 3
      ? { ...day, startTime: "08:00", endTime: "10:00", breakMinutes: 120 }
      : day,
  );
  const resBreak = validateWorkScheduleDays(invalidBreak);
  assert.equal(resBreak.ok, false);
  if (!resBreak.ok) assert.match(resBreak.error, /Quarta-feira/);
});

test("regra de folga usa dia da semana em America/Sao_Paulo e mantém lembrete ativo sem jornada", () => {
  // 2026-12-29T01:30:00Z = 2026-12-28 22:30 em São Paulo (segunda-feira = 1)
  assert.equal(saoPauloWeekday(new Date("2026-12-29T01:30:00Z")), 1);
  // 2026-12-29 = terça-feira (2), 2027-01-03 = domingo (0)
  assert.equal(saoPauloWeekday("2026-12-29"), 2);
  assert.equal(saoPauloWeekday("2027-01-03"), 0);

  // Sem jornada configurada: lembra todo dia
  assert.equal(isScheduledWorkday([], "2027-01-03"), true);
  assert.equal(isScheduledWorkday([], "2026-12-29"), true);
  assert.equal(hydrateWorkSchedule([]).configured, false);
  assert.equal(formatWorkScheduleSummary([]), "Não configurada");

  // Com jornada (seg-sex trabalha, sáb-dom folga)
  const rows = [
    {
      weekday: 1,
      works: true,
      start_time: "08:00:00",
      end_time: "18:00:00",
      break_minutes: 60,
    },
    {
      weekday: 2,
      works: true,
      start_time: "08:00:00",
      end_time: "18:00:00",
      break_minutes: 60,
    },
    {
      weekday: 3,
      works: true,
      start_time: "08:00:00",
      end_time: "18:00:00",
      break_minutes: 60,
    },
    {
      weekday: 4,
      works: true,
      start_time: "08:00:00",
      end_time: "18:00:00",
      break_minutes: 60,
    },
    {
      weekday: 5,
      works: true,
      start_time: "08:00:00",
      end_time: "18:00:00",
      break_minutes: 60,
    },
    {
      weekday: 6,
      works: false,
      start_time: null,
      end_time: null,
      break_minutes: 0,
    },
    {
      weekday: 0,
      works: false,
      start_time: null,
      end_time: null,
      break_minutes: 0,
    },
  ];

  assert.equal(isScheduledWorkday(rows, "2026-12-29"), true); // terça
  assert.equal(isScheduledWorkday(rows, "2027-01-02"), false); // sábado (folga)
  assert.equal(isScheduledWorkday(rows, "2027-01-03"), false); // domingo (folga)
  assert.equal(
    formatWorkScheduleSummary(rows),
    "45h/semana (Seg, Ter, Qua, Qui, Sex)",
  );

  // Função central shouldRemindClockIn oculta pop-up e faixa em dia de folga
  const collab = { id: "user-1", role: "collaborator" };
  const manager = { id: "user-2", role: "manager" };
  const admin = { id: "user-3", role: "admin" };

  assert.equal(
    shouldRemindClockIn(collab, "2027-01-03", {
      ok: true,
      date: "2027-01-03",
      clockedIn: false,
      isWorkdayToday: false,
    }),
    false,
  );
  assert.equal(
    shouldRemindClockIn(manager, "2027-01-03", {
      ok: true,
      date: "2027-01-03",
      clockedIn: false,
      isWorkdayToday: false,
    }),
    false,
  );
  assert.equal(
    shouldRemindClockIn(collab, "2026-12-29", {
      ok: true,
      date: "2026-12-29",
      clockedIn: false,
      isWorkdayToday: true,
    }),
    true,
  );
  assert.equal(
    shouldRemindClockIn(admin, "2026-12-29", {
      ok: true,
      date: "2026-12-29",
      clockedIn: false,
      isWorkdayToday: true,
    }),
    false,
  );

  // Faixa pastel também respeita a folga via shouldRemindClockIn
  assert.equal(
    shouldShowClockPendingBanner({
      user: collab,
      today: "2027-01-03",
      pathname: "/dashboard",
      dismissedToday: true,
      status: {
        ok: true,
        date: "2027-01-03",
        clockedIn: false,
        isWorkdayToday: false,
      },
    }),
    false,
  );
  assert.equal(
    shouldShowClockPendingBanner({
      user: collab,
      today: "2026-12-29",
      pathname: "/dashboard",
      dismissedToday: true,
      status: {
        ok: true,
        date: "2026-12-29",
        clockedIn: false,
        isWorkdayToday: true,
      },
    }),
    true,
  );
});
