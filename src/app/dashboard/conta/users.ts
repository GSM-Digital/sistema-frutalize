import { requireStaff } from "@/lib/auth";
import { onboardingBirthDate } from "@/lib/onboarding";
import { createAdminClient } from "@/lib/supabase/admin";

export type AdminUser = {
  id: string;
  display_name: string;
  email: string | null;
  phone: string;
  role: "admin" | "manager" | "collaborator";
  active: boolean;
  created_at: string;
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
    .select("onboarding_completed_at, job_title, department")
    .eq("user_id", id)
    .maybeSingle();
  if (!member) return null;
  const admin = createAdminClient();
  const result = admin && (await admin.auth.admin.getUserById(id));
  const profile = result?.data.user?.user_metadata;
  const birthDate = onboardingBirthDate.safeParse(profile?.birth_date);
  return {
    completedAt: member.onboarding_completed_at,
    jobTitle:
      member.job_title ??
      (typeof profile?.job_title === "string" ? profile.job_title : ""),
    department:
      member.department ??
      (typeof profile?.department === "string" ? profile.department : ""),
    birthDate: birthDate.success ? birthDate.data : null,
  };
}

export async function getMemberWorkSchedule(id: string) {
  const { supabase } = await requireStaff();
  const { data, error } = await supabase
    .from("staff_work_schedules")
    .select("weekday, works, start_time, end_time, break_minutes")
    .eq("staff_member_id", id);
  if (error || !Array.isArray(data)) return [];
  return data;
}
