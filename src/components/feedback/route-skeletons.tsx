import { dashboardHomeGroups } from "@/lib/navigation";
import { SkeletonLine, SkeletonStatus } from "@/components/feedback/skeleton";
import { Icon } from "@/components/inventory/icon";
import boardStyles from "@/components/inventory/stock-board.module.css";
import { stockStages } from "@/lib/inventory/stock-board";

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

function PanelHeadingSkeleton({ title }: { title?: string }) {
  return (
    <div className="panel-heading">
      {title ? (
        <h2>{title}</h2>
      ) : (
        <SkeletonLine className="skeleton-line-title" />
      )}
    </div>
  );
}

function CollapsedFiltersSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className={`collapsible-filters ${className}`.trim()}>
      <div className="collapsible-filters-summary">
        <span className="collapsible-filters-title">Filtros</span>
        <span className="collapsible-filters-chevron" aria-hidden="true" />
      </div>
    </div>
  );
}

function CollapsedSidePanelSkeleton({ title }: { title: string }) {
  return (
    <div className="panel finance-side-panel">
      <div className="finance-side-summary">{title}</div>
    </div>
  );
}

function TableRowsSkeleton({
  rows = 6,
  columns = ["", "", "", ""],
}: {
  rows?: number;
  columns?: string[];
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((label, cell) => (
              <th key={`${label}-${cell}`}>
                {label || <SkeletonLine className="skeleton-line-sub" />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, row) => (
            <tr key={row}>
              {columns.map((label, cell) => (
                <td key={`${label}-${cell}`}>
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

function ReceiptStepsSkeleton({
  steps,
}: {
  steps: { title: string; description: string; status: string }[];
}) {
  return (
    <div className="inventory-form receipt-form">
      {steps.map((step, index) => (
        <section key={step.title} className="receipt-step">
          <button
            type="button"
            className="receipt-step-button"
            disabled={index > 0}
          >
            <span className="receipt-step-marker" aria-hidden="true">
              {index + 1}
            </span>
            <span className="receipt-step-label">
              <strong>{step.title}</strong>
              <small>{step.description}</small>
            </span>
            <span className="receipt-step-status">{step.status}</span>
            <span className="receipt-step-chevron" aria-hidden="true" />
          </button>
          <div className="receipt-step-content" aria-hidden="true">
            <div className="receipt-step-inner" />
          </div>
        </section>
      ))}
    </div>
  );
}

export function HomeSkeleton({ role = "admin" }: { role?: StaffRole }) {
  const groups = dashboardHomeGroups(role);
  return (
    <SkeletonStatus className="layout-stack">
      <h1 className="home-greeting">Olá, equipe.</h1>
      <section className="home-section">
        <div className="home-section-heading">
          <h2>O que você precisa fazer agora?</h2>
        </div>
        <div className="home-card-sections">
          {groups.map((group) => (
            <div key={group.label} className="home-card-section">
              <div className="task-card-grid">
                {group.links.map((card) => (
                  <div className="task-card" key={card.href}>
                    <div className="home-card-topline">
                      <span className="home-card-icon" aria-hidden="true">
                        <Icon name={card.icon} size={25} />
                      </span>
                    </div>
                    <div>
                      <h3>{card.label}</h3>
                      <p>{card.description}</p>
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
      <ReceiptStepsSkeleton
        steps={[
          {
            title: "Dados da entrega",
            description: "Fornecedor, documento e data do recebimento",
            status: "Pendente",
          },
          {
            title: "Itens recebidos",
            description: "Conclua os dados da entrega para abrir",
            status: "Aguardando etapa anterior",
          },
          {
            title: "Conferir e registrar",
            description: "Conclua os dados da entrega para abrir",
            status: "Aguardando etapa anterior",
          },
        ]}
      />
    </SkeletonStatus>
  );
}

export function DispatchPageSkeleton() {
  return (
    <SkeletonStatus className="receipt-page layout-stack">
      <HeadingSkeleton title="Despachar mercadoria" />
      <ReceiptStepsSkeleton
        steps={[
          {
            title: "Destino e dados do despacho",
            description: "Cliente, data, observações e condição de pagamento",
            status: "Pendente",
          },
          {
            title: "Itens a despachar",
            description: "Conclua o destino e os dados do despacho para abrir",
            status: "Aguardando etapa anterior",
          },
          {
            title: "Conferir e registrar",
            description: "Conclua o destino e os dados do despacho para abrir",
            status: "Aguardando etapa anterior",
          },
        ]}
      />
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
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton
        title="Estoque"
        actions={
          preview ? undefined : (
            <div className="flex flex-wrap gap-2">
              <span className="btn btn-secondary">Esteira de produção</span>
              {isAdmin && (
                <span className="btn btn-secondary">Ver movimentações</span>
              )}
              {canReceive && (
                <span className="btn btn-primary">＋ Novo recebimento</span>
              )}
            </div>
          )
        }
      />
      <section className="panel">
        <PanelHeadingSkeleton title="Posição do estoque" />
        {!preview && <CollapsedFiltersSkeleton />}
        {!preview && (
          <div className="lots-selection-bar">
            {isAdmin && (
              <span className="btn btn-secondary lots-selection-toggle">
                Selecionar vários
              </span>
            )}
          </div>
        )}
        <CollapsedFiltersSkeleton className="lot-column-filters" />
        <MobileCardsSkeleton
          className="lots-mobile-list"
          cardClass="lot-mobile-card"
        />
        <div className="table-scroll lots-desktop-table">
          <table>
            <thead>
              <tr>
                {["Item / lote", "Local", "Saldo", "Validade"].map((label) => (
                  <th key={label}>{label}</th>
                ))}
                <th className="table-actions">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 8 }, (_, row) => (
                <tr key={row}>
                  {[0, 1, 2, 3, 4].map((cell) => (
                    <td key={cell}>
                      <SkeletonLine
                        className={
                          cell === 0
                            ? "skeleton-line-title"
                            : "skeleton-line-sub"
                        }
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </SkeletonStatus>
  );
}

export function LotDetailSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton
        actions={
          <div className="flex flex-wrap gap-2">
            <span className="btn btn-secondary">Voltar ao estoque</span>
          </div>
        }
      />
      <div className="lot-summary">
        <div>
          <p className="muted text-sm">Saldo atual</p>
          <SkeletonLine className="skeleton-line-metric mt-2" />
        </div>
      </div>
      <section className="panel">
        <PanelHeadingSkeleton title="Rastreabilidade do lote" />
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
        <PanelHeadingSkeleton title="Histórico deste lote" />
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
        actions={
          <div className="flex flex-wrap gap-2">
            <span className="btn btn-primary">
              Consultar lote para movimentar
            </span>
          </div>
        }
      />
      <section className="panel">
        <PanelHeadingSkeleton title="Livro de movimentações" />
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
        actions={
          <div className="flex flex-wrap gap-2">
            <span className="btn btn-secondary">Estoque</span>
            {canReceive && (
              <span className="btn btn-primary">＋ Novo recebimento</span>
            )}
          </div>
        }
      />
      <section aria-label="Quadro da esteira de produção">
        <div className={boardStyles.board}>
          {([1, 2, 3, 4, 5] as const).map((stage) => (
            <section
              key={stage}
              className={boardStyles.column}
              data-stage={stage}
            >
              <header className={boardStyles.columnHeader}>
                <div className={boardStyles.columnHeading}>
                  <h2>{stockStages[stage]}</h2>
                  <span className={boardStyles.count}>0</span>
                </div>
                <p>Sem média registrada</p>
              </header>
              <p className={boardStyles.empty}>Nenhum lote nesta coluna</p>
            </section>
          ))}
        </div>
      </section>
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
            ["finance-indicator-saldo", "Saldo em caixa"],
            ["finance-indicator-receitas", "Entradas / Vendas"],
            ["finance-indicator-despesas", "Saídas / Custos"],
            ["finance-indicator-aberto", "Contas a pagar"],
          ].map(([tone, label]) => (
            <div key={label} className={`finance-indicator ${tone}`}>
              <span>{label}</span>
              <SkeletonLine className="skeleton-line-metric" />
            </div>
          ))}
        </section>
        <CollapsedSidePanelSkeleton title="Custo e Precificação" />
        <CollapsedSidePanelSkeleton title="Assistente financeiro" />
        <div className="finance-statement">
          <section className="panel">
            <div className="panel-heading">
              <h2>Extrato</h2>
              <div className="finance-toolbar no-print">
                <span className="btn btn-secondary">Exportar</span>
                <span className="btn btn-primary">Novo lançamento</span>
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
          <PanelHeadingSkeleton title="Bater ponto" />
          <div className="panel-inset grid gap-4">
            <div>
              <p className="muted text-sm">Batidas de hoje</p>
              <p className="muted mt-2 text-sm">
                Nenhuma batida registrada hoje.
              </p>
            </div>
            <div className="field">
              <span className="field-label">Próxima batida</span>
              <div className="time-clock-punch-options">
                <span className="btn btn-primary">Entrada · sugerida</span>
                <span className="btn btn-secondary">Saída</span>
              </div>
            </div>
            <div className="grid gap-2">
              <span className="field-label mb-0">
                Foto ao vivo obrigatória *
              </span>
              <span className="btn btn-secondary">Tirar foto agora</span>
            </div>
            <span className="btn btn-primary">Registrar ponto</span>
          </div>
        </section>
        {role === "admin" && (
          <CollapsedSidePanelSkeleton title="Local de referência" />
        )}
        <section className="panel">
          <PanelHeadingSkeleton title="Registros de ponto" />
          <CollapsedFiltersSkeleton />
          <div className="panel-inset grid gap-4">
            <MobileCardsSkeleton
              className="time-clock-mobile-list"
              cardClass="time-clock-mobile-card"
            />
            <div className="table-scroll time-clock-desktop-table">
              <TableRowsSkeleton
                rows={5}
                columns={["Foto", "Colaborador", "Data e hora", "Tipo"]}
              />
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
    icon: "product" as const,
    order: "01",
    manager: true,
  },
  {
    title: "Produtos cadastrados",
    description:
      "Polpas prontas da fábrica, com Pacote 100g, validade congelada e ficha técnica.",
    icon: "sale" as const,
    order: "02",
    manager: true,
  },
  {
    title: "Embalagens cadastradas",
    description:
      "Pacotes, caixas e sacolas usados no estoque e na ficha técnica das polpas.",
    icon: "variant" as const,
    order: "03",
    manager: true,
  },
  {
    title: "Fornecedores cadastrados",
    description:
      "Organize a identificação e os contatos de cada fornecedor do recebimento.",
    icon: "supplier" as const,
    order: "04",
    manager: true,
  },
  {
    title: "Clientes cadastrados",
    description:
      "Organize a identificação e os contatos de cada cliente do despacho.",
    icon: "customer" as const,
    order: "05",
    manager: true,
  },
  {
    title: "Contas e pagamentos",
    description:
      "Bancos, caixa em espécie, carteiras digitais e métodos de pagamento vinculados.",
    icon: "wallet" as const,
    order: "06",
    manager: false,
  },
  {
    title: "Locais de estoque",
    description: "Configure áreas, estoques físicos e freezers da fábrica.",
    icon: "location" as const,
    order: "07",
    manager: false,
  },
  {
    title: "Categorias",
    description: "Agrupe os itens para facilitar consultas e recebimentos.",
    icon: "category" as const,
    order: "08",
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
            <div className="catalog-hub-order" aria-hidden="true">
              {card.order}
            </div>
            <span className="module-card-icon" aria-hidden="true">
              <Icon name={card.icon} size={24} />
            </span>
            <div>
              <h2>{card.title}</h2>
              <p>{card.description}</p>
            </div>
          </div>
        ))}
      </section>
      <aside className="catalog-flow-note">
        <span className="badge badge-green">Ordem recomendada</span>
        <p>
          Cadastre os itens recebidos, as embalagens usadas na produção e as
          polpas prontas. Depois informe o fornecedor, o cliente do despacho, as
          contas e métodos de pagamento e o local físico onde o lote ficará
          guardado.
        </p>
        <span className="text-link">Ir para recebimento</span>
      </aside>
    </SkeletonStatus>
  );
}

export function CatalogListSkeleton({ actions = 1 }: { actions?: number }) {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton
        actions={
          actions > 0 ? (
            <div className="flex flex-wrap gap-2">
              <span className="btn btn-primary">＋ Novo cadastro</span>
            </div>
          ) : undefined
        }
      />
      <section className="panel">
        <PanelHeadingSkeleton title="Cadastros da fábrica" />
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
        actions={
          <div className="flex flex-wrap gap-2">
            <span className="btn btn-primary">＋ Nova conta</span>
            <span className="btn btn-secondary">＋ Novo método</span>
          </div>
        }
      />
      <section className="panel">
        <PanelHeadingSkeleton title="Contas e bancos" />
        <CollapsedFiltersSkeleton />
        <TableRowsSkeleton rows={5} />
      </section>
      <section className="panel">
        <PanelHeadingSkeleton title="Métodos de pagamento" />
        <TableRowsSkeleton rows={5} />
      </section>
    </SkeletonStatus>
  );
}

export function SupportSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton
        title="Suporte"
        actions={
          <div className="flex flex-wrap gap-2">
            <span className="btn btn-primary">Reportar problema</span>
          </div>
        }
      />
      <p className="support-lead muted">
        Acompanhe os relatos enviados pelo sistema, atualize a situação e
        registre a resolução.
      </p>
      <section className="support-status-grid">
        {[
          ["A fazer", "Novos relatos entram aqui"],
          ["Em análise", "Chamados nesta etapa"],
          ["Em andamento", "Chamados nesta etapa"],
          ["Finalizados", "Chamados encerrados"],
        ].map(([label, hint]) => (
          <div key={label} className="support-status-card">
            <span>{label}</span>
            <SkeletonLine className="skeleton-line-metric" />
            <small>{hint}</small>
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
            <Icon name="bot" size={26} /> Liza
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="btn btn-secondary">Lembretes</span>
            {role === "admin" && (
              <span className="text-link text-sm">Histórico da equipe</span>
            )}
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
        <span className="text-link">← Voltar ao meu chat</span>
        <h1 className="mt-4 text-2xl font-semibold">Histórico da equipe</h1>
        <p className="muted mt-2 text-sm">
          Visualização exclusiva do administrador. Cada pessoa tem um único
          chat.
        </p>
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
        <span className="text-link">← Histórico da equipe</span>
        <SkeletonLine className="skeleton-line-page-title mt-4" />
        <p className="muted mt-2 text-sm">
          Leitura exclusiva do administrador.
        </p>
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
        <h2 id="account-details">Dados da conta</h2>
        <dl className="account-details">
          {["Nome", "E-mail", "Telefone", "Perfil"].map((label) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <SkeletonLine className="skeleton-line-title" />
              </dd>
            </div>
          ))}
        </dl>
        <div className="account-actions">
          <span className="btn btn-secondary">Editar</span>
          <span className="btn btn-secondary">Trocar senha</span>
        </div>
      </section>
      {role === "admin" && (
        <section className="panel panel-inset account-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="account-users">Usuários</h2>
            <span className="btn btn-primary">Convidar pessoa</span>
          </div>
          <p className="muted">Cadastros e acessos da equipe Frutalize.</p>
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
        <PanelHeadingSkeleton title="Registros preservados" />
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
      <HeadingSkeleton
        title="Produção"
        actions={
          <div className="flex flex-wrap gap-2">
            <span className="btn btn-secondary">Preparo de frutas</span>
            <span className="btn btn-secondary">Procedimentos e qualidade</span>
            <span className="btn btn-primary">Nova ordem</span>
          </div>
        }
      />
      <nav className="production-view-tabs">
        <span className="btn btn-primary">Em andamento</span>
        <span className="btn btn-secondary">Encerradas</span>
        <span className="btn btn-secondary">Todas</span>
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
      <HeadingSkeleton
        title="Nova ordem"
        actions={
          <div className="flex flex-wrap gap-2">
            <span className="btn btn-secondary">Voltar às ordens</span>
          </div>
        }
      />
      <section className="dashboard-shell">
        <div className="dashboard-heading">
          <h2>Criar ordem de produção</h2>
          <span className="btn btn-secondary">Atualizar</span>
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
      <HeadingSkeleton
        actions={
          <div className="flex flex-wrap gap-2">
            <span className="btn btn-secondary">Voltar às ordens</span>
          </div>
        }
      />
      <section className="panel">
        <PanelHeadingSkeleton title="Resumo da ordem" />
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
        <PanelHeadingSkeleton title="Insumos consumidos" />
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
        <p className="notice">
          Cadastre somente informações verificadas com os responsáveis. Cada
          alteração gera um rascunho de revisão; a liberação exige revisão e
          aprovação registradas.
        </p>
        {[
          "Revisões e aprovações",
          "Equipamentos e instrumentos",
          "Embalagens",
          "Novo procedimento",
        ].map((title) => (
          <section key={title} className="panel panel-inset">
            <h2 className="text-lg font-semibold">{title}</h2>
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
          <h2 className="text-2xl font-bold">Instruções por fruta</h2>
          <SkeletonLine className="skeleton-line-lead mt-2" />
          <SkeletonLine className="skeleton-btn-block mt-5" />
          <SkeletonLine className="skeleton-btn-block mt-3" />
          <SkeletonLine className="skeleton-btn mt-5" />
        </section>
        <div className="grid content-start gap-5">
          <section className="panel panel-inset">
            <h2 className="text-2xl font-bold">Lembrete de descanso</h2>
            <SkeletonLine className="skeleton-line-lead mt-2" />
            <SkeletonLine className="skeleton-btn-block mt-5" />
          </section>
          <section className="panel panel-inset">
            <h2 className="text-2xl font-bold">Preparo</h2>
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
      <HeadingSkeleton
        title={
          {
            inventory: "Inventário físico",
            receiving: "Inspeções e documentos",
            staff: "Usuários",
            alerts: "Alertas e temperaturas",
            finance: "Financeiro",
            commercial: "Pedidos e expedição",
            time: "Apontamentos de atividade",
          }[module] ?? "Usuários"
        }
      />
      <div className="layout-stack">
        <div className="grid gap-3 lg:grid-cols-2">
          {Array.from({ length: forms }, (_, index) => (
            <details key={index} className="panel panel-inset">
              <summary className="cursor-pointer font-semibold">
                <SkeletonLine className="skeleton-line-title" />
              </summary>
            </details>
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
          <span className="text-link">Reportar problema</span>
          <span className="btn btn-secondary">Sair</span>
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

export function LoginSkeleton() {
  return (
    <SkeletonStatus className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      <section className="hidden overflow-hidden bg-[#194d2e] px-12 py-10 text-white lg:flex lg:flex-col">
        <div className="my-auto max-w-xl">
          <h1 className="text-5xl leading-[1.05] font-semibold tracking-[-0.04em]">
            Toda a operação da fábrica em um só lugar.
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-8 text-white/70">
            Estoque, lotes, recebimentos e rastreabilidade com acesso seguro
            para a equipe Frutalize.
          </p>
        </div>
      </section>
      <section className="page-inset flex min-h-screen items-center justify-center">
        <div className="w-full max-w-md">
          <div className="mb-10">
            <SkeletonLine className="skeleton-logo" />
          </div>
          <h2 className="text-3xl font-semibold tracking-[-0.035em] text-foreground">
            Bem-vindo de volta
          </h2>
          <p className="mt-3 leading-7 text-muted">
            Entre com seu e-mail e sua senha.
          </p>
          <SkeletonLine className="skeleton-btn-block mt-6" />
          <SkeletonLine className="skeleton-btn-block mt-4" />
          <span className="btn btn-primary mt-6">Entrar</span>
        </div>
      </section>
    </SkeletonStatus>
  );
}

export function FirstAccessSkeleton() {
  return (
    <SkeletonStatus className="page-inset mx-auto flex min-h-screen max-w-md items-center">
      <section className="panel panel-inset w-full">
        <SkeletonLine className="skeleton-logo mb-7" />
        <h1 className="text-2xl font-semibold">Defina sua senha</h1>
        <p className="muted mt-3 text-sm leading-6">
          Crie uma nova senha para entrar no sistema.
        </p>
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
      <section aria-label="Quadro da esteira de produção">
        <div className={boardStyles.board}>
          {([1, 2, 3, 4, 5] as const).map((stage) => (
            <section
              key={stage}
              className={boardStyles.column}
              data-stage={stage}
            >
              <header className={boardStyles.columnHeader}>
                <div className={boardStyles.columnHeading}>
                  <h2>{stockStages[stage]}</h2>
                  <span className={boardStyles.count}>0</span>
                </div>
                <p>Sem média registrada</p>
              </header>
              <p className={boardStyles.empty}>Nenhum lote nesta coluna</p>
            </section>
          ))}
        </div>
      </section>
    </SkeletonStatus>
  );
}

export function VisualizarLoteSkeleton() {
  return (
    <SkeletonStatus className="layout-stack">
      <HeadingSkeleton />
      <section className="panel">
        <PanelHeadingSkeleton title="Rastreabilidade do lote" />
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
        <PanelHeadingSkeleton title="Cadastros da fábrica" />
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
  if (pathname.startsWith("/dashboard/cadastros/"))
    return <CatalogListSkeleton />;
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
  if (pathname === "/login") return <LoginSkeleton />;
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
