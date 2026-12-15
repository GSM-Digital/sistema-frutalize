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
  deadline?: ReturnType<typeof setTimeout>;
  audio?: Blob;
};

const clientTimeoutMs = 32_000;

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
  const [retryAudio, setRetryAudio] = useState<Blob | null>(null);

  useEffect(
    () => () => {
      const recording = active.current;
      active.current = null;
      setRetryAudio(null);
      if (!recording) return;
      clearTimeout(recording.deadline);
      recording.controller.abort();
      if (recording.recorder?.state === "recording") recording.recorder.stop();
      release(recording);
      setStatus("idle");
    },
    [],
  );

  function finish(recording: Recording, message = "", retry = false) {
    clearTimeout(recording.deadline);
    release(recording);
    if (active.current !== recording) return;
    active.current = null;
    setStatus("idle");
    setNotice(message);
    setRetryAudio(retry ? (recording.audio ?? null) : null);
  }

  function beginTranscription(recording: Recording) {
    setStatus("transcribing");
    if (recording.deadline !== undefined) return;
    recording.deadline = setTimeout(() => {
      recording.controller.abort();
      finish(recording, "A transcrição demorou demais.", true);
    }, clientTimeoutMs);
  }

  async function transcribe(recording: Recording, audio: Blob) {
    recording.audio = audio;
    setNotice("");
    setRetryAudio(null);
    beginTranscription(recording);
    try {
      const text = await transcribeDictation(
        audio,
        recording.controller.signal,
      );
      if (active.current !== recording) return;
      if (text) onTranscript(text);
      finish(
        recording,
        text ? "" : "Não consegui ouvir uma fala. Grave novamente.",
      );
    } catch (error) {
      finish(
        recording,
        error instanceof Error && error.name !== "TypeError"
          ? error.message
          : "Sem conexão para transcrever o ditado.",
        true,
      );
    }
  }

  function retry() {
    if (active.current || !retryAudio) return;
    const recording: Recording = { controller: new AbortController() };
    active.current = recording;
    void transcribe(recording, retryAudio);
  }

  function stop() {
    const recording = active.current;
    if (recording?.recorder?.state !== "recording") return;
    clearInterval(recording.timer);
    beginTranscription(recording);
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
    setRetryAudio(null);
    setSeconds(0);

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
        finish(recording, "Não foi possível gravar o ditado. Tente novamente.");
      recorder.onstop = () => {
        release(recording);
        if (active.current !== recording) return;
        if (!bytes) {
          finish(recording, "A gravação ficou vazia. Tente novamente.");
          return;
        }
        if (bytes > MAX_DICTATION_BYTES) {
          finish(
            recording,
            "O ditado ficou grande demais. Tente gravar um trecho mais curto.",
          );
          return;
        }
        const audio = new Blob(chunks, {
          type: recorder.mimeType || chunks[0]?.type || mimeType,
        });
        void transcribe(recording, audio);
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
        recording,
        microphoneErrorMessage(error instanceof Error ? error.name : undefined),
      );
    }
  }

  return {
    status,
    seconds,
    notice,
    start,
    stop,
    canRetry: !!retryAudio,
    retry,
  };
}
