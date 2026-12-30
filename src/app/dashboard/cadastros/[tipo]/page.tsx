import { FilterForm } from "@/components/filter-form";
import { CollapsibleFilters } from "@/components/collapsible-filters";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCatalogAccess } from "@/lib/auth";
import {
  catalogPathForProduct,
  catalogs,
  categoriesForStockKind,
  finishedPulpCategory,
  customerSearchFilter,
  isCatalogSlug,
  isPackagingCategory,
  stockCatalogKind,
  supplierSearchFilter,
} from "@/lib/inventory/catalog";
import { isFinishedPulpCategory } from "@/lib/inventory/finished-pulp";
import { purchaseUnitLabel } from "@/lib/inventory/purchase-unit";
import { catalogOptions } from "@/lib/inventory/queries";
import { isUuid, listParams } from "@/lib/inventory/validation";
import { displayCnpj, displayPhone, formatCpfCnpj } from "@/lib/formatters";
import {
  formatShelfLifeMonths,
  frozenShelfLifeMonths,
} from "@/lib/inventory/shelf-life";
import type { CatalogRecord, SearchParams } from "@/lib/inventory/types";
import { CatalogForm } from "@/components/inventory/forms";
import { visibleCatalogSku } from "@/lib/inventory/lot-display";
import { productionBoardArea } from "@/lib/navigation";
import {
  DataNotice,
  EmptyState,
  PageHeading,
  Pagination,
  Panel,
} from "@/components/inventory/ui";
export const instant = false;

