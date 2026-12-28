import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  resolveActiveTimeClockShift,
  timeClockSequenceState,
  validateTimeClockPunch,
} from "../src/lib/time-clock/sequence";

test("sem batida no dia só a entrada fica disponível e sugerida", () => {
  const state = timeClockSequenceState([]);
  assert.deepEqual(state.available, ["entrada"]);
  assert.equal(state.suggested, "entrada");
  assert.equal(state.closed, false);
  assert.equal(validateTimeClockPunch([], "entrada").ok, true);
  const blocked = validateTimeClockPunch([], "saida");
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.message, /entrada/);
});

test("depois da entrada somem a entrada e liberam intervalo ou saída", () => {
  const state = timeClockSequenceState(["entrada"]);
  assert.deepEqual(state.available, ["saida_intervalo", "saida"]);
  assert.equal(state.suggested, "saida_intervalo");
  assert.equal(validateTimeClockPunch(["entrada"], "entrada").ok, false);
  assert.equal(validateTimeClockPunch(["entrada"], "saida_intervalo").ok, true);
  assert.equal(validateTimeClockPunch(["entrada"], "saida").ok, true);
  const volta = validateTimeClockPunch(["entrada"], "volta_intervalo");
  assert.equal(volta.ok, false);
  if (!volta.ok) assert.match(volta.message, /saída do intervalo/);
});

test("depois da saída do intervalo a volta vem sugerida e a saída continua possível", () => {
  const done = ["entrada", "saida_intervalo"] as const;
  const state = timeClockSequenceState(done);
  assert.deepEqual(state.available, ["volta_intervalo", "saida"]);
  assert.equal(state.suggested, "volta_intervalo");
  assert.equal(validateTimeClockPunch(done, "saida_intervalo").ok, false);
  assert.equal(validateTimeClockPunch(done, "volta_intervalo").ok, true);
  assert.equal(validateTimeClockPunch(done, "saida").ok, true);
});

test("depois da volta só resta a saída e o tipo já feito não se repete", () => {
  const done = ["entrada", "saida_intervalo", "volta_intervalo"] as const;
  const state = timeClockSequenceState(done);
  assert.deepEqual(state.available, ["saida"]);
  assert.equal(state.suggested, "saida");
  const repeated = validateTimeClockPunch(done, "volta_intervalo");
  assert.equal(repeated.ok, false);
  if (!repeated.ok) assert.match(repeated.message, /não pode ser repetida/);
});

test("depois da saída o turno fecha e recusa qualquer nova batida", () => {
  const done = ["entrada", "saida"] as const;
  const state = timeClockSequenceState(done);
  assert.equal(state.closed, true);
  assert.deepEqual(state.available, []);
  assert.equal(state.suggested, null);
  const blocked = validateTimeClockPunch(done, "entrada");
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.message, /já foram concluídas/);
});

test("turno aberto de ontem continua depois da meia-noite até a saída", () => {
  const now = new Date("2026-12-29T10:00:00.000-03:00");
  const overnight = resolveActiveTimeClockShift(
    [
      {
        entry_type: "entrada",
        recorded_at: "2026-12-29T01:10:00.000Z",
      },
    ],
    now,
  );
  assert.equal(overnight.overnightContinuation, true);
  assert.deepEqual(
    overnight.punches.map((punch) => punch.entry_type),
    ["entrada"],
  );
  const afterClose = resolveActiveTimeClockShift(
    [
      {
        entry_type: "entrada",
        recorded_at: "2026-12-29T01:10:00.000Z",
      },
      {
        entry_type: "saida",
        recorded_at: "2026-12-29T09:05:00.000Z",
      },
    ],
    now,
  );
  assert.equal(afterClose.overnightContinuation, false);
  assert.deepEqual(afterClose.punches, []);
  const nextShift = resolveActiveTimeClockShift(
    [
      {
        entry_type: "entrada",
        recorded_at: "2026-12-29T01:10:00.000Z",
      },
      {
        entry_type: "saida",
        recorded_at: "2026-12-29T09:05:00.000Z",
      },
      {
        entry_type: "entrada",
        recorded_at: "2026-12-29T12:00:00.000Z",
      },
    ],
    now,
  );
  assert.deepEqual(
    nextShift.punches.map((punch) => punch.entry_type),
    ["entrada"],
  );
});

test("a tela de ponto usa só batidas disponíveis e foto ao vivo", async () => {
  const panel = await readFile(
    new URL("../src/components/time-clock/clock-panel.tsx", import.meta.url),
    "utf8",
  );
  const livePhoto = await readFile(
    new URL("../src/components/time-clock/live-photo.tsx", import.meta.url),
    "utf8",
  );
  assert.match(panel, /sequence\.available/);
  assert.match(panel, /TimeClockLivePhoto/);
  assert.doesNotMatch(panel, /PhotoCapture/);
  assert.match(livePhoto, /capture="user"/);
  assert.doesNotMatch(livePhoto, /capture="environment"/);
  assert.match(livePhoto, /getUserMedia/);
});
