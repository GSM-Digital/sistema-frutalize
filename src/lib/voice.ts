export const MAX_DICTATION_BYTES = 2 * 1024 * 1024;
export const MAX_DICTATION_SECONDS = 120;

export function formatDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

const preferredMimes = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];
export function pickRecorderMime(isSupported: (mime: string) => boolean) {
  return preferredMimes.find(isSupported) ?? "";
}

export function dictationMediaType(contentType: string) {
  switch (contentType.split(";")[0].trim().toLowerCase()) {
    case "audio/webm":
      return "audio/webm";
    case "audio/ogg":
      return "audio/ogg";
    case "audio/mp4":
    case "audio/m4a":
      return "audio/m4a";
    default:
      return null;
  }
}

export function microphoneErrorMessage(name: string | undefined) {
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Permissão do microfone negada. Libere o microfone nas configurações do navegador e tente de novo.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "Nenhum microfone encontrado neste aparelho.";
    case "NotReadableError":
      return "O microfone está em uso por outro aplicativo.";
    default:
      return "Não foi possível gravar o áudio. Tente novamente.";
  }
}

export async function transcribeDictation(
  audio: Blob,
  signal: AbortSignal,
  fetchAudio: typeof fetch = fetch,
) {
  const response = await fetchAudio("/api/agente/ditado", {
    method: "POST",
    headers: { "Content-Type": audio.type },
    body: audio,
    signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || typeof result?.text !== "string")
    throw new Error(
      typeof result?.error === "string"
        ? result.error
        : "Não foi possível transcrever o ditado. Tente novamente.",
    );
  return result.text.trim();
}
