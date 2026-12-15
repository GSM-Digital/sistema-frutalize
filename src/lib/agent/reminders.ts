import { z } from "zod";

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
};

export const reminderFields =
  "id,title,starts_on,local_time,weekdays,status,next_run_at" as const;
export const deliveryFields =
  "id,title,scheduled_for,read_at,birthday_on" as const;

export type ReminderOverview = {
  reminders: Omit<AgentReminder, "user_id" | "created_at">[];
  deliveries: Omit<ReminderDelivery, "user_id" | "reminder_id">[];
  unread: number;
};
