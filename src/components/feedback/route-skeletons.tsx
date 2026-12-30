import { dashboardHomeGroups } from "@/lib/navigation";
import { SkeletonLine, SkeletonStatus } from "@/components/feedback/skeleton";
import boardStyles from "@/components/inventory/stock-board.module.css";

export type StaffRole = "admin" | "manager" | "collaborator" | string;

function HeadingSkeleton({
  title,
  actions,
}: {
  title?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="page-heading" data-tour="page-heading">
      <div>
        {title ? (
          <h1>{title}</h1>
        ) : (
          <SkeletonLine className="skeleton-line-page-title" />
        )}
      </div>
      {actions}
    </div>
  );
}

function PanelHeadingSkeleton() {
  return (
    <div className="panel-heading">
      <SkeletonLine className="skeleton-line-panel-title" />
    </div>
  );
}

function ActionBones({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {Array.from({ length: count }, (_, index) => (
        <SkeletonLine key={index} className="skeleton-btn" />
      ))}
    </div>
  );
}

function CollapsedFiltersSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className={`collapsible-filters ${className}`.trim()}>
      <div className="collapsible-filters-summary">
        <SkeletonLine className="skeleton-line-filter" />
        <SkeletonLine className="skeleton-chevron" />
      </div>
    </div>
  );
}

function CollapsedSidePanelSkeleton() {
  return (
    <div className="panel finance-side-panel">
      <div className="finance-side-summary">
        <SkeletonLine className="skeleton-line-title" />
      </div>
    </div>
  );
}

