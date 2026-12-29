"use server";

import { revalidatePath } from "next/cache";
import { getAccess, getProductionAccess } from "@/lib/auth";
import { receiptPhotoMaxBytes } from "@/lib/inventory/receipt-photo";
import { isUuid, ValidationError } from "@/lib/inventory/validation";
import {
  timeClockEntryLabels,
  timeClockEntryTypes,
  validateTimeClockRadius,
  type TimeClockEntryType,
} from "@/lib/time-clock/geo";
import { saoPauloDate } from "@/lib/time-clock/reminder";
import { isScheduledWorkday } from "@/lib/time-clock/work-schedule";
import {
  resolveActiveTimeClockShift,
  timeClockSequenceState,
  timeClockShiftRange,
  validateTimeClockPunch,
} from "@/lib/time-clock/sequence";

async function requireClockStaff() {
  const access = await getProductionAccess();
  if (access.status !== "ready") throw new Error("Acesso não autorizado.");
  return access;
}

export async function getTodayClockInStatus() {
  const date = saoPauloDate();
  const access = await getProductionAccess();
  if (access.status !== "ready")
    return {
      ok: false as const,
      date,
      clockedIn: false,
      isWorkdayToday: true,
      nextPunch: "entrada" as const,
      nextPunchLabel: "Entrada",
    };

  const range = timeClockShiftRange();
  const [entriesResult, scheduleResult] = await Promise.all([
    access.supabase
      .from("time_clock_entries")
      .select("entry_type, recorded_at")
      .eq("staff_member_id", access.user.id)
      .gte("recorded_at", range.startIso)
      .lt("recorded_at", range.endIso)
      .order("recorded_at", { ascending: true }),
    access.supabase
      .from("staff_work_schedules")
      .select("weekday, works")
      .eq("staff_member_id", access.user.id),
  ]);

  if (entriesResult.error)
    return {
      ok: false as const,
      date,
      clockedIn: false,
      isWorkdayToday: true,
      nextPunch: "entrada" as const,
      nextPunchLabel: "Entrada",
    };

  const isWorkdayToday = scheduleResult.error
    ? true
    : isScheduledWorkday(scheduleResult.data ?? [], date);

  const shift = resolveActiveTimeClockShift(
    (entriesResult.data ?? []).map((entry) => ({
      entry_type: entry.entry_type as TimeClockEntryType,
      recorded_at: entry.recorded_at,
    })),
  );
  const sequence = timeClockSequenceState(
    shift.punches.map((punch) => punch.entry_type),
  );
  return {
    ok: true as const,
    date,
    user: { id: access.user.id, role: access.member.role as string | null },
    clockedIn: sequence.done.includes("entrada"),
    isWorkdayToday,
    nextPunch: sequence.suggested,
    nextPunchLabel: sequence.suggested
      ? timeClockEntryLabels[sequence.suggested]
      : null,
  };
}

export async function uploadTimeClockPhoto(data: FormData) {
  const { supabase, user } = await requireClockStaff();
  const requestId = data.get("request_id");
  const file = data.get("photo");
  if (
    !isUuid(requestId) ||
    !(file instanceof File) ||
    file.type !== "image/jpeg" ||
    file.size < 4 ||
    file.size > receiptPhotoMaxBytes
  )
    return { error: "Selecione uma foto válida para enviar." };

  const header = new Uint8Array(await file.slice(0, 3).arrayBuffer());
  if (header[0] !== 255 || header[1] !== 216 || header[2] !== 255)
    return { error: "O arquivo não pôde ser lido como foto." };

  const photoId = crypto.randomUUID();
  const path = `time-clock/${user.id}/${requestId.toLowerCase()}/${photoId}.jpg`;
  const { error } = await supabase.storage
    .from("frutalize-receipts")
    .upload(path, file, {
      contentType: "image/jpeg",
      upsert: false,
    });
  if (error)
    return { error: "Não foi possível enviar a foto. Tente novamente." };

  return { photoId, photoUrl: path };
}

export async function checkTimeClockLocation(input: {
  latitude: number;
  longitude: number;
}) {
  const access = await requireClockStaff();
  const { data: settings, error: settingsError } = await access.supabase
    .from("time_clock_settings")
    .select("location_name, latitude, longitude, radius_meters")
    .eq("id", true)
    .maybeSingle();
  if (settingsError || !settings)
    return {
      inside: false as const,
      message: "Não foi possível consultar a configuração do ponto.",
    };
  const radius = validateTimeClockRadius({
    latitude: input.latitude,
    longitude: input.longitude,
    siteLatitude: settings.latitude,
    siteLongitude: settings.longitude,
    radiusMeters: settings.radius_meters,
    locationName: settings.location_name,
  });
  if (!radius.ok) return { inside: false as const, message: radius.message };
  return { inside: true as const };
}

