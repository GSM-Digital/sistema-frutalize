"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export function StaffPresence() {
  const path = usePathname();
  const lastRecorded = useRef(0);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const supabase = createClient();
    async function record() {
      const now = Date.now();
      if (
        document.visibilityState !== "visible" ||
        now - lastRecorded.current < 60_000
      )
        return;
      lastRecorded.current = now;
      await supabase.rpc("record_staff_presence");
    }
    void record();
    document.addEventListener("visibilitychange", record);
    document.addEventListener("pointerdown", record, { passive: true });
    document.addEventListener("keydown", record);
    return () => {
      document.removeEventListener("visibilitychange", record);
      document.removeEventListener("pointerdown", record);
      document.removeEventListener("keydown", record);
    };
  }, [path]);

  return null;
}