function TableRowsSkeleton({
  rows = 6,
  columns = 4,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {Array.from({ length: columns }, (_, cell) => (
              <th key={cell}>
                <SkeletonLine className="skeleton-line-sub" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, row) => (
            <tr key={row}>
              {Array.from({ length: columns }, (_, cell) => (
                <td key={cell}>
                  <SkeletonLine
                    className={
                      cell === 0 ? "skeleton-line-title" : "skeleton-line-sub"
                    }
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MobileCardsSkeleton({
  className,
  cardClass,
  rows = 4,
}: {
  className: string;
  cardClass: string;
  rows?: number;
}) {
  return (
    <ul className={className}>
      {Array.from({ length: rows }, (_, index) => (
        <li key={index} className={cardClass}>
          <div className="panel-inset grid gap-2">
            <SkeletonLine className="skeleton-line-title" />
            <SkeletonLine className="skeleton-line-sub" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function ReceiptStepsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="inventory-form receipt-form">
      {Array.from({ length: count }, (_, index) => (
        <section key={index} className="receipt-step">
          <div className="receipt-step-button">
            <SkeletonLine className="skeleton-marker" />
            <span className="receipt-step-label">
              <SkeletonLine className="skeleton-line-step-title" />
              <SkeletonLine className="skeleton-line-step-sub" />
            </span>
            <SkeletonLine className="skeleton-line-status" />
            <SkeletonLine className="skeleton-chevron" />
          </div>
          <div className="receipt-step-content" aria-hidden="true">
            <div className="receipt-step-inner" />
          </div>
        </section>
      ))}
    </div>
  );
}

function BoardColumnsSkeleton() {
  return (
    <section aria-hidden="true">
      <div className={boardStyles.board}>
        {[1, 2, 3, 4, 5].map((stage) => (
          <section
            key={stage}
            className={boardStyles.column}
            data-stage={stage}
          >
            <header className={boardStyles.columnHeader}>
              <div className={boardStyles.columnHeading}>
                <SkeletonLine className="skeleton-line-title" />
                <SkeletonLine className="skeleton-count" />
              </div>
              <SkeletonLine className="skeleton-line-sub" />
            </header>
            <SkeletonLine className="skeleton-empty" />
          </section>
        ))}
      </div>
    </section>
  );
}

export function HomeSkeleton({ role = "admin" }: { role?: StaffRole }) {
  const groups = dashboardHomeGroups(role);
  return (
    <SkeletonStatus className="layout-stack">
      <SkeletonLine className="skeleton-line-home-greeting" />
      <section className="home-section">
        <div className="home-section-heading">
          <SkeletonLine className="skeleton-line-home-section" />
        </div>
        <div className="home-card-sections">
          {groups.map((group) => (
            <div key={group.label} className="home-card-section">
              <div className="task-card-grid">
                {group.links.map((card) => (
                  <div className="task-card" key={card.href}>
                    <div className="home-card-topline">
                      <SkeletonLine className="skeleton-home-icon" />
                    </div>
                    <div className="skeleton-reserve" aria-hidden="true">
                      <h3>{card.label}</h3>
                      <p>{card.description}</p>
                      <div className="skeleton-reserve-bars">
                        <SkeletonLine className="skeleton-line-card-title" />
                        <SkeletonLine className="skeleton-line-card-copy mt-2" />
                        <SkeletonLine className="skeleton-line-card-copy mt-2" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </SkeletonStatus>
  );
}

export function ReceiptPageSkeleton() {
  return (
    <SkeletonStatus className="receipt-page layout-stack">
      <HeadingSkeleton title="Recebimento de mercadoria" />
      <ReceiptStepsSkeleton />
    </SkeletonStatus>
  );
}

export function DispatchPageSkeleton() {
  return (
    <SkeletonStatus className="receipt-page layout-stack">
      <HeadingSkeleton title="Despachar mercadoria" />
      <ReceiptStepsSkeleton />
    </SkeletonStatus>
  );
}

export function LotsSkeleton({
  role = "admin",
  preview = false,
}: {
  role?: StaffRole;
  preview?: boolean;
}) {
  const isAdmin = role === "admin";
  const canReceive = role === "admin" || role === "manager";
  const actionCount = preview
    ? 0
    : 1 + (isAdmin ? 1 : 0) + (canReceive ? 1 : 0);
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton
        title="Estoque"
        actions={<ActionBones count={actionCount} />}
      />
      <section className="panel">
        <PanelHeadingSkeleton />
        {!preview && <CollapsedFiltersSkeleton />}
        {!preview && (
          <div className="lots-selection-bar">
            {isAdmin && <SkeletonLine className="skeleton-btn" />}
          </div>
        )}
        <CollapsedFiltersSkeleton className="lot-column-filters" />
        <MobileCardsSkeleton
          className="lots-mobile-list"
          cardClass="lot-mobile-card"
        />
        <div className="table-scroll lots-desktop-table">
          <TableRowsSkeleton rows={8} columns={5} />
        </div>
      </section>
    </SkeletonStatus>
  );
}

export function LotDetailSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton actions={<ActionBones count={1} />} />
      <div className="lot-summary">
        <div>
          <SkeletonLine className="skeleton-line-sub" />
          <SkeletonLine className="skeleton-line-metric mt-2" />
        </div>
      </div>
      <section className="panel">
        <PanelHeadingSkeleton />
        <dl className="details-grid">
          {Array.from({ length: 9 }, (_, index) => (
            <div key={index}>
              <SkeletonLine className="skeleton-line-sub" />
              <SkeletonLine className="skeleton-line-title mt-2" />
            </div>
          ))}
        </dl>
      </section>
      <section className="panel">
        <PanelHeadingSkeleton />
        <MobileCardsSkeleton
          className="movements-mobile-list"
          cardClass="movement-mobile-card"
          rows={4}
        />
        <div className="table-scroll movements-desktop-table">
          <TableRowsSkeleton rows={5} />
        </div>
      </section>
    </SkeletonStatus>
  );
}

export function MovementsSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton
        title="Movimentações"
        actions={<ActionBones count={1} />}
      />
      <section className="panel">
        <PanelHeadingSkeleton />
        <CollapsedFiltersSkeleton />
        <MobileCardsSkeleton
          className="movements-mobile-list"
          cardClass="movement-mobile-card"
        />
        <div className="table-scroll movements-desktop-table">
          <TableRowsSkeleton rows={6} />
        </div>
      </section>
    </SkeletonStatus>
  );
}

export function EsteiraSkeleton({ role = "admin" }: { role?: StaffRole }) {
  const canReceive = role === "admin" || role === "manager";
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton
        title="Esteira de produção"
        actions={<ActionBones count={canReceive ? 2 : 1} />}
      />
      <BoardColumnsSkeleton />
    </SkeletonStatus>
  );
}

export function FinanceSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title="Financeiro" />
      <div className="layout-stack finance-page">
        <section className="finance-indicators">
          {[
            "finance-indicator-saldo",
            "finance-indicator-receitas",
            "finance-indicator-despesas",
            "finance-indicator-aberto",
          ].map((tone) => (
            <div key={tone} className={`finance-indicator ${tone}`}>
              <SkeletonLine className="skeleton-line-sub" />
              <SkeletonLine className="skeleton-line-metric" />
            </div>
          ))}
        </section>
        <CollapsedSidePanelSkeleton />
        <CollapsedSidePanelSkeleton />
        <div className="finance-statement">
          <section className="panel">
            <div className="panel-heading">
              <SkeletonLine className="skeleton-line-panel-title" />
              <div className="finance-toolbar no-print">
                <SkeletonLine className="skeleton-btn" />
                <SkeletonLine className="skeleton-btn" />
              </div>
            </div>
            <CollapsedFiltersSkeleton className="finance-filter-shell no-print" />
            <MobileCardsSkeleton
              className="finance-mobile-list"
              cardClass="finance-mobile-card"
            />
            <div className="table-scroll finance-desktop-table">
              <TableRowsSkeleton rows={6} />
            </div>
          </section>
        </div>
      </div>
    </SkeletonStatus>
  );
}

export function PontoSkeleton({
  role = "admin",
  preview = false,
}: {
  role?: StaffRole;
  preview?: boolean;
}) {
  return (
    <SkeletonStatus className="layout-stack">
      {!preview && <HeadingSkeleton title="Ponto" />}
      <div className="layout-stack" data-tour="ponto-panel">
        <section className="panel">
          <PanelHeadingSkeleton />
          <div className="panel-inset grid gap-4">
            <div>
              <SkeletonLine className="skeleton-line-sub" />
              <SkeletonLine className="skeleton-line-title mt-2" />
            </div>
            <div className="field">
              <SkeletonLine className="skeleton-line-sub" />
              <div className="time-clock-punch-options">
                <SkeletonLine className="skeleton-btn-block" />
                <SkeletonLine className="skeleton-btn-block" />
              </div>
            </div>
            <div className="grid gap-2">
              <SkeletonLine className="skeleton-line-sub" />
              <SkeletonLine className="skeleton-btn" />
            </div>
            <SkeletonLine className="skeleton-btn-block" />
          </div>
        </section>
        {role === "admin" && <CollapsedSidePanelSkeleton />}
        <section className="panel">
          <PanelHeadingSkeleton />
          <CollapsedFiltersSkeleton />
          <div className="panel-inset grid gap-4">
            <MobileCardsSkeleton
              className="time-clock-mobile-list"
              cardClass="time-clock-mobile-card"
            />
            <div className="table-scroll time-clock-desktop-table">
              <TableRowsSkeleton rows={5} />
            </div>
          </div>
        </section>
      </div>
    </SkeletonStatus>
  );
}

const catalogHubCards = [
  {
    title: "Itens cadastrados",
    description:
      "Frutas, insumos e materiais comprados que não são polpa pronta nem embalagem.",
    manager: true,
  },
  {
    title: "Produtos cadastrados",
    description:
      "Polpas prontas da fábrica, com Pacote 100g, validade congelada e ficha técnica.",
    manager: true,
  },
  {
    title: "Embalagens cadastradas",
    description:
      "Pacotes, caixas e sacolas usados no estoque e na ficha técnica das polpas.",
    manager: true,
  },
  {
    title: "Fornecedores cadastrados",
    description:
      "Organize a identificação e os contatos de cada fornecedor do recebimento.",
    manager: true,
  },
  {
    title: "Clientes cadastrados",
    description:
      "Organize a identificação e os contatos de cada cliente do despacho.",
    manager: true,
  },
  {
    title: "Contas e pagamentos",
    description:
      "Bancos, caixa em espécie, carteiras digitais e métodos de pagamento vinculados.",
    manager: false,
  },
  {
    title: "Locais de estoque",
    description: "Configure áreas, estoques físicos e freezers da fábrica.",
    manager: false,
  },
  {
    title: "Categorias",
    description: "Agrupe os itens para facilitar consultas e recebimentos.",
    manager: false,
  },
];

export function CatalogHubSkeleton({ role = "admin" }: { role?: StaffRole }) {
  const cards =
    role === "manager"
      ? catalogHubCards.filter((card) => card.manager)
      : catalogHubCards;
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title="Cadastros da operação" />
      <section className="catalog-hub">
        {cards.map((card) => (
          <div className="catalog-hub-card" key={card.title}>
            <SkeletonLine className="skeleton-hub-icon" />
            <div className="skeleton-reserve" aria-hidden="true">
              <h2>{card.title}</h2>
              <p>{card.description}</p>
              <div className="skeleton-reserve-bars">
                <SkeletonLine className="skeleton-line-title" />
                <SkeletonLine className="skeleton-line-card-copy" />
                <SkeletonLine className="skeleton-line-card-copy" />
              </div>
            </div>
          </div>
        ))}
      </section>
      <aside className="catalog-flow-note">
        <SkeletonLine className="skeleton-btn" />
        <SkeletonLine className="skeleton-line-lead" />
        <SkeletonLine className="skeleton-line-sub" />
      </aside>
    </SkeletonStatus>
  );
}

const catalogTitles: Record<string, string> = {
  itens: "Itens cadastrados",
  produtos: "Produtos cadastrados",
  embalagens: "Embalagens cadastradas",
  fornecedores: "Fornecedores cadastrados",
  clientes: "Clientes cadastrados",
  locais: "Locais de estoque",
  categorias: "Categorias",
};

export function CatalogListSkeleton({ title }: { title?: string }) {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title={title} actions={<ActionBones count={1} />} />
      <section className="panel">
        <PanelHeadingSkeleton />
        <CollapsedFiltersSkeleton />
        <TableRowsSkeleton rows={8} />
      </section>
    </SkeletonStatus>
  );
}

export function AccountsCatalogSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton
        title="Contas e pagamentos"
        actions={<ActionBones count={2} />}
      />
      <section className="panel">
        <PanelHeadingSkeleton />
        <CollapsedFiltersSkeleton />
        <TableRowsSkeleton rows={5} />
      </section>
      <section className="panel">
        <PanelHeadingSkeleton />
        <TableRowsSkeleton rows={5} />
      </section>
    </SkeletonStatus>
  );
}

export function SupportSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title="Suporte" actions={<ActionBones count={1} />} />
      <SkeletonLine className="skeleton-line-lead" />
      <section className="support-status-grid">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="support-status-card">
            <SkeletonLine className="skeleton-line-sub" />
            <SkeletonLine className="skeleton-line-metric" />
            <SkeletonLine className="skeleton-line-sub" />
          </div>
        ))}
      </section>
      <CollapsedFiltersSkeleton className="collapsible-filters-card" />
      <section className="space-y-3">
        {[0, 1, 2].map((item) => (
          <article key={item} className="panel panel-inset support-ticket">
            <SkeletonLine className="skeleton-line-title" />
            <SkeletonLine className="skeleton-line-sub mt-2" />
          </article>
        ))}
      </section>
    </SkeletonStatus>
  );
}

