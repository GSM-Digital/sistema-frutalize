// Helpers puros da gravação de áudio.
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

export function audioExtension(mime: string) {
  if (mime.includes("mp4")) return "m4a";
  if (mime.includes("ogg")) return "ogg";
  return "webm";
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

export function speechErrorMessage(code: string | undefined) {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Permissão para reconhecimento de voz negada.";
    case "no-speech":
      return "Não ouvi nada. O áudio gravado continua disponível para anexar.";
    case "audio-capture":
      return "Nenhum microfone encontrado neste aparelho.";
    case "network":
      return "Sem conexão para transcrever a fala. O áudio gravado continua disponível para anexar.";
    default:
      return "Não foi possível transcrever a fala. Você pode digitar ou anexar o áudio.";
  }
}

type SpeechRecognition = {
  lang: string;
  continuous: boolean;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

export function getSpeechRecognition() {
  const browser = window as Window & {
    SpeechRecognition?: new () => SpeechRecognition;
    webkitSpeechRecognition?: new () => SpeechRecognition;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}
