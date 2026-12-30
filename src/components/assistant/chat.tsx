"use client";

import Link from "next/link";
import { productionBoardArea } from "@/lib/navigation";
import { logout } from "@/app/dashboard/actions";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Icon } from "@/components/inventory/icon";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { LaborProgress } from "@/components/feedback/labor-progress";
import { ConversationSkeleton } from "@/components/feedback/skeleton";
import type { ReminderDraft } from "@/lib/agent/reminders";
import {
  buildUserMessage,
  cancelAction,
  confirmAction,
  publishCodeDraft,
  sendAgentMessage,
  type AgentAction,
  type AgentWireMessage,
} from "@/lib/agent-client";
import {
  attachmentKind,
  clipboardImages,
  isAnalysisImage,
  resolveType,
  validateAttachments,
} from "@/lib/attachments";
import { productionTerminalPaused } from "@/lib/production/status";
import { formatDuration } from "@/lib/voice";
import { PersonalReminders, type ReminderPanel } from "./personal-reminders";
import { ReplyMarkdown } from "./reply-markdown";
import { useVoice } from "./use-voice";

type Attachment = { id: string; file: File };
type StoredMessage = {
  id: string;
  role: "user" | "assistant" | "tool";
  content: { text?: string; standalone?: boolean };
  created_at: string;
};
type ConversationPage = {
  sessionId: string | null;
  messages: StoredMessage[];
  hasMore: boolean;
  nextBefore: string | null;
};
type Turn = {
  id: string;
  createdAt: string;
  replyAt?: string;
  prompt: string;
  files: string[];
  reply: string;
  actions: AgentAction[];
  reminders?: { key: string; id: string; draft: ReminderDraft }[];
  error?: string;
};

const dayFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "full",
});
const timeFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
});

function restoreMessages(messages: StoredMessage[]) {
  const turns: Turn[] = [];
  const wire: AgentWireMessage[] = [];
  for (const message of messages) {
    const text = message.content?.text ?? "";
    if (message.role === "user") {
      turns.push({
        id: message.id,
        createdAt: message.created_at,
        prompt: text,
        files: [],
        reply: "",
        actions: [],
      });
      wire.push({
        id: message.id,
        role: "user",
        parts: [{ type: "text", text }],
      });
    } else if (message.role === "assistant") {
      const last = turns.at(-1);
      if (last && !last.reply && !message.content?.standalone) {
        last.reply = text;
        last.replyAt = message.created_at;
      } else {
        turns.push({
          id: message.id,
          createdAt: message.created_at,
          prompt: "",
          files: [],
          reply: text,
          replyAt: message.created_at,
          actions: [],
        });
      }
      wire.push({
        id: message.id,
        role: "assistant",
        parts: [{ type: "text", text }],
      });
    }
  }
  return { turns, wire };
}

const actionLabels = {
  pending: "Aguardando confirmação",
  confirmed: "Confirmada",
  cancelled: "Cancelada",
  failed: "Falhou",
};

