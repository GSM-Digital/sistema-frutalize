import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  applyStreamEvent,
  buildUserMessage,
  cancelAction,
  confirmAction,
  sendAgentMessage,
  UNAVAILABLE_MESSAGE,
} from "../src/lib/agent-client";
import {
  attachmentKind,
  clipboardImages,
  MAX_ATTACHMENT_BYTES,
  MAX_IMAGE_BYTES,
  resolveType,
  validateAttachments,
} from "../src/lib/attachments";
import {
  prepareModelHistory,
  readAgentInput,
} from "../src/lib/agent/message-input";
import { personalProfileReply } from "../src/lib/agent/personal-profile";
import { replyWithReadableLabels } from "../src/lib/agent/reply-labels";
import {
  dashboardAreas,
  dashboardHomeGroups,
  dashboardNavGroups,
  dashboardSidebarGroups,
  isNavActive,
  mobileActiveIndex,
  mobileBarItems,
  productionBoardArea,
  stockItemsNavigationLink,
  stockPackagingNavigationLink,
  stockProductsNavigationLink,
  stockCustomersNavigationLink,
  stockAccountsNavigationLink,
  stockSuppliersNavigationLink,
  teamNavigationLink,
} from "../src/lib/navigation";
import { dictationMediaType, transcribeDictation } from "../src/lib/voice";

test("responde consultas do próprio cadastro com os dados disponíveis", () => {
  const profile = { phone: "(00) 90000-0000", birth_date: "2000-02-29" };
  assert.equal(
    personalProfileReply("Que dia é meu aniversário?", profile),
    "Seu aniversário é em **29 de fevereiro**.",
  );
  assert.match(
    personalProfileReply(
      "Qual é o meu telefone e a minha data de nascimento?",
      profile,
    ) ?? "",
    /90000-0000[\s\S]+29\/02\/2000/,
  );
  assert.equal(
    personalProfileReply("Qual é o telefone da Ana?", profile),
    null,
  );
  assert.equal(
    personalProfileReply("Me lembre de atualizar meu telefone", profile),
    null,
  );
  assert.equal(
    personalProfileReply("Qual é a minha data de nascimento?", {}),
    "Sua data de nascimento ainda não está no cadastro.",
  );
});

test("mantém consultas pessoais e avisos de aniversário fora do histórico do modelo", () => {
  const recent = [
    {
      role: "user",
      content: { text: "Qual é meu telefone?", localOnly: true },
    },
    {
      role: "assistant",
      content: { text: "(00) 90000-0000", localOnly: true },
    },
    {
      role: "assistant",
      content: { text: "Feliz aniversário!", localOnly: true },
    },
  ];
  const latest = "Como funciona a produção?";
  assert.deepEqual(prepareModelHistory(recent, latest), {
    history: [],
    text: latest,
  });
});

test("exibe nomes e validade em português nas respostas já salvas", () => {
  const id = "219c0032-a0aa-4cc3-86a4-0789475f6c93";
  const text = [
    "Qual o nome ou ID do fornecedor?",
    `O recebimento vai para o **Estoque de frutas** (\`${id}\`)?`,
    "Qual a validade (AAAA-MM-DD)? A origem é do fornecedor (`supplier`) ou interna (`internal`)?",
    `[Abrir lote](/dashboard/lotes/${id})`,
  ].join("\n");
  assert.equal(
    replyWithReadableLabels(text),
    [
      "Qual o nome do fornecedor?",
      "O recebimento vai para o **Estoque de frutas**?",
      "Qual a validade (DD/MM/AAAA)? A origem é do fornecedor ou definida pela Frutalize?",
      `[Abrir lote](/dashboard/lotes/${id})`,
    ].join("\n"),
  );
});

