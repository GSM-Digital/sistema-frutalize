import Link from "next/link";
import { FilterForm } from "@/components/filter-form";
import { CollapsibleFilters } from "@/components/collapsible-filters";
import { EditForm } from "@/components/edit-form";
import { PageHeading, Pagination } from "@/components/inventory/ui";
import { ReportTrigger } from "@/components/support/report-dialog";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { formatSupportErrorContext } from "@/lib/support/error-context";
import { SupportErrorContext } from "@/components/support/error-context-panel";
import { getAccess } from "@/lib/auth";
import { dateTime } from "@/lib/inventory/format";
import type { SearchParams } from "@/lib/inventory/types";
import {
  countSupportReports,
  parseSupportQueueQuery,
  supportPath,
  supportQueueFilterValues,
  supportQueueHref,
  supportQueueStatusEntries,
  supportSearchFilter,
  supportStatusFilterValues,
} from "@/lib/support/queue";
import {
  canManageSupport,
  reportCategories,
  reportStatuses,
  supportBucket,
  supportQueueStatuses,
  type SupportReport,
} from "@/lib/support/types";
import { updateSupportReport } from "./actions";

export const instant = false;

const imagePath = (report: SupportReport, name: string) =>
  `${report.author_id}/${report.id}/${name}`;

