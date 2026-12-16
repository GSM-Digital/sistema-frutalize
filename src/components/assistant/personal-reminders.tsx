"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from "react";
import {
  reminderDeliveryChanged,
  reminderEndpoint,
  reminderTimeZone,
  type ReminderDraft,
  type ReminderOverview,
} from "@/lib/agent/reminders";

type Reminder = ReminderOverview["reminders"][number];
type Editor = { id: string; draft: ReminderDraft; edit: boolean };
export type ReminderPanel = {
  review: (id: string, draft: ReminderDraft) => void;
};

const weekdays = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const dateTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: reminderTimeZone,
  dateStyle: "short",
  timeStyle: "short",
});
const localDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: reminderTimeZone,
  dateStyle: "short",
});
const empty = { reminders: [], deliveries: [], unread: 0, checkedAt: "" };

function scheduleLabel(reminder: Reminder) {
  const time = reminder.local_time.slice(0, 5);
  if (!reminder.weekdays.length)
    return `${reminder.starts_on.split("-").reverse().join("/")} às ${time}`;
  const days =
    reminder.weekdays.length === 7
      ? "Todos os dias"
      : reminder.weekdays.map((day) => weekdays[day - 1]).join(", ");
  return `${days} às ${time}`;
}

function ReminderEditor({
  editor,
  busy,
  onSave,
  onBack,
}: {
  editor: Editor;
  busy: boolean;
  onSave: (draft: ReminderDraft) => void;
  onBack: () => void;
}) {
  const draft = editor.draft;
  const [repeat, setRepeat] = useState(
    draft.weekdays.length === 7
      ? "daily"
      : draft.weekdays.length
        ? "weekly"
        : "once",
  );
  const [days, setDays] = useState(draft.weekdays);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    onSave({
      title: String(values.get("title")),
      startsOn: String(values.get("startsOn")),
      localTime: String(values.get("localTime")),
      weekdays:
        repeat === "daily"
          ? [1, 2, 3, 4, 5, 6, 7]
          : repeat === "weekly"
            ? days
            : [],
    });
  }

  return (
    <form className="grid gap-3" onSubmit={submit}>
      <label className="field grid gap-1 text-sm font-medium">
        O que você quer lembrar?
        <input
          name="title"
          maxLength={300}
          defaultValue={draft.title}
          required
        />
      </label>
      <label className="field grid gap-1 text-sm font-medium">
        Repetição
        <select
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
        >
          <option value="once">Uma vez</option>
          <option value="daily">Todo dia</option>
          <option value="weekly">Dias da semana</option>
        </select>
      </label>
      {repeat === "weekly" && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-1 text-sm font-medium">Dias da semana</legend>
          {weekdays.map((label, index) => {
            const day = index + 1;
            return (
              <label
                className="flex min-h-9 items-center gap-1 rounded-lg border border-line px-2 text-sm"
                key={day}
              >
                <input
                  type="checkbox"
                  checked={days.includes(day)}
                  onChange={({ target }) =>
                    setDays((current) =>
                      target.checked
                        ? [...current, day]
                        : current.filter((value) => value !== day),
                    )
                  }
                />
                {label}
              </label>
            );
          })}
        </fieldset>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="field grid min-w-0 gap-1 text-sm font-medium">
          {repeat === "once" ? "Data" : "A partir de"}
          <input
            name="startsOn"
            type="date"
            defaultValue={draft.startsOn}
            required
          />
        </label>
        <label className="field grid min-w-0 gap-1 text-sm font-medium">
          Horário de Brasília
          <input
            name="localTime"
            type="time"
            defaultValue={draft.localTime}
            required
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          className="btn btn-primary"
          disabled={busy || (repeat === "weekly" && !days.length)}
        >
          {busy ? "Salvando…" : "Salvar lembrete"}
        </button>
        <button
          className="btn btn-secondary"
          type="button"
          disabled={busy}
          onClick={onBack}
        >
          Voltar
        </button>
      </div>
    </form>
  );
}

