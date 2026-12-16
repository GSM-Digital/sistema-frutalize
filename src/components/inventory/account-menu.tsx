"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/dashboard/actions";
import { ReportTrigger } from "@/components/support/report-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
import { isNavActive, teamNavigationLink } from "@/lib/navigation";
import { Icon } from "./icon";

export type AccountMenuProfile = { name: string; email: string; role: string };

const accountPath = "/dashboard/conta";

export function AccountMenu({
  account,
  onClose,
  showTeamLink = false,
}: {
  account: AccountMenuProfile;
  onClose: () => void;
  showTeamLink?: boolean;
}) {
  const pathname = usePathname();

  return (
    <div className="account-menu-content">
      <div className="account-menu-heading">
        <div className="account-menu-info" aria-label="Usuário conectado">
          <strong title={account.name}>{account.name}</strong>
          <span title={account.email}>{account.email}</span>
          <small>
            {account.role === "admin"
              ? "Administrador"
              : account.role === "manager"
                ? "Gestor"
                : "Colaborador"}
          </small>
        </div>
        <div className="account-menu-actions">
          <ThemeToggle />
          <ReportTrigger className="account-menu-report" onOpen={onClose}>
            <Icon name="bug" size={22} />
          </ReportTrigger>
        </div>
      </div>
      <Link
        href={accountPath}
        aria-current={isNavActive(pathname, accountPath) ? "page" : undefined}
        onClick={onClose}
      >
        Minha conta
      </Link>
      {showTeamLink && account.role === "admin" && (
        <Link
          href={teamNavigationLink.href}
          aria-current={
            isNavActive(pathname, teamNavigationLink.href) ? "page" : undefined
          }
          onClick={onClose}
        >
          {teamNavigationLink.label}
        </Link>
      )}
      <form action={logout}>
        <button type="submit">Sair</button>
      </form>
    </div>
  );
}