function statusBadgeClass(status: SupportReport["status"]) {
  if (status === "done") return "badge badge-green";
  if (status === "in_progress" || status === "in_review")
    return "badge badge-amber";
  if (status === "discarded") return "badge badge-danger";
  return "badge";
}

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const params = await searchParams;
  const query = parseSupportQueueQuery(params);
  const canManage = canManageSupport(access.member.role);

  let countQuery = access.supabase.from("support_reports").select("status");
  let listQuery = access.supabase
    .from("support_reports")
    .select("*", { count: "exact" });
  const statusValues = supportStatusFilterValues(query.status);
  if (statusValues) listQuery = listQuery.in("status", statusValues);
  if (query.q) {
    const search = supportSearchFilter(query.pattern);
    countQuery = countQuery.or(search);
    listQuery = listQuery.or(search);
  }

  const [{ data: statusRows, error: countError }, { data, error, count }] =
    await Promise.all([
      countQuery,
      listQuery
        .order("created_at", { ascending: query.ascending })
        .order("id", { ascending: query.ascending })
        .range(query.from, query.to),
    ]);

  const reports = (data ?? []) as SupportReport[];
  const counts = countSupportReports(
    ((statusRows ?? []) as Pick<SupportReport, "status">[]) ?? [],
  );
  const images = reports.flatMap((report) =>
    report.attachments.map((name) => imagePath(report, name)),
  );
  const signed = images.length
    ? await access.supabase.storage
        .from(supportBucket)
        .createSignedUrls(images, 600)
    : null;
  const links = new Map(
    signed?.data?.map((item) => [item.path, item.signedUrl]) ?? [],
  );

  return (
    <>
      <PageHeading title="Suporte">
        <ReportTrigger className="btn btn-primary">
          Reportar problema
        </ReportTrigger>
      </PageHeading>
      <p className="support-lead muted">
        Acompanhe os relatos enviados pelo sistema, atualize a situação e
        registre a resolução.
      </p>
      <section
        className="support-status-grid"
        data-tour="support-status"
        aria-label="Resumo dos relatos por situação"
      >
        {supportQueueStatusEntries.map(([status, label]) => (
          <Link
            key={status}
            href={supportQueueHref(query, status)}
            className={`support-status-card${query.status === status ? " is-active" : ""}`}
          >
            <span>{label}</span>
            <strong>{counts[status]}</strong>
            <small>
              {status === "todo"
                ? "Novos relatos entram aqui"
                : status === "done"
                  ? "Chamados encerrados"
                  : "Chamados nesta etapa"}
            </small>
          </Link>
        ))}
      </section>
      <CollapsibleFilters
        className="collapsible-filters-card"
        activeCount={
          [query.q, query.status !== "all", query.ascending].filter(Boolean)
            .length
        }
      >
        <FilterForm
          action={supportPath}
          className="filter-bar support-filters"
          label="Filtrar relatos"
          values={supportQueueFilterValues(query)}
          page={query.page}
        >
          <div className="filter-search">
            <label className="sr-only" htmlFor="support-search">
              Buscar relatos
            </label>
            <input
              id="support-search"
              type="search"
              name="q"
              defaultValue={query.q}
              maxLength={80}
              placeholder="Descrição, pessoa, página ou resolução…"
            />
          </div>
          <label className="field">
            <span className="field-label">Situação</span>
            <select
              name="status"
              defaultValue={query.status === "all" ? "" : query.status}
            >
              <option value="">Todas</option>
              {supportQueueStatusEntries.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Data de envio</span>
            <select
              name="ordem"
              defaultValue={query.ascending ? "asc" : "desc"}
            >
              <option value="desc">Mais recentes primeiro</option>
              <option value="asc">Mais antigos primeiro</option>
            </select>
          </label>
        </FilterForm>
      </CollapsibleFilters>
      {params.salvo && (
        <p className="form-success" role="status">
          Chamado atualizado.
        </p>
      )}
      {params.erro && (
        <ErrorAlert
          message="Não foi possível atualizar o chamado. Confira a situação e a nota de resolução e tente novamente."
          action="atualizar chamado de suporte"
        />
      )}
      {error || countError ? (
        <ErrorAlert
          className="notice"
          message="Não foi possível consultar os relatos. Atualize a página e tente novamente."
          action="consultar a fila de suporte"
        />
      ) : (
        <section className="space-y-3" aria-label="Relatos recebidos">
          {reports.length === 0 && (
            <p className="panel panel-inset">Nenhum relato encontrado.</p>
          )}
          {reports.map((report) => (
            <article
              key={report.id}
              className="panel panel-inset support-ticket"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">
                  {reportCategories[report.category]}
                </h2>
                <span className={statusBadgeClass(report.status)}>
                  {reportStatuses[report.status]}
                </span>
              </div>
              <p className="muted text-sm [overflow-wrap:anywhere]">
                <strong>
                  {report.author_name ||
                    report.author_email ||
                    "Usuário não identificado"}
                </strong>
                {report.author_name && report.author_email
                  ? ` · ${report.author_email}`
                  : ""}
                {" · "}
                {dateTime(report.created_at)}
              </p>
              <p className="muted text-sm [overflow-wrap:anywhere]">
                Página de origem:{" "}
                {report.source_path ? (
                  <a
                    href={report.source_path}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link underline underline-offset-2"
                  >
                    {report.source_path}
                    <span className="sr-only"> (abre em uma nova aba)</span>
                  </a>
                ) : (
                  "Não registrada"
                )}
              </p>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                {report.description}
              </p>
              {report.error_context && (
                <SupportErrorContext
                  value={formatSupportErrorContext(report.error_context)}
                />
              )}
              {report.resolution_note && (
                <p className="support-resolution">
                  <strong>Resolução:</strong> {report.resolution_note}
                </p>
              )}
              {report.attachments.length > 0 && (
                <ul
                  aria-label="Imagens anexadas"
                  className="flex flex-wrap gap-3"
                >
                  {report.attachments.map((name, index) => {
                    const link = links.get(imagePath(report, name));
                    return (
                      <li key={name}>
                        {link ? (
                          <a
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-link"
                          >
                            Imagem {index + 1}
                          </a>
                        ) : (
                          <span className="muted">
                            Imagem {index + 1} indisponível
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {canManage && (
                <EditForm
                  key={`${report.id}-${report.status}-${report.resolution_note ?? ""}`}
                  action={updateSupportReport}
                  className="support-status-form"
                  initialValues={{
                    status:
                      report.status === "discarded" ? "done" : report.status,
                    resolution_note: report.resolution_note ?? "",
                  }}
                  saveLabel="Salvar chamado"
                >
                  <input type="hidden" name="id" value={report.id} />
                  <input
                    type="hidden"
                    name="currentStatus"
                    value={report.status}
                  />
                  <input
                    type="hidden"
                    name="currentNote"
                    value={report.resolution_note ?? ""}
                  />
                  <input
                    type="hidden"
                    name="filterStatus"
                    value={query.status}
                  />
                  <input type="hidden" name="q" value={query.q} />
                  <input
                    type="hidden"
                    name="order"
                    value={query.ascending ? "asc" : "desc"}
                  />
                  <input type="hidden" name="page" value={query.page} />
                  <label className="field">
                    <span className="field-label">Alterar situação</span>
                    <select
                      name="status"
                      defaultValue={
                        report.status === "discarded" ? "done" : report.status
                      }
                    >
                      {Object.entries(supportQueueStatuses).map(
                        ([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className="field support-note-field">
                    <span className="field-label">Nota de resolução</span>
                    <textarea
                      name="resolution_note"
                      rows={3}
                      maxLength={4000}
                      defaultValue={report.resolution_note ?? ""}
                      placeholder="Descreva a análise ou o que foi feito."
                    />
                  </label>
                </EditForm>
              )}
            </article>
          ))}
          {((count ?? 0) > 25 || query.page > 1) && (
            <Pagination
              count={count ?? 0}
              page={query.page}
              path={supportPath}
              params={{
                ...(query.status === "all" ? {} : { status: query.status }),
                ...(query.q ? { q: query.q } : {}),
                ordem: query.ascending ? "asc" : "desc",
              }}
            />
          )}
        </section>
      )}
    </>
  );
}