test("mantém mensagens anteriores sem resposta como contexto do pedido atual", () => {
  const recent = [
    { role: "user", content: { text: "Olá" } },
    { role: "assistant", content: { text: "Olá!" } },
    { role: "user", content: { text: "Me lembre de conferir a agenda" } },
    { role: "user", content: { text: "Tente novamente" } },
  ];
  const latest = "Oi, está online?";
  const { history, text } = prepareModelHistory(recent, latest);
  assert.deepEqual(history, [
    { role: "user", content: "Olá" },
    { role: "assistant", content: "Olá!" },
  ]);
  assert.equal(
    text,
    'Mensagens anteriores sem resposta (contexto):\n["Me lembre de conferir a agenda","Tente novamente"]\n\nMensagem atual a responder:\nOi, está online?',
  );
  assert.equal(prepareModelHistory(recent.slice(0, 2), latest).text, latest);
});

test("recebe um rascunho revisável do Assistente e rejeita horários inválidos", () => {
  const draft = {
    title: "Conferir agenda",
    startsOn: "2027-01-05",
    localTime: "09:30",
    weekdays: [2, 4],
  };
  const state = { text: "", hasAction: false };
  const drafts: unknown[] = [];
  for (const localTime of ["27:30", "09:30"]) {
    applyStreamEvent(
      JSON.stringify({
        type: "tool-output-available",
        toolCallId: "reminder",
        output: { reminder_draft: { ...draft, localTime } },
      }),
      state,
      { onReminder: (key, prepared) => drafts.push([key, prepared]) },
    );
  }
  assert.deepEqual(drafts, [["reminder", draft]]);
  assert.equal(state.hasAction, true);
});

test("o Início separa Estoque da Esteira de produção", () => {
  assert.deepEqual(
    dashboardAreas.map(({ label, href }) => [label, href]),
    [
      ["Ponto", "/dashboard/ponto"],
      ["Receber mercadoria", "/dashboard/recebimentos/novo"],
      ["Esteira de produção", "/dashboard/esteira"],
      ["Despachar mercadoria", "/dashboard/despachos/novo"],
      ["Estoque", "/dashboard/lotes"],
      ["Financeiro", "/dashboard/financeiro"],
      ["Itens cadastrados", "/dashboard/cadastros/itens"],
      ["Produtos cadastrados", "/dashboard/cadastros/produtos"],
      ["Embalagens cadastradas", "/dashboard/cadastros/embalagens"],
      ["Fornecedores cadastrados", "/dashboard/cadastros/fornecedores"],
      ["Clientes cadastrados", "/dashboard/cadastros/clientes"],
      ["Contas e pagamentos", "/dashboard/cadastros/contas"],
      ["Suporte", "/dashboard/suporte"],
      ["Usuários", "/dashboard/gestao/staff"],
    ],
  );
});

test("a Início agrupa os cards nas mesmas seções do menu, sem o próprio Início", () => {
  const menuGroups = dashboardNavGroups("admin").map(({ label, links }) => ({
    label,
    labels: links
      .filter(({ href, home }) => href !== "/dashboard" && home !== false)
      .map(({ label }) => label),
  }));
  const homeGroups = dashboardHomeGroups("admin");
  assert.deepEqual(
    homeGroups.map(({ label, links }) => ({
      label,
      labels: links.map(({ label }) => label),
    })),
    menuGroups.filter(({ labels }) => labels.length > 0),
  );
  assert.deepEqual(
    homeGroups.map(({ label, links }) => [
      label,
      links.map(({ label }) => label),
    ]),
    [
      ["Geral", ["Ponto"]],
      [
        "Operação",
        ["Receber mercadoria", "Esteira de produção", "Despachar mercadoria"],
      ],
      ["Estoque e financeiro", ["Estoque", "Financeiro"]],
      [
        "Cadastros de estoque",
        [
          "Itens cadastrados",
          "Produtos cadastrados",
          "Embalagens cadastradas",
          "Fornecedores cadastrados",
          "Clientes cadastrados",
          "Contas e pagamentos",
        ],
      ],
      ["Suporte", ["Suporte"]],
      ["Equipe", ["Usuários"]],
    ],
  );
  for (const card of homeGroups.flatMap(({ links }) => links)) {
    assert.equal(typeof card.description, "string");
    assert.ok(card.description.trim().length > 0);
    assert.notEqual(card.href, "/dashboard");
    assert.notEqual(card.href, "/dashboard/assistente");
  }
});

