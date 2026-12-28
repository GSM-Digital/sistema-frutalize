import {
  timeClockEntryLabels,
  timeClockEntryTypes,
  type TimeClockEntryType,
} from "@/lib/time-clock/geo";
import {
  addSaoPauloCalendarDays,
  saoPauloDate,
  saoPauloDayRange,
} from "@/lib/time-clock/reminder";

/**
 * Turno e sequência do ponto.
 *
 * Premissas:
 * - O dia civil é America/Sao_Paulo (UTC−3, sem horário de verão).
 * - Cada tipo de batida vale no máximo uma vez por turno.
 * - A sequência sugerida é Entrada → Saída intervalo → Volta intervalo → Saída.
 * - Depois da Entrada, a Saída do dia pode ser registrada sem intervalo.
 * - Depois da Saída intervalo, a Saída do dia pode ser registrada sem a volta.
 * - Turno que cruza a meia-noite: se o dia civil anterior tiver Entrada sem
 *   Saída, as batidas seguintes (já no dia novo) continuam esse turno até a
 *   Saída. Depois de encerrar o turno noturno, um novo turno pode começar no
 *   mesmo dia civil. A continuação olha só o dia civil imediatamente anterior.
 */

export type TimeClockPunch = {
  entry_type: TimeClockEntryType;
  recorded_at: string;
};

export type TimeClockSequenceState = {
  done: TimeClockEntryType[];
  available: TimeClockEntryType[];
  suggested: TimeClockEntryType | null;
  closed: boolean;
};

export type TimeClockActiveShift = {
  date: string;
  overnightContinuation: boolean;
  punches: TimeClockPunch[];
};

export function isTimeClockEntryType(
  value: string,
): value is TimeClockEntryType {
  return (timeClockEntryTypes as readonly string[]).includes(value);
}

export function punchesOnSaoPauloDate(
  punches: readonly TimeClockPunch[],
  dateYmd: string,
): TimeClockPunch[] {
  const { startIso, endIso } = saoPauloDayRange(dateYmd);
  return punches
    .filter(
      (punch) => punch.recorded_at >= startIso && punch.recorded_at < endIso,
    )
    .slice()
    .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
}

function uniqueTypes(punches: readonly TimeClockPunch[]): TimeClockEntryType[] {
  const seen = new Set<TimeClockEntryType>();
  const types: TimeClockEntryType[] = [];
  for (const punch of punches) {
    if (!isTimeClockEntryType(punch.entry_type) || seen.has(punch.entry_type))
      continue;
    seen.add(punch.entry_type);
    types.push(punch.entry_type);
  }
  return types;
}

function isOpenShift(punches: readonly TimeClockPunch[]) {
  const types = uniqueTypes(punches);
  return types.includes("entrada") && !types.includes("saida");
}

export function resolveActiveTimeClockShift(
  punches: readonly TimeClockPunch[],
  now: Date = new Date(),
): TimeClockActiveShift {
  const today = saoPauloDate(now);
  const yesterday = addSaoPauloCalendarDays(today, -1);
  const yesterdayPunches = punchesOnSaoPauloDate(punches, yesterday);
  const todayPunches = punchesOnSaoPauloDate(punches, today);

  if (isOpenShift(yesterdayPunches)) {
    const combined = [...yesterdayPunches, ...todayPunches];
    const close = combined.find((punch) => punch.entry_type === "saida");
    if (close) {
      return {
        date: today,
        overnightContinuation: false,
        punches: todayPunches.filter(
          (punch) => punch.recorded_at > close.recorded_at,
        ),
      };
    }
    return {
      date: today,
      overnightContinuation: true,
      punches: combined,
    };
  }

  return {
    date: today,
    overnightContinuation: false,
    punches: todayPunches,
  };
}

export function timeClockSequenceState(
  doneTypes: readonly TimeClockEntryType[],
): TimeClockSequenceState {
  const done = uniqueTypes(
    doneTypes.map((entry_type) => ({
      entry_type,
      recorded_at: "",
    })),
  );
  if (done.includes("saida")) {
    return { done, available: [], suggested: null, closed: true };
  }
  if (!done.includes("entrada")) {
    return {
      done,
      available: ["entrada"],
      suggested: "entrada",
      closed: false,
    };
  }
  if (!done.includes("saida_intervalo")) {
    return {
      done,
      available: ["saida_intervalo", "saida"],
      suggested: "saida_intervalo",
      closed: false,
    };
  }
  if (!done.includes("volta_intervalo")) {
    return {
      done,
      available: ["volta_intervalo", "saida"],
      suggested: "volta_intervalo",
      closed: false,
    };
  }
  return {
    done,
    available: ["saida"],
    suggested: "saida",
    closed: false,
  };
}

export function validateTimeClockPunch(
  doneTypes: readonly TimeClockEntryType[],
  nextType: string,
):
  { ok: true; entryType: TimeClockEntryType } | { ok: false; message: string } {
  if (!isTimeClockEntryType(nextType)) {
    return { ok: false, message: "Selecione o tipo da batida." };
  }
  const state = timeClockSequenceState(doneTypes);
  if (state.closed) {
    return {
      ok: false,
      message:
        "As batidas de hoje já foram concluídas. Não é possível registrar outro ponto neste turno.",
    };
  }
  if (state.done.includes(nextType)) {
    return {
      ok: false,
      message: `${timeClockEntryLabels[nextType]} já foi registrada neste turno. Essa batida não pode ser repetida hoje.`,
    };
  }
  if (!state.available.includes(nextType)) {
    if (!state.done.includes("entrada")) {
      return {
        ok: false,
        message: "Registre a entrada antes das outras batidas.",
      };
    }
    if (nextType === "volta_intervalo") {
      return {
        ok: false,
        message: "Registre a saída do intervalo antes da volta do intervalo.",
      };
    }
    const suggested = state.suggested
      ? ` A próxima batida sugerida é ${timeClockEntryLabels[state.suggested]}.`
      : "";
    return {
      ok: false,
      message: `Esta batida não está disponível agora.${suggested}`,
    };
  }
  return { ok: true, entryType: nextType };
}

export function timeClockShiftRange(now: Date = new Date()) {
  const today = saoPauloDate(now);
  const yesterday = addSaoPauloCalendarDays(today, -1);
  return {
    today,
    yesterday,
    startIso: saoPauloDayRange(yesterday).startIso,
    endIso: saoPauloDayRange(today).endIso,
  };
}
