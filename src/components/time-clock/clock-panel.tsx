"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import {
  checkTimeClockLocation,
  recordTimeClock,
  saveTimeClockSettings,
  uploadTimeClockPhoto,
} from "@/app/dashboard/ponto/actions";
import { TimeClockLivePhoto } from "@/components/time-clock/live-photo";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { LaborProgress } from "@/components/feedback/labor-progress";
import { preparePhoto } from "@/lib/inventory/prepare-photo";
import { dateTime } from "@/lib/inventory/format";
import {
  defaultTimeClockRadiusMeters,
  timeClockEntryLabels,
  timeClockEntryTypes,
  validateTimeClockRadius,
  type TimeClockEntryType,
} from "@/lib/time-clock/geo";
import { timeClockSequenceState } from "@/lib/time-clock/sequence";
import { notifyClockInRecorded } from "@/lib/time-clock/reminder-storage";
import { CollapsibleFilters } from "@/components/collapsible-filters";

export type TimeClockSettings = {
  location_name: string;
  latitude: number | null;
  longitude: number | null;
  radius_meters: number;
};

export type TimeClockEntry = {
  id: string;
  staff_member_id: string;
  staff_name: string;
  entry_type: TimeClockEntryType;
  recorded_at: string;
  distance_meters: number;
  photo_url: string;
  notes: string | null;
};

function readPosition() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Este aparelho não informa a localização."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0,
    });
  });
}