export function AssistantSkeleton({ role = "admin" }: { role?: StaffRole }) {
  return (
    <SkeletonStatus className="assistant-shell w-full">
      <div className="assistant-main">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1
            id="assistant-title"
            className="flex items-center gap-2 text-2xl font-semibold"
          >
            <SkeletonLine className="skeleton-hub-icon" />
            Liza
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <SkeletonLine className="skeleton-btn" />
            {role === "admin" && <SkeletonLine className="skeleton-line-sub" />}
          </div>
        </div>
        <div className="panel assistant-conversation">
          <div className="assistant-transcript flex min-h-0 flex-col gap-4 overflow-y-auto">
            <div className="skeleton-conversation">
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  className={`skeleton-bubble${index % 2 === 1 ? " is-reply" : ""}`}
                >
                  <SkeletonLine className="skeleton-line-title" />
                  <SkeletonLine className="skeleton-line-sub" />
                </div>
              ))}
            </div>
          </div>
          <div className="assistant-composer panel-inset">
            <SkeletonLine className="skeleton-btn-block" />
          </div>
        </div>
      </div>
    </SkeletonStatus>
  );
}

export function TeamHistorySkeleton() {
  return (
    <SkeletonStatus className="mx-auto grid w-full max-w-3xl gap-5">
      <div>
        <SkeletonLine className="skeleton-line-sub" />
        <h1 className="mt-4 text-2xl font-semibold">Histórico da equipe</h1>
        <SkeletonLine className="skeleton-line-lead mt-2" />
      </div>
      <ul className="grid gap-2">
        {[0, 1, 2, 3].map((item) => (
          <li key={item} className="panel block p-4">
            <SkeletonLine className="skeleton-line-title" />
            <SkeletonLine className="skeleton-line-sub mt-2" />
          </li>
        ))}
      </ul>
    </SkeletonStatus>
  );
}

