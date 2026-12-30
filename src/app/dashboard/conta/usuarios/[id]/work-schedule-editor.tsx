"use client";

import { useMemo, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import {
  calculateDayWorkMinutes,
  calculateWeeklyWorkMinutes,
  copyScheduleToBusinessDays,
  defaultWorkingDayTemplate,
  formatDurationMinutes,
  hydrateWorkSchedule,
  validateWorkScheduleDays,
  workScheduleBreakOptions,
  workScheduleWeekdayLabels,
  type WorkScheduleDay,
  type WorkScheduleRow,
  type WorkScheduleWeekday,
} from "@/lib/time-clock/work-schedule";
import { saveMemberWorkSchedule } from "../actions";

export function WorkScheduleEditor({
  userId,
  initialRows,
}: {
  userId: string;
  initialRows: WorkScheduleRow[];
}) {
  const initial = useMemo(
    () => hydrateWorkSchedule(initialRows),
    [initialRows],
  );
  const [days, setDays] = useState<WorkScheduleDay[]>(() => initial.days);
  const [clientError, setClientError] = useState<string | null>(null);

  const weeklyMinutes = useMemo(() => calculateWeeklyWorkMinutes(days), [days]);
  const workingDaysCount = useMemo(
    () => days.filter((day) => day.works).length,
    [days],
  );
  const validation = useMemo(() => validateWorkScheduleDays(days), [days]);
  const serialized = useMemo(() => JSON.stringify(days), [days]);

  function updateDay(
    weekday: WorkScheduleWeekday,
    updater: (day: WorkScheduleDay) => WorkScheduleDay,
  ) {
    setClientError(null);
    setDays((current) =>
      current.map((day) => (day.weekday === weekday ? updater(day) : day)),
    );
  }

  function toggleDay(weekday: WorkScheduleWeekday) {
    updateDay(weekday, (day) => {
      if (day.works) {
        return {
          ...day,
          works: false,
          startTime: null,
          endTime: null,
          breakMinutes: 0,
        };
      }
      const reference =
        days.find((item) => item.works && item.startTime && item.endTime) ??
        null;
      return {
        ...day,
        works: true,
        startTime: reference?.startTime ?? defaultWorkingDayTemplate.startTime,
        endTime: reference?.endTime ?? defaultWorkingDayTemplate.endTime,
        breakMinutes:
          reference?.breakMinutes ?? defaultWorkingDayTemplate.breakMinutes,
      };
    });
  }

  function handleCopyBusinessDays() {
    setClientError(null);
    setDays((current) => copyScheduleToBusinessDays(current, 1));
  }

  return (
    <section className="panel panel-inset account-panel">
      <div className="work-schedule-header">
        <div>
          <h2>Jornada de trabalho</h2>
          <p className="muted work-schedule-subtitle">
            {initial.configured
              ? "O lembrete de ponto aparece apenas nos dias de trabalho."
              : "Ainda não configurada. Enquanto não salvar, o lembrete de ponto aparece todos os dias."}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary work-schedule-copy-btn"
          onClick={handleCopyBusinessDays}
        >
          Copiar para dias úteis
        </button>
      </div>

      <form
        action={saveMemberWorkSchedule}
        className="work-schedule-form"
        onSubmit={(event) => {
          if (!validation.ok) {
            event.preventDefault();
            setClientError(validation.error);
          }
        }}
      >
        <input type="hidden" name="user_id" value={userId} />
        <input type="hidden" name="schedule_json" value={serialized} />

        <div className="work-schedule-list" role="list">
          {days.map((day) => {
            const label = workScheduleWeekdayLabels[day.weekday];
            const dayMinutes = calculateDayWorkMinutes(day);
            const hasCustomBreak =
              day.works &&
              !workScheduleBreakOptions.some(
                (option) => option.minutes === day.breakMinutes,
              );
            const dayInvalid = day.works && dayMinutes <= 0;

            return (
              <div
                key={day.weekday}
                role="listitem"
                className={`work-schedule-row${day.works ? "" : " is-off"}${dayInvalid ? " is-invalid" : ""}`}
              >
                <div className="work-schedule-day-head">
                  <span className="work-schedule-day-name">{label.full}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={day.works}
                    aria-label={`${label.full}: ${day.works ? "Trabalha" : "Folga"}`}
                    className={`work-schedule-switch${day.works ? " is-on" : ""}`}
                    onClick={() => toggleDay(day.weekday)}
                  >
                    <span
                      className="work-schedule-switch-track"
                      aria-hidden="true"
                    >
                      <span className="work-schedule-switch-thumb" />
                    </span>
                    <span className="work-schedule-switch-label">
                      {day.works ? "Trabalha" : "Folga"}
                    </span>
                  </button>
                </div>

                {day.works ? (
                  <div className="work-schedule-fields">
                    <label className="work-schedule-field">
                      <span>Entrada</span>
                      <input
                        type="time"
                        value={day.startTime ?? ""}
                        onChange={(event) =>
                          updateDay(day.weekday, (current) => ({
                            ...current,
                            startTime: event.target.value,
                          }))
                        }
                        required
                      />
                    </label>
                    <label className="work-schedule-field">
                      <span>Saída</span>
                      <input
                        type="time"
                        value={day.endTime ?? ""}
                        onChange={(event) =>
                          updateDay(day.weekday, (current) => ({
                            ...current,
                            endTime: event.target.value,
                          }))
                        }
                        required
                      />
                    </label>
                    <label className="work-schedule-field">
                      <span>Intervalo</span>
                      <select
                        value={String(day.breakMinutes)}
                        onChange={(event) =>
                          updateDay(day.weekday, (current) => ({
                            ...current,
                            breakMinutes: Number(event.target.value),
                          }))
                        }
                      >
                        {workScheduleBreakOptions.map((option) => (
                          <option key={option.minutes} value={option.minutes}>
                            {option.label}
                          </option>
                        ))}
                        {hasCustomBreak && (
                          <option value={day.breakMinutes}>
                            {formatDurationMinutes(day.breakMinutes)}
                          </option>
                        )}
                      </select>
                    </label>
                    <div
                      className={`work-schedule-day-total${dayInvalid ? " is-invalid" : ""}`}
                      aria-label={`Carga de ${label.full}`}
                    >
                      {dayInvalid
                        ? "Inválido"
                        : formatDurationMinutes(dayMinutes)}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {(clientError || !validation.ok) && (
          <p className="account-error work-schedule-error" role="alert">
            {clientError ?? (!validation.ok ? validation.error : "")}
          </p>
        )}

        <div className="work-schedule-footer">
          <div className="work-schedule-summary">
            <strong>
              Total semanal: {formatDurationMinutes(weeklyMinutes)}
            </strong>
            <span className="muted">
              {workingDaysCount === 0
                ? "Nenhum dia de trabalho"
                : workingDaysCount === 1
                  ? "1 dia de trabalho"
                  : `${workingDaysCount} dias de trabalho`}
            </span>
          </div>
          <SubmitButton disabled={!validation.ok}>Salvar jornada</SubmitButton>
        </div>
      </form>
    </section>
  );
}
