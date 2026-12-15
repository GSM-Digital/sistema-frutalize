import { useEffect, useRef, useState } from "react";
import {
  MAX_DICTATION_BYTES,
  MAX_DICTATION_SECONDS,
  microphoneErrorMessage,
  pickRecorderMime,
  transcribeDictation,
} from "@/lib/voice";

type Recording = {
  controller: AbortController;
  stream?: MediaStream;
  recorder?: MediaRecorder;
  timer?: ReturnType<typeof setInterval>;
};

function release(recording: Recording) {
  clearInterval(recording.timer);
  recording.stream?.getTracks().forEach((track) => track.stop());
}

export function useVoice(onTranscript: (text: string) => void) {
  const active = useRef<Recording | null>(null);
  const [status, setStatus] = useState<
    "idle" | "starting" | "recording" | "transcribing"
  >("idle");
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(
    () => () => {
      const recording = active.current;
      active.current = null;
      if (!recording) return;
      recording.controller.abort();
      if (recording.recorder?.state === "recording") recording.recorder.stop();
      release(recording);
      setStatus("idle");
    },
    [],
  );

  function stop() {
    const recording = active.current;
    if (recording?.recorder?.state !== "recording") return;
    clearInterval(recording.timer);
    setStatus("transcribing");
    recording.recorder.stop();
  }

  async function start() {
    if (active.current) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setNotice("O ditado não está disponível neste navegador.");
      return;
    }

    const recording: Recording = { controller: new AbortController() };
    active.current = recording;
    setStatus("starting");
    setNotice("");
    setSeconds(0);

    function finish(message?: string) {
      release(recording);
      if (active.current !== recording) return;
      active.current = null;
      setStatus("idle");
      if (message) setNotice(message);
    }

    try {
      recording.stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      if (active.current !== recording) {
        release(recording);
        return;
      }
      const mimeType = pickRecorderMime((mime) =>
        MediaRecorder.isTypeSupported(mime),
      );
      const recorder = new MediaRecorder(recording.stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 64_000,
      });
      recording.recorder = recorder;
      const chunks: Blob[] = [];
      let bytes = 0;
      recorder.ondataavailable = ({ data }) => {
        if (!data.size || active.current !== recording) return;
        chunks.push(data);
        bytes += data.size;
        if (bytes > MAX_DICTATION_BYTES) stop();
      };
      recorder.onerror = () =>
        finish("Não foi possível gravar o ditado. Tente novamente.");
      recorder.onstop = async () => {
        release(recording);
        if (active.current !== recording) return;
        if (!bytes) {
          finish("A gravação ficou vazia. Tente novamente.");
          return;
        }
        if (bytes > MAX_DICTATION_BYTES) {
          finish(
            "O ditado ficou grande demais. Tente gravar um trecho mais curto.",
          );
          return;
        }
        setStatus("transcribing");
        const audio = new Blob(chunks, {
          type: recorder.mimeType || chunks[0]?.type || mimeType,
        });
        try {
          const text = await transcribeDictation(
            audio,
            recording.controller.signal,
          );
          if (active.current !== recording) return;
          if (text) onTranscript(text);
          finish(
            text ? undefined : "Não consegui ouvir uma fala. Tente novamente.",
          );
        } catch (error) {
          finish(
            error instanceof Error && error.name !== "TypeError"
              ? error.message
              : "Sem conexão para transcrever o ditado. Tente novamente.",
          );
        }
      };
      recorder.start(1_000);
      setStatus("recording");
      const startedAt = Date.now();
      recording.timer = setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1_000;
        setSeconds(elapsed);
        if (elapsed >= MAX_DICTATION_SECONDS) stop();
      }, 250);
    } catch (error) {
      finish(
        microphoneErrorMessage(error instanceof Error ? error.name : undefined),
      );
    }
  }

  return { status, seconds, notice, start, stop };
}
