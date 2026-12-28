import { getDashboardAccess } from "@/lib/auth";
import { PageHeading, DataNotice } from "@/components/inventory/ui";
import {
  TimeClockPanel,
  type TimeClockEntry,
  type TimeClockSettings,
} from "@/components/time-clock/clock-panel";
import type { TimeClockEntryType } from "@/lib/time-clock/geo";
import {
  resolveActiveTimeClockShift,
  timeClockShiftRange,
} from "@/lib/time-clock/sequence";

export const instant = false;

export default async function TimeClockPage() {
  const access = await getDashboardAccess();
  if (access.status !== "ready") return null;

  const shiftRange = timeClockShiftRange();
  const [settingsResult, entriesResult, staffResult, ownShiftResult] =
    await Promise.all([
      access.supabase
        .from("time_clock_settings")
        .select("location_name, latitude, longitude, radius_meters")
        .eq("id", true)
        .maybeSingle(),
      access.supabase
        .from("time_clock_entries")
        .select(
          "id, staff_member_id, entry_type, recorded_at, distance_meters, photo_url, notes",
        )
        .order("recorded_at", { ascending: false })
        .limit(300),
      access.supabase
        .from("staff_members")
        .select("user_id, display_name")
        .eq("active", true)
        .order("display_name"),
      access.supabase
        .from("time_clock_entries")
        .select(
          "id, staff_member_id, entry_type, recorded_at, distance_meters, photo_url, notes",
        )
        .eq("staff_member_id", access.user.id)
        .gte("recorded_at", shiftRange.startIso)
        .lt("recorded_at", shiftRange.endIso)
        .order("recorded_at", { ascending: true }),
    ]);
  if (
    settingsResult.error ||
    entriesResult.error ||
    staffResult.error ||
    ownShiftResult.error
  )
    return <DataNotice />;

  const settings: TimeClockSettings = settingsResult.data ?? {
    location_name: "Frutalize",
    latitude: null,
    longitude: null,
    radius_meters: 50,
  };
  const names = new Map(
    (staffResult.data ?? []).map((member) => [
      member.user_id,
      member.display_name,
    ]),
  );
  const toEntry = (entry: {
    id: string;
    staff_member_id: string;
    entry_type: string;
    recorded_at: string;
    distance_meters: number | string;
    photo_url: string;
    notes: string | null;
  }): TimeClockEntry => ({
    id: entry.id,
    staff_member_id: entry.staff_member_id,
    staff_name: names.get(entry.staff_member_id) ?? "Colaborador",
    entry_type: entry.entry_type as TimeClockEntryType,
    recorded_at: entry.recorded_at,
    distance_meters: Number(entry.distance_meters),
    photo_url: entry.photo_url,
    notes: entry.notes,
  });
  const history: TimeClockEntry[] = (entriesResult.data ?? []).map(toEntry);
  const ownRecent = (ownShiftResult.data ?? []).map(toEntry);
  const activeShift = resolveActiveTimeClockShift(ownRecent);
  const activeKeys = new Set(
    activeShift.punches.map(
      (punch) => `${punch.entry_type}|${punch.recorded_at}`,
    ),
  );
  const todayEntries = ownRecent.filter((entry) =>
    activeKeys.has(`${entry.entry_type}|${entry.recorded_at}`),
  );

  return (
    <>
      <PageHeading title="Ponto" />
      <TimeClockPanel
        settings={settings}
        todayEntries={todayEntries}
        overnightContinuation={activeShift.overnightContinuation}
        isAdmin={access.member.role === "admin"}
        staffOptions={(staffResult.data ?? []).map((member) => ({
          id: member.user_id,
          name: member.display_name,
        }))}
        history={history}
      />
    </>
  );
}
