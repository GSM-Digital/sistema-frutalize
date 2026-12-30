import { FilterForm } from "@/components/filter-form";
import { CollapsibleFilters } from "@/components/collapsible-filters";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CatalogForm } from "@/components/inventory/forms";
import {
  DataNotice,
  EmptyState,
  PageHeading,
  Pagination,
  Panel,
} from "@/components/inventory/ui";
import { getAccess } from "@/lib/auth";
import {
  financialAccountKindLabel,
  paymentMethodKindLabel,
} from "@/lib/finance/accounts";
import { catalogOptions, paymentCatalogOptions } from "@/lib/inventory/queries";
import type { CatalogRecord, SearchParams } from "@/lib/inventory/types";
import { isUuid, listParams } from "@/lib/inventory/validation";

export const instant = false;

const path = "/dashboard/cadastros/contas";

export default async function AccountsCatalogPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const search = await searchParams;
  const access = await getAccess();
  if (access.status !== "ready") return null;

  const [optionsResult, paymentsResult] = await Promise.all([
    catalogOptions(access.supabase)
      .then((data) => ({ data, error: null }))
      .catch(() => ({ data: null, error: true })),
    paymentCatalogOptions(access.supabase)
      .then((data) => ({ data, error: null }))
      .catch(() => ({ data: null, error: true })),
  ]);
  if (
    optionsResult.error ||
    !optionsResult.data ||
    paymentsResult.error ||
    !paymentsResult.data
  )
    return <DataNotice />;

  const options = {
    ...optionsResult.data,
    accounts: paymentsResult.data.accounts,
  };
  const { q, page, from, to } = listParams(search);
  const query = q.toLocaleLowerCase("pt-BR");
  const accounts = paymentsResult.data.accounts.filter((account) => {
    if (!query) return true;
    return [account.name, account.institution, account.pix_key, account.notes]
      .join(" ")
      .toLocaleLowerCase("pt-BR")
      .includes(query);
  });
  const accountNameById = new Map(
    paymentsResult.data.accounts.map((account) => [account.id, account.name]),
  );
  const methods = paymentsResult.data.methods.filter((method) => {
    if (!query) return true;
    const accountName = method.default_account_id
      ? (accountNameById.get(method.default_account_id) ?? "")
      : "";
    return [method.name, method.kind, accountName, method.notes]
      .join(" ")
      .toLocaleLowerCase("pt-BR")
      .includes(query);
  });

  let accountRecord: CatalogRecord | undefined;
  let methodRecord: CatalogRecord | undefined;
  if (typeof search.editar === "string") {
    if (!isUuid(search.editar)) notFound();
    const selected = paymentsResult.data.accounts.find(
      (account) => account.id === search.editar,
    );
    if (!selected) notFound();
    accountRecord = selected as unknown as CatalogRecord;
  }
  if (typeof search.editar_metodo === "string") {
    if (!isUuid(search.editar_metodo)) notFound();
    const selected = paymentsResult.data.methods.find(
      (method) => method.id === search.editar_metodo,
    );
    if (!selected) notFound();
    methodRecord = selected as unknown as CatalogRecord;
  }

  const showAccountForm = search.novo === "1" || Boolean(accountRecord);
  const showMethodForm = search.novo_metodo === "1" || Boolean(methodRecord);
  const accountName = (id: string | null) =>
    paymentsResult.data.accounts.find((account) => account.id === id)?.name ??
    "Sem conta padrão";

  return (
    <>
      <PageHeading
        eyebrow="Cadastros"
        title="Contas e pagamentos"
        description="Cadastre bancos, caixa em espécie e os métodos usados no recebimento, no despacho e no financeiro."
      >
        <div className="flex flex-wrap gap-2">
          <Link href={`${path}?novo=1`} className="btn btn-primary">
            ＋ Nova conta
          </Link>
          <Link href={`${path}?novo_metodo=1`} className="btn btn-secondary">
            ＋ Novo método
          </Link>
        </div>
      </PageHeading>

      {showAccountForm && (
        <Panel
          title={accountRecord ? "Editar conta" : "Cadastrar conta"}
          description="Campos com * são obrigatórios. Alterações preservam o histórico."
        >
          <div className="panel-inset">
            <CatalogForm
              key={accountRecord?.id ?? "new-account"}
              entity="financial_accounts"
              record={accountRecord}
              options={options}
              skuSuggestion=""
              cancelHref={path}
            />
          </div>
        </Panel>
      )}

      {showMethodForm && (
        <Panel
          title={
            methodRecord
              ? "Editar método de pagamento"
              : "Cadastrar método de pagamento"
          }
          description="Campos com * são obrigatórios. Alterações preservam o histórico."
        >
          <div className="panel-inset">
            <CatalogForm
              key={methodRecord?.id ?? "new-method"}
              entity="payment_methods"
              record={methodRecord}
              options={options}
              skuSuggestion=""
              cancelHref={path}
            />
          </div>
        </Panel>
      )}

      <Panel
        title="Contas e bancos"
        description="Consulte, edite ou arquive sem apagar registros anteriores."
      >
        <CollapsibleFilters activeCount={q ? 1 : 0}>
          <FilterForm
            key={`${path}-contas`}
            action={path}
            label="Buscar contas e métodos"
            values={{
              q,
              editar: accountRecord?.id ?? "",
              novo: showAccountForm && !accountRecord ? "1" : "",
              editar_metodo: methodRecord?.id ?? "",
              novo_metodo: showMethodForm && !methodRecord ? "1" : "",
            }}
            page={page}
          >
            {accountRecord && (
              <input type="hidden" name="editar" value={accountRecord.id} />
            )}
            {showAccountForm && !accountRecord && (
              <input type="hidden" name="novo" value="1" />
            )}
            <div className="filter-search">
              <label className="sr-only" htmlFor="accounts-search">
                Buscar por nome, instituição, Pix ou método
              </label>
              <input
                id="accounts-search"
                type="search"
                name="q"
                defaultValue={q}
                maxLength={80}
                placeholder="Buscar por nome, banco, Pix ou método…"
              />
            </div>
            {q && (
              <Link className="filter-clear text-link text-sm" href={path}>
                Limpar
              </Link>
            )}
          </FilterForm>
        </CollapsibleFilters>
        {accounts.length ? (
          <div className="table-scroll">
            <table>
              <caption className="sr-only">Contas e bancos</caption>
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
                {accounts.slice(from, to + 1).map((account) => (
                  <tr key={account.id}>
                    <td className="font-semibold">
                      {account.name}
                      <span className="table-sub">
                        {financialAccountKindLabel(account.kind)}
                      </span>
                    </td>
                    <td>
                      {account.institution || "Instituição não informada"}
                      <span className="table-sub">
                        {account.pix_key
                          ? `Pix ${account.pix_key}`
                          : account.notes || "—"}
                      </span>
                    </td>
                    <td className="table-status">
                      <span
                        className={`badge ${account.active ? "badge-green" : ""}`}
                      >
                        {account.active ? "Ativo" : "Arquivado"}
                      </span>
                    </td>
                    <td className="table-actions">
                      <Link
                        className="text-link"
                        aria-label={`Editar ${account.name}`}
                        href={`${path}?editar=${account.id}`}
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
            title={q ? "Nenhuma conta encontrada" : "Comece pelas contas"}
            description={
              q
                ? "Tente outro nome, banco ou chave Pix, ou limpe a busca."
                : "Cadastre o caixa em espécie, os bancos e as carteiras digitais usados nos pagamentos."
            }
            href={q ? path : `${path}?novo=1`}
            label={q ? "Limpar busca" : "Nova conta"}
          />
        )}
        <Pagination
          count={accounts.length}
          page={page}
          path={path}
          params={search}
        />
      </Panel>

      <Panel
        title="Métodos de pagamento"
        description="Cada método pode apontar a conta padrão usada na baixa."
      >
        {methods.length ? (
          <div className="table-scroll">
            <table>
              <caption className="sr-only">Métodos de pagamento</caption>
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
                {methods.map((method) => (
                  <tr key={method.id}>
                    <td className="font-semibold">
                      {method.name}
                      <span className="table-sub">
                        {paymentMethodKindLabel(method.kind)}
                      </span>
                    </td>
                    <td>
                      {accountName(method.default_account_id)}
                      <span className="table-sub">{method.notes || "—"}</span>
                    </td>
                    <td className="table-status">
                      <span
                        className={`badge ${method.active ? "badge-green" : ""}`}
                      >
                        {method.active ? "Ativo" : "Arquivado"}
                      </span>
                    </td>
                    <td className="table-actions">
                      <Link
                        className="text-link"
                        aria-label={`Editar ${method.name}`}
                        href={`${path}?editar_metodo=${method.id}`}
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
                ? "Nenhum método encontrado"
                : "Cadastre os métodos de pagamento"
            }
            description={
              q
                ? "Tente outro nome ou limpe a busca."
                : "Pix, dinheiro, cartão, boleto e transferência já podem ser vinculados a uma conta."
            }
            href={q ? path : `${path}?novo_metodo=1`}
            label={q ? "Limpar busca" : "Novo método"}
          />
        )}
      </Panel>
    </>
  );
}
