import { dashboardNavGroups } from "@/lib/navigation";

export type TourRole = "admin" | "manager" | "collaborator" | string;

export type TourStep = {
  title: string;
  text: string;
  mobileText?: string;
  targets: string[];
  /** Quando informado, o passo só entra se o perfil enxerga esse atalho. */
  href?: string;
};

export type PageGuide = {
  key: string;
  steps: TourStep[];
};

const homeGuide: PageGuide = {
  key: "home",
  steps: [
    {
      title: "Sua página inicial",
      text: "Aqui você começa o dia: o sistema cumprimenta você e reúne os atalhos da operação.",
      targets: ['[data-tour="home-greeting"]', "h1.home-greeting"],
    },
    {
      title: "Atalhos da operação",
      text: "Cada cartão abre uma tarefa liberada para o seu perfil, como receber, produzir, despachar ou consultar.",
      targets: ['[data-tour="home-cards"]', ".home-card-sections"],
    },
    {
      title: "Menu da conta",
      text: "No Menu você troca o tema claro ou escuro e reporta um problema para o suporte.",
      mobileText:
        "Toque em Menu para trocar o tema claro ou escuro e reportar um problema.",
      targets: [
        '[data-tour="nav-receive"]',
        '[data-tour="mobile-menu"]',
        ".main-nav",
        ".mobile-nav",
      ],
    },
    {
      title: "Reveja o tutorial",
      text: "O botão Tutorial, no topo, reabre esta visão geral ou o guia da tela em que você estiver.",
      targets: ['[data-tour="tour-button"]'],
    },
  ],
};

const receiptGuide: PageGuide = {
  key: "receipt",
  steps: [
    {
      title: "Recebimento",
      text: "Registre a entrada de frutas, embalagens e outros materiais, com conferência e custo.",
      targets: ['[data-tour="page-heading"]', ".page-heading"],
    },
    {
      title: "Dados da entrega",
      text: "Informe o fornecedor, o documento e a data. A foto da nota ajuda a preencher os campos.",
      targets: ['[data-tour="receipt-delivery"]', "#receipt-step-delivery"],
    },
    {
      title: "Itens recebidos",
      text: "Inclua cada item, a quantidade, o peso e o local de armazenamento antes de concluir.",
      targets: ['[data-tour="receipt-items"]', "#receipt-step-items"],
    },
    {
      title: "Conferir e salvar",
      text: "Revise totais e pagamento. O tutorial só explica: nada é gravado até você confirmar o recebimento.",
      targets: ['[data-tour="receipt-form"]', ".receipt-form"],
    },
  ],
};

const productionGuide: PageGuide = {
  key: "production",
  steps: [
    {
      title: "Esteira de produção",
      text: "Acompanhe os lotes da fruta ao congelamento. Cada coluna é uma etapa do processo.",
      targets: ['[data-tour="page-heading"]', ".page-heading"],
    },
    {
      title: "Quadro de etapas",
      text: "Os cartões mostram o lote, o item e o tempo na etapa. Avance só quando o trabalho daquela fase terminar.",
      targets: [
        '[data-tour="production-board"]',
        '[aria-label="Quadro da esteira de produção"]',
      ],
    },
    {
      title: "Próximo passo",
      text: "Use as ações do cartão para enviar à preparação, concluir o preparo ou registrar a polpa pronta.",
      targets: ['[data-tour="production-board"]', ".page-heading"],
    },
  ],
};

const stockGuide: PageGuide = {
  key: "stock",
  steps: [
    {
      title: "Estoque",
      text: "Consulte lotes, saldos, validades e o local de cada item armazenado.",
      targets: ['[data-tour="page-heading"]', ".page-heading"],
    },
    {
      title: "Filtros",
      text: "Busque por produto, lote, fornecedor ou local. Filtre validade e lotes sem saldo.",
      targets: ['[data-tour="page-filters"]', ".filter-bar", ".lot-filters"],
    },
    {
      title: "Lista de lotes",
      text: "Abra um lote para ver o histórico. A validade próxima ou vencida aparece em destaque.",
      targets: ['[data-tour="stock-lots"]', ".lots-mobile-list", ".panel"],
    },
  ],
};