test("a Início e o menu omitem seções vazias e atalhos sem permissão", () => {
  assert.deepEqual(
    dashboardNavGroups("manager").flatMap(({ links }) =>
      links.map(({ label }) => label),
    ),
    [
      "Início",
      "Ponto",
      "Liza",
      "Receber mercadoria",
      "Esteira de produção",
      "Despachar mercadoria",
      "Estoque",
      "Itens cadastrados",
      "Produtos cadastrados",
      "Embalagens cadastradas",
      "Fornecedores cadastrados",
      "Clientes cadastrados",
    ],
  );
  assert.deepEqual(dashboardHomeGroups(null), []);
  assert.deepEqual(
    dashboardNavGroups("collaborator").flatMap(({ links }) =>
      links.map(({ label }) => label),
    ),
    ["Início", "Ponto", "Liza", "Esteira de produção", "Estoque"],
  );

  const groups = dashboardHomeGroups("admin", [
    {
      label: "Geral",
      links: [
        {
          href: "/dashboard",
          label: "Início",
          shortLabel: "Início",
          icon: "overview",
        },
        {
          href: "/dashboard/assistente",
          label: "Assistente",
          shortLabel: "Assistente",
          icon: "bot",
          description: "Pergunte à Liza.",
          roles: ["admin"],
          home: false,
        },
      ],
    },
    {
      label: "Restrito",
      links: [
        {
          href: "/dashboard/financeiro",
          label: "Financeiro",
          shortLabel: "Financeiro",
          icon: "finance",
          description: "Acompanhe o caixa.",
          roles: ["manager"],
        },
      ],
    },
    {
      label: "Equipe",
      links: [
        {
          href: "/dashboard/gestao/staff",
          label: "Usuários",
          shortLabel: "Usuários",
          icon: "users",
          description: "Gerencie equipes.",
        },
      ],
    },
  ]);
  assert.deepEqual(
    groups.map(({ label, links }) => [label, links.map(({ label }) => label)]),
    [["Equipe", ["Usuários"]]],
  );
  assert.deepEqual(
    dashboardNavGroups("admin").map(({ links }) =>
      links.map(({ label }) => label),
    )[0],
    ["Início", "Ponto", "Liza"],
  );
  assert.deepEqual(
    dashboardNavGroups("admin").map(({ label }) => label),
    [
      "Geral",
      "Operação",
      "Estoque e financeiro",
      "Cadastros de estoque",
      "Suporte",
      "Equipe",
    ],
  );
  assert.deepEqual(
    dashboardNavGroups("collaborator").map(({ label }) => label),
    ["Geral", "Operação", "Estoque"],
  );
});

test("o menu lateral separa os atalhos gerais, operação, cadastros, suporte e equipe", () => {
  assert.deepEqual(
    dashboardSidebarGroups.map(({ label, links }) => [
      label,
      links.map(({ label }) => label),
    ]),
    [
      ["Geral", ["Início", "Ponto", "Liza"]],
      [
        "Operação",
        ["Receber mercadoria", "Esteira de produção", "Despachar mercadoria"],
      ],
      ["Estoque e financeiro", ["Estoque", "Financeiro"]],
      [
        "Cadastros de estoque",
        [
          "Itens cadastrados",
          "Produtos cadastrados",
          "Embalagens cadastradas",
          "Fornecedores cadastrados",
          "Clientes cadastrados",
          "Contas e pagamentos",
        ],
      ],
      ["Suporte", ["Suporte"]],
      ["Equipe", ["Usuários"]],
    ],
  );
});

