import Link from "next/link";
import { Icon } from "@/components/inventory/icon";
import { dashboardHomeGroups, type DashboardHomeCard } from "@/lib/navigation";
import { getDashboardAccess } from "@/lib/auth";

export const instant = false;

function HomeActionCard({ card }: { card: DashboardHomeCard }) {
  return (
    <Link className="task-card" href={card.href} data-tour="home-card">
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
  const access = await getDashboardAccess();
  if (access.status !== "ready") return null;
  const firstName = access.member.display_name.trim().split(/\s+/)[0];
  const groups = dashboardHomeGroups(access.member.role);
  return (
    <>
      <h1 className="home-greeting" data-tour="home-greeting">
        Olá, {firstName || "equipe"}.
      </h1>
      <section
        className="home-section"
        aria-labelledby="quick-actions-title"
        data-tour="home-cards"
      >
        <div className="home-section-heading">
          <h2 id="quick-actions-title">O que você precisa fazer agora?</h2>
        </div>
        <div className="home-card-sections">
          {groups.map((group) => (
            <div
              key={group.label}
              className="home-card-section"
              role="group"
              aria-label={group.label}
            >
              <div className="task-card-grid">
                {group.links.map((card) => (
                  <HomeActionCard card={card} key={card.href} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
