import { FilterForm } from "@/components/filter-form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAccess } from "@/lib/auth";
import {
  catalogs,
  finishedPulpCategory,
  isCatalogSlug,
} from "@/lib/inventory/catalog";
import { isFinishedPulpCategory } from "@/lib/inventory/finished-pulp";
import { catalogOptions } from "@/lib/inventory/queries";
import { isUuid, listParams } from "@/lib/inventory/validation";
import { quantity } from "@/lib/inventory/format";
import { displayCnpj, displayPhone } from "@/lib/formatters";
import {
  formatShelfLifeMonths,
  frozenShelfLifeMonths,
} from "@/lib/inventory/shelf-life";
import type { CatalogRecord, SearchParams } from "@/lib/inventory/types";
import { CatalogForm } from "@/components/inventory/forms";
import { productionBoardArea } from "@/lib/navigation";
import {
  DataNotice,
  EmptyState,
  PageHeading,
  Pagination,
  Panel,
} from "@/components/inventory/ui";
export const instant = false;
export default async function CatalogPage({
  params,
  searchParams,
}: {
  params: Promise<{ tipo: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { tipo } = await params;
  if (!isCatalogSlug(tipo)) notFound();
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const config = catalogs[tipo];
  const search = await searchParams;
  const { q, page, from, to, pattern } = listParams(search);
  const path = `/dashboard/cadastros/${tipo}`;
  let query = access.supabase
    .from(config.table)
    .select("*", { count: "exact" })
    .order("name")
    .order("id")
    .range(from, to);
  if (config.entity === "variants")
    query = query
      .eq("is_default" as never, false)
      .is("inherited_from_variant_id" as never, null);
  if (q) query = query.ilike("name", pattern);
  const [result, optionsResult] = await Promise.all([
    query,
    catalogOptions(access.supabase)
      .then((data) => ({ data, error: null }))
      .catch(() => ({ data: null, error: true })),
  ]);
  if (result.error || optionsResult.error || !optionsResult.data)
    return <DataNotice />;
  const options = optionsResult.data;
  const rows = result.data as CatalogRecord[];
  let record: CatalogRecord | undefined;
  if (typeof search.editar === "string") {
    if (!isUuid(search.editar)) notFound();
    const selected = await access.supabase
      .from(config.table)
      .select("*")
      .eq("id", search.editar)
      .maybeSingle();
    if (selected.error) return <DataNotice />;
    if (!selected.data) notFound();
    record = selected.data as CatalogRecord;
    if (config.entity === "variants" && record.inherited_from_variant_id)
      notFound();
  }
  const showForm = search.novo === "1" || Boolean(record);
  const orderId =
    isUuid(search.ordem) &&
    ["produtos", "apresentacoes", "locais"].includes(tipo)
      ? search.ordem
      : undefined;
  const pulpCategory = orderId
    ? options.categories.find(
        ({ name, active }) =>
          active && name.toLowerCase() === finishedPulpCategory.toLowerCase(),
      )
    : undefined;
  const packagedProduct =
    tipo === "apresentacoes" && pulpCategory
      ? options.products.find(
          (product) =>
            product.id === search.produto &&
            product.active &&
            product.has_variants &&
            product.category_id === pulpCategory.id,
        )
      : undefined;
  const nameFor = (key: string, id: unknown) =>
    (key === "category_id" ? options.categories : options.products).find(
      (x) => x.id === id,
    )?.name ?? "—";
  return (
    <>
      <PageHeading
        eyebrow="Cadastros"
        title={config.title}
        description={config.description}
      >
        <div className="flex flex-wrap gap-2">
          {orderId && (
            <Link
              href={`${productionBoardArea.href}?finalizar=${orderId}`}
              prefetch={false}
              className="btn btn-secondary"
            >
              Voltar à finalização
            </Link>
          )}
          {tipo === "produtos" && (
            <Link
              href="/dashboard/cadastros/apresentacoes"
              className="btn btn-secondary"
            >
              Tamanhos e embalagens
            </Link>
          )}
          <Link href={`${path}?novo=1`} className="btn btn-primary">
            ＋ Novo cadastro
          </Link>
        </div>
      </PageHeading>
      {showForm && (
        <Panel
          title={
            record
              ? `Editar ${config.singular}`
              : `Cadastrar ${config.singular}`
          }
          description="Campos com * são obrigatórios. Alterações preservam o histórico."
        >
          <div className="panel-inset">
            <CatalogForm
              key={record?.id ?? `new-${tipo}`}
              entity={config.entity}
              record={record}
              options={options}
              productionOrder={orderId}
              presetCategory={pulpCategory?.id}
              presetProduct={packagedProduct?.id}
              skuSuggestion={`FRU-${crypto.randomUUID().slice(0, 8).toUpperCase()}`}
              cancelHref={orderId ? `${path}?ordem=${orderId}` : path}
            />
          </div>
        </Panel>
      )}
      <Panel
        title="Cadastros da fábrica"
        description="Consulte, edite ou arquive sem apagar registros anteriores."
      >
        <FilterForm
          key={path}
          action={path}
          label="Buscar cadastros"
          values={{
            q,
            editar: record?.id ?? "",
            novo: showForm && !record ? "1" : "",
          }}
          page={page}
        >
          {record && <input type="hidden" name="editar" value={record.id} />}
          {showForm && !record && <input type="hidden" name="novo" value="1" />}
          <div className="filter-search">
            <label className="sr-only" htmlFor="catalog-search">
              Buscar por nome
            </label>
            <input
              id="catalog-search"
              type="search"
              name="q"
              defaultValue={q}
              maxLength={80}
              placeholder="Buscar por nome…"
            />
          </div>
          {q && (
            <Link className="filter-clear text-link text-sm" href={path}>
              Limpar
            </Link>
          )}
        </FilterForm>
        {rows.length ? (
          <div className="table-scroll">
            <table>
              <caption className="sr-only">{config.title} cadastrados</caption>
              <thead>
                <tr>
                  <th>Identificação</th>
                  <th>Detalhes</th>
                  <th className="table-status">Situação</th>
                  <th className="table-actions">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="font-semibold">
                      {row.name}
                      {typeof row.sku === "string" && (
                        <span className="table-sub font-mono">{row.sku}</span>
                      )}
                    </td>
                    <td>
                      {config.entity === "products" ? (
                        <>
                          {nameFor("category_id", row.category_id)}
                          <span className="table-sub">
                            {row.requires_expiry
                              ? "Exige validade"
                              : "Validade opcional"}
                            {isFinishedPulpCategory(
                              nameFor("category_id", row.category_id),
                            )
                              ? " · Pacote 100g"
                              : row.has_variants
                                ? " · tamanhos separados"
                                : " · entrada direta"}
                            {(() => {
                              const months = frozenShelfLifeMonths(row);
                              return months
                                ? ` · validade ${formatShelfLifeMonths(months)}`
                                : "";
                            })()}
                          </span>
                        </>
                      ) : config.entity === "variants" ? (
                        <>
                          {row.category_id
                            ? `Categoria: ${nameFor("category_id", row.category_id)}`
                            : `Item: ${nameFor("product_id", row.product_id)}`}
                          <span className="table-sub">
                            {typeof row.unit_weight_kg === "number"
                              ? `${quantity(row.unit_weight_kg, "kg")} por unidade`
                              : "Peso unitário não definido"}
                          </span>
                        </>
                      ) : config.entity === "suppliers" ? (
                        <>
                          {row.cnpj
                            ? displayCnpj(String(row.cnpj))
                            : "CNPJ não informado"}
                          <span className="table-sub">
                            {String(
                              row.contact_name ||
                                (row.phone
                                  ? displayPhone(String(row.phone))
                                  : "") ||
                                "—",
                            )}
                          </span>
                        </>
                      ) : (
                        String(row.description || "—")
                      )}
                    </td>
                    <td className="table-status">
                      <span
                        className={`badge ${row.active ? "badge-green" : ""}`}
                      >
                        {row.active ? "Ativo" : "Arquivado"}
                      </span>
                    </td>
                    <td className="table-actions">
                      <Link
                        className="text-link"
                        aria-label={`Editar ${row.name}`}
                        href={`${path}?editar=${row.id}`}
                      >
                        Editar
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={
              q
                ? "Nenhum cadastro encontrado"
                : "Comece pelos dados da operação"
            }
            description={
              q
                ? "Tente outro nome ou limpe a busca."
                : `Cadastre ${config.singular} para preparar o controle de estoque.`
            }
            href={q ? path : `${path}?novo=1`}
            label={q ? "Limpar busca" : "Novo cadastro"}
          />
        )}
        <Pagination
          count={result.count ?? 0}
          page={page}
          path={path}
          params={search}
        />
      </Panel>
    </>
  );
}
