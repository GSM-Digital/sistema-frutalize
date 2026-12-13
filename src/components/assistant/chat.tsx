"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "@/components/inventory/icon";
import {
  buildUserMessage,
  cancelAction,
  confirmAction,
  sendAgentMessage,
  type AgentAction,
  type AgentWireMessage,
} from "@/lib/agent-client";
import {
  attachmentKind,
  resolveType,
  validateAttachments,
} from "@/lib/attachments";
import { formatDuration } from "@/lib/voice";
import { useVoice } from "./use-voice";

type Attachment = { id: string; file: File };
type Turn = {
  id: string;
  prompt: string;
  files: string[];
  reply: string;
  actions: AgentAction[];
  error?: string;
};

const actionLabels = {
  pending: "Aguardando confirmação",
  confirmed: "Confirmada",
  cancelled: "Cancelada",
  failed: "Falhou",
};

function ActionCard({ action }: { action: AgentAction }) {
  const [current, setCurrent] = useState(action);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const resolving = useRef(false);

  async function resolve(verb: "confirm" | "cancel") {
    if (!current.actionId || resolving.current) return;
    resolving.current = true;
    setBusy(true);
    const result =
      verb === "confirm"
        ? await confirmAction(
            current.actionId,
            current.card.needsPin ? pin : undefined,
          )
        : await cancelAction(current.actionId);
    setCurrent({ ...current, status: result.status, error: result.error });
    setPin("");
    resolving.current = false;
    setBusy(false);
  }

  return (
    <div className="panel p-3">
      <h3 className="font-semibold">{current.card.title}</h3>
      <dl className="my-2 space-y-1 text-sm">
        {current.card.lines.map(({ label, value }, index) => (
          <div className="flex flex-wrap gap-x-2" key={index}>
            <dt className="muted">{label}</dt>
            <dd className="break-all">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm font-medium" aria-live="polite">
        {actionLabels[current.status]}
      </p>
      {current.error && (
        <p className="mt-2 text-sm text-danger" role="alert">
          {current.error}
        </p>
      )}
      {current.status === "pending" && current.actionId && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void resolve("confirm");
          }}
        >
          {current.card.needsPin && (
            <label className="grid gap-1 text-sm">
              PIN do operador
              <input
                className="rounded-md border border-line bg-surface p-2"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                pattern="[0-9]{4}"
                maxLength={4}
                size={8}
                value={pin}
                onChange={(event) => setPin(event.target.value)}
                required
                disabled={busy}
              />
            </label>
          )}
          <button className="btn btn-primary" disabled={busy} type="submit">
            Confirmar
          </button>
          <button
            className="btn btn-secondary"
            disabled={busy}
            type="button"
            onClick={() => void resolve("cancel")}
          >
            Cancelar
          </button>
        </form>
      )}
    </div>
  );
}

function AttachmentPreview({ file }: { file: File }) {
  const kind = attachmentKind(resolveType(file));
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (kind !== "image") return;
    const objectUrl = URL.createObjectURL(file);
    // The preview URL is tied to this mounted attachment.
    const frame = requestAnimationFrame(() => setUrl(objectUrl));
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(objectUrl);
    };
  }, [file, kind]);

  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- Local Blob URL.
      <img className="size-8 shrink-0 rounded object-cover" src={url} alt="" />
    );
  }
  return <Icon name={kind === "audio" ? "mic" : "file"} size={18} />;
}

