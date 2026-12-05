import { requireStaff } from "@/lib/auth";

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