export function TeamConversationSkeleton() {
  return (
    <SkeletonStatus className="mx-auto grid w-full max-w-3xl gap-5">
      <div>
        <SkeletonLine className="skeleton-line-sub" />
        <SkeletonLine className="skeleton-line-page-title mt-4" />
        <SkeletonLine className="skeleton-line-sub mt-2" />
      </div>
      <div className="grid gap-4">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className={`skeleton-bubble${index % 2 === 1 ? " is-reply" : ""}`}
          >
            <SkeletonLine className="skeleton-line-title" />
            <SkeletonLine className="skeleton-line-sub" />
          </div>
        ))}
      </div>
    </SkeletonStatus>
  );
}

export function AccountSkeleton({ role = "admin" }: { role?: StaffRole }) {
  return (
    <SkeletonStatus className="account-page layout-stack">
      <h1>Minha conta</h1>
      <section className="panel panel-inset account-panel">
        <SkeletonLine className="skeleton-line-panel-title" />
        <dl className="account-details">
          {[0, 1, 2, 3].map((item) => (
            <div key={item}>
              <SkeletonLine className="skeleton-line-sub" />
              <SkeletonLine className="skeleton-line-title mt-1" />
            </div>
          ))}
        </dl>
        <div className="account-actions">
          <SkeletonLine className="skeleton-btn" />
          <SkeletonLine className="skeleton-btn" />
        </div>
      </section>
      {role === "admin" && (
        <section className="panel panel-inset account-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SkeletonLine className="skeleton-line-panel-title" />
            <SkeletonLine className="skeleton-btn" />
          </div>
          <SkeletonLine className="skeleton-line-lead mt-2" />
          <div className="account-user-list">
            {[0, 1, 2].map((item) => (
              <div key={item} className="account-user-card">
                <div className="account-user-summary p-3">
                  <SkeletonLine className="skeleton-line-title" />
                  <SkeletonLine className="skeleton-line-sub mt-1" />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </SkeletonStatus>
  );
}

export function UserAccountSkeleton() {
  return (
    <SkeletonStatus className="account-page layout-stack">
      <SkeletonLine className="skeleton-line-sub" />
      <SkeletonLine className="skeleton-line-home-greeting" />
      {[0, 1, 2, 3].map((item) => (
        <section key={item} className="panel panel-inset account-panel">
          <SkeletonLine className="skeleton-line-title" />
          <SkeletonLine className="skeleton-line-lead mt-3" />
          <SkeletonLine className="skeleton-btn mt-4" />
        </section>
      ))}
    </SkeletonStatus>
  );
}

export function HistorySkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title="Histórico de alterações" />
      <section className="panel">
        <PanelHeadingSkeleton />
        <div className="audit-list panel-inset grid gap-3">
          {[0, 1, 2, 3, 4].map((item) => (
            <article key={item} className="grid gap-2">
              <SkeletonLine className="skeleton-line-title" />
              <SkeletonLine className="skeleton-line-sub" />
            </article>
          ))}
        </div>
      </section>
    </SkeletonStatus>
  );
}

export function ProductionListSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title="Produção" actions={<ActionBones count={3} />} />
      <nav className="production-view-tabs">
        <SkeletonLine className="skeleton-btn" />
        <SkeletonLine className="skeleton-btn" />
        <SkeletonLine className="skeleton-btn" />
      </nav>
      <section className="panel">
        <ul className="production-mobile-list">
          {[0, 1, 2].map((item) => (
            <li key={item} className="production-mobile-card">
              <SkeletonLine className="skeleton-line-title" />
              <SkeletonLine className="skeleton-line-sub mt-2" />
            </li>
          ))}
        </ul>
        <div className="table-scroll production-desktop-table">
          <TableRowsSkeleton rows={5} />
        </div>
      </section>
    </SkeletonStatus>
  );
}

export function ProductionFormSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title="Nova ordem" actions={<ActionBones count={1} />} />
      <section className="dashboard-shell">
        <div className="dashboard-heading">
          <SkeletonLine className="skeleton-line-title" />
          <SkeletonLine className="skeleton-btn" />
        </div>
        <section className="panel panel-inset">
          <SkeletonLine className="skeleton-line-title" />
          <SkeletonLine className="skeleton-line-lead mt-3" />
          <SkeletonLine className="skeleton-btn-block mt-5" />
          <SkeletonLine className="skeleton-btn mt-4" />
        </section>
      </section>
    </SkeletonStatus>
  );
}

