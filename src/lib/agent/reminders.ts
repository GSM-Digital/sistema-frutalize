import { z } from "zod";

export const reminderEndpoint = "/api/agente/rotinas";
export const reminderDeliveryChanged = "frutalize-reminder-delivery-changed";
export const reminderSnoozeMinutes = 10;
export const reminderTimeZone = "America/Sao_Paulo";

export const reminderDraft = z.object({
  title: z.string().trim().min(1).max(300),
  startsOn: z.iso.date(),
  localTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  weekdays: z.array(z.number().int().min(1).max(7)).max(7),
});

export type ReminderDraft = z.infer<typeof reminderDraft>;

export type AgentReminder = {
  id: string;
  user_id: string;
  title: string;
  starts_on: string;
  local_time: string;
  weekdays: number[];
  status: "scheduled" | "paused" | "completed";
  next_run_at: string | null;
  created_at: string;
};

export type ReminderDelivery = {
  id: string;
  user_id: string;
  reminder_id: string | null;
  birthday_on: string | null;
  title: string;
  scheduled_for: string;
  read_at: string | null;
  snoozed_until: string | null;
};

export const reminderFields =
  "id,title,starts_on,local_time,weekdays,status,next_run_at" as const;
export const deliveryFields =
  "id,title,scheduled_for,read_at,birthday_on,snoozed_until" as const;

export type ReminderNotice = Omit<ReminderDelivery, "user_id" | "reminder_id">;

export function showsReminderPopup(path: string) {
  return [
    "/dashboard",
    "/terminal",
    "/gestao",
    "/portal",
    "/suporte/relatar",
  ].some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export type ReminderOverview = {
  reminders: Omit<AgentReminder, "user_id" | "created_at">[];
  deliveries: ReminderNotice[];
  unread: number;
  checkedAt: string;
};