const dispatchGuide: PageGuide = {
  key: "dispatch",
  steps: [
    {
      title: "Despachar mercadoria",
      text: "Envie polpas prontas ao cliente, baixe o estoque e registre a venda.",
      targets: ['[data-tour="page-heading"]', ".page-heading"],
    },
    {
      title: "Cliente e itens",
      text: "Escolha o cliente, os lotes disponíveis e as quantidades. O sistema sugere o preço quando houver.",
      targets: ['[data-tour="dispatch-form"]', ".receipt-form"],
    },
    {
      title: "Pagamento",
      text: "Informe se a venda foi paga e a conta usada. Confira tudo antes de confirmar o despacho.",
      targets: ['[data-tour="dispatch-form"]', ".receipt-form"],
    },
  ],
};

function catalogGuide(
  key: string,
  title: string,
  itemLabel: string,
): PageGuide {
  return {
    key,
    steps: [
      {
        title,
        text: `Consulte e mantenha o cadastro de ${itemLabel} usados na operação.`,
        targets: ['[data-tour="page-heading"]', ".page-heading"],
      },
      {
        title: "Novo cadastro",
        text: `Use Novo cadastro para incluir ${itemLabel}. O tutorial não abre nem salva o formulário.`,
        targets: [
          '[data-tour="page-heading"] .btn-primary',
          ".page-heading .btn-primary",
        ],
      },
      {
        title: "Busca e lista",
        text: "Pesquise pelo nome e abra um registro para editar, sem perder o histórico.",
        targets: ['[data-tour="page-filters"]', ".filter-bar", ".panel"],
      },
    ],
  };
}

const financeGuide: PageGuide = {
  key: "finance",
  steps: [
    {
      title: "Financeiro",
      text: "Acompanhe o caixa, as vendas, os custos e as contas a pagar em um só lugar.",
      targets: ['[data-tour="page-heading"]', ".page-heading"],
    },
    {
      title: "Indicadores",
      text: "Os cartões mostram saldo, entradas e saídas. Toque em um deles para filtrar o extrato.",
      targets: ['[data-tour="finance-indicators"]', ".finance-indicators"],
    },
    {
      title: "Extrato",
      text: "Cada lançamento pode ser aberto para ver o lote e os detalhes. Exporte quando precisar conferir.",
      targets: ['[data-tour="finance-statement"]', "#finance-extrato"],
    },
  ],
};

const usersGuide: PageGuide = {
  key: "users",
  steps: [
    {
      title: "Usuários",
      text: "Gerencie a equipe, os convites, os papéis e o acesso de cada pessoa.",
      targets: ['[data-tour="page-heading"]', ".page-heading", "h1"],
    },
    {
      title: "Convites",
      text: "Crie um convite para o primeiro acesso. A pessoa define a senha pelo link individual.",
      targets: ['[data-tour="staff-workspace"]', ".layout-stack"],
    },
    {
      title: "Equipe ativa",
      text: "Na lista, confira quem está ativo e o papel de cada pessoa antes de alterar o acesso.",
      targets: ['[data-tour="staff-workspace"]', ".layout-stack"],
    },
  ],
};

const assistantGuide: PageGuide = {
  key: "assistant",
  steps: [
    {
      title: "Liza",
      text: "Pergunte sobre estoque, produção e financeiro. A Liza responde com os dados do sistema.",
      targets: ['[data-tour="assistant"]', ".assistant-shell", "h1"],
    },
    {
      title: "Escreva ou dite",
      text: "Use o campo de mensagem para perguntar. Confirme qualquer ação sugerida antes de gravar.",
      targets: ['[data-tour="assistant-composer"]', ".assistant-composer"],
    },
    {
      title: "Lembretes",
      text: "Peça para organizar lembretes da operação. Eles ficam disponíveis nesta mesma tela.",
      targets: ['[data-tour="assistant"]', ".assistant-shell"],
    },
  ],
};

const supportGuide: PageGuide = {
  key: "support",
  steps: [
    {
      title: "Suporte",
      text: "Acompanhe os problemas reportados, atualize a situação e registre a resolução.",
      targets: ['[data-tour="page-heading"]', ".page-heading"],
    },
    {
      title: "Fila de relatos",
      text: "Os cartões separam o que está aberto, em andamento e resolvido.",
      targets: ['[data-tour="support-status"]', ".support-status-grid"],
    },
    {
      title: "Filtros",
      text: "Busque um relato e filtre pela situação para achar o chamado certo.",
      targets: ['[data-tour="page-filters"]', ".filter-bar"],
    },
  ],
};