function searchSuffix(search: SearchParams) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (typeof value === "string" && value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export default async function CatalogPage({
  params,
  searchParams,
}: {
  params: Promise<{ tipo: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { tipo } = await params;
  const search = await searchParams;
  if (tipo === "apresentacoes")
    redirect(`/dashboard/cadastros/embalagens${searchSuffix(search)}`);
  if (!isCatalogSlug(tipo)) notFound();
  const access = await getCatalogAccess();
  if (access.status !== "ready") return null;
  if (
    access.member.role === "manager" &&
    (tipo === "locais" || tipo === "categorias")
  )
    redirect("/dashboard");
  const config = catalogs[tipo];
  const { q, page, from, to, pattern } = listParams(search);
  const path = `/dashboard/cadastros/${tipo}`;
  const listQuery = !config.kind
    ? (() => {
        let query = access.supabase
          .from(config.table)
          .select("*", { count: "exact" })
          .order("name")
          .order("id")
          .range(from, to);
        if (q)
          query =
            config.entity === "suppliers"
              ? query.or(supplierSearchFilter(q, pattern))
              : config.entity === "customers"
                ? query.or(customerSearchFilter(q, pattern))
                : query.ilike("name", pattern);
        return query;
      })()
    : null;
  const [optionsResult, listResult] = await Promise.all([
    catalogOptions(access.supabase)
      .then((data) => ({ data, error: null }))
      .catch(() => ({ data: null, error: true })),
    listQuery ?? Promise.resolve(null),
  ]);
  if (optionsResult.error || !optionsResult.data) return <DataNotice />;
  const options = optionsResult.data;
  const categoryNameById = new Map(
    options.categories.map((category) => [category.id, category.name]),
  );
  const categoryName = (id: unknown) =>
    (typeof id === "string" ? categoryNameById.get(id) : undefined) ?? "—";

  if (typeof search.editar === "string" && config.kind) {
    if (!isUuid(search.editar)) notFound();
    const product = options.products.find((item) => item.id === search.editar);
    if (product) {
      const destination = catalogPathForProduct({
        productId: product.id,
        productName: product.name,
        categoryId: product.category_id,
        categoryName: categoryName(product.category_id),
      });
      if (destination !== path)
        redirect(`${destination}${searchSuffix(search)}`);
    } else {
      const variant = await access.supabase
        .from("item_variants")
        .select("id, product_id, category_id, name")
        .eq("id", search.editar)
        .maybeSingle();
      if (variant.error) return <DataNotice />;
      if (variant.data?.product_id) {
        const owner = options.products.find(
          (item) => item.id === variant.data?.product_id,
        );
        const destination = catalogPathForProduct({
          productId: owner?.id ?? variant.data.product_id,
          productName: owner?.name,
          categoryId: owner?.category_id,
          categoryName: owner
            ? categoryName(owner.category_id)
            : categoryName(variant.data.category_id),
        });
        redirect(
          `${destination}?editar=${variant.data.product_id}${
            typeof search.ordem === "string" ? `&ordem=${search.ordem}` : ""
          }`,
        );
      }
      if (variant.data) redirect(`/dashboard/cadastros/produtos`);
    }
  }

  let rows: CatalogRecord[] = [];
  let count = 0;
  if (config.kind) {
    const filtered = options.products.filter((product) => {
      const kind = stockCatalogKind({
        productId: product.id,
        productName: product.name,
        categoryId: product.category_id,
        categoryName: categoryName(product.category_id),
      });
      if (kind !== config.kind) return false;
      if (!q) return true;
      return product.name.toLowerCase().includes(q.toLowerCase());
    });
    filtered.sort(
      (left, right) =>
        left.name.localeCompare(right.name, "pt-BR") ||
        left.id.localeCompare(right.id),
    );
    count = filtered.length;
    rows = filtered.slice(from, to + 1) as unknown as CatalogRecord[];
  } else {
    if (!listResult || listResult.error) return <DataNotice />;
    rows = listResult.data as CatalogRecord[];
    count = listResult.count ?? 0;
  }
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
  }
  const showForm = search.novo === "1" || Boolean(record);
  const orderId =
    isUuid(search.ordem) && ["produtos", "locais"].includes(tipo)
      ? search.ordem
      : undefined;
  const pulpCategory = options.categories.find(
    ({ name, active }) =>
      active && name.toLowerCase() === finishedPulpCategory.toLowerCase(),
  );
  const packagingCategory =
    options.categories.find(
      (category) => category.active && category.name === "Embalagens",
    ) ??
    options.categories.find(
      (category) => category.active && isPackagingCategory(category),
    );
  const formCategories = config.kind
    ? categoriesForStockKind(
        options.categories,
        config.kind,
        typeof record?.category_id === "string"
          ? record.category_id
          : undefined,
      )
    : options.categories;
  const presetCategory =
    config.kind === "product"
      ? pulpCategory?.id
      : config.kind === "packaging"
        ? packagingCategory?.id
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
              options={{ ...options, categories: formCategories }}
              catalogKind={config.kind ?? undefined}
              productionOrder={orderId}
              presetCategory={presetCategory}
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
        <CollapsibleFilters activeCount={q ? 1 : 0}>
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
            {showForm && !record && (
              <input type="hidden" name="novo" value="1" />
            )}
            <div className="filter-search">
              <label className="sr-only" htmlFor="catalog-search">
                {config.entity === "suppliers"
                  ? "Buscar por nome, CNPJ, contato ou telefone"
                  : config.entity === "customers"
                    ? "Buscar por nome, CPF, CNPJ, telefone ou e-mail"
                    : "Buscar por nome"}
              </label>
              <input
                id="catalog-search"
                type="search"
                name="q"
                defaultValue={q}
                maxLength={80}
                placeholder={
                  config.entity === "suppliers"
                    ? "Buscar por nome, CNPJ ou contato…"
                    : config.entity === "customers"
                      ? "Buscar por nome, CPF, CNPJ ou contato…"
                      : "Buscar por nome…"
                }
              />
            </div>
            {q && (
              <Link className="filter-clear text-link text-sm" href={path}>
                Limpar
              </Link>
            )}
          </FilterForm>
        </CollapsibleFilters>
        {rows.length ? (
          <div className="table-scroll">
            <table>
              <caption className="sr-only">{config.title}</caption>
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
                      {visibleCatalogSku(
                        typeof row.sku === "string" ? row.sku : null,
                      ) && (
                        <span className="table-sub font-mono">
                          {visibleCatalogSku(
                            typeof row.sku === "string" ? row.sku : null,
                          )}
                        </span>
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
                            {(() => {
                              const unitLabel = purchaseUnitLabel(
                                row.default_purchase_unit,
                              );
                              return unitLabel ? ` · ${unitLabel}` : "";
                            })()}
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
                      ) : config.entity === "customers" ? (
                        <>
                          {row.document
                            ? formatCpfCnpj(String(row.document))
                            : "CPF/CNPJ não informado"}
                          <span className="table-sub">
                            {String(
                              row.email ||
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
                ? config.entity === "suppliers"
                  ? "Tente outro nome, CNPJ ou contato, ou limpe a busca."
                  : config.entity === "customers"
                    ? "Tente outro nome, CPF, CNPJ ou contato, ou limpe a busca."
                    : "Tente outro nome ou limpe a busca."
                : `Cadastre ${config.singular} para preparar o controle de estoque.`
            }
            href={q ? path : `${path}?novo=1`}
            label={q ? "Limpar busca" : "Novo cadastro"}
          />
        )}
        <Pagination count={count} page={page} path={path} params={search} />
      </Panel>
    </>
  );
}
