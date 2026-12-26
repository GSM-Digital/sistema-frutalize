import Link from "next/link";
import {
  DataNotice,
  MovementsTable,
  Pagination,
} from "@/components/inventory/ui";
import { requireStaff } from "@/lib/auth";
import { dateTime } from "@/lib/inventory/format";
import type { SearchParams } from "@/lib/inventory/types";
import { listParams } from "@/lib/inventory/validation";
import { moduleNames, operationForms } from "@/lib/operations/forms";
import type { OperationsModule } from "@/lib/operations/types";

type Activity = {
  last_used_at: string | null;
  total: number;
  events: {
    id: string;
    created_at: string;
    entity: string;
    action: string;
    reason: string | null;
    reference: string | null;
  }[];
};

const entities: Record<string, string> = {
  categories: "Categorias",
  products: "Itens",
  item_variants: "Embalagens e tamanhos",
  suppliers: "Fornecedores",
  customers: "Clientes",
  storage_locations: "Locais de estoque",
  receipts: "Recebimentos",
  production_runs: "Produção",
  staff_members: "Equipe e acessos",
  preparation: "Preparo de frutas",
};

const actions: Record<string, string> = {
  INSERT: "Cadastro",
  UPDATE: "Alteração",
  DELETE: "Exclusão",
  start: "Início",
  finish: "Conclusão",
  join: "Entrada no preparo",
  break: "Pausa",
  resume: "Retomada",
  leave: "Saída do preparo",
  save_guide: "Instruções salvas",
  approve_guide: "Instruções aprovadas",
  set_reminders: "Lembretes configurados",
};

function activityLabel({ entity, action }: Activity["events"][number]) {
  const operationsModule = entity.startsWith("operations_")
    ? (entity.slice("operations_".length) as OperationsModule)
    : undefined;
  const area =
    (operationsModule && moduleNames[operationsModule]) ||
    entities[entity] ||
    entity.replaceAll("_", " ");
  const operation =
    (operationsModule &&
      operationForms[operationsModule]?.find((form) => form.action === action)
        ?.title) ||
    actions[action] ||
    action.replaceAll("_", " ");
  return `${area} · ${operation}`;
}

export async function StaffActivity({
  userId,
  search,
}: {
  userId: string;
  search: SearchParams;
}) {
  const { supabase } = await requireStaff();
  const showMovements = search.atividade === "movimentacoes";
  const { page, from, to } = listParams(search);
  const path = `/dashboard/conta/usuarios/${userId}`;
  const movements = supabase
    .from("inventory_movements")
    .select("*", { count: "exact", head: !showMovements })
    .eq("created_by", userId);
  const [audit, stock] = await Promise.all([
    supabase.rpc("admin_staff_activity", {
      p_user_id: userId,
      p_offset: showMovements ? 0 : from,
    }),
    showMovements
      ? movements
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to)
      : movements,
  ]);

  if (audit.error || stock.error || !audit.data) return <DataNotice />;
  const activity = audit.data as unknown as Activity;
  const totalMovements = stock.count ?? 0;

  return (
    <section className="panel panel-inset account-panel">
      <h2>Atividade no sistema</h2>
      <dl className="account-details">
        <div>
          <dt>Último uso registrado</dt>
          <dd>
            {activity.last_used_at
              ? dateTime(activity.last_used_at)
              : "Sem registro"}
          </dd>
        </div>
        <div>
          <dt>Movimentações de estoque</dt>
          <dd>{totalMovements.toLocaleString("pt-BR")}</dd>
        </div>
        <div>
          <dt>Lançamentos e alterações</dt>
          <dd>{activity.total.toLocaleString("pt-BR")}</dd>
        </div>
      </dl>
      <nav
        className="mt-5 flex flex-wrap gap-2"
        aria-label="Histórico do usuário"
      >
        <Link
          className={`btn ${showMovements ? "btn-secondary" : "btn-primary"}`}
          aria-current={showMovements ? undefined : "page"}
          href={path}
        >
          Lançamentos e alterações
        </Link>
        <Link
          className={`btn ${showMovements ? "btn-primary" : "btn-secondary"}`}
          aria-current={showMovements ? "page" : undefined}
          href={`${path}?atividade=movimentacoes`}
        >
          Movimentações
        </Link>
      </nav>
      {showMovements ? (
        stock.data?.length ? (
          <MovementsTable movements={stock.data} />
        ) : (
          <p className="muted mt-4">Nenhuma movimentação nesta página.</p>
        )
      ) : activity.events.length ? (
        <ul className="audit-list mt-4">
          {activity.events.map((event) => (
            <li key={event.id}>
              <article>
                <h3>{activityLabel(event)}</h3>
                {event.reference && (
                  <p className="mt-1 text-sm break-words">{event.reference}</p>
                )}
                {event.reason && (
                  <p className="mt-1 text-sm break-words">{event.reason}</p>
                )}
                <time
                  dateTime={event.created_at}
                  className="muted mt-1 block text-xs"
                >
                  {dateTime(event.created_at)}
                </time>
              </article>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted mt-4">
          Nenhum lançamento ou alteração nesta página.
        </p>
      )}
      <Pagination
        count={showMovements ? totalMovements : activity.total}
        page={page}
        path={path}
        params={showMovements ? { atividade: "movimentacoes" } : {}}
      />
    </section>
  );
}
