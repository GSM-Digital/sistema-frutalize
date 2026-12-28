import assert from "node:assert/strict";
import test from "node:test";
import {
  clockReminderSeenKey,
  hasSeenClockReminder,
  isTimeClockPath,
  markClockReminderSeen,
  saoPauloDate,
  saoPauloDayRange,
  saoPauloDayRolledOver,
  shouldOfferClockReminder,
  shouldRunClockReminderCheck,
  type ClockReminderStorage,
} from "../src/lib/time-clock/reminder";

function memoryStorage(
  initial: Record<string, string> = {},
): ClockReminderStorage {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
}

test("a data civil de America/Sao_Paulo vira à meia-noite de Goiânia", () => {
  assert.equal(
    saoPauloDate(new Date("2026-12-29T02:59:59.000Z")),
    "2026-12-28",
  );
  assert.equal(
    saoPauloDate(new Date("2026-12-29T03:00:00.000Z")),
    "2026-12-29",
  );
  assert.equal(
    saoPauloDate(new Date("2026-12-28T15:00:00.000Z")),
    "2026-12-28",
  );
});

test("o intervalo do dia em Sao Paulo cobre da meia-noite local até a seguinte", () => {
  const range = saoPauloDayRange("2026-12-28");
  assert.equal(range.startIso, "2026-12-28T03:00:00.000Z");
  assert.equal(range.endIso, "2026-12-29T03:00:00.000Z");

  const lateNight = new Date("2026-12-29T02:30:00.000Z").toISOString();
  const afterMidnight = new Date("2026-12-29T03:10:00.000Z").toISOString();
  assert.ok(lateNight >= range.startIso && lateNight < range.endIso);
  assert.equal(
    afterMidnight >= range.startIso && afterMidnight < range.endIso,
    false,
  );
});

test("a virada de dia em America/Sao_Paulo dispara nova verificação ao voltar à aba", () => {
  const beforeMidnight = new Date("2026-12-29T02:50:00.000Z");
  const afterMidnight = new Date("2026-12-29T03:05:00.000Z");

  assert.equal(saoPauloDayRolledOver("2026-12-28", beforeMidnight), false);
  assert.equal(saoPauloDayRolledOver("2026-12-28", afterMidnight), true);
  assert.equal(saoPauloDayRolledOver(null, afterMidnight), true);

  assert.equal(
    shouldRunClockReminderCheck({
      trigger: "enter",
      visibilityState: "visible",
      lastCheckedDate: "2026-12-28",
      now: beforeMidnight,
    }),
    true,
  );
  assert.equal(
    shouldRunClockReminderCheck({
      trigger: "visibility",
      visibilityState: "hidden",
      lastCheckedDate: "2026-12-28",
      now: afterMidnight,
    }),
    false,
  );
  assert.equal(
    shouldRunClockReminderCheck({
      trigger: "visibility",
      visibilityState: "visible",
      lastCheckedDate: "2026-12-28",
      now: beforeMidnight,
    }),
    false,
  );
  assert.equal(
    shouldRunClockReminderCheck({
      trigger: "visibility",
      visibilityState: "visible",
      lastCheckedDate: "2026-12-28",
      now: afterMidnight,
    }),
    true,
  );
  assert.equal(
    shouldRunClockReminderCheck({
      trigger: "focus",
      visibilityState: "visible",
      lastCheckedDate: "2026-12-28",
      now: afterMidnight,
    }),
    true,
  );
});

test("o lembrete some quando a entrada do dia já foi registrada", () => {
  assert.equal(
    shouldOfferClockReminder({
      pathname: "/dashboard",
      hasClockedInToday: true,
      seenToday: false,
    }),
    false,
  );
  assert.equal(
    shouldOfferClockReminder({
      pathname: "/dashboard/lotes",
      hasClockedInToday: false,
      seenToday: false,
    }),
    true,
  );
});

test("o lembrete some quando já foi visto ou dispensado hoje", () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const storage = memoryStorage();
  const today = "2026-12-28";
  const tomorrow = "2026-12-29";

  assert.equal(
    clockReminderSeenKey(userId, today),
    `frutalize_clock_reminder_seen:${userId}:${today}`,
  );
  assert.equal(hasSeenClockReminder(storage, userId, today), false);

  markClockReminderSeen(storage, userId, today);
  assert.equal(hasSeenClockReminder(storage, userId, today), true);
  assert.equal(hasSeenClockReminder(storage, userId, tomorrow), false);

  assert.equal(
    shouldOfferClockReminder({
      pathname: "/dashboard",
      hasClockedInToday: false,
      seenToday: true,
    }),
    false,
  );
});

test("o lembrete some quando a pessoa já está em /dashboard/ponto", () => {
  assert.equal(isTimeClockPath("/dashboard/ponto"), true);
  assert.equal(isTimeClockPath("/dashboard/ponto/foto/abc"), true);
  assert.equal(isTimeClockPath("/dashboard"), false);
  assert.equal(
    shouldOfferClockReminder({
      pathname: "/dashboard/ponto",
      hasClockedInToday: false,
      seenToday: false,
    }),
    false,
  );
});