export function PersonalReminders({ ref }: { ref: Ref<ReminderPanel> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const mutating = useRef(false);
  const [overview, setOverview] = useState<ReminderOverview>(empty);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [showAlerts, setShowAlerts] = useState(false);
  const [saved, setSaved] = useState("");

  const refresh = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const response = await fetch(reminderEndpoint, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const data = (await response.json()) as ReminderOverview;
      if (!controller.signal.aborted) {
        setOverview(data);
        setLoadError("");
      }
    } catch {
      if (!controller.signal.aborted)
        setLoadError("Não foi possível carregar suas rotinas.");
    } finally {
      if (!controller.signal.aborted) setLoaded(true);
    }
  }, []);

  useEffect(() => {
    function check() {
      if (document.visibilityState === "visible") void refresh();
    }
    check();
    const timer = window.setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener(reminderDeliveryChanged, check);
    return () => {
      pending.current?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener(reminderDeliveryChanged, check);
    };
  }, [refresh]);

  function show(alerts: boolean) {
    setShowAlerts(alerts);
    setError("");
    setSaved("");
    if (!dialog.current?.open) dialog.current?.showModal();
    void refresh();
  }

  useImperativeHandle(ref, () => ({
    review(id, draft) {
      setEditor({ id, draft, edit: false });
      show(false);
    },
  }));

  async function change(
    method: "POST" | "PATCH",
    body: object,
    success: string,
  ) {
    if (mutating.current) return;
    mutating.current = true;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const response = await fetch(reminderEndpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? "Não foi possível salvar.");
      }
      setEditor(null);
      setSaved(success);
      if ("action" in body && body.action === "read")
        window.dispatchEvent(new Event(reminderDeliveryChanged));
      else await refresh();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Não foi possível salvar.",
      );
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  }

  const checkedAt = Date.parse(overview.checkedAt);
  const latest = overview.deliveries.find(
    (delivery) =>
      !delivery.read_at &&
      (!delivery.snoozed_until ||
        Date.parse(delivery.snoozed_until) <= checkedAt),
  );

  return (
    <>
      <button
        className="text-link text-sm"
        type="button"
        onClick={() => show(overview.unread > 0)}
      >
        Minhas rotinas{overview.unread > 0 && ` (${overview.unread})`}
      </button>
      {latest && (
        <button
          type="button"
          className="badge badge-green"
          title={latest.title}
          onClick={() => show(true)}
        >
          <span className="max-w-44 truncate" role="status">
            {latest.birthday_on ? "Aniversário" : "Lembrete"} · {latest.title}
          </span>
        </button>
      )}
      <dialog
        ref={dialog}
        className="assistant-reminder-dialog panel panel-inset"
        aria-labelledby="assistant-reminder-title"
        onClose={() => setEditor(null)}
        onCancel={(event) => {
          if (mutating.current) event.preventDefault();
        }}
      >
        <header className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-xl font-semibold" id="assistant-reminder-title">
            {editor
              ? editor.edit
                ? "Editar lembrete"
                : "Novo lembrete"
              : "Minhas rotinas"}
          </h2>
          <button
            className="btn btn-secondary"
            type="button"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            Fechar
          </button>
        </header>
        {error && (
          <p className="mb-3 text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        {saved && (
          <p className="mb-3 text-sm text-brand" role="status">
            {saved}
          </p>
        )}
        {editor ? (
          <ReminderEditor
            key={editor.id}
            editor={editor}
            busy={busy}
            onBack={() => {
              setEditor(null);
              setError("");
            }}
            onSave={(draft) =>
              void change(
                editor.edit ? "PATCH" : "POST",
                { action: "edit", id: editor.id, ...draft },
                "Lembrete salvo.",
              )
            }
          />
        ) : (
          <div className="grid gap-4">
            <div className="flex flex-wrap gap-2">
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => {
                  setEditor({
                    id: crypto.randomUUID(),
                    edit: false,
                    draft: {
                      title: "",
                      startsOn: localDate.format(new Date()),
                      localTime: "",
                      weekdays: [],
                    },
                  });
                  setSaved("");
                }}
              >
                Criar lembrete
              </button>
              <button
                className="btn btn-secondary"
                type="button"
                aria-pressed={showAlerts}
                onClick={() => setShowAlerts(!showAlerts)}
              >
                {showAlerts
                  ? "Ver horários"
                  : `Ver avisos${overview.unread ? ` (${overview.unread})` : ""}`}
              </button>
            </div>
            {loadError && (
              <p role="alert" className="text-sm text-danger">
                {loadError}
              </p>
            )}
            {!loaded && (
              <p className="muted text-sm" role="status">
                Carregando rotinas…
              </p>
            )}
            {showAlerts ? (
              <section aria-label="Avisos recebidos" className="grid gap-2">
                {overview.unread > 0 && (
                  <button
                    className="text-link justify-self-start text-sm"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void change(
                        "PATCH",
                        { action: "read" },
                        "Avisos marcados como lidos.",
                      )
                    }
                  >
                    Marcar todos como lidos
                  </button>
                )}
                {loaded && !loadError && !overview.deliveries.length && (
                  <p className="muted text-sm">Nenhum aviso recebido.</p>
                )}
                {overview.deliveries.map((delivery) => (
                  <article
                    key={delivery.id}
                    className="rounded-lg border border-line p-3"
                  >
                    <p className="wrap-anywhere font-medium">
                      {delivery.title}
                    </p>
                    <p className="muted text-sm">
                      {dateTime.format(new Date(delivery.scheduled_for))}
                      {delivery.read_at
                        ? " · Lido"
                        : delivery.snoozed_until &&
                            Date.parse(delivery.snoozed_until) > checkedAt
                          ? ` · Adiado para ${dateTime.format(new Date(delivery.snoozed_until))}`
                          : " · Novo"}
                    </p>
                    {!delivery.read_at && (
                      <button
                        className="text-link mt-2 text-sm"
                        type="button"
                        disabled={busy}
                        aria-label={`Marcar como lido: ${delivery.title}`}
                        onClick={() =>
                          void change(
                            "PATCH",
                            { action: "read", id: delivery.id },
                            "Aviso marcado como lido.",
                          )
                        }
                      >
                        Marcar como lido
                      </button>
                    )}
                  </article>
                ))}
              </section>
            ) : (
              <section
                aria-label="Lembretes configurados"
                className="grid gap-2"
              >
                {loaded && !loadError && !overview.reminders.length && (
                  <p className="muted text-sm">Você ainda não tem lembretes.</p>
                )}
                {overview.reminders.map((reminder) => (
                  <article
                    key={reminder.id}
                    className="grid min-w-0 gap-2 rounded-lg border border-line p-3"
                  >
                    <div>
                      <p className="wrap-anywhere font-medium">
                        {reminder.title}
                      </p>
                      <p className="muted text-sm">{scheduleLabel(reminder)}</p>
                      <p className="muted text-sm">
                        {reminder.status === "completed"
                          ? "Concluído"
                          : reminder.status === "paused"
                            ? "Pausado"
                            : reminder.next_run_at &&
                              `Próximo aviso em ${dateTime.format(new Date(reminder.next_run_at))}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                      {reminder.status !== "completed" && (
                        <>
                          <button
                            className="text-link"
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setError("");
                              setSaved("");
                              setEditor({
                                id: reminder.id,
                                edit: true,
                                draft: {
                                  title: reminder.title,
                                  startsOn: reminder.starts_on,
                                  localTime: reminder.local_time.slice(0, 5),
                                  weekdays: reminder.weekdays,
                                },
                              });
                            }}
                          >
                            Editar
                          </button>
                          <button
                            className="text-link"
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              const pause = reminder.status === "scheduled";
                              void change(
                                "PATCH",
                                {
                                  action: pause ? "pause" : "resume",
                                  id: reminder.id,
                                },
                                pause
                                  ? "Lembrete pausado."
                                  : "Lembrete retomado.",
                              );
                            }}
                          >
                            {reminder.status === "scheduled"
                              ? "Pausar"
                              : "Retomar"}
                          </button>
                        </>
                      )}
                      <button
                        className="text-link"
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm("Excluir este lembrete?"))
                            void change(
                              "PATCH",
                              { action: "remove", id: reminder.id },
                              "Lembrete excluído.",
                            );
                        }}
                      >
                        Excluir
                      </button>
                    </div>
                  </article>
                ))}
              </section>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
