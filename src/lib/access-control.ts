export type StaffRole = "admin" | "manager" | "collaborator";

export const collaboratorHomePath = "/dashboard";
export const adminHomePath = "/dashboard";
export const managerHomePath = "/dashboard";

const operationalExactPaths = new Set([
  "/dashboard",
  "/dashboard/assistente",
  "/dashboard/esteira",
  "/dashboard/ponto",
  "/dashboard/lotes",
  "/dashboard/conta",
]);

const operationalPrefixPaths = [
  "/dashboard/lotes/",
  "/dashboard/ponto/foto/",
  "/dashboard/gestao/documento/",
] as const;

const managerExactPaths = new Set([
  ...operationalExactPaths,
  "/dashboard/recebimentos/novo",
  "/dashboard/despachos/novo",
  "/dashboard/cadastros",
  "/dashboard/cadastros/itens",
  "/dashboard/cadastros/produtos",
  "/dashboard/cadastros/embalagens",
  "/dashboard/cadastros/fornecedores",
  "/dashboard/cadastros/clientes",
  "/dashboard/cadastros/apresentacoes",
]);

const managerPrefixPaths = [
  ...operationalPrefixPaths,
  "/dashboard/recebimentos/",
  "/dashboard/despachos/",
] as const;

export function isStaffRole(role: unknown): role is StaffRole {
  return role === "admin" || role === "manager" || role === "collaborator";
}

export function staffHomePath(role?: string | null) {
  if (role === "admin") return adminHomePath;
  if (role === "collaborator") return collaboratorHomePath;
  if (role === "manager") return managerHomePath;
  return "/portal";
}

export function canAccessCollaboratorPath(pathname: string) {
  if (operationalExactPaths.has(pathname)) return true;
  return operationalPrefixPaths.some((prefix) => pathname.startsWith(prefix));
}

export function canAccessManagerPath(pathname: string) {
  if (managerExactPaths.has(pathname)) return true;
  return managerPrefixPaths.some((prefix) => pathname.startsWith(prefix));
}

export function canAccessDashboardShell(role?: string | null) {
  return role === "admin" || role === "manager" || role === "collaborator";
}

export function canReceiveAndDispatch(role?: string | null) {
  return role === "admin" || role === "manager";
}

export function canManageStockCatalog(role?: string | null) {
  return role === "admin" || role === "manager";
}

function operationalPathRedirect(
  pathname: string,
  homePath: string,
  assistantPath: string,
  canAccess: (path: string) => boolean,
) {
  if (pathname === "/terminal" || pathname === "/terminal/") return homePath;
  if (pathname === "/terminal/assistente" || pathname.startsWith("/terminal/"))
    return assistantPath;
  if (pathname === "/gestao" || pathname.startsWith("/gestao/"))
    return homePath;
  if (pathname === "/portal" || pathname.startsWith("/portal/"))
    return homePath;
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    return canAccess(pathname) ? null : homePath;
  }
  return null;
}

/**
 * Destino estável para um caminho autenticado. `null` significa que a rota
 * pode ser renderizada. Nunca devolve o próprio caminho, para não ciclar.
 */
export function staffPathRedirect(
  role: string | null | undefined,
  pathname: string,
): string | null {
  if (!isStaffRole(role)) return null;

  if (role === "collaborator") {
    return operationalPathRedirect(
      pathname,
      collaboratorHomePath,
      "/dashboard/assistente",
      canAccessCollaboratorPath,
    );
  }

  if (role === "manager") {
    return operationalPathRedirect(
      pathname,
      managerHomePath,
      "/dashboard/assistente",
      canAccessManagerPath,
    );
  }

  if (role === "admin") {
    if (pathname === "/terminal" || pathname.startsWith("/terminal/"))
      return "/dashboard/assistente";
    return null;
  }

  return null;
}

export function postLoginPath(
  role: string | null | undefined,
  requested?: string | null,
) {
  const home = staffHomePath(role);
  if (!requested) return home;
  const redirected = staffPathRedirect(role, requested);
  if (redirected) return redirected;
  if (role === "collaborator" && !canAccessCollaboratorPath(requested))
    return home;
  if (role === "manager" && !canAccessManagerPath(requested)) return home;
  return requested;
}

/** Segue a cadeia de redirects e acusa ciclo em vez de repetir para sempre. */
export function followStaffRedirects(
  role: string | null | undefined,
  startPath: string,
  limit = 8,
) {
  const seen = new Set<string>();
  let current = startPath;
  for (let hop = 0; hop < limit; hop += 1) {
    if (seen.has(current))
      return { path: current, hops: hop, loop: true as const };
    seen.add(current);
    const next = staffPathRedirect(role, current);
    if (!next) return { path: current, hops: hop, loop: false as const };
    current = next;
  }
  return { path: current, hops: limit, loop: true as const };
}