export function TimeClockPanel({
  settings,
  todayEntries,
  overnightContinuation = false,
  isAdmin,
  staffOptions,
  history,
  preview = false,
}: {
  settings: TimeClockSettings;
  todayEntries: TimeClockEntry[];
  overnightContinuation?: boolean;
  isAdmin: boolean;
  staffOptions: { id: string; name: string }[];
  history: TimeClockEntry[];
  preview?: boolean;
}) {
  const sequence = timeClockSequenceState(
    todayEntries.map((entry) => entry.entry_type),
  );
  const suggested = sequence.suggested;
  const [entryType, setEntryType] = useState<TimeClockEntryType>(
    suggested ?? "entrada",
  );
  const [previewUrl, setPreviewUrl] = useState("");
  const [photoFile, setPhotoFile] = useState<Blob | null>(null);
  const [message, setMessage] = useState("");
  const [messageError, setMessageError] = useState(false);
  function showError(text: string) {
    setMessage(text);
    setMessageError(true);
  }
  function showStatus(text: string) {
    setMessage(text);
    setMessageError(false);
  }
  const [busy, setBusy] = useState(false);
  const [checkingLocation, setCheckingLocation] = useState(false);
  const [locationStep, setLocationStep] = useState(0);
  const [punchStep, setPunchStep] = useState(-1);
  const [filterStaff, setFilterStaff] = useState("");
  const [filterType, setFilterType] = useState("");
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");
  const [enlarged, setEnlarged] = useState<TimeClockEntry | null>(null);
  const [locationName, setLocationName] = useState(settings.location_name);
  const [latitude, setLatitude] = useState(
    settings.latitude == null ? "" : String(settings.latitude),
  );
  const [longitude, setLongitude] = useState(
    settings.longitude == null ? "" : String(settings.longitude),
  );
  const [radius, setRadius] = useState(
    String(settings.radius_meters || defaultTimeClockRadiusMeters),
  );

  const calibrated = settings.latitude != null && settings.longitude != null;

  const filteredHistory = useMemo(() => {
    return history.filter((entry) => {
      if (filterStaff && entry.staff_member_id !== filterStaff) return false;
      if (filterType && entry.entry_type !== filterType) return false;
      const day = entry.recorded_at.slice(0, 10);
      if (filterFrom && day < filterFrom) return false;
      if (filterTo && day > filterTo) return false;
      return true;
    });
  }, [filterFrom, filterStaff, filterTo, filterType, history]);

  async function selectPhoto(files: File[]) {
    const file = files[0];
    if (!file) return;
    try {
      const prepared = await preparePhoto(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPhotoFile(prepared);
      setPreviewUrl(URL.createObjectURL(prepared));
      showStatus("");
    } catch {
      showError("Não foi possível ler a foto. Escolha um JPG ou PNG.");
    }
  }

  async function verifyLocationBeforeCamera() {
    setCheckingLocation(true);
    setLocationStep(0);
    showStatus("");
    try {
      const position = await readPosition();
      setLocationStep(1);
      if (preview) {
        const check = validateTimeClockRadius({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          siteLatitude: settings.latitude,
          siteLongitude: settings.longitude,
          radiusMeters: settings.radius_meters,
          locationName: settings.location_name,
        });
        if (!check.ok) {
          showError(check.message);
          return false;
        }
      } else {
        let check: Awaited<ReturnType<typeof checkTimeClockLocation>>;
        try {
          check = await checkTimeClockLocation({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
        } catch {
          showError(
            "Não foi possível verificar sua localização. Tente novamente.",
          );
          return false;
        }
        if (!check.inside) {
          showError(
            check.message ??
              `Você precisa estar na ${settings.location_name} para bater o ponto.`,
          );
          return false;
        }
      }
      showStatus("");
      return true;
    } catch (error) {
      const denied =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: number }).code === 1;
      showError(
        denied
          ? "O acesso à localização foi negado. Permita a localização no navegador para bater o ponto."
          : "Não foi possível obter a localização. Ative o GPS e permita o acesso para bater o ponto.",
      );
      return false;
    } finally {
      setCheckingLocation(false);
    }
  }

  async function punch() {
    if (preview) {
      showStatus("A prévia local não registra ponto.");
      return;
    }
    if (sequence.closed) {
      showError(
        "As batidas de hoje já foram concluídas. Não é possível registrar outro ponto neste turno.",
      );
      return;
    }
    if (!sequence.available.includes(entryType)) {
      showError("Selecione uma batida disponível para este momento.");
      return;
    }
    if (!photoFile) {
      showError("A foto ao vivo é obrigatória para bater o ponto.");
      return;
    }
    setBusy(true);
    setPunchStep(0);
    showStatus("");
    try {
      const position = await readPosition();
      const check = validateTimeClockRadius({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        siteLatitude: settings.latitude,
        siteLongitude: settings.longitude,
        radiusMeters: settings.radius_meters,
        locationName: settings.location_name,
      });
      if (!check.ok) {
        showError(check.message);
        return;
      }
      setPunchStep(1);
      const requestId = crypto.randomUUID();
      const data = new FormData();
      data.set("request_id", requestId);
      data.set("photo", photoFile, "ponto.jpg");
      const uploaded = await uploadTimeClockPhoto(data);
      if (uploaded.error || !uploaded.photoUrl) {
        showError(uploaded.error ?? "Não foi possível enviar a foto.");
        return;
      }
      setPunchStep(2);
      const result = await recordTimeClock({
        requestId,
        entryType,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters: Number.isFinite(position.coords.accuracy)
          ? position.coords.accuracy
          : null,
        photoUrl: uploaded.photoUrl,
      });
      if (result.error) {
        showError(result.error);
        return;
      }
      if (!preview && entryType === "entrada")
        notifyClockInRecorded(result.userId);
      setPhotoFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");
      showStatus(result.success ?? "Ponto registrado.");
      window.location.reload();
    } catch {
      showError(
        "Não foi possível obter a localização. Ative o GPS e permita o acesso para bater o ponto.",
      );
    } finally {
      setBusy(false);
      setPunchStep(-1);
    }
  }

  async function calibrateHere() {
    setBusy(true);
    showStatus("");
    try {
      const position = await readPosition();
      setLatitude(String(position.coords.latitude));
      setLongitude(String(position.coords.longitude));
      showStatus("Localização atual preenchida. Salve para calibrar o ponto.");
    } catch {
      showError(
        "Não foi possível obter a localização atual. Ative o GPS e tente de novo.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings() {
    if (preview) {
      showStatus("A prévia local não grava a configuração.");
      return;
    }
    setBusy(true);
    showStatus("");
    const result = await saveTimeClockSettings({
      locationName,
      latitude: latitude.trim() ? Number(latitude) : null,
      longitude: longitude.trim() ? Number(longitude) : null,
      radiusMeters: Number(radius) || defaultTimeClockRadiusMeters,
    });
    if (result.error) showError(result.error);
    else showStatus(result.success ?? "");
    setBusy(false);
    if (!result.error) window.location.reload();
  }

  return (
    <div className="layout-stack" data-tour="ponto-panel">
      <section className="panel">
        <div className="panel-heading">
          <h2>Bater ponto</h2>
        </div>
        <div className="panel-inset grid gap-4">
          {!calibrated && (
            <p className="notice" role="status">
              A localização da {settings.location_name} ainda não foi calibrada.
              Peça ao administrador para configurar o ponto antes de registrar.
            </p>
          )}
          <div>
            <p className="muted text-sm">Batidas de hoje</p>
            {overnightContinuation && (
              <p className="muted mt-2 text-sm">
                Turno iniciado ontem e ainda em aberto. As batidas abaixo
                continuam até a saída.
              </p>
            )}
            {todayEntries.length ? (
              <ul className="mt-2 grid gap-2">
                {todayEntries.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap justify-between gap-2"
                  >
                    <strong>{timeClockEntryLabels[entry.entry_type]}</strong>
                    <span className="muted text-sm">
                      {dateTime(entry.recorded_at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted mt-2 text-sm">
                Nenhuma batida registrada hoje.
              </p>
            )}
          </div>
          {sequence.closed ? (
            <p className="notice" role="status">
              As batidas de hoje já foram concluídas. Não há outra opção de
              ponto neste turno.
            </p>
          ) : (
            <>
              <div className="field">
                <span className="field-label" id="ponto-tipo-label">
                  Próxima batida
                </span>
                <div
                  className="time-clock-punch-options"
                  role="radiogroup"
                  aria-labelledby="ponto-tipo-label"
                >
                  {sequence.available.map((type) => (
                    <button
                      key={type}
                      type="button"
                      role="radio"
                      aria-checked={entryType === type}
                      className={
                        entryType === type
                          ? "btn btn-primary"
                          : "btn btn-secondary"
                      }
                      disabled={busy}
                      onClick={() => setEntryType(type)}
                    >
                      {timeClockEntryLabels[type]}
                      {suggested === type ? " · sugerida" : ""}
                    </button>
                  ))}
                </div>
                {suggested && (
                  <p>Sugestão: {timeClockEntryLabels[suggested]}.</p>
                )}
              </div>
              <div className="grid gap-2">
                <span className="field-label mb-0">
                  Foto ao vivo obrigatória *
                </span>
                <TimeClockLivePhoto
                  disabled={busy || checkingLocation}
                  beforeOpen={verifyLocationBeforeCamera}
                  previewUrl={previewUrl}
                  onCapture={(file) => void selectPhoto([file])}
                  onClear={() => {
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl("");
                    setPhotoFile(null);
                  }}
                />
              </div>
            </>
          )}
          {checkingLocation && (
            <LaborProgress
              steps={[
                "Obtendo sinal de localização",
                `Confirmando perímetro da ${settings.location_name}`,
              ]}
              activeIndex={locationStep}
              estimate="Costuma levar alguns segundos"
            />
          )}
          {punchStep >= 0 && (
            <LaborProgress
              steps={[
                "Confirmando localização",
                "Enviando foto ao vivo",
                "Registrando batida",
              ]}
              activeIndex={punchStep}
              estimate="Costuma levar alguns segundos"
            />
          )}
          {message &&
            (messageError ? (
              <ErrorAlert
                className="notice"
                message={message}
                action="bater o ponto"
              />
            ) : (
              <p className="notice" role="status">
                {message}
              </p>
            ))}
          {!sequence.closed && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !calibrated}
              aria-busy={punchStep >= 0}
              onClick={() => void punch()}
            >
              {busy ? "Registrando…" : "Registrar ponto"}
            </button>
          )}
        </div>
      </section>

      {isAdmin && (
        <>
          <details className="panel finance-side-panel">
            <summary className="finance-side-summary">
              Local de referência
            </summary>
            <div className="finance-side-body grid gap-4">
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="ponto-local">Nome do local</label>
                  <input
                    id="ponto-local"
                    value={locationName}
                    onChange={(event) => setLocationName(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ponto-lat">Latitude</label>
                  <input
                    id="ponto-lat"
                    inputMode="decimal"
                    value={latitude}
                    onChange={(event) => setLatitude(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ponto-lng">Longitude</label>
                  <input
                    id="ponto-lng"
                    inputMode="decimal"
                    value={longitude}
                    onChange={(event) => setLongitude(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ponto-raio">Raio em metros</label>
                  <input
                    id="ponto-raio"
                    inputMode="numeric"
                    value={radius}
                    onChange={(event) => setRadius(event.target.value)}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => void calibrateHere()}
                >
                  Usar minha localização atual
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  aria-busy={busy && punchStep < 0}
                  onClick={() => void saveSettings()}
                >
                  {busy && punchStep < 0 ? "Salvando…" : "Salvar configuração"}
                </button>
              </div>
            </div>
          </details>

          <section className="panel">
            <div className="panel-heading">
              <h2>Registros de ponto</h2>
            </div>
            <CollapsibleFilters
              activeCount={
                [filterStaff, filterType, filterFrom, filterTo].filter(Boolean)
                  .length
              }
            >
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="ponto-colab">Colaborador</label>
                  <select
                    id="ponto-colab"
                    value={filterStaff}
                    onChange={(event) => setFilterStaff(event.target.value)}
                  >
                    <option value="">Todos</option>
                    {staffOptions.map((staff) => (
                      <option key={staff.id} value={staff.id}>
                        {staff.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ponto-filtro-tipo">Tipo</label>
                  <select
                    id="ponto-filtro-tipo"
                    value={filterType}
                    onChange={(event) => setFilterType(event.target.value)}
                  >
                    <option value="">Todos</option>
                    {timeClockEntryTypes.map((type) => (
                      <option key={type} value={type}>
                        {timeClockEntryLabels[type]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ponto-de">De</label>
                  <input
                    id="ponto-de"
                    type="date"
                    value={filterFrom}
                    onChange={(event) => setFilterFrom(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ponto-ate">Até</label>
                  <input
                    id="ponto-ate"
                    type="date"
                    value={filterTo}
                    onChange={(event) => setFilterTo(event.target.value)}
                  />
                </div>
              </div>
            </CollapsibleFilters>
            <div className="panel-inset grid gap-4">
              {filteredHistory.length ? (
                <>
                  <ul
                    className="time-clock-mobile-list"
                    aria-label="Registros de ponto"
                  >
                    {filteredHistory.map((entry) => (
                      <li key={entry.id} className="time-clock-mobile-card">
                        <strong>{entry.staff_name}</strong>
                        <p className="muted text-sm">
                          {timeClockEntryLabels[entry.entry_type]} ·{" "}
                          {dateTime(entry.recorded_at)}
                        </p>
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => setEnlarged(entry)}
                        >
                          Ver foto
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="table-scroll time-clock-desktop-table">
                    <table>
                      <caption className="sr-only">Registros de ponto</caption>
                      <thead>
                        <tr>
                          <th>Foto</th>
                          <th>Colaborador</th>
                          <th>Data e hora</th>
                          <th>Tipo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredHistory.map((entry) => (
                          <tr key={entry.id}>
                            <td>
                              <button
                                type="button"
                                className="text-link"
                                onClick={() => setEnlarged(entry)}
                              >
                                Ver foto
                              </button>
                            </td>
                            <td>{entry.staff_name}</td>
                            <td>{dateTime(entry.recorded_at)}</td>
                            <td>{timeClockEntryLabels[entry.entry_type]}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <p className="muted text-sm">
                  Nenhum registro com esses filtros.
                </p>
              )}
            </div>
          </section>
        </>
      )}

      {enlarged && (
        <dialog
          open
          className="fixed inset-0 m-auto max-h-[94dvh] w-[94vw] max-w-3xl overflow-auto rounded-xl border border-line bg-surface p-4 text-inherit backdrop:bg-black/55"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-semibold">
              Foto de {enlarged.staff_name} ·{" "}
              {timeClockEntryLabels[enlarged.entry_type]}
            </h3>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setEnlarged(null)}
            >
              Fechar
            </button>
          </div>
          {preview ? (
            <p className="muted mt-4 text-sm">Foto fictícia da prévia local.</p>
          ) : (
            <Image
              src={`/dashboard/ponto/foto/${enlarged.id}`}
              alt={`Foto do ponto de ${enlarged.staff_name}`}
              width={640}
              height={480}
              className="mx-auto mt-4 h-auto max-h-[75dvh] w-auto max-w-full rounded-lg object-contain"
              unoptimized
            />
          )}
        </dialog>
      )}
    </div>
  );
}
