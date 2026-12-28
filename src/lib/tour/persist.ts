import { createClient } from "@/lib/supabase/client";
import type { Json } from "@/lib/inventory/types";
import {
  mergeTourState,
  parseTourState,
  readLocalTourState,
  writeLocalTourState,
  type TourState,
} from "./state";

export async function loadTourState(
  userId: string,
  initialRemote?: unknown,
): Promise<TourState> {
  const local = readLocalTourState(userId);
  let remote =
    initialRemote === undefined ? null : parseTourState(initialRemote);
  if (initialRemote === undefined && userId !== "preview-local") {
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("staff_members")
        .select("onboarding_state")
        .eq("user_id", userId)
        .maybeSingle();
      if (!error && data) remote = parseTourState(data.onboarding_state);
    } catch {
      remote = null;
    }
  }
  const merged = mergeTourState(local, remote);
  writeLocalTourState(userId, merged);
  return merged;
}

export async function saveTourState(userId: string, state: TourState) {
  writeLocalTourState(userId, state);
  if (userId === "preview-local") return;
  try {
    const supabase = createClient();
    await supabase
      .from("staff_members")
      .update({ onboarding_state: state as unknown as Json })
      .eq("user_id", userId);
  } catch {
    // Sem a coluna no banco, o localStorage segura o estado da prévia.
  }
}