test("o menu desktop e o Menu móvel separam os grupos só com divisória, sem título", () => {
  const navigation = readFileSync(
    new URL("../src/components/inventory/navigation.tsx", import.meta.url),
    "utf8",
  );
  const styles = readFileSync(
    new URL("../src/app/globals.css", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(navigation, /nav-section-title/);
  assert.doesNotMatch(navigation, /mobile-nav-panel-group-label/);
  assert.doesNotMatch(navigation, />\s*\{label\}\s*</);
  assert.match(styles, /\.main-nav \.nav-section \+ \.nav-section::before/);
  assert.match(styles, /\.mobile-nav-panel-group \+ \.mobile-nav-panel-group/);
  for (const role of ["admin", "manager", "collaborator"]) {
    const groups = dashboardNavGroups(role);
    assert.ok(groups.length > 0, role);
    assert.ok(
      groups.every((group) => group.links.length > 0),
      `${role} não pode deixar grupo vazio, para não duplicar divisória`,
    );
  }
  assert.deepEqual(
    dashboardNavGroups("collaborator").map(({ links }) =>
      links.map(({ label }) => label),
    ),
    [["Início", "Ponto", "Liza"], ["Esteira de produção"], ["Estoque"]],
  );
  assert.deepEqual(
    dashboardNavGroups("manager").map(({ links }) =>
      links.map(({ label }) => label),
    ),
    [
      ["Início", "Ponto", "Liza"],
      ["Receber mercadoria", "Esteira de produção", "Despachar mercadoria"],
      ["Estoque"],
      [
        "Itens cadastrados",
        "Produtos cadastrados",
        "Embalagens cadastradas",
        "Fornecedores cadastrados",
        "Clientes cadastrados",
      ],
    ],
  );
});

test("o menu lateral destaca o atalho correspondente à página", () => {
  const home = dashboardSidebarGroups[0].links[0];
  assert.equal(home.icon, "overview");
  assert.equal(productionBoardArea.icon, "kanban");
  assert.equal(isNavActive("/dashboard", home.href), true);
  assert.equal(isNavActive("/dashboard/assistente", home.href), false);
  assert.equal(
    isNavActive(teamNavigationLink.href, teamNavigationLink.href),
    true,
  );
  assert.equal(
    isNavActive("/dashboard/conta/usuarios/id", teamNavigationLink.href),
    true,
  );
  assert.equal(
    isNavActive("/dashboard/conta/usuarios/id", "/dashboard/conta"),
    false,
  );
  assert.equal(isNavActive("/dashboard/conta", teamNavigationLink.href), false);
  assert.equal(isNavActive("/dashboard/suporte", "/dashboard/suporte"), true);
  assert.equal(
    isNavActive("/dashboard/suporte", teamNavigationLink.href),
    false,
  );
});

test("os atalhos de estoque apontam para catálogos distintos", () => {
  assert.equal(stockItemsNavigationLink.label, "Itens cadastrados");
  assert.equal(stockItemsNavigationLink.href, "/dashboard/cadastros/itens");
  assert.equal(stockProductsNavigationLink.label, "Produtos cadastrados");
  assert.equal(
    stockProductsNavigationLink.href,
    "/dashboard/cadastros/produtos",
  );
  assert.equal(stockPackagingNavigationLink.label, "Embalagens cadastradas");
  assert.equal(
    stockPackagingNavigationLink.href,
    "/dashboard/cadastros/embalagens",
  );
  assert.equal(stockSuppliersNavigationLink.label, "Fornecedores cadastrados");
  assert.equal(
    stockSuppliersNavigationLink.href,
    "/dashboard/cadastros/fornecedores",
  );
  assert.equal(stockSuppliersNavigationLink.icon, "supplier");
  assert.equal(stockCustomersNavigationLink.label, "Clientes cadastrados");
  assert.equal(
    stockCustomersNavigationLink.href,
    "/dashboard/cadastros/clientes",
  );
  assert.equal(stockCustomersNavigationLink.icon, "customer");
  assert.equal(stockAccountsNavigationLink.label, "Contas e pagamentos");
  assert.equal(stockAccountsNavigationLink.href, "/dashboard/cadastros/contas");
  assert.equal(stockAccountsNavigationLink.icon, "wallet");
  assert.equal(
    isNavActive(
      stockPackagingNavigationLink.href,
      stockPackagingNavigationLink.href,
    ),
    true,
  );
  assert.equal(
    isNavActive(
      stockSuppliersNavigationLink.href,
      stockSuppliersNavigationLink.href,
    ),
    true,
  );
  assert.equal(
    isNavActive(
      stockItemsNavigationLink.href,
      stockPackagingNavigationLink.href,
    ),
    false,
  );
  assert.equal(
    isNavActive(
      stockProductsNavigationLink.href,
      stockItemsNavigationLink.href,
    ),
    false,
  );
  assert.equal(
    isNavActive(
      stockSuppliersNavigationLink.href,
      stockPackagingNavigationLink.href,
    ),
    false,
  );
});

test("exibe os três atalhos em ordem para o papel liberado pelo dashboard", () => {
  const items = mobileBarItems("admin");
  assert.deepEqual(
    items.map(({ label, icon, href }) => [label, icon, href]),
    [
      ["Início", "home", "/dashboard"],
      ["Menu", "overview", undefined],
      ["Liza", "bot", "/dashboard/assistente"],
    ],
  );
  for (const role of ["operator", "", null]) {
    assert.deepEqual(mobileBarItems(role), []);
  }
  assert.deepEqual(
    mobileBarItems("manager").map(({ label }) => label),
    ["Início", "Menu", "Liza"],
  );
  assert.deepEqual(
    mobileBarItems("collaborator").map(({ label, href }) => [label, href]),
    [
      ["Início", "/dashboard"],
      ["Menu", undefined],
      ["Liza", "/dashboard/assistente"],
    ],
  );
  assert.equal(mobileActiveIndex(items, "/dashboard", false), 0);
  assert.equal(mobileActiveIndex(items, "/dashboard/assistente", false), 2);
  assert.equal(mobileActiveIndex(items, "/dashboard/assistente", true), 1);
  assert.equal(mobileActiveIndex(items, "/dashboard/esteira", false), 1);
  assert.equal(mobileActiveIndex(items, "/dashboard/lotes", false), 1);
  assert.equal(
    mobileActiveIndex(items, stockPackagingNavigationLink.href, false),
    1,
  );
  assert.equal(mobileActiveIndex(items, teamNavigationLink.href, false), 1);
});

test("valida tipo, tamanho, arquivos vazios e quantidade de anexos", () => {
  const pdf = {
    name: "lotes.PDF",
    type: "application/octet-stream",
    size: MAX_ATTACHMENT_BYTES,
  };
  const image = { name: "lote.heic", type: "image/heic", size: 10 };
  const recording = {
    name: "audio.webm",
    type: "audio/webm;codecs=opus",
    size: 20,
  };
  assert.equal(attachmentKind(resolveType(pdf)), "pdf");
  assert.equal(attachmentKind(resolveType(image)), "image");
  assert.equal(attachmentKind(resolveType(recording)), "audio");

  const { accepted, errors } = validateAttachments(
    [pdf, image],
    [
      { ...pdf, size: 0 },
      { ...pdf, size: MAX_ATTACHMENT_BYTES + 1 },
      { name: "script.exe", type: "application/octet-stream", size: 1 },
      pdf,
      image,
      recording,
      pdf,
    ],
  );
  assert.deepEqual(accepted, [pdf, image, recording]);
  assert.match(
    errors.join("\n"),
    /vazio[\s\S]*limite[\s\S]*tipo não aceito[\s\S]*5 anexos/,
  );
});

test("envia JSON compatível com mensagens de texto e preserva a sessão no stream", async () => {
  const user = buildUserMessage("u", "  Consulte o lote  ", [
    { name: "lote.pdf", type: "application/pdf", size: 100 },
  ]);
  assert.equal(user.parts[0].text.split("\n")[0], "Consulte o lote");
  assert.match(user.parts[0].text, /lote\.pdf \(application\/pdf, 100 B\)/);
  const a = {
    status: "pending",
    action_id: "action",
    card: {
      title: "Preparo",
      lines: [{ label: "Lote", value: "A" }],
      needsPin: true,
    },
  };
  const bytes = new TextEncoder().encode(
    [
      'data: {"type":"text-delta","delta":"Produção "}\r\n\r\n',
      `data: ${JSON.stringify({ type: "tool-output-available", toolCallId: "tool1", output: a })}\n\n`,
      'data: {"type":"text-delta","delta":"iniciada"}\n\ndata: [DONE]\n\n',
    ].join(""),
  );
  const seen: unknown[] = [];
  const result = await sendAgentMessage(
    { sessionId: "previous", messages: [user] },
    {
      onSession: (session) => seen.push(session),
      onText: (text) => seen.push(text),
      onAction: (action) => seen.push(action),
    },
    async (url, init) => {
      assert.equal(url, "/api/agente");
      assert.equal(init?.method, "POST");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        sessionId: "previous",
        messages: [user],
      });
      return new Response(
        new ReadableStream({
          start(stream) {
            for (const byte of bytes) stream.enqueue(Uint8Array.of(byte));
            stream.close();
          },
        }),
        {
          headers: {
            "Content-Type": "text/event-stream",
            "X-Agent-Session": "new-session",
          },
        },
      );
    },
  );
  assert.deepEqual(result, {
    sessionId: "new-session",
    text: "Produção iniciada",
  });
  assert.deepEqual(seen, [
    "new-session",
    "Produção ",
    {
      key: "action",
      actionId: "action",
      status: "pending",
      card: a.card,
      error: undefined,
    },
    "Produção iniciada",
  ]);
});

