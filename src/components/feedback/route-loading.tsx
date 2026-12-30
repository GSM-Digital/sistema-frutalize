"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import {
  skeletonForPath,
  type StaffRole,
} from "@/components/feedback/route-skeletons";

function subscribe() {
  return () => {};
}

function readStaffRole(): StaffRole {
  return (
    document
      .querySelector("[data-staff-role]")
      ?.getAttribute("data-staff-role") ?? "admin"
  );
}

function serverStaffRole(): StaffRole {
  return "admin";
}

export function RouteLoading() {
  const pathname = usePathname() || "/dashboard";
  const role = useSyncExternalStore(subscribe, readStaffRole, serverStaffRole);
  return skeletonForPath(pathname, role);
}