export function ProductionDetailSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton actions={<ActionBones count={1} />} />
      <section className="panel">
        <PanelHeadingSkeleton />
        <dl className="details-grid">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index}>
              <SkeletonLine className="skeleton-line-sub" />
              <SkeletonLine className="skeleton-line-title mt-2" />
            </div>
          ))}
        </dl>
      </section>
      <section className="panel">
        <PanelHeadingSkeleton />
        <TableRowsSkeleton rows={4} />
      </section>
    </SkeletonStatus>
  );
}

export function ProductionConfigSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title="Procedimentos e equipamentos" />
      <div className="layout-stack">
        <SkeletonLine className="skeleton-line-lead" />
        {[0, 1, 2, 3].map((item) => (
          <section key={item} className="panel panel-inset">
            <SkeletonLine className="skeleton-line-panel-title" />
            <SkeletonLine className="skeleton-line-lead mt-3" />
            <SkeletonLine className="skeleton-btn mt-4" />
          </section>
        ))}
      </div>
    </SkeletonStatus>
  );
}

export function PreparoSkeleton() {
  return (
    <SkeletonStatus className="page-inset">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="page-title">Preparo de frutas</h1>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <section className="panel panel-inset">
          <SkeletonLine className="skeleton-line-panel-title" />
          <SkeletonLine className="skeleton-line-lead mt-2" />
          <SkeletonLine className="skeleton-btn-block mt-5" />
          <SkeletonLine className="skeleton-btn-block mt-3" />
          <SkeletonLine className="skeleton-btn mt-5" />
        </section>
        <div className="grid content-start gap-5">
          <section className="panel panel-inset">
            <SkeletonLine className="skeleton-line-panel-title" />
            <SkeletonLine className="skeleton-line-lead mt-2" />
            <SkeletonLine className="skeleton-btn-block mt-5" />
          </section>
          <section className="panel panel-inset">
            <SkeletonLine className="skeleton-line-panel-title" />
            <SkeletonLine className="skeleton-line-lead mt-2" />
          </section>
        </div>
      </div>
    </SkeletonStatus>
  );
}

