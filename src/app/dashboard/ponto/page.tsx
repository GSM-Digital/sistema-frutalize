import { getDashboardAccess } from "@/lib/auth";
import { PageHeading, DataNotice } from "@/components/inventory/ui";
import {
  TimeClockPanel,
  type TimeClockEntry,
  type TimeClockSettings,
} from "@/components/time-clock/clock-panel";
import type { TimeClockEntryType } from "@/lib/time-clock/geo";

export const instant = false;

function startOfTodaySaoPaulo() {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return `${today}T00:00:00-03:00`;
}

export default async function TimeClockPage() {
  const access = await getDashboardAccess();
  if (access.status !== "ready") return null;

  const [settingsResult, entriesResult, staffResult] = await Promise.all([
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
  ]);
  if (settingsResult.error || entriesResult.error || staffResult.error)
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
  const history: TimeClockEntry[] = (entriesResult.data ?? []).map((entry) => ({
    id: entry.id,
    staff_member_id: entry.staff_member_id,
    staff_name: names.get(entry.staff_member_id) ?? "Colaborador",
    entry_type: entry.entry_type as TimeClockEntryType,
    recorded_at: entry.recorded_at,
    distance_meters: Number(entry.distance_meters),
    photo_url: entry.photo_url,
    notes: entry.notes,
  }));
  const todayStart = startOfTodaySaoPaulo();
  const todayEntries = history
    .filter(
      (entry) =>
        entry.staff_member_id === access.user.id &&
        entry.recorded_at >= todayStart,
    )
    .slice()
    .reverse();

  return (
    <>
      <PageHeading title="Ponto" />
      <TimeClockPanel
        settings={settings}
        todayEntries={todayEntries}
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