function ActionCard({
  action,
  isAdmin,
}: {
  action: AgentAction;
  isAdmin: boolean;
}) {
  const [current, setCurrent] = useState(action);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const resolving = useRef(false);
  const paused = current.card.needsPin && productionTerminalPaused;

  async function resolve(verb: "confirm" | "cancel") {
    if (
      !current.actionId ||
      resolving.current ||
      (paused && verb === "confirm")
    )
      return;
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
        {paused && current.status === "pending"
          ? "Preparo pelo Assistente em pausa"
          : actionLabels[current.status]}
      </p>
      {current.error && (
        <ErrorAlert
          className="mt-2 text-sm text-danger"
          message={current.error}
          action="executar ação do assistente"
        />
      )}
      {current.status === "pending" && current.actionId && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void resolve("confirm");
          }}
        >
          {paused && isAdmin && (
            <Link href={productionBoardArea.href} className="btn btn-primary">
              Abrir esteira de produção
            </Link>
          )}
          {current.card.needsPin && !paused && (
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
          {!paused && (
            <button className="btn btn-primary" disabled={busy} type="submit">
              Confirmar
            </button>
          )}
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

function CodeDraftCard({ action }: { action: AgentAction }) {
  const publishing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");

  async function publish() {
    if (!action.repositoryProof || publishing.current) return;
    publishing.current = true;
    setBusy(true);
    setError("");
    try {
      setUrl(await publishCodeDraft(action.repositoryProof));
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Não foi possível abrir o pull request.",
      );
    } finally {
      publishing.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="panel min-w-0 p-3">
      <h3 className="font-semibold">{action.card.title}</h3>
      <p className="muted my-2 text-sm">
        Ao confirmar, a mudança será publicada como pull request em rascunho em
        um repositório público. Confira os trechos abaixo antes de publicar.
      </p>
      {action.card.edits?.map(({ path, before, after }, index) => (
        <details
          key={index}
          className="my-2 rounded-lg border border-line p-2 text-sm"
        >
          <summary className="cursor-pointer break-all">{path}</summary>
          <p className="mt-2 font-semibold">Antes</p>
          <pre className="whitespace-pre-wrap wrap-anywhere">{before}</pre>
          <p className="mt-2 font-semibold">Depois</p>
          <pre className="whitespace-pre-wrap wrap-anywhere">
            {after || "(trecho removido)"}
          </pre>
        </details>
      ))}
      {error && (
        <ErrorAlert
          className="text-sm text-danger"
          message={error}
          action="publicar alteração pelo assistente"
        />
      )}
      {url && (
        <Link
          href={url}
          className="text-link text-sm"
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir pull request no GitHub
        </Link>
      )}
      {cancelled && <p className="muted text-sm">Proposta dispensada.</p>}
      {!url && !cancelled && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void publish()}
          >
            {busy ? "Abrindo rascunho…" : "Abrir PR em rascunho"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => setCancelled(true)}
          >
            Dispensar
          </button>
        </div>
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

export function AssistantChat({
  isAdmin,
  inTerminal = false,
  name,
}: {
  isAdmin: boolean;
  inTerminal?: boolean;
  name: string;
}) {
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachmentErrors, setAttachmentErrors] = useState<string[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [sending, setSending] = useState(false);
  const [recoveringReply, setRecoveringReply] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const messageInput = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const reminderPanel = useRef<ReminderPanel>(null);
  const request = useRef<AbortController | null>(null);
  const sessionId = useRef<string | null>(null);
  const history = useRef<AgentWireMessage[]>([]);
  const restoreScroll = useRef<number | null>(null);
  const followLatest = useRef(true);

  async function loadOlderMessages() {
    if (!nextBefore || loadingOlder || request.current) return;
    setLoadingOlder(true);
    try {
      const response = await fetch(
        `/api/agente/conversa?before=${encodeURIComponent(nextBefore)}`,
        { cache: "no-store" },
      );
      if (!response.ok)
        throw new Error("Não foi possível carregar mensagens anteriores.");
      const data = (await response.json()) as ConversationPage;
      const older = restoreMessages(data.messages).turns;
      const area = transcript.current;
      if (area) restoreScroll.current = area.scrollHeight - area.scrollTop;
      setTurns((current) => [...older, ...current]);
      setNextBefore(data.hasMore ? data.nextBefore : null);
    } catch (error) {
      restoreScroll.current = null;
      setHistoryError(
        error instanceof Error ? error.message : "Erro no histórico.",
      );
    } finally {
      setLoadingOlder(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function loadHistory(pendingId?: string) {
      if (pendingId && request.current) {
        setRecoveringReply(false);
        return;
      }
      try {
        const response = await fetch("/api/agente/conversa", {
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Histórico indisponível.");
        const data = (await response.json()) as ConversationPage;
        if (cancelled) return;
        const restored = restoreMessages(data.messages);
        if (pendingId) {
          const recovered = restored.turns.find(
            (turn) => turn.id === pendingId,
          );
          if (recovered?.reply) {
            setTurns((current) =>
              current.map((turn) => (turn.id === pendingId ? recovered : turn)),
            );
          }
        } else {
          sessionId.current = data.sessionId;
          history.current = restored.wire.slice(-20);
          setTurns(restored.turns);
          setNextBefore(data.hasMore ? data.nextBefore : null);
          setLoadingHistory(false);
        }

        // A reload can reach the history before the running request saves its reply.
        const latest = restored.turns.at(-1);
        if (
          latest?.prompt &&
          !latest.reply &&
          (!pendingId || latest.id === pendingId) &&
          !request.current &&
          Date.now() - Date.parse(latest.createdAt) < 70_000
        ) {
          setRecoveringReply(true);
          timer = setTimeout(() => void loadHistory(latest.id), 2_500);
        } else {
          setRecoveringReply(false);
        }
      } catch {
        if (cancelled) return;
        setRecoveringReply(false);
        if (!pendingId) {
          setHistoryError("O histórico não está disponível agora.");
          setLoadingHistory(false);
        }
      }
    }

    void loadHistory();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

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

  const voice = useVoice((text) =>
    setDraft((previous) =>
      [previous.trimEnd(), text].filter(Boolean).join(" ").slice(0, 8000),
    ),
  );

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    const area = transcript.current;
    if (!area) return;
    const observer = new ResizeObserver(() => {
      if (followLatest.current) area.scrollTop = area.scrollHeight;
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const input = messageInput.current;
    const shell = input?.closest<HTMLElement>(".app-shell");
    const viewport = window.visualViewport;
    if (!input || !shell || !viewport) return;

    const mobile = window.matchMedia("(max-width: 1023px)");
    let keyboardOpen = false;
    function syncKeyboard() {
      if (!shell || !viewport) return;
      keyboardOpen =
        mobile.matches &&
        (keyboardOpen || document.activeElement === input) &&
        viewport.scale === 1 &&
        window.innerHeight - viewport.height > 100;
      shell.toggleAttribute("data-assistant-keyboard", keyboardOpen);
      if (!keyboardOpen) return;
      shell.style.setProperty(
        "--assistant-viewport-height",
        `${viewport.height}px`,
      );
      shell.style.setProperty(
        "--assistant-viewport-top",
        `${viewport.offsetTop}px`,
      );
    }

    viewport.addEventListener("resize", syncKeyboard);
    viewport.addEventListener("scroll", syncKeyboard);
    input.addEventListener("focus", syncKeyboard);
    mobile.addEventListener("change", syncKeyboard);
    return () => {
      viewport.removeEventListener("resize", syncKeyboard);
      viewport.removeEventListener("scroll", syncKeyboard);
      input.removeEventListener("focus", syncKeyboard);
      mobile.removeEventListener("change", syncKeyboard);
      shell.removeAttribute("data-assistant-keyboard");
      shell.style.removeProperty("--assistant-viewport-height");
      shell.style.removeProperty("--assistant-viewport-top");
    };
  }, []);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      request.current ||
      loadingHistory ||
      voice.status !== "idle" ||
      (!draft.trim() && !attachments.length)
    )
      return;

    const controller = new AbortController();
    request.current = controller;
    followLatest.current = true;
    const files = attachments.map(({ file }) => file);
    const images = files.filter((file) => isAnalysisImage(resolveType(file)));
    const documents = files.filter(
      (file) => resolveType(file) === "application/pdf",
    );
    const id = crypto.randomUUID();
    const user = buildUserMessage(
      id,
      draft,
      files.filter(
        (file) =>
          !isAnalysisImage(resolveType(file)) &&
          resolveType(file) !== "application/pdf",
      ),
    );
    const messages = [...history.current, user].slice(-20);
    setTurns((previous) => [
      ...previous,
      {
        id,
        createdAt: new Date().toISOString(),
        prompt: draft.trim(),
        files: files.map(({ name }) => name),
        reply: "",
        actions: [],
      },
    ]);
    setDraft("");
    setAttachments([]);
    setAttachmentErrors([]);
    setRecoveringReply(false);
    setSending(true);

    function updateTurn(update: (turn: Turn) => Turn) {
      setTurns((previous) =>
        previous.map((turn) => (turn.id === id ? update(turn) : turn)),
      );
    }

    try {
      const result = await sendAgentMessage(
        {
          messages,
          images,
          documents,
          sessionId: sessionId.current,
          signal: controller.signal,
        },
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
          onReminder: (key, draft) => {
            const id = crypto.randomUUID();
            updateTurn((turn) => ({
              ...turn,
              reminders: [
                ...(turn.reminders ?? []).filter(
                  (reminder) => reminder.key !== key,
                ),
                { key, id, draft },
              ],
            }));
          },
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
      updateTurn((turn) => ({ ...turn, replyAt: new Date().toISOString() }));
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
      setSending(false);
    }
  }

  useLayoutEffect(() => {
    const area = transcript.current;
    if (!area) return;
    if (restoreScroll.current !== null) {
      area.scrollTop = area.scrollHeight - restoreScroll.current;
      restoreScroll.current = null;
    } else if (followLatest.current) {
      area.scrollTop = area.scrollHeight;
    }
  }, [turns, sending, recoveringReply]);

  const recording = voice.status === "recording";
  const transcribing = voice.status === "transcribing";
  const voiceLabel = transcribing
    ? "Transcrevendo ditado"
    : recording
      ? "Concluir ditado"
      : "Ditar mensagem";
  const fileControlsDisabled = sending || voice.status !== "idle";
  const hasImages = attachments.some(({ file }) =>
    isAnalysisImage(resolveType(file)),
  );
  const hasPdf = attachments.some(
    ({ file }) => resolveType(file) === "application/pdf",
  );
  const hasOtherFiles = attachments.some(
    ({ file }) =>
      !isAnalysisImage(resolveType(file)) &&
      resolveType(file) !== "application/pdf",
  );
  const latestTurn = turns.at(-1);
  const awaitingReply =
    recoveringReply ||
    (sending && !latestTurn?.reply && !latestTurn?.reminders?.length);
  const unanswered =
    !loadingHistory &&
    !sending &&
    !recoveringReply &&
    latestTurn?.prompt &&
    !latestTurn.reply &&
    !latestTurn.actions.length &&
    !latestTurn.reminders?.length &&
    !latestTurn.error;

  return (
    <section
      className="assistant-shell w-full"
      data-tour="assistant"
      aria-labelledby="assistant-title"
    >
      <div className="assistant-main">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1
            id="assistant-title"
            className="flex items-center gap-2 text-2xl font-semibold"
          >
            <Icon name="bot" size={26} /> {name}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {inTerminal && (
              <form action={logout}>
                <button type="submit" className="text-link text-sm">
                  Sair
                </button>
              </form>
            )}
            <PersonalReminders ref={reminderPanel} />
            {isAdmin && (
              <Link
                href="/dashboard/assistente/equipe"
                className="text-link text-sm"
              >
                Histórico da equipe
              </Link>
            )}
          </div>
        </div>
        <div className="panel assistant-conversation">
          <div
            ref={transcript}
            className={`assistant-transcript flex min-h-0 flex-col gap-4 overflow-y-auto ${!turns.length && !loadingHistory ? "assistant-transcript-empty" : ""}`}
            role="log"
            aria-label="Conversa"
            tabIndex={0}
            onScroll={({ currentTarget: area }) => {
              followLatest.current =
                area.scrollHeight - area.clientHeight - area.scrollTop < 48;
            }}
          >
            {historyError && (
              <ErrorAlert
                className="text-sm text-danger"
                message={historyError}
                action="carregar conversa do assistente"
              />
            )}
            {loadingHistory && (
              <ConversationSkeleton rows={3} label="Carregando conversa" />
            )}
            {nextBefore && !loadingHistory && (
              <button
                className="assistant-load-older"
                type="button"
                onClick={() => void loadOlderMessages()}
                disabled={loadingOlder || sending}
              >
                {loadingOlder ? "Carregando…" : "Carregar mensagens anteriores"}
              </button>
            )}
            {!turns.length && !loadingHistory && (
              <div className="assistant-welcome">
                <Icon name="bot" size={32} />
                <p>Como posso ajudar você hoje?</p>
              </div>
            )}
            {turns.map((turn, index) => (
              <Fragment key={turn.id}>
                {(index === 0 ||
                  dayFormatter.format(new Date(turn.createdAt)) !==
                    dayFormatter.format(
                      new Date(turns[index - 1].createdAt),
                    )) && (
                  <p className="assistant-day-divider">
                    {dayFormatter.format(new Date(turn.createdAt))}
                  </p>
                )}
                <div className="grid min-w-0 gap-2">
                  {(turn.prompt || turn.files.length > 0) && (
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
                      <p className="muted mt-1 text-right text-xs">
                        {timeFormatter.format(new Date(turn.createdAt))}
                      </p>
                    </div>
                  )}
                  {(turn.reply ||
                    turn.actions.length > 0 ||
                    Boolean(turn.reminders?.length)) && (
                    <div className="assistant-reply">
                      <p className="flex items-center gap-2 text-xs font-semibold text-brand">
                        <span className="assistant-reply-icon">
                          <Icon name="bot" size={16} />
                        </span>
                        {name}
                      </p>
                      {turn.reply && <ReplyMarkdown text={turn.reply} />}
                      {turn.replyAt && (
                        <p className="muted text-xs">
                          {timeFormatter.format(new Date(turn.replyAt))}
                        </p>
                      )}
                      {turn.actions.map((action) =>
                        action.repositoryProof ? (
                          <CodeDraftCard key={action.key} action={action} />
                        ) : (
                          <ActionCard
                            key={action.key}
                            action={action}
                            isAdmin={isAdmin}
                          />
                        ),
                      )}
                      {turn.reminders?.map(({ key, id, draft: reminder }) => (
                        <button
                          key={key}
                          type="button"
                          className="btn btn-secondary justify-self-start"
                          onClick={() =>
                            reminderPanel.current?.review(id, reminder)
                          }
                        >
                          Revisar lembrete
                        </button>
                      ))}
                    </div>
                  )}
                  {turn.error && (
                    <ErrorAlert
                      className="text-sm text-danger"
                      message={turn.error}
                      action="enviar mensagem ao assistente"
                    />
                  )}
                </div>
              </Fragment>
            ))}
            {awaitingReply && (
              <div className="assistant-reply">
                <LaborProgress
                  steps={
                    recoveringReply
                      ? [
                          "Reconectando com o histórico",
                          "Buscando a resposta gerada",
                        ]
                      : [
                          "Entendendo sua mensagem",
                          "Consultando dados da operação",
                          `${name} está preparando a resposta`,
                        ]
                  }
                  activeIndex={recoveringReply ? 1 : 2}
                  estimate="Costuma levar alguns segundos"
                />
              </div>
            )}
            {unanswered && (
              <p className="muted text-sm">
                Esta mensagem ficou sem resposta. Você pode tentar novamente.
              </p>
            )}
          </div>
          <form
            onSubmit={send}
            className="assistant-composer"
            data-tour="assistant-composer"
          >
            {attachments.length > 0 && (
              <ul
                className="assistant-attachments flex flex-wrap gap-2 overflow-y-auto"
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
              <ErrorAlert
                className="text-sm text-danger"
                message={attachmentErrors.join(" ")}
                action="anexar arquivo no assistente"
              />
            )}
            {voice.notice && (
              <div className="flex flex-wrap items-center gap-x-2 text-sm">
                <p className="muted" role="status">
                  {voice.notice}
                </p>
                {voice.canRetry && (
                  <button
                    className="text-link"
                    type="button"
                    onClick={voice.retry}
                    disabled={fileControlsDisabled}
                  >
                    Tentar de novo
                  </button>
                )}
              </div>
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
              ref={messageInput}
              id="assistant-message"
              rows={1}
              value={draft}
              maxLength={8000}
              readOnly={sending}
              onChange={(event) => setDraft(event.target.value)}
              onPaste={(event) => {
                const images = clipboardImages(event.clipboardData);
                if (images.length && !fileControlsDisabled) {
                  event.preventDefault();
                  addAttachments(images);
                }
              }}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="Pergunte algo sobre a Frutalize"
              className="assistant-input"
            />
            <div className="assistant-composer-actions">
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
                className="assistant-icon-button"
                type="button"
                title="Anexar arquivos"
                aria-label="Anexar arquivos (até 5 de 10 MB)"
                disabled={fileControlsDisabled}
                onClick={() => fileInput.current?.click()}
              >
                <Icon name="paperclip" size={19} />
              </button>
              <button
                className="assistant-icon-button"
                type="button"
                title={voiceLabel}
                aria-label={voiceLabel}
                aria-busy={transcribing}
                disabled={
                  sending || voice.status === "starting" || transcribing
                }
                onClick={recording ? voice.stop : () => void voice.start()}
              >
                {transcribing ? (
                  <span
                    aria-hidden="true"
                    className="size-[18px] rounded-full border-2 border-brand border-r-transparent motion-safe:animate-spin"
                  />
                ) : (
                  <Icon name={recording ? "stop" : "mic"} size={19} />
                )}
              </button>
              {voice.status === "starting" && (
                <span className="muted text-xs" role="status">
                  Abrindo microfone…
                </span>
              )}
              {transcribing && (
                <span className="muted text-xs" role="status">
                  Transcrevendo ditado…
                </span>
              )}
              <button
                className="assistant-send ml-auto"
                type="submit"
                aria-label="Enviar mensagem"
                disabled={
                  loadingHistory ||
                  fileControlsDisabled ||
                  (!draft.trim() && !attachments.length)
                }
              >
                <Icon name="arrowUp" size={20} />
              </button>
            </div>
            {hasOtherFiles && (
              <p className="muted text-xs">
                Dos outros arquivos, o assistente recebe apenas nome, tipo e
                tamanho.
              </p>
            )}
            {(hasImages || hasPdf) && (
              <p className="muted text-xs">
                Fotos e PDFs de contas ou comprovantes serão lidos pela Liza
                quando você enviar a mensagem.
              </p>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