const timeClockDistanceMessagePattern = /^Você está a .+ m da (.+)\. O ponto/;

/** Esconde a distância de mensagens antigas do banco, sem alterar as demais. */
function hideTimeClockDistance(message: string) {
  const match = timeClockDistanceMessagePattern.exec(message);
  if (!match) return message;
  return `Você precisa estar na ${match[1].trim() || "Frutalize"} para bater o ponto.`;
}

export async function recordTimeClock(input: {
  requestId: string;
  entryType: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  photoUrl: string;
  notes?: string;
}) {
  const access = await requireClockStaff();
  try {
    if (!isUuid(input.requestId))
      throw new ValidationError("Identificador da batida inválido.");
    if (!timeClockEntryTypes.includes(input.entryType as never))
      throw new ValidationError("Selecione o tipo da batida.");
    if (!input.photoUrl)
      throw new ValidationError("A foto é obrigatória para bater o ponto.");

    const range = timeClockShiftRange();
    const { data: recent, error: recentError } = await access.supabase
      .from("time_clock_entries")
      .select("entry_type, recorded_at")
      .eq("staff_member_id", access.user.id)
      .gte("recorded_at", range.startIso)
      .lt("recorded_at", range.endIso)
      .order("recorded_at", { ascending: true });
    if (recentError)
      throw new ValidationError(
        "Não foi possível conferir as batidas de hoje. Tente novamente.",
      );
    const shift = resolveActiveTimeClockShift(
      (recent ?? []).map((entry) => ({
        entry_type: entry.entry_type as TimeClockEntryType,
        recorded_at: entry.recorded_at,
      })),
    );
    const sequence = validateTimeClockPunch(
      shift.punches.map((punch) => punch.entry_type),
      input.entryType,
    );
    if (!sequence.ok) throw new ValidationError(sequence.message);

    const { data: settings, error: settingsError } = await access.supabase
      .from("time_clock_settings")
      .select("location_name, latitude, longitude, radius_meters")
      .eq("id", true)
      .maybeSingle();
    if (settingsError || !settings)
      throw new ValidationError(
        "Não foi possível consultar a configuração do ponto.",
      );

    const radius = validateTimeClockRadius({
      latitude: input.latitude,
      longitude: input.longitude,
      siteLatitude: settings.latitude,
      siteLongitude: settings.longitude,
      radiusMeters: settings.radius_meters,
      locationName: settings.location_name,
    });
    if (!radius.ok) throw new ValidationError(radius.message);

    const { error } = await access.supabase.rpc("record_time_clock_entry", {
      p_data: {
        entry_type: input.entryType,
        latitude: input.latitude,
        longitude: input.longitude,
        accuracy_meters: input.accuracyMeters,
        photo_url: input.photoUrl,
        notes: input.notes ?? "",
      },
    });
    if (error)
      return {
        error:
          error.code === "P0001"
            ? hideTimeClockDistance(error.message)
            : "Não foi possível registrar o ponto. Confira a foto, a localização e tente novamente.",
      };
  } catch (error) {
    return {
      error:
        error instanceof ValidationError
          ? error.message
          : "Não foi possível registrar o ponto. Confira a foto, a localização e tente novamente.",
    };
  }
  revalidatePath("/dashboard/ponto");
  return { success: "Ponto registrado.", userId: access.user.id };
}

export async function saveTimeClockSettings(input: {
  locationName: string;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
}) {
  const access = await getAccess();
  if (access.status !== "ready")
    return {
      error:
        "Somente administradores podem alterar a configuração do ponto. Entre novamente.",
    };
  const { error } = await access.supabase.rpc("save_time_clock_settings", {
    p_data: {
      location_name: input.locationName,
      latitude: input.latitude,
      longitude: input.longitude,
      radius_meters: input.radiusMeters,
    },
  });
  if (error)
    return {
      error:
        error.code === "P0001"
          ? error.message
          : "Não foi possível salvar a configuração do ponto.",
    };
  revalidatePath("/dashboard/ponto");
  return { success: "Local de referência atualizado." };
}
