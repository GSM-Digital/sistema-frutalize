import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export type AdminUser = {
  id: string;
  display_name: string;
  email: string | null;
  phone: string;
  role: "admin" | "manager" | "collaborator";
  active: boolean;
  created_at: string;
  pin_configured: boolean;
};

export const roleName = (role: AdminUser["role"]) =>
  role === "admin"
    ? "Administrador"
    : role === "manager"
      ? "Gestor"
      : "Colaborador";

export async function getAdminUsers(): Promise<AdminUser[]> {
  const { supabase } = await requireStaff();
  const { data, error } = await supabase.rpc("admin_staff_directory");
  if (error || !Array.isArray(data))
    throw new Error("Não foi possível consultar os usuários.");
  return data as AdminUser[];
}

export async function getOnboardingDetails(id: string) {
  const { supabase } = await requireStaff();
  const { data: member } = await supabase
    .from("staff_members")
    .select("onboarding_completed_at")
    .eq("user_id", id)
    .maybeSingle();
  if (!member) return null;
  const admin = createAdminClient();
  const result = admin && (await admin.auth.admin.getUserById(id));
  const profile = result?.data.user?.user_metadata;
  const age = profile?.onboarding_age;
  return {
    completedAt: member.onboarding_completed_at,
    jobTitle: typeof profile?.job_title === "string" ? profile.job_title : "",
    department:
      typeof profile?.department === "string" ? profile.department : "",
    ageAtOnboarding:
      typeof age === "number" && Number.isInteger(age) && age >= 1 && age <= 120
        ? age
        : null,
  };
}