test("encaminha a imagem copiada para a mensagem atual, sem duplicar a seleção", async () => {
  const image = new File([Uint8Array.of(1, 2, 3)], "print.png", {
    type: "image/png",
  });
  const item = {
    kind: "file",
    type: "image/png",
    getAsFile: () => image,
  } as DataTransferItem;
  const files = [image] as unknown as FileList;
  const empty = [] as unknown as FileList;
  const items = [item] as unknown as DataTransferItemList;
  assert.deepEqual(clipboardImages({ files, items }), [image]);
  assert.deepEqual(clipboardImages({ files: empty, items }), [image]);
  assert.deepEqual(
    clipboardImages({
      files: empty,
      items: [] as unknown as DataTransferItemList,
    }),
    [],
  );

  await sendAgentMessage(
    {
      messages: [
        buildUserMessage("antiga", "Antes"),
        buildUserMessage("agora", ""),
      ],
      images: [image],
    },
    {},
    async (url, init) => {
      assert.equal(url, "/api/agente");
      assert.ok(init?.body instanceof FormData);
      assert.equal(init?.headers, undefined);
      const request = new Request("https://example.com/api/agente", {
        method: "POST",
        body: init.body,
      });
      const parsed = await readAgentInput(request);
      assert.equal(parsed.text, "");
      assert.equal(parsed.images.length, 1);
      assert.equal(parsed.images[0].name, "print.png");
      assert.equal(parsed.images[0].type, "image/png");
      assert.deepEqual(
        new Uint8Array(await parsed.images[0].arrayBuffer()),
        Uint8Array.of(1, 2, 3),
      );
      return new Response(
        'data: {"type":"text-delta","delta":"Imagem recebida."}\n\ndata: [DONE]\n\n',
        {
          headers: { "Content-Type": "text/event-stream" },
        },
      );
    },
  );
});