const gestaoFormCounts: Record<string, number> = {
  inventory: 4,
  receiving: 2,
  staff: 4,
  alerts: 4,
  commercial: 6,
  time: 2,
};

const gestaoTitles: Record<string, string> = {
  inventory: "Inventário físico",
  receiving: "Inspeções e documentos",
  staff: "Usuários",
  alerts: "Alertas e temperaturas",
  finance: "Financeiro",
  commercial: "Pedidos e expedição",
  time: "Apontamentos de atividade",
};

export function GestaoSkeleton({
  module = "staff",
  standalone = false,
}: {
  module?: string;
  standalone?: boolean;
}) {
  const forms = gestaoFormCounts[module] ?? 3;
  return (
    <SkeletonStatus
      className={
        standalone
          ? "layout-stack page-inset mx-auto max-w-7xl"
          : "layout-stack"
      }
    >
      {standalone && (
        <header className="flex flex-wrap items-center justify-between gap-4">
          <SkeletonLine className="skeleton-line-title" />
          <SkeletonLine className="skeleton-btn" />
        </header>
      )}
      {standalone && (
        <nav className="flex flex-wrap gap-2">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <SkeletonLine key={item} className="skeleton-btn" />
          ))}
        </nav>
      )}
      <HeadingSkeleton title={gestaoTitles[module] ?? "Usuários"} />
      <div className="layout-stack">
        <div className="grid gap-3 lg:grid-cols-2">
          {Array.from({ length: forms }, (_, index) => (
            <div key={index} className="panel panel-inset">
              <SkeletonLine className="skeleton-line-title" />
            </div>
          ))}
        </div>
        <section className="panel overflow-hidden">
          <PanelHeadingSkeleton />
          <TableRowsSkeleton rows={5} />
        </section>
      </div>
    </SkeletonStatus>
  );
}