export function AssistantChat() {
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachmentErrors, setAttachmentErrors] = useState<string[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [sending, setSending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const sessionId = useRef<string | null>(null);
  const history = useRef<AgentWireMessage[]>([]);

  function addAttachments(files: File[]) {
    const { accepted, errors } = validateAttachments(
      attachments.map(({ file }) => file),
      files,
    );
    setAttachments([
      ...attachments,
      ...accepted.map((file) => ({ id: crypto.randomUUID(), file })),
    ]);
    setAttachmentErrors(errors);
  }

  const voice = useVoice(
    (file) => addAttachments([file]),
    (text) =>
      setDraft((previous) =>
        [previous.trimEnd(), text].filter(Boolean).join(" ").slice(0, 8000),
      ),
  );

  useEffect(() => () => request.current?.abort(), []);

  function scrollToLatest() {
    const area = transcript.current;
    if (area) area.scrollTop = area.scrollHeight;
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      request.current ||
      voice.status !== "idle" ||
      (!draft.trim() && !attachments.length)
    )
      return;

    const controller = new AbortController();
    request.current = controller;
    const files = attachments.map(({ file }) => file);
    const id = crypto.randomUUID();
    const user = buildUserMessage(id, draft, files);
    const messages = [...history.current, user].slice(-20);
    setTurns((previous) => [
      ...previous,
      {
        id,
        prompt: draft.trim(),
        files: files.map(({ name }) => name),
        reply: "",
        actions: [],
      },
    ]);
    setAttachmentErrors([]);
    setSending(true);

    function updateTurn(update: (turn: Turn) => Turn) {
      setTurns((previous) =>
        previous.map((turn) => (turn.id === id ? update(turn) : turn)),
      );
    }

    try {
      const result = await sendAgentMessage(
        { messages, sessionId: sessionId.current, signal: controller.signal },
        {
          onSession: (id) => {
            sessionId.current = id;
          },
          onText: (reply) => updateTurn((turn) => ({ ...turn, reply })),
          onAction: (action) =>
            updateTurn((turn) => ({
              ...turn,
              actions: [
                ...turn.actions.filter(({ key }) => key !== action.key),
                action,
              ],
            })),
        },
      );
      history.current = result.text
        ? [
            ...messages,
            {
              id: crypto.randomUUID(),
              role: "assistant",
              parts: [{ type: "text", text: result.text }],
            },
          ]
        : messages;
      setDraft("");
      setAttachments([]);
    } catch (error) {
      if (!controller.signal.aborted) {
        const message =
          error instanceof Error
            ? error.message
            : "Não foi possível falar com o assistente.";
        updateTurn((turn) => ({ ...turn, error: message }));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setSending(false);
    }
  }

  useEffect(scrollToLatest, [turns, sending]);

  const recording = voice.status === "recording";
  const fileControlsDisabled = sending || voice.status !== "idle";

  return (
    <section
      className="mx-auto grid w-full max-w-4xl gap-4"
      aria-labelledby="assistant-title"
    >
      <h1
        id="assistant-title"
        className="flex items-center gap-2 text-2xl font-semibold"
      >
        <Icon name="bot" size={26} /> Assistente
      </h1>
      <div className="panel flex min-h-[22rem] min-w-0 flex-col overflow-hidden">
        <div
          ref={transcript}
          className="flex max-h-[52dvh] min-h-40 flex-1 flex-col gap-4 overflow-y-auto p-3 sm:p-5"
          role="log"
          aria-label="Conversa"
        >
          {!turns.length && (
            <p className="muted">
              Como posso ajudar com a rotina da Frutalize?
            </p>
          )}
          {turns.map((turn) => (
            <div key={turn.id} className="grid min-w-0 gap-2">
              <div className="ml-auto max-w-[90%] rounded-xl border border-line bg-background px-3 py-2">
                <p className="text-xs font-semibold text-brand">Você</p>
                {turn.prompt && (
                  <p className="whitespace-pre-wrap wrap-anywhere">
                    {turn.prompt}
                  </p>
                )}
                {turn.files.length > 0 && (
                  <ul className="mt-1 text-sm wrap-anywhere">
                    {turn.files.map((name, index) => (
                      <li key={index}>{name}</li>
                    ))}
                  </ul>
                )}
              </div>
              {(turn.reply || turn.actions.length > 0) && (
                <div className="grid min-w-0 gap-2 rounded-xl border border-line px-3 py-2">
                  <p className="text-xs font-semibold text-brand">Assistente</p>
                  {turn.reply && (
                    <p className="whitespace-pre-wrap wrap-anywhere">
                      {turn.reply}
                    </p>
                  )}
                  {turn.actions.map((action) => (
                    <ActionCard key={action.key} action={action} />
                  ))}
                </div>
              )}
              {turn.error && (
                <p className="text-sm text-danger" role="alert">
                  {turn.error}
                </p>
              )}
            </div>
          ))}
          {sending && (
            <p className="muted text-sm" role="status">
              Assistente respondendo…
            </p>
          )}
        </div>
        <form
          onSubmit={send}
          className="grid gap-2 border-t border-line p-3 sm:p-4"
        >
          {attachments.length > 0 && (
            <ul
              className="flex flex-wrap gap-2"
              aria-label="Anexos selecionados"
            >
              {attachments.map(({ id, file }) => (
                <li
                  key={id}
                  className="flex max-w-full min-w-0 items-center gap-2 rounded-lg border border-line px-2 text-sm"
                >
                  <AttachmentPreview file={file} />
                  <span className="truncate" title={file.name}>
                    {file.name}
                  </span>
                  <button
                    type="button"
                    className="grid size-11 shrink-0 place-items-center"
                    aria-label={`Remover ${file.name}`}
                    disabled={fileControlsDisabled}
                    onClick={() => {
                      setAttachments((current) =>
                        current.filter((attachment) => attachment.id !== id),
                      );
                      setAttachmentErrors([]);
                    }}
                  >
                    <Icon name="close" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {attachmentErrors.length > 0 && (
            <ul className="text-sm text-danger" role="alert">
              {attachmentErrors.map((error, index) => (
                <li key={index}>{error}</li>
              ))}
            </ul>
          )}
          {voice.notice && (
            <p className="muted text-sm" role="status">
              {voice.notice}
            </p>
          )}
          {recording && (
            <p className="flex items-center gap-2 text-sm font-medium text-danger">
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-current motion-safe:animate-pulse"
              />
              Gravando{" "}
              <span className="tabular-nums">
                {formatDuration(voice.seconds)}
              </span>
            </p>
          )}
          <label className="sr-only" htmlFor="assistant-message">
            Mensagem
          </label>
          <textarea
            id="assistant-message"
            rows={2}
            value={draft}
            maxLength={8000}
            readOnly={sending}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Escreva sua mensagem"
            className="min-w-0 resize-y rounded-lg border border-line bg-background p-3"
          />
          <div className="flex items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              accept="image/*,audio/*,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx"
              onChange={(event) => {
                addAttachments(Array.from(event.currentTarget.files ?? []));
                event.currentTarget.value = "";
              }}
            />
            <button
              className="btn btn-secondary"
              type="button"
              title="Anexar arquivos"
              aria-label="Anexar arquivos (até 5 de 10 MB)"
              disabled={fileControlsDisabled}
              onClick={() => fileInput.current?.click()}
            >
              <Icon name="paperclip" size={19} />
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              title={recording ? "Parar gravação" : "Gravar áudio"}
              aria-label={recording ? "Parar gravação" : "Gravar áudio"}
              disabled={
                sending ||
                voice.status === "starting" ||
                voice.status === "stopping"
              }
              onClick={recording ? voice.stop : () => void voice.start()}
            >
              <Icon name={recording ? "stop" : "mic"} size={19} />
            </button>
            {voice.status === "starting" && (
              <span className="muted text-xs" role="status">
                Abrindo microfone…
              </span>
            )}
            {voice.status === "stopping" && (
              <span className="muted text-xs" role="status">
                Finalizando áudio…
              </span>
            )}
            <button
              className="btn btn-primary ml-auto"
              type="submit"
              disabled={
                fileControlsDisabled || (!draft.trim() && !attachments.length)
              }
            >
              <Icon name="send" size={18} /> Enviar
            </button>
          </div>
          {attachments.length > 0 && (
            <p className="muted text-xs">
              O assistente recebe apenas nome, tipo e tamanho dos anexos.
            </p>
          )}
        </form>
      </div>
    </section>
  );
}