test("valida o tamanho total das imagens e rejeita mídias remotas fornecidas no JSON", async () => {
  const png = { name: "print.png", type: "image/png", size: MAX_IMAGE_BYTES };
  assert.equal(
    validateAttachments([png], [{ ...png, size: 1 }]).accepted.length,
    0,
  );
  const request = new Request("https://example.com/api/agente", {
    method: "POST",
    body: JSON.stringify({
      messages: [
        {
          role: "user",
          id: "1",
          parts: [
            { type: "text", text: "Oi" },
            { type: "file", url: "https://example.com/image.png" },
          ],
        },
      ],
    }),
  });
  await assert.rejects(readAgentInput(request), { status: 400 });
});

test("traduz falhas HTTP, de conexão e interrupção do stream", async () => {
  for (const status of [404, 500, 502, 503]) {
    await assert.rejects(
      sendAgentMessage(
        { messages: [] },
        {},
        async () => new Response("falha", { status }),
      ),
      { message: UNAVAILABLE_MESSAGE, status },
    );
  }
  await assert.rejects(
    sendAgentMessage({ messages: [] }, {}, async () => {
      throw new TypeError("Network error");
    }),
    /Sem conexão/,
  );
  await assert.rejects(
    sendAgentMessage(
      { messages: [] },
      {},
      async () =>
        new Response('data: {"type":"error"}\n\n', {
          headers: { "Content-Type": "text/event-stream" },
        }),
    ),
    { message: UNAVAILABLE_MESSAGE },
  );
  await assert.rejects(
    sendAgentMessage(
      { messages: [] },
      {},
      async () =>
        new Response(
          'data: {"type":"error","errorText":"O serviço de IA está temporariamente indisponível."}\n\n',
          {
            headers: { "Content-Type": "text/event-stream" },
          },
        ),
    ),
    { message: "O serviço de IA está temporariamente indisponível." },
  );
  await assert.rejects(
    sendAgentMessage(
      { messages: [] },
      {},
      async () =>
        new Response('data: {"type":"text-delta","delta":"Oi"}\n\n', {
          headers: { "Content-Type": "text/event-stream" },
        }),
    ),
    /resposta foi interrompida/,
  );
});

