import { notFound } from "next/navigation";
import { PageHeading } from "@/components/inventory/ui";
import { TimeClockPanel } from "@/components/time-clock/clock-panel";

export const instant = false;

export default function TimeClockPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <div className="app-shell" style={{ gridTemplateColumns: "1fr" }}>
      <div className="app-body">
        <main className="app-content layout-stack">
          <PageHeading title="Ponto" />
          <TimeClockPanel
            preview
            isAdmin
            settings={{
              location_name: "Frutalize",
              latitude: -23.55,
              longitude: -46.63,
              radius_meters: 50,
            }}
            todayEntries={[
              {
                id: "1",
                staff_member_id: "ana",
                staff_name: "Ana",
                entry_type: "entrada",
                recorded_at: "2026-12-28T11:02:00.000Z",
                distance_meters: 12,
                photo_url: "preview",
                notes: null,
              },
            ]}
            staffOptions={[{ id: "ana", name: "Ana" }]}
            history={[
              {
                id: "1",
                staff_member_id: "ana",
                staff_name: "Ana",
                entry_type: "entrada",
                recorded_at: "2026-12-28T11:02:00.000Z",
                distance_meters: 12,
                photo_url: "preview",
                notes: null,
              },
            ]}
          />
        </main>
      </div>
    </div>
  );
}
