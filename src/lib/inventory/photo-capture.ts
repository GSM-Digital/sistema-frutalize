export function prefersCameraCapture(
  media: {
    matchMedia: (query: string) => { matches: boolean };
  } = window,
  touchPoints = typeof navigator === "undefined" ? 0 : navigator.maxTouchPoints,
) {
  const coarse = media.matchMedia("(pointer: coarse)").matches;
  const hoverNone = media.matchMedia("(hover: none)").matches;
  return coarse && hoverNone && touchPoints > 0;
}

export function photoCaptureLabel(camera: boolean) {
  return camera ? "Tirar foto" : "Adicionar foto";
}