const movementsGuide: PageGuide = {
  key: "movements",
  steps: [
    {
      title: "Movimentações",
      text: "Veja entradas, saídas, perdas e envios à produção em ordem de data.",
      targets: ['[data-tour="page-heading"]', ".page-heading"],
    },
    {
      title: "Filtros",
      text: "Busque por item ou lote e restrinja o período para conferir o histórico.",
      targets: ['[data-tour="page-filters"]', ".filter-bar"],
    },
    {
      title: "Histórico",
      text: "Cada linha mostra o tipo de movimento, a quantidade e o responsável.",
      targets: [".panel", '[data-tour="page-heading"]'],
    },
  ],
};

const accountsGuide: PageGuide = {
  key: "accounts",
  steps: [
    {
      title: "Contas e pagamentos",
      text: "Cadastre bancos, caixa em espécie e os métodos usados no recebimento e no despacho.",
      targets: ['[data-tour="page-heading"]', ".page-heading"],
    },
    {
      title: "Nova conta ou método",
      text: "Use os botões do topo para incluir uma conta ou um método. O tutorial não grava nada.",
      targets: ['[data-tour="page-heading"] .btn-primary', ".page-heading"],
    },
    {
      title: "Lista",
      text: "Consulte, edite ou arquive sem apagar registros anteriores.",
      targets: ['[data-tour="page-filters"]', ".panel"],
    },
  ],
};

const accountGuide: PageGuide = {
  key: "account",
  steps: [
    {
      title: "Minha conta",
      text: "Aqui ficam seus dados, o telefone e a troca de senha.",
      targets: ['[data-tour="account-page"]', ".account-page", "h1"],
    },
    {
      title: "Dados da conta",
      text: "Confira nome, e-mail e perfil. Atualize o telefone quando a equipe precisar falar com você.",
      targets: ['[data-tour="account-page"] .account-panel', ".account-panel"],
    },
    {
      title: "Senha",
      text: "Altere a senha nesta página. Use uma senha só sua e não compartilhe o acesso.",
      targets: ['[data-tour="account-page"]', ".account-page"],
    },
  ],
};

export const pageGuides: Record<string, PageGuide> = {
  home: homeGuide,
  receipt: receiptGuide,
  production: productionGuide,
  stock: stockGuide,
  dispatch: dispatchGuide,
  items: catalogGuide(
    "items",
    "Itens cadastrados",
    "frutas, insumos e materiais",
  ),
  products: catalogGuide("products", "Produtos cadastrados", "polpas prontas"),
  packaging: catalogGuide(
    "packaging",
    "Embalagens cadastradas",
    "pacotes, caixas e sacolas",
  ),
  suppliers: catalogGuide(
    "suppliers",
    "Fornecedores cadastrados",
    "fornecedores",
  ),
  customers: catalogGuide("customers", "Clientes cadastrados", "clientes"),
  accounts: accountsGuide,
  finance: financeGuide,
  users: usersGuide,
  assistant: assistantGuide,
  support: supportGuide,
  movements: movementsGuide,
  account: accountGuide,
  ponto: {
    key: "ponto",
    steps: [
      {
        title: "Ponto",
        text: "Registre a entrada e a saída com localização e foto.",
        targets: ['[data-tour="page-heading"]', ".page-heading"],
      },
      {
        title: "Batida do dia",
        text: "Confira o turno atual e registre a próxima batida quando estiver no local.",
        targets: ['[data-tour="ponto-panel"]', ".panel"],
      },
      {
        title: "Dispensar o guia",
        text: "Use Dispensar para fechar. O botão Tutorial reabre este guia quando quiser.",
        targets: ['[data-tour="tour-button"]', '[data-tour="page-heading"]'],
      },
    ],
  },
  time: {
    key: "time",
    steps: [
      {
        title: "Registro de ponto",
        text: "Acompanhe os apontamentos de atividade da equipe nesta tela.",
        targets: ['[data-tour="page-heading"]', ".page-heading", "h1"],
      },
      {
        title: "Consultar registros",
        text: "Veja quem registrou a atividade e em qual horário, sem alterar o histórico.",
        targets: ['[data-tour="staff-workspace"]', ".layout-stack"],
      },
      {
        title: "Dispensar o guia",
        text: "Use Dispensar para fechar. O botão Tutorial reabre este guia quando quiser.",
        targets: ['[data-tour="tour-button"]', '[data-tour="page-heading"]'],
      },
    ],
  },
  management: {
    key: "management",
    steps: [
      {
        title: "Esta tela",
        text: "Aqui ficam os registros e as ações liberadas para o seu perfil.",
        targets: ['[data-tour="page-heading"]', ".page-heading", "h1"],
      },
      {
        title: "Consultar antes de agir",
        text: "Leia a lista e os detalhes. O guia só explica e não grava nada.",
        targets: ['[data-tour="staff-workspace"]', ".layout-stack"],
      },
      {
        title: "Dispensar o guia",
        text: "Use Dispensar para fechar. O botão Tutorial reabre este guia quando quiser.",
        targets: ['[data-tour="tour-button"]', "h1"],
      },
    ],
  },
};