export function PortalSkeleton() {
  return (
    <SkeletonStatus className="layout-stack page-inset mx-auto max-w-5xl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Meus pedidos</h1>
        <div className="flex flex-wrap items-center gap-3">
          <SkeletonLine className="skeleton-line-sub" />
          <SkeletonLine className="skeleton-btn" />
        </div>
      </header>
      {[0, 1, 2].map((item) => (
        <section key={item} className="panel overflow-hidden">
          <PanelHeadingSkeleton />
          <TableRowsSkeleton rows={4} />
        </section>
      ))}
    </SkeletonStatus>
  );
}

export function FirstAccessSkeleton() {
  return (
    <SkeletonStatus className="page-inset mx-auto flex min-h-screen max-w-md items-center">
      <section className="panel panel-inset w-full">
        <SkeletonLine className="skeleton-logo mb-7" />
        <h1 className="text-2xl font-semibold">Defina sua senha</h1>
        <SkeletonLine className="skeleton-line-lead mt-3" />
        <SkeletonLine className="skeleton-btn-block mt-6" />
        <SkeletonLine className="skeleton-btn-block mt-4" />
        <SkeletonLine className="skeleton-btn mt-6" />
      </section>
    </SkeletonStatus>
  );
}

export function InviteSkeleton() {
  return (
    <SkeletonStatus className="page-inset mx-auto flex min-h-screen max-w-xl items-center">
      <section className="panel panel-inset w-full">
        <SkeletonLine className="skeleton-line-page-title" />
        <SkeletonLine className="skeleton-line-lead mt-3" />
        <SkeletonLine className="skeleton-btn mt-6" />
      </section>
    </SkeletonStatus>
  );
}

export function VisualizarEstoqueSkeleton() {
  return <LotsSkeleton preview />;
}

export function VisualizarPontoSkeleton() {
  return <PontoSkeleton role="admin" />;
}

export function VisualizarBoardSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title="Esteira de produção" />
      <BoardColumnsSkeleton />
    </SkeletonStatus>
  );
}

export function VisualizarLoteSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton />
      <section className="panel">
        <PanelHeadingSkeleton />
        <dl className="details-grid">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index}>
              <SkeletonLine className="skeleton-line-sub" />
              <SkeletonLine className="skeleton-line-title mt-2" />
            </div>
          ))}
        </dl>
      </section>
    </SkeletonStatus>
  );
}

export function VisualizarEmbalagensSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton title="Embalagens cadastradas" />
      <section className="panel">
        <PanelHeadingSkeleton />
        <TableRowsSkeleton rows={5} />
      </section>
    </SkeletonStatus>
  );
}

