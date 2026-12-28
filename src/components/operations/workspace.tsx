"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  inviteMember,
  createInviteLink,
  removeStaffMember,
  submitOperation,
  uploadReceipt,
  type OperationState,
} from "@/app/gestao/actions";
import {
  operationForms,
  type Field,
  type OperationForm,
} from "@/lib/operations/forms";
import type { Json } from "@/lib/inventory/types";
import type { OperationsModule } from "@/lib/operations/types";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { MaskedInput } from "@/components/masked-input";
import { displayMoneyBr } from "@/lib/formatters";
import { money } from "@/lib/inventory/format";
import { FinanceOverview } from "@/components/operations/finance-overview";

export type Row = Record<string, Json | undefined>;
export type Snapshot = Record<string, Json | undefined>;
export function rows(snapshot: Snapshot, name: string): Row[] {
  const value = snapshot[name];
  return Array.isArray(value)
    ? value.filter(
        (row): row is Row =>
          Boolean(row) && typeof row === "object" && !Array.isArray(row),
      )
    : [];
}
function identifier(row: Row) {
  return String(row.id ?? row.user_id ?? "");
}
function visibleCode(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  if (/^(ITEM|FRU|PRD|PREP)-/i.test(value.trim())) return null;
  return value;
}
function label(row: Row) {
  const identity =
    row.name ??
    row.display_name ??
    row.description ??
    visibleCode(row.code) ??
    row.reference ??
    row.product_name ??
    row.kind ??
    row.status ??
    "Registro";
  const code = visibleCode(row.code);
  const detail =
    code && code !== identity
      ? ` · ${code}`
      : row.quantity !== undefined
        ? ` · ${row.quantity} ${row.unit ?? ""}`
        : row.amount !== undefined
          ? ` · ${displayMoneyBr(row.amount as number | string)}`
          : "";
  return `${identity}${detail} · ${identifier(row).slice(0, 8)}`;
}
function Fields({
  fields,
  snapshot,
  prefix = "",
  onValue,
}: {
  fields: Field[];
  snapshot: Snapshot;
  prefix?: string;
  onValue?: (name: string, value: string) => void;
}) {
  return (
    <>
      {fields.map((definition) => {
        const field =
          definition.name === "reason" && snapshot.role === "admin"
            ? { ...definition, optional: true }
            : definition;
        return field.fields ? (
          <Repeated
            key={field.name}
            field={field}
            snapshot={snapshot}
            prefix={prefix}
          />
        ) : (
          <label
            className="block space-y-1 text-sm font-medium"
            key={field.name}
          >
            <span>
              {field.label}
              {field.optional ? " (opcional)" : ""}
            </span>
            {field.source || field.options ? (
              <select
                name={`${prefix}${field.name}`}
                required={!field.optional}
                className="w-full rounded-lg border border-line bg-surface p-3"
                onChange={(event) => onValue?.(field.name, event.target.value)}
              >
                <option value="">Selecione…</option>
                {(
                  field.options ??
                  rows(snapshot, field.source!).map((row) => [
                    identifier(row),
                    label(row),
                  ])
                )
                  .filter(
                    ([key]) =>
                      !(
                        field.name === "role" &&
                        key === "admin" &&
                        snapshot.role !== "admin"
                      ),
                  )
                  .map(([key, text]) => (
                    <option key={key} value={key}>
                      {text}
                    </option>
                  ))}
              </select>
            ) : field.type === "checkbox" ? (
              <input
                name={`${prefix}${field.name}`}
                type="checkbox"
                defaultChecked={
                  field.name === "active" || field.name === "required"
                }
                className="ml-2 size-5"
              />
            ) : field.format === "money" ? (
              <MaskedInput
                name={`${prefix}${field.name}`}
                mask="money"
                required={!field.optional}
                placeholder="0,00"
                className="w-full rounded-lg border border-line bg-surface p-3"
                onValueChange={(value) => onValue?.(field.name, value)}
              />
            ) : (
              <input
                name={`${prefix}${field.name}`}
                type={field.type === "number" ? "text" : (field.type ?? "text")}
                inputMode={
                  field.type === "number"
                    ? "decimal"
                    : field.type === "email"
                      ? "email"
                      : undefined
                }
                autoComplete={field.type === "email" ? "email" : undefined}
                autoCapitalize={field.type === "email" ? "none" : undefined}
                required={!field.optional}
                maxLength={field.type === "email" ? 254 : 2000}
                className="w-full rounded-lg border border-line bg-surface p-3"
              />
            )}
          </label>
        );
      })}
    </>
  );
}
function Repeated({
  field,
  snapshot,
  prefix,
}: {
  field: Field;
  snapshot: Snapshot;
  prefix: string;
}) {
  const [count, setCount] = useState(1);
  const name = `${prefix}${field.name}`;
  return (
    <fieldset className="space-y-4 rounded-lg border border-line p-4 sm:col-span-2">
      <legend className="px-2 font-semibold">{field.label}</legend>
      <input type="hidden" name={`${name}.__count`} value={count} />
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="grid gap-3 border-b border-line pb-4 sm:grid-cols-2"
        >
          <Fields
            fields={field.fields!}
            snapshot={snapshot}
            prefix={`${name}.${index}.`}
          />
        </div>
      ))}
      <div className="flex gap-3">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={count >= 100}
          onClick={() => setCount(count + 1)}
        >
          Adicionar item
        </button>
        {count > 1 && (
          <button
            type="button"
            className="text-link"
            onClick={() => setCount(count - 1)}
          >
            Remover último
          </button>
        )}
      </div>
    </fieldset>
  );
}
function CommandForm({
  definition,
  module,
  snapshot,
}: {
  definition: OperationForm;
  module: OperationsModule;
  snapshot: Snapshot;
}) {
  const router = useRouter();
  const command = useRef("");
  const [state, setState] = useState<OperationState>({});
  const [pending, setPending] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const retryData = useRef<FormData | null>(null);
  const storageKey = `frutalize:${module}:${definition.action}:pending`;
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) return;
      const entries = JSON.parse(raw) as [string, string][];
      const data = new FormData();
      for (const [key, value] of entries) data.set(key, value);
      retryData.current = data;
      command.current = String(data.get("command_id"));
      queueMicrotask(() => setUncertain(true));
    } catch {
      sessionStorage.removeItem(storageKey);
    }
  }, [storageKey]);
  const template = rows(snapshot, "templates").find(
    (row) => row.id === templateId,
  );
  const criteria = Array.isArray(template?.criteria)
    ? (template.criteria as Row[])
    : [];
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data =
      uncertain && retryData.current
        ? retryData.current
        : new FormData(event.currentTarget);
    command.current ||= crypto.randomUUID();
    data.set("command_id", command.current);
    data.set("module", module);
    data.set("action", definition.action);
    retryData.current = data;
    sessionStorage.setItem(storageKey, JSON.stringify([...data.entries()]));
    setPending(true);
    try {
      const result = await submitOperation(data);
      setState(result);
      setUncertain(Boolean(result.uncertain));
      if (!result.uncertain) {
        command.current = "";
        retryData.current = null;
        sessionStorage.removeItem(storageKey);
      }
      if (result.success) router.refresh();
    } catch {
      setState({
        error: "Conexão interrompida. Reenvie a operação com os mesmos dados.",
      });
      setUncertain(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <details className="panel panel-inset">
      <summary className="cursor-pointer font-semibold">
        {definition.title}
      </summary>
      <form onSubmit={send} className="mt-4 space-y-4">
        {definition.description && (
          <p className="muted text-sm leading-6">{definition.description}</p>
        )}
        <fieldset
          disabled={pending || uncertain}
          className="grid gap-4 sm:grid-cols-2"
        >
          <Fields
            fields={definition.fields}
            snapshot={snapshot}
            onValue={(name, value) =>
              name === "template_id" && setTemplateId(value)
            }
          />
          {criteria.map((criterion) => (
            <label key={String(criterion.key)} className="block text-sm">
              {String(criterion.label)}
              {criterion.type === "boolean" ? (
                <select
                  className="block w-full rounded border p-3"
                  name={`response.${criterion.key}`}
                  required={Boolean(criterion.required)}
                >
                  <option value="">Selecione…</option>
                  <option value="true">Sim</option>
                  <option value="false">Não</option>
                </select>
              ) : (
                <input
                  className="block w-full rounded border p-3"
                  name={`response.${criterion.key}`}
                  required={Boolean(criterion.required)}
                  inputMode={criterion.type === "number" ? "decimal" : "text"}
                  maxLength={1000}
                />
              )}
            </label>
          ))}
          {definition.critical && (
            <label className="flex items-center gap-3 rounded border border-warning-line bg-warning-bg p-3 sm:col-span-2">
              <input name="confirm" type="checkbox" required />
              Conferi os dados e confirmo esta operação.
            </label>
          )}
        </fieldset>
        {uncertain && (
          <ErrorAlert
            className="notice"
            message="A confirmação está pendente. Os campos estão bloqueados para que a consulta seja reenviada com a mesma intenção."
            action={definition.title}
          />
        )}
        {state.error && (
          <ErrorAlert
            className="text-sm text-danger"
            message={state.error}
            action={definition.title}
          />
        )}
        {state.success && (
          <p role="status" className="notice">
            {state.success}
          </p>
        )}
        <button disabled={pending} className="btn btn-primary">
          {pending
            ? "Salvando…"
            : uncertain
              ? "Consultar resultado / reenviar"
              : definition.title}
        </button>
      </form>
    </details>
  );
}
function SpecialForm({
  kind,
  snapshot,
}: {
  kind: "invite" | "upload";
  snapshot: Snapshot;
}) {
  const router = useRouter();
  const [state, setState] = useState<OperationState>({});
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const command = useRef("");
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (
      kind === "invite" &&
      window.location.hash === "#convidar-pessoa" &&
      details.current
    )
      details.current.open = true;
  }, [kind]);
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(event.currentTarget, submitter);
    const delivery = data.get("delivery");
    command.current ||= crypto.randomUUID();
    data.set("command_id", command.current);
    setPending(true);
    setCopied(false);
    try {
      const result = await (kind === "invite"
        ? delivery === "link"
          ? createInviteLink(data)
          : inviteMember(data)
        : uploadReceipt(data));
      setState(result);
      if (!result.uncertain) command.current = "";
      if (result.success && !result.inviteLink) router.refresh();
    } catch {
      setState({
        error:
          "A resposta não foi confirmada. Confira o histórico antes de repetir.",
        uncertain: true,
      });
    } finally {
      setPending(false);
    }
  }
  return (
    <details
      ref={details}
      className="panel panel-inset"
      id={kind === "invite" ? "convidar-pessoa" : undefined}
    >
      <summary className="cursor-pointer font-semibold">
        {kind === "invite" ? "Convidar pessoa" : "Anexar documento privado"}
      </summary>
      <form onSubmit={send} className="mt-4 grid gap-4 sm:grid-cols-2">
        {kind === "invite" && (
          <p className="muted text-sm sm:col-span-2">
            Defina o perfil de acesso, a função e o setor da pessoa.
          </p>
        )}
        <Fields
          snapshot={snapshot}
          fields={
            kind === "invite"
              ? [
                  { name: "display_name", label: "Nome" },
                  { name: "email", label: "E-mail", type: "email" },
                  {
                    name: "role",
                    label: "Perfil de acesso",
                    options: [
                      ["collaborator", "Colaborador"],
                      ["manager", "Gestor"],
                      ...(snapshot.role === "admin"
                        ? ([["admin", "Administrador"]] as const)
                        : []),
                    ],
                  },
                  { name: "job_title", label: "Função" },
                  { name: "department", label: "Setor" },
                  { name: "reason", label: "Motivo do convite" },
                ]
              : [
                  {
                    name: "receipt_id",
                    label: "Recebimento",
                    source: "receipts",
                  },
                  { name: "reason", label: "Descrição do documento" },
                ]
          }
        />
        {kind === "upload" && (
          <label className="text-sm">
            Arquivo (JPG, PNG ou PDF, até 10 MB)
            <input
              className="mt-2 block w-full"
              name="file"
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              required
            />
          </label>
        )}
        {state.error && (
          <ErrorAlert
            className="text-danger sm:col-span-2"
            message={`${state.error}${state.id ? ` Referência para vínculo: ${state.id}` : ""}`}
            action={
              kind === "invite" ? "criar convite" : "anexar documento privado"
            }
          />
        )}
        {state.success && (
          <p role="status" className="notice sm:col-span-2">
            {state.success}
          </p>
        )}
        {state.inviteLink && (
          <div className="sm:col-span-2">
            <label>
              Link individual para compartilhar
              <input
                className="mt-2 w-full"
                type="text"
                readOnly
                value={state.inviteLink}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
            <p className="muted mt-2 text-sm">
              Este link dá acesso à configuração da conta. Compartilhe-o somente
              com a pessoa convidada; copie-o antes de sair desta tela.
            </p>
            <button
              type="button"
              className="btn btn-secondary mt-3"
              onClick={async () => {
                if (!state.inviteLink) return;
                try {
                  await navigator.clipboard.writeText(state.inviteLink);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? "Link copiado" : "Copiar link"}
            </button>
          </div>
        )}
        {kind === "invite" ? (
          <div className="flex flex-wrap gap-3 sm:col-span-2">
            <button
              name="delivery"
              value="link"
              disabled={pending || Boolean(state.uncertain)}
              className="btn btn-primary"
            >
              {pending ? "Criando…" : "Criar link para compartilhar"}
            </button>
            <button
              name="delivery"
              value="email"
              disabled={pending || Boolean(state.uncertain)}
              className="btn btn-secondary"
            >
              Enviar por e-mail
            </button>
          </div>
        ) : (
          <button
            disabled={pending || Boolean(state.uncertain)}
            className="btn btn-primary sm:col-span-2"
          >
            {pending ? "Salvando…" : "Salvar documento"}
          </button>
        )}
      </form>
    </details>
  );
}

const tableDefinitions: Record<
  string,
  { title: string; columns: [string, string][] }
> = {
  counts: {
    title: "Sessões de contagem",
    columns: [
      ["id", "Referência"],
      ["status", "Situação"],
      ["created_at", "Abertura"],
    ],
  },
  count_lines: {
    title: "Lotes contados",
    columns: [
      ["lot_id", "Lote"],
      ["expected_quantity", "Saldo registrado"],
      ["counted_quantity", "Contagem"],
      ["difference", "Diferença"],
    ],
  },
  templates: {
    title: "Checklists versionados",
    columns: [
      ["name", "Nome"],
      ["revision", "Revisão"],
      ["created_at", "Criação"],
    ],
  },
  inspections: {
    title: "Inspeções",
    columns: [
      ["receipt_id", "Recebimento"],
      ["decision", "Decisão"],
      ["notes", "Observações"],
      ["created_at", "Registro"],
    ],
  },
  attachments: {
    title: "Documentos privados",
    columns: [
      ["receipt_id", "Recebimento"],
      ["mime_type", "Tipo"],
      ["size_bytes", "Tamanho"],
      ["created_at", "Registro"],
    ],
  },
  members: {
    title: "Equipe",
    columns: [
      ["display_name", "Nome"],
      ["role", "Papel"],
      ["active", "Acesso ativo"],
    ],
  },
  rules: {
    title: "Regras configuradas",
    columns: [
      ["name", "Nome"],
      ["kind", "Tipo"],
      ["threshold", "Limite"],
      ["active", "Ativa"],
    ],
  },
  readings: {
    title: "Leituras de temperatura",
    columns: [
      ["location_id", "Local"],
      ["value_c", "°C"],
      ["equipment", "Instrumento"],
      ["measured_at", "Medição"],
    ],
  },
  events: {
    title: "Alertas",
    columns: [
      ["rule_id", "Regra"],
      ["status", "Situação"],
      ["message", "Ocorrência"],
      ["created_at", "Registro"],
    ],
  },
  accounts: {
    title: "Contas",
    columns: [
      ["name", "Nome"],
      ["kind", "Tipo"],
    ],
  },
  titles: {
    title: "Contas a pagar e receber",
    columns: [
      ["description", "Descrição"],
      ["kind", "Tipo"],
      ["amount", "Valor"],
      ["remaining_amount", "Em aberto"],
      ["competence_on", "Competência"],
      ["due_on", "Vencimento"],
    ],
  },
  balances: {
    title: "Saldo registrado por conta",
    columns: [
      ["name", "Conta"],
      ["recorded_balance", "Saldo registrado"],
    ],
  },
  settlements: {
    title: "Baixas e estornos",
    columns: [
      ["title_id", "Título"],
      ["amount", "Valor"],
      ["paid_on", "Pagamento"],
      ["reversed_at", "Estorno"],
    ],
  },
  reconciliations: {
    title: "Conciliações",
    columns: [
      ["settlement_id", "Baixa"],
      ["external_reference", "Extrato"],
      ["created_at", "Registro"],
    ],
  },
  customers: {
    title: "Clientes",
    columns: [
      ["name", "Nome"],
      ["active", "Ativo"],
    ],
  },
  catalog: {
    title: "Catálogo comercial",
    columns: [
      ["name", "Oferta"],
      ["unit", "Unidade"],
      ["price", "Preço"],
      ["active", "Ativa"],
    ],
  },
  orders: {
    title: "Pedidos",
    columns: [
      ["id", "Pedido"],
      ["customer_id", "Cliente"],
      ["status", "Situação"],
      ["total_amount", "Total"],
      ["created_at", "Criação"],
    ],
  },
  lines: {
    title: "Itens de pedidos",
    columns: [
      ["id", "Item"],
      ["order_id", "Pedido"],
      ["name", "Produto"],
      ["quantity", "Quantidade"],
      ["unit_price", "Preço"],
    ],
  },
  reservations: {
    title: "Reservas por lote",
    columns: [
      ["order_id", "Pedido"],
      ["lot_id", "Lote"],
      ["quantity", "Quantidade"],
      ["status", "Situação"],
    ],
  },
  shipment_lines: {
    title: "Lotes expedidos",
    columns: [
      ["id", "Referência"],
      ["lot_id", "Lote"],
      ["quantity", "Quantidade"],
      ["created_at", "Expedição"],
    ],
  },
  returns: {
    title: "Devoluções registradas",
    columns: [
      ["shipment_line_id", "Expedição"],
      ["quantity", "Quantidade"],
      ["reason", "Motivo"],
    ],
  },
  entries: {
    title: "Meus apontamentos",
    columns: [
      ["kind", "Evento"],
      ["occurred_at", "Horário informado"],
      ["created_at", "Registro"],
      ["notes", "Observações"],
      ["reason", "Correção"],
    ],
  },
};
const translations: Record<string, string> = {
  admin: "Administrador",
  manager: "Gestor",
  collaborator: "Colaborador",
  open: "Aberto",
  approved: "Aprovado",
  completed: "Concluído",
  cancelled: "Cancelado",
  reserved: "Reservado",
  shipped: "Expedido",
  accepted: "Aceito",
  rejected: "Rejeitado",
  payable: "A pagar",
  receivable: "A receber",
  cash: "Caixa",
  bank: "Banco",
  start: "Início",
  pause: "Pausa",
  resume: "Retorno",
  end: "Fim",
  minimum_stock: "Estoque mínimo",
  expiry: "Validade",
  temperature: "Temperatura",
  missing_reading: "Sem leitura",
  resolved: "Resolvido",
};
const moneyColumns = new Set([
  "amount",
  "remaining_amount",
  "recorded_balance",
  "price",
  "total_amount",
  "unit_price",
]);
function displayMoney(value: Json | undefined) {
  if (value === undefined || value === null || value === "") return "—";
  const numeric = Number(value);
  return Number.isFinite(numeric) ? money(numeric) : String(value);
}
function display(value: Json | undefined, snapshot: Snapshot): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  const text = String(value);
  if (translations[text]) return translations[text];
  if (/^\d{4}-\d{2}-\d{2}/.test(text))
    return text.length > 10
      ? new Date(text).toLocaleString("pt-BR", {
          timeZone: "America/Sao_Paulo",
        })
      : text.split("-").reverse().join("/");
  if (/^[a-f0-9-]{36}$/i.test(text)) {
    for (const list of Object.values(snapshot))
      if (Array.isArray(list)) {
        const row = list.find(
          (item) =>
            item &&
            typeof item === "object" &&
            !Array.isArray(item) &&
            (item.id === text || item.user_id === text),
        ) as Row | undefined;
        if (
          row &&
          (row.name ||
            row.display_name ||
            row.description ||
            visibleCode(row.code))
        )
          return String(
            row.name ??
              row.display_name ??
              row.description ??
              visibleCode(row.code),
          );
      }
    return text.slice(0, 8);
  }
  return text;
}
function StaffRemovalDialog({
  member,
  onClose,
  onSuccess,
}: {
  member: Row;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [confirmationName, setConfirmationName] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const firstName = String(member.display_name).trim().split(/\s+/u)[0];
  const nameMatches =
    Boolean(firstName) &&
    confirmationName.trim().normalize().toLowerCase() ===
      firstName.normalize().toLowerCase();
  const retry = member.pendingRemoval === true;

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !nameMatches || !confirmed) return;
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const result = await removeStaffMember(data);
      if (result.success) {
        onSuccess(result.success);
        dialog.current?.close();
      } else setError(result.error ?? "Não foi possível excluir este usuário.");
    } catch {
      setError("Não foi possível confirmar a exclusão. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="panel fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-lg p-6 backdrop:bg-black/45"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onClose}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <form onSubmit={submit} className="space-y-4">
        <h2 className="text-lg font-semibold" id={titleId}>
          {retry ? "Concluir exclusão" : "Excluir usuário"}
        </h2>
        <p id={descriptionId}>
          {retry ? (
            <>
              Remover o login de <strong>{String(member.display_name)}</strong>.
              O acesso ao sistema já foi revogado.
            </>
          ) : (
            <>
              O login e o PIN de <strong>{String(member.display_name)}</strong>{" "}
              serão desativados definitivamente. Os registros operacionais e a
              autoria serão preservados.
            </>
          )}
        </p>
        <input type="hidden" name="user_id" value={identifier(member)} />
        <label className="block space-y-1 text-sm font-medium">
          <span>Digite o primeiro nome da pessoa</span>
          <input
            className="w-full rounded-lg border border-line bg-surface p-3"
            name="first_name"
            autoComplete="off"
            spellCheck={false}
            maxLength={120}
            value={confirmationName}
            onChange={(event) => {
              setConfirmationName(event.target.value);
              setConfirmed(false);
              setError("");
            }}
            disabled={pending}
            required
          />
        </label>
        <label className="flex items-center gap-3 rounded-lg border border-danger-line bg-danger-bg p-3">
          <input
            type="checkbox"
            name="confirm"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            disabled={pending || !nameMatches}
            required
          />
          Confirmo a exclusão desta conta.
        </label>
        {error && (
          <ErrorAlert
            className="text-sm text-danger"
            message={error}
            action="excluir usuário"
          />
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            className="btn btn-secondary"
            type="button"
            disabled={pending}
            onClick={() => dialog.current?.close()}
          >
            Cancelar
          </button>
          <button
            className="btn border border-danger-line bg-danger-bg text-danger"
            type="submit"
            disabled={pending || !nameMatches || !confirmed}
          >
            {pending
              ? "Excluindo…"
              : retry
                ? "Concluir exclusão"
                : "Excluir usuário"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function SnapshotTables({
  snapshot,
  only,
  documentBasePath = "/gestao/documento",
}: {
  snapshot: Snapshot;
  only?: string[];
  documentBasePath?: string;
}) {
  const [removing, setRemoving] = useState<Row | null>(null);
  const [removalMessage, setRemovalMessage] = useState("");
  return (
    <div className="layout-stack">
      {removalMessage && <p role="status">{removalMessage}</p>}
      {removing && (
        <StaffRemovalDialog
          member={removing}
          onClose={() => setRemoving(null)}
          onSuccess={setRemovalMessage}
        />
      )}
      {Object.entries(tableDefinitions)
        .filter(
          ([list]) =>
            (!only || only.includes(list)) && snapshot[list] !== undefined,
        )
        .map(([list, definition]) => {
          const canViewMember = list === "members" && snapshot.role === "admin";
          const canRemove =
            canViewMember && Array.isArray(snapshot.pending_removals);
          const entries = rows(snapshot, list);
          if (canRemove)
            entries.push(
              ...rows(snapshot, "pending_removals").map((row) => ({
                ...row,
                active: "Exclusão pendente",
                pendingRemoval: true,
              })),
            );
          return (
            <section className="panel overflow-hidden" key={list}>
              <div className="panel-heading">
                <h2>{definition.title}</h2>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {definition.columns.map(([key, title]) => (
                        <th key={key}>{title}</th>
                      ))}
                      {list === "attachments" && (
                        <th className="table-actions">Documento</th>
                      )}
                      {canViewMember && (
                        <th className="table-actions">Ações</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((row, index) => (
                      <tr key={identifier(row) || index}>
                        {definition.columns.map(([key]) => (
                          <td key={key}>
                            {moneyColumns.has(key)
                              ? displayMoney(row[key])
                              : display(row[key], snapshot)}
                          </td>
                        ))}
                        {list === "attachments" && (
                          <td className="table-actions">
                            <a
                              className="text-link"
                              target="_blank"
                              rel="noopener noreferrer"
                              href={`${documentBasePath}/${row.id}`}
                            >
                              Abrir
                            </a>
                          </td>
                        )}
                        {canViewMember && (
                          <td className="table-actions">
                            <div className="flex flex-wrap items-center gap-2">
                              {!row.pendingRemoval && (
                                <Link
                                  className="btn btn-secondary"
                                  href={`/dashboard/conta/usuarios/${identifier(row)}`}
                                >
                                  Ver cadastro
                                  <span className="sr-only">
                                    {" "}
                                    de {String(row.display_name)}
                                  </span>
                                </Link>
                              )}
                              {canRemove && (
                                <button
                                  className="btn border border-danger-line bg-danger-bg text-danger"
                                  type="button"
                                  aria-haspopup="dialog"
                                  onClick={() => {
                                    setRemovalMessage("");
                                    setRemoving(row);
                                  }}
                                >
                                  {row.pendingRemoval
                                    ? "Concluir exclusão"
                                    : "Excluir"}
                                  <span className="sr-only">
                                    {" "}
                                    {String(row.display_name)}
                                  </span>
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                    {!entries.length && (
                      <tr>
                        <td
                          colSpan={
                            definition.columns.length +
                            Number(list === "attachments" || canViewMember)
                          }
                          className="muted py-6"
                        >
                          Nenhum registro.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
    </div>
  );
}
export function OperationsWorkspace({
  module,
  snapshot,
  documentBasePath,
}: {
  module: OperationsModule;
  snapshot: Snapshot;
  documentBasePath?: string;
}) {
  return (
    <div className="layout-stack">
      {module === "finance" && (
        <FinanceOverview
          snapshot={snapshot}
          commercial={
            snapshot.commercial &&
            typeof snapshot.commercial === "object" &&
            !Array.isArray(snapshot.commercial)
              ? (snapshot.commercial as Snapshot)
              : null
          }
          documentBasePath={documentBasePath}
        />
      )}
      {module !== "finance" && (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            {operationForms[module].map((definition) => (
              <CommandForm
                definition={definition}
                module={module}
                snapshot={snapshot}
                key={definition.action}
              />
            ))}
            {module === "staff" && (
              <SpecialForm kind="invite" snapshot={snapshot} />
            )}
            {module === "receiving" && (
              <SpecialForm kind="upload" snapshot={snapshot} />
            )}
          </div>
          <SnapshotTables
            snapshot={snapshot}
            documentBasePath={documentBasePath}
          />
        </>
      )}
    </div>
  );
}
