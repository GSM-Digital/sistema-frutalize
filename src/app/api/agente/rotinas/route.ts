import { z } from "zod";
import { getAgentContext } from "@/lib/agent/access";
import {
  deliveryFields,
  reminderDraft,
  reminderFields,
  reminderSnoozeMinutes,
} from "@/lib/agent/reminders";

const headers = { "Cache-Control": "private, no-store" };
const create = reminderDraft.extend({ id: z.uuid() });
const mutation = z.discriminatedUnion("action", [
  reminderDraft.extend({ action: z.literal("edit"), id: z.uuid() }),
  z.object({ action: z.enum(["pause", "resume", "remove"]), id: z.uuid() }),
  z.object({ action: z.literal("read"), id: z.uuid().optional() }),
  z.object({ action: z.literal("snooze"), id: z.uuid() }),
]);

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

function reminderError(error: { code?: string; message?: string }) {
  if (error.code === "P0001")
    return fail(error.message ?? "Escolha um horário futuro.", 400);
  return fail("Não foi possível salvar a alteração na rotina.", 503);
}

function toRow(draft: z.infer<typeof reminderDraft>) {
  return {
    title: draft.title,
    starts_on: draft.startsOn,
    local_time: draft.localTime,
    weekdays: [...new Set(draft.weekdays)].sort((a, b) => a - b),
  };
}

function accessFailure(access: Awaited<ReturnType<typeof getAgentContext>>) {
  return fail(
    "Entre no sistema para acessar suas rotinas.",
    access.status === "unauthenticated" ? 401 : 403,
  );
}

function dueBy(now: string) {
  return `snoozed_until.is.null,snoozed_until.lte.${now}`;
}

export async function GET(request: Request) {
  const access = await getAgentContext();
  if (access.status !== "ready") return accessFailure(access);
  const { supabase, user } = access.ctx;
  const now = new Date().toISOString();
  if (new URL(request.url).searchParams.get("aviso") === "1") {
    const { data, error } = await supabase
      .from("agent_reminder_deliveries")
      .select(deliveryFields)
      .eq("user_id", user.id)
      .is("read_at", null)
      .is("birthday_on", null)
      .lte("scheduled_for", now)
      .or(dueBy(now))
      .order("scheduled_for")
      .order("id")
      .limit(1)
      .maybeSingle();
    return error
      ? fail("Não foi possível carregar o lembrete.", 503)
      : Response.json({ delivery: data }, { headers });
  }
  const [reminders, deliveries, unread] = await Promise.all([
    supabase
      .from("agent_reminders")
      .select(reminderFields)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("agent_reminder_deliveries")
      .select(deliveryFields)
      .eq("user_id", user.id)
      .order("scheduled_for", { ascending: false })
      .limit(30),
    supabase
      .from("agent_reminder_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .is("read_at", null),
  ]);
  if (reminders.error || deliveries.error || unread.error)
    return fail("Não foi possível carregar suas rotinas.", 503);
  return Response.json(
    {
      reminders: reminders.data,
      deliveries: deliveries.data,
      unread: unread.count ?? 0,
      checkedAt: now,
    },
    { headers },
  );
}

export async function POST(request: Request) {
  const access = await getAgentContext();
  if (access.status !== "ready") return accessFailure(access);
  const parsed = create.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Confira os dados do lembrete.", 400);
  const { supabase, user } = access.ctx;
  const id = parsed.data.id;
  const { data, error } = await supabase
    .from("agent_reminders")
    .insert({ id, ...toRow(parsed.data) })
    .select(reminderFields)
    .single();
  if (!error) return Response.json(data, { status: 201, headers });
  if (error.code === "23505") {
    const existing = await supabase
      .from("agent_reminders")
      .select(reminderFields)
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (existing.data) return Response.json(existing.data, { headers });
  }
  return reminderError(error);
}

export async function PATCH(request: Request) {
  const access = await getAgentContext();
  if (access.status !== "ready") return accessFailure(access);
  const parsed = mutation.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Confira a alteração da rotina.", 400);
  const { supabase, user } = access.ctx;
  const change = parsed.data;
  if (change.action === "read" || change.action === "snooze") {
    const now = new Date();
    const snooze = change.action === "snooze";
    let query = supabase
      .from("agent_reminder_deliveries")
      .update(
        snooze
          ? {
              snoozed_until: new Date(
                now.getTime() + reminderSnoozeMinutes * 60_000,
              ).toISOString(),
            }
          : { read_at: now.toISOString() },
      )
      .eq("user_id", user.id)
      .is("read_at", null);
    if (change.id) query = query.eq("id", change.id);
    if (snooze) {
      query = query
        .is("birthday_on", null)
        .lte("scheduled_for", now.toISOString())
        .or(dueBy(now.toISOString()));
    }
    const { error } = await query;
    return error
      ? reminderError(error)
      : new Response(null, { status: 204, headers });
  }
  const table = supabase.from("agent_reminders");
  const query =
    change.action === "remove"
      ? table.delete()
      : change.action === "edit"
        ? table.update(toRow(change)).neq("status", "completed")
        : table
            .update({
              status: change.action === "pause" ? "paused" : "scheduled",
            })
            .eq("status", change.action === "pause" ? "scheduled" : "paused");
  const { data, error } = await query
    .eq("id", change.id)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();
  if (error) return reminderError(error);
  return data
    ? new Response(null, { status: 204, headers })
    : fail("Rotina não encontrada.", 404);
}
