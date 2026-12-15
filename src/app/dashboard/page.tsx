import Link from "next/link";
import { Icon } from "@/components/inventory/icon";
import { dashboardAreas } from "@/lib/navigation";
import { getAccess } from "@/lib/auth";

export const instant = false;

function HomeActionCard({ card }: { card: (typeof dashboardAreas)[number] }) {
  return (
    <Link className="task-card" href={card.href}>
      <div className="home-card-topline">
        <span className="home-card-icon" aria-hidden="true">
          <Icon name={card.icon} size={25} />
        </span>
      </div>
      <div>
        <h3>{card.label}</h3>
        <p>{card.description}</p>
      </div>
    </Link>
  );
}

export default async function DashboardPage() {
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const firstName = access.member.display_name.trim().split(/\s+/)[0];
  return (
    <>
      <h1 className="home-greeting">Olá, {firstName || "administrador"}.</h1>
      <section className="home-section" aria-labelledby="quick-actions-title">
        <div className="home-section-heading">
          <h2 id="quick-actions-title">O que você precisa fazer agora?</h2>
        </div>
        <div className="task-card-grid">
          {dashboardAreas.map((card) => (
            <HomeActionCard card={card} key={card.href} />
          ))}
        </div>
      </section>
    </>
  );
}
