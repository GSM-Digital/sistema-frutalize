import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/inventory/types";

/** Uso restrito às páginas que já verificaram getAccess() (administrador). */
export function adminHistoryClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