const overviewAreas: TourStep[] = [
  {
    href: "/dashboard",
    title: "Início",
    text: "Esta é a porta de entrada. Daqui você abre as tarefas do dia liberadas para o seu perfil.",
    targets: [
      '[data-tour="nav-home"]',
      '[data-tour="home-greeting"]',
      "h1.home-greeting",
      ".mobile-nav",
    ],
  },
  {
    href: "/dashboard/assistente",
    title: "Liza",
    text: "A Liza responde perguntas sobre a operação e ajuda a organizar lembretes.",
    mobileText:
      "Toque em Liza, na barra de baixo, para perguntar sobre a operação.",
    targets: [
      '[data-tour="nav-assistant"]',
      '.mobile-nav a[href="/dashboard/assistente"]',
      '[data-tour="mobile-menu"]',
    ],
  },
  {
    href: "/dashboard/recebimentos/novo",
    title: "Receber mercadoria",
    text: "Comece por aqui quando chegar fruta, embalagem ou outro material.",
    mobileText: "No Menu, abra Receber para registrar a entrada de mercadoria.",
    targets: [
      '[data-tour="nav-receive"]',
      'a.task-card[href="/dashboard/recebimentos/novo"]',
      '[data-tour="mobile-menu"]',
    ],
  },
  {
    href: "/dashboard/esteira",
    title: "Esteira de produção",
    text: "Acompanhe o lote da fruta ao congelamento e avance cada etapa no quadro.",
    mobileText: "No Menu, abra Esteira para acompanhar a produção.",
    targets: [
      '[data-tour="nav-production"]',
      'a.task-card[href="/dashboard/esteira"]',
      '[data-tour="mobile-menu"]',
    ],
  },
  {
    href: "/dashboard/lotes",
    title: "Estoque",
    text: "Consulte saldos, lotes e validades antes de produzir ou despachar.",
    mobileText: "No Menu, abra Estoque para ver lotes e validades.",
    targets: [
      '[data-tour="nav-stock"]',
      'a.task-card[href="/dashboard/lotes"]',
      '[data-tour="mobile-menu"]',
    ],
  },
  {
    href: "/dashboard/financeiro",
    title: "Financeiro",
    text: "Veja o caixa, as vendas e as contas a pagar depois que a operação registrar os movimentos.",
    mobileText: "No Menu, abra Financeiro para acompanhar o caixa.",
    targets: [
      '[data-tour="nav-finance"]',
      'a.task-card[href="/dashboard/financeiro"]',
      '[data-tour="mobile-menu"]',
    ],
  },
];

export function visibleTourHrefs(role?: TourRole | null) {
  return new Set(
    dashboardNavGroups(role).flatMap((group) =>
      group.links.map((link) => link.href),
    ),
  );
}

export function overviewStepsForRole(role?: TourRole | null): TourStep[] {
  const visible = visibleTourHrefs(role);
  const areas = overviewAreas.filter(
    (step) => step.href && visible.has(step.href),
  );
  return [
    ...areas,
    {
      title: "Menu",
      text: "No Menu você troca o tema claro ou escuro e reporta um problema para o suporte.",
      mobileText:
        "Toque em Menu para trocar o tema claro ou escuro e reportar um problema.",
      targets: [
        '[data-tour="account-menu"]',
        ".sidebar-menu-button",
        '[data-tour="mobile-menu"]',
        ".sidebar-controls",
      ],
    },
  ];
}

export const overviewSteps = overviewStepsForRole("admin");

export function welcomeTextForRole(role?: TourRole | null) {
  const titles = overviewStepsForRole(role)
    .filter((step) => step.href)
    .map((step) => step.title.toLowerCase());
  if (!titles.length)
    return "Em poucos passos, veja a tela inicial e o menu da sua conta.";
  return "Em poucos passos, veja o menu, a tela inicial e as áreas liberadas para o seu perfil.";
}

