import Link from "next/link";
import { Icon, type IconName } from "@/components/inventory/icon";
import { PageHeading } from "@/components/inventory/ui";
import { getCatalogAccess } from "@/lib/auth";

export const instant = false;

const catalogs: {
  title: string;
  description: string;
  href: string;
  icon: IconName;
  order: string;
}[] = [
  {
    title: "Itens cadastrados",
    description:
      "Frutas, insumos e materiais comprados que não são polpa pronta nem embalagem.",
    href: "/dashboard/cadastros/itens",
    icon: "product",
    order: "1",
  },
  {
    title: "Produtos cadastrados",
    description:
      "Polpas prontas da fábrica, com Pacote 100g, validade congelada e ficha técnica.",
    href: "/dashboard/cadastros/produtos",
    icon: "sale",
    order: "2",
  },
  {
    title: "Embalagens cadastradas",
    description:
      "Pacotes, caixas e sacolas usados no estoque e na ficha técnica das polpas.",
    href: "/dashboard/cadastros/embalagens",
    icon: "variant",
    order: "3",
  },
  {
    title: "Fornecedores cadastrados",
    description:
      "Organize a identificação e os contatos de cada fornecedor do recebimento.",
    href: "/dashboard/cadastros/fornecedores",
    icon: "supplier",
    order: "4",
  },
  {
    title: "Clientes cadastrados",
    description:
      "Organize a identificação e os contatos de cada cliente do despacho.",
    href: "/dashboard/cadastros/clientes",
    icon: "customer",
    order: "5",
  },
  {
    title: "Contas e pagamentos",
    description:
      "Bancos, caixa em espécie, carteiras digitais e métodos de pagamento vinculados.",
    href: "/dashboard/cadastros/contas",
    icon: "wallet",
    order: "6",
  },
  {
    title: "Locais de estoque",
    description: "Configure áreas, estoques físicos e freezers da fábrica.",
    href: "/dashboard/cadastros/locais",
    icon: "location",
    order: "7",
  },
  {
    title: "Categorias",
    description: "Agrupe os itens para facilitar consultas e recebimentos.",
    href: "/dashboard/cadastros/categorias",
    icon: "category",
    order: "8",
  },
];

export default async function CatalogsPage() {
  const access = await getCatalogAccess();
  if (access.status !== "ready") return null;
  const visibleCatalogs =
    access.member.role === "manager"
      ? catalogs.filter((catalog) =>
          [
            "/dashboard/cadastros/itens",
            "/dashboard/cadastros/produtos",
            "/dashboard/cadastros/embalagens",
            "/dashboard/cadastros/fornecedores",
            "/dashboard/cadastros/clientes",
          ].includes(catalog.href),
        )
      : catalogs;
  return (
    <>
      <PageHeading
        eyebrow="Controle"
        title="Cadastros da operação"
        description="Prepare as informações usadas no recebimento, no estoque e nos próximos módulos."
      />
      <section className="catalog-hub" aria-label="Tipos de cadastro">
        {visibleCatalogs.map((catalog) => (
          <Link
            className="catalog-hub-card"
            href={catalog.href}
            key={catalog.href}
          >
            <div className="catalog-hub-order" aria-hidden="true">
              {catalog.order.padStart(2, "0")}
            </div>
            <span className="module-card-icon" aria-hidden="true">
              <Icon name={catalog.icon} size={24} />
            </span>
            <div>
              <h2>{catalog.title}</h2>
              <p>{catalog.description}</p>
            </div>
          </Link>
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
        <Link className="text-link" href="/dashboard/recebimentos/novo">
          Ir para recebimento
        </Link>
      </aside>
    </>
  );
}
