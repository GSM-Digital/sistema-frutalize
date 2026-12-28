export const timeClockCameraFacingMode = "user" as const;

export function timeClockCameraConstraints(): MediaStreamConstraints {
  return {
    audio: false,
    video: {
      facingMode: { ideal: timeClockCameraFacingMode },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  };
}

export function timeClockCameraFallbackConstraints(): MediaStreamConstraints {
  return { audio: false, video: true };
}

export function isGetUserMediaAvailable(
  mediaDevices?: { getUserMedia?: unknown } | null,
): boolean {
  return typeof mediaDevices?.getUserMedia === "function";
}

export function timeClockCameraErrorMessage(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "A câmera foi bloqueada. Permita o acesso à câmera neste aparelho para bater o ponto.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Nenhuma câmera foi encontrada neste aparelho. Não é possível bater o ponto sem foto ao vivo.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "A câmera está em uso por outro aplicativo. Feche-o e tente de novo.";
  }
  if (
    name === "OverconstrainedError" ||
    name === "ConstraintNotSatisfiedError"
  ) {
    return "Não foi possível abrir a câmera frontal. Tente novamente.";
  }
  if (name === "SecurityError") {
    return "A câmera só funciona em conexão segura (HTTPS).";
  }
  if (name === "AbortError") {
    return "A abertura da câmera foi interrompida. Tente novamente.";
  }
  return "Não foi possível abrir a câmera. Permita o acesso e tente novamente.";
}

export function stopMediaStream(stream: MediaStream | null | undefined) {
  stream?.getTracks().forEach((track) => {
    track.stop();
  });
}

export function shouldRetryTimeClockCamera(error: unknown): boolean {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  return (
    name === "OverconstrainedError" ||
    name === "ConstraintNotSatisfiedError" ||
    name === "NotFoundError"
  );
}