export function navTourId(href: string) {
  if (href === "/dashboard") return "nav-home";
  if (href === "/dashboard/recebimentos/novo") return "nav-receive";
  if (href === "/dashboard/esteira") return "nav-production";
  if (href === "/dashboard/despachos/novo") return "nav-dispatch";
  if (href === "/dashboard/lotes") return "nav-stock";
  if (href === "/dashboard/financeiro") return "nav-finance";
  if (href === "/dashboard/assistente") return "nav-assistant";
  if (href === "/dashboard/ponto") return "nav-ponto";
  if (href === "/dashboard/suporte") return "nav-support";
  if (href === "/dashboard/gestao/staff") return "nav-users";
  if (href.startsWith("/dashboard/cadastros/"))
    return `nav-${href.slice("/dashboard/cadastros/".length)}`;
  return undefined;
}

export function pageKeyFromPath(pathname: string): string | null {
  if (pathname === "/dashboard") return "home";
  if (pathname === "/visualizar") return "production";
  if (pathname === "/visualizar/estoque") return "stock";
  if (pathname.startsWith("/dashboard/recebimentos")) return "receipt";
  if (
    pathname.startsWith("/dashboard/esteira") ||
    pathname.startsWith("/dashboard/producao") ||
    pathname.startsWith("/dashboard/preparo")
  )
    return "production";
  if (pathname.startsWith("/dashboard/lotes")) return "stock";
  if (pathname.startsWith("/dashboard/despachos")) return "dispatch";
  if (pathname.startsWith("/dashboard/movimentacoes")) return "movements";
  if (pathname.startsWith("/dashboard/historico")) return "production";
  if (pathname.startsWith("/dashboard/financeiro")) return "finance";
  if (pathname.startsWith("/dashboard/assistente")) return "assistant";
  if (pathname.startsWith("/dashboard/ponto")) return "ponto";
  if (pathname.startsWith("/dashboard/suporte")) return "support";
  if (pathname.startsWith("/dashboard/conta")) return "account";
  if (pathname.startsWith("/dashboard/gestao/staff")) return "users";
  if (pathname.startsWith("/dashboard/gestao/time")) return "time";
  if (pathname.startsWith("/dashboard/gestao/")) return "management";
  const catalog = pathname.match(/^\/dashboard\/cadastros\/([^/]+)/);
  if (catalog) {
    const slug = catalog[1];
    if (slug === "itens") return "items";
    if (slug === "produtos") return "products";
    if (slug === "embalagens" || slug === "apresentacoes") return "packaging";
    if (slug === "fornecedores") return "suppliers";
    if (slug === "clientes") return "customers";
    if (slug === "contas") return "accounts";
    if (pageGuides[slug]) return slug;
    return "items";
  }
  if (pathname === "/dashboard/cadastros") return "items";
  return null;
}

const pageGuideHrefs: Record<string, string | null> = {
  home: "/dashboard",
  receipt: "/dashboard/recebimentos/novo",
  production: "/dashboard/esteira",
  stock: "/dashboard/lotes",
  dispatch: "/dashboard/despachos/novo",
  movements: "/dashboard/lotes",
  items: "/dashboard/cadastros/itens",
  products: "/dashboard/cadastros/produtos",
  packaging: "/dashboard/cadastros/embalagens",
  suppliers: "/dashboard/cadastros/fornecedores",
  customers: "/dashboard/cadastros/clientes",
  accounts: "/dashboard/cadastros/contas",
  finance: "/dashboard/financeiro",
  users: "/dashboard/gestao/staff",
  assistant: "/dashboard/assistente",
  ponto: "/dashboard/ponto",
  support: "/dashboard/suporte",
  account: null,
};

export function pageGuideForPath(pathname: string, role?: TourRole | null) {
  const key = pageKeyFromPath(pathname);
  if (!key) return null;
  const guide = pageGuides[key] ?? null;
  if (!guide || role == null) return guide;
  const href = pageGuideHrefs[key];
  if (href && !visibleTourHrefs(role).has(href)) return null;
  if (!href && visibleTourHrefs(role).size === 0) return null;
  return guide;
}

export function stepText(step: TourStep, mobile: boolean) {
  return mobile && step.mobileText ? step.mobileText : step.text;
}

export function allTourCopy() {
  const steps = [
    ...overviewStepsForRole("admin"),
    ...overviewStepsForRole("collaborator"),
    ...Object.values(pageGuides).flatMap((guide) => guide.steps),
  ];
  return [
    welcomeTextForRole("admin"),
    welcomeTextForRole("collaborator"),
    ...steps.flatMap((step) =>
      [step.title, step.text, step.mobileText].filter(Boolean),
    ),
  ] as string[];
}
