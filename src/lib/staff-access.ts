export function canAccessDashboard(role?: string | null) {
  return role === "admin" || role === "manager";
}

export function staffReturnPath(
  requested: string,
  member: { active: boolean; role: string } | null,
) {
  if (
    (requested === "/dashboard" || requested.startsWith("/dashboard/")) &&
    (!member?.active || !canAccessDashboard(member.role))
  )
    return member?.active ? "/terminal" : "/portal";
  return requested;
}
