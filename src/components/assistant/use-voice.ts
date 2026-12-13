import { useEffect, useRef, useState } from "react";
import {
  audioExtension,
  getSpeechRecognition,
  microphoneErrorMessage,
  pickRecorderMime,
  speechErrorMessage,
} from "@/lib/voice";

type Recording = {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  speech?: InstanceType<NonNullable<ReturnType<typeof getSpeechRecognition>>>;
  timer?: ReturnType<typeof setInterval>;
};

function release(recording: Recording) {
  clearInterval(recording.timer);
  recording.stream?.getTracks().forEach((track) => track.stop());
}

export function useVoice(
  onAudio: (file: File) => void,
  onTranscript: (text: string) => void,
) {
  const active = useRef<Recording | null>(null);
  const [status, setStatus] = useState<
    "idle" | "starting" | "recording" | "stopping"
  >("idle");
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(
    () => () => {
      const recording = active.current;
      active.current = null;
      if (!recording) return;
      recording.speech?.abort();
      if (recording.recorder?.state === "recording") recording.recorder.stop();
      release(recording);
    },
    [],
  );

  async function start() {
    if (active.current) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setNotice(
        "Este navegador não oferece gravação de áudio. Você pode escolher um arquivo de áudio.",
      );
      return;
    }

    const recording: Recording = {};
    active.current = recording;
    setStatus("starting");
    setNotice("");
    setSeconds(0);

    function fail(error: unknown) {
      release(recording);
      if (active.current !== recording) return;
      active.current = null;
      recording.speech?.abort();
      setStatus("idle");
      setNotice(
        microphoneErrorMessage(error instanceof Error ? error.name : undefined),
      );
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
      const recorder = new MediaRecorder(
        recording.stream,
        mimeType ? { mimeType } : undefined,
      );
      recording.recorder = recorder;
      const chunks: Blob[] = [];
      let audioReady = false;
      function finish() {
        if (!audioReady || recording.speech || active.current !== recording)
          return;
        active.current = null;
        setStatus("idle");
      }
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      recorder.onerror = (event) =>
        fail("error" in event ? event.error : undefined);
      recorder.onstop = () => {
        release(recording);
        if (active.current !== recording) return;
        const type = recorder.mimeType || chunks[0]?.type || "audio/webm";
        if (chunks.length) {
          onAudio(
            new File(chunks, `gravacao-${Date.now()}.${audioExtension(type)}`, {
              type,
            }),
          );
        } else {
          setNotice("A gravação ficou vazia. Tente novamente.");
        }
        audioReady = true;
        finish();
      };
      recorder.start();
      setStatus("recording");
      const startedAt = Date.now();
      recording.timer = setInterval(
        () => setSeconds((Date.now() - startedAt) / 1000),
        250,
      );

      const Recognition = getSpeechRecognition();
      if (!Recognition) {
        setNotice(
          "Este navegador não oferece transcrição de voz. Você pode anexar o áudio gravado.",
        );
        return;
      }
      try {
        const speech = new Recognition();
        speech.lang = "pt-BR";
        speech.continuous = true;
        speech.onresult = ({ resultIndex, results }) => {
          if (active.current !== recording) return;
          const text = Array.from(results)
            .slice(resultIndex)
            .filter((result) => result.isFinal)
            .map((result) => result[0].transcript.trim())
            .filter(Boolean)
            .join(" ");
          if (text) onTranscript(text);
        };
        speech.onerror = ({ error }) => {
          if (active.current === recording && error !== "aborted")
            setNotice(speechErrorMessage(error));
        };
        speech.onend = () => {
          recording.speech = undefined;
          finish();
        };
        speech.start();
        recording.speech = speech;
      } catch {
        setNotice(speechErrorMessage(undefined));
      }
    } catch (error) {
      fail(error);
    }
  }

  function stop() {
    const recording = active.current;
    if (recording?.recorder?.state !== "recording") return;
    setStatus("stopping");
    recording.recorder.stop();
    recording.speech?.stop();
    release(recording);
  }

  return { status, seconds, notice, start, stop };
}