test("sinaliza resposta vazia e aceita uma proposta sem texto", async () => {
  const stream = (body: string) =>
    new Response(`${body}data: [DONE]\n\n`, {
      headers: { "Content-Type": "text/event-stream" },
    });
  await assert.rejects(
    sendAgentMessage({ messages: [] }, {}, async () => stream("")),
    /não retornou uma resposta/,
  );
  const event = {
    type: "tool-output-available",
    toolCallId: "proposal",
    output: {
      status: "pending",
      action_id: "proposal",
      card: { title: "Proposta", lines: [], needsPin: false },
    },
  };
  const seen: string[] = [];
  await sendAgentMessage(
    { messages: [] },
    { onAction: (action) => seen.push(action.key) },
    async () => stream(`data: ${JSON.stringify(event)}\n\n`),
  );
  assert.deepEqual(seen, ["proposal"]);
});

test("envia apenas o áudio do ditado e devolve texto para o campo da mensagem", async () => {
  assert.equal(dictationMediaType("audio/mp4;codecs=mp4a.40.2"), "audio/m4a");
  assert.equal(dictationMediaType("audio/webm;codecs=opus"), "audio/webm");
  assert.equal(dictationMediaType("text/plain"), null);

  const audio = new Blob([Uint8Array.of(1, 2, 3)], { type: "audio/webm" });
  const { signal } = new AbortController();
  const text = await transcribeDictation(audio, signal, async (url, init) => {
    assert.equal(url, "/api/agente/ditado");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("Content-Type"), "audio/webm");
    assert.equal(init?.body, audio);
    assert.equal(init?.signal, signal);
    return Response.json({ text: "  Conferir o estoque amanhã. " });
  });
  assert.equal(text, "Conferir o estoque amanhã.");
});

test("confirma com PIN fora da conversa, preserva proposta pendente em 422 e cancela", async () => {
  const outcome = await confirmAction("id", "0123", async (url, init) => {
    assert.equal(url, "/api/agente/acoes/id/confirmar");
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), { pin: "0123" });
    return Response.json(
      { ok: false, status: "pending", error: "PIN incorreto." },
      { status: 422 },
    );
  });
  assert.deepEqual(outcome, {
    ok: false,
    status: "pending",
    error: "PIN incorreto.",
  });
  const cancelled = await cancelAction("id", undefined, async (url, init) => {
    assert.equal(url, "/api/agente/acoes/id/cancelar");
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), {});
    return Response.json({ ok: true, status: "cancelled" });
  });
  assert.equal(cancelled.status, "cancelled");
});