export function skeletonForPath(pathname: string, role: StaffRole = "admin") {
  if (pathname === "/dashboard") return <HomeSkeleton role={role} />;
  if (pathname === "/dashboard/recebimentos/novo")
    return <ReceiptPageSkeleton />;
  if (pathname === "/dashboard/despachos/novo") return <DispatchPageSkeleton />;
  if (pathname === "/dashboard/lotes") return <LotsSkeleton role={role} />;
  if (pathname.startsWith("/dashboard/lotes/")) return <LotDetailSkeleton />;
  if (pathname === "/dashboard/movimentacoes") return <MovementsSkeleton />;
  if (pathname === "/dashboard/esteira") return <EsteiraSkeleton role={role} />;
  if (pathname === "/dashboard/financeiro") return <FinanceSkeleton />;
  if (pathname === "/dashboard/ponto") return <PontoSkeleton role={role} />;
  if (pathname === "/dashboard/cadastros")
    return <CatalogHubSkeleton role={role} />;
  if (pathname === "/dashboard/cadastros/contas")
    return <AccountsCatalogSkeleton />;
  if (pathname.startsWith("/dashboard/cadastros/")) {
    const slug = pathname.split("/")[3] ?? "";
    return <CatalogListSkeleton title={catalogTitles[slug]} />;
  }
  if (pathname === "/dashboard/suporte") return <SupportSkeleton />;
  if (pathname === "/dashboard/assistente")
    return <AssistantSkeleton role={role} />;
  if (pathname === "/dashboard/assistente/equipe")
    return <TeamHistorySkeleton />;
  if (pathname.startsWith("/dashboard/assistente/equipe/"))
    return <TeamConversationSkeleton />;
  if (pathname === "/dashboard/conta") return <AccountSkeleton role={role} />;
  if (pathname.startsWith("/dashboard/conta/usuarios/"))
    return <UserAccountSkeleton />;
  if (pathname === "/dashboard/historico") return <HistorySkeleton />;
  if (pathname === "/dashboard/producao") return <ProductionListSkeleton />;
  if (pathname === "/dashboard/producao/nova")
    return <ProductionFormSkeleton />;
  if (pathname === "/dashboard/producao/configuracao")
    return <ProductionConfigSkeleton />;
  if (pathname.startsWith("/dashboard/producao/"))
    return <ProductionDetailSkeleton />;
  if (pathname === "/dashboard/preparo") return <PreparoSkeleton />;
  if (pathname.startsWith("/dashboard/gestao/")) {
    const selectedModule = pathname.split("/")[3] ?? "staff";
    return <GestaoSkeleton module={selectedModule} />;
  }
  if (pathname === "/dashboard/gestao")
    return <GestaoSkeleton module="staff" />;
  if (pathname === "/portal") return <PortalSkeleton />;
  if (pathname.startsWith("/gestao/")) {
    const selectedModule = pathname.split("/")[2] ?? "time";
    return <GestaoSkeleton module={selectedModule} standalone />;
  }
  if (pathname === "/gestao")
    return <GestaoSkeleton module="time" standalone />;
  if (pathname === "/primeiro-acesso") return <FirstAccessSkeleton />;
  if (pathname === "/primeiro-acesso/convite") return <InviteSkeleton />;
  if (pathname === "/visualizar/estoque") return <VisualizarEstoqueSkeleton />;
  if (pathname === "/visualizar/esteira") return <VisualizarBoardSkeleton />;
  if (pathname === "/visualizar/ponto") return <VisualizarPontoSkeleton />;
  if (pathname === "/visualizar/lote") return <VisualizarLoteSkeleton />;
  if (pathname === "/visualizar/embalagens")
    return <VisualizarEmbalagensSkeleton />;
  if (pathname === "/visualizar/preparo") return <PreparoSkeleton />;
  if (pathname === "/visualizar") return <ProductionFormSkeleton />;
  if (pathname.startsWith("/dashboard")) return <HomeSkeleton role={role} />;
  return <CatalogListSkeleton />;
}
