"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/inventory/icon";
import {
  isGetUserMediaAvailable,
  shouldRetryTimeClockCamera,
  stopMediaStream,
  timeClockCameraConstraints,
  timeClockCameraErrorMessage,
  timeClockCameraFallbackConstraints,
} from "@/lib/time-clock/live-photo";

type LivePhotoMode = "idle" | "starting" | "live" | "review" | "fallback";

async function captureVideoFrame(video: HTMLVideoElement) {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height)
    throw new Error("A câmera ainda não mostrou a imagem. Tente de novo.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Não foi possível capturar a foto.");
  context.drawImage(video, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.92),
  );
  if (!blob) throw new Error("Não foi possível capturar a foto.");
  return new File([blob], "ponto.jpg", { type: "image/jpeg" });
}

export function TimeClockLivePhoto({
  disabled,
  previewUrl,
  onCapture,
  onClear,
  beforeOpen,
}: {
  disabled?: boolean;
  previewUrl: string;
  onCapture: (file: File) => void;
  onClear: () => void;
  /** Confere a localização antes de abrir a câmera. Devolve false para não abrir. */
  beforeOpen?: () => Promise<boolean>;
}) {
  const guideId = useId();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<LivePhotoMode>("idle");
  const [cameraError, setCameraError] = useState("");

  function stopCamera() {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  useEffect(() => {
    const stop = () => stopCamera();
    window.addEventListener("pagehide", stop);
    window.addEventListener("beforeunload", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("beforeunload", stop);
      stop();
    };
  }, []);

  async function openCamera() {
    if (beforeOpen && !(await beforeOpen())) return;
    setCameraError("");
    onClear();
    if (!isGetUserMediaAvailable(navigator.mediaDevices)) {
      setMode("fallback");
      return;
    }
    setMode("starting");
    stopCamera();
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(
          timeClockCameraConstraints(),
        );
      } catch (error) {
        if (!shouldRetryTimeClockCamera(error)) throw error;
        stream = await navigator.mediaDevices.getUserMedia(
          timeClockCameraFallbackConstraints(),
        );
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopCamera();
        throw new Error("Não foi possível abrir a câmera.");
      }
      video.srcObject = stream;
      await video.play();
      setMode("live");
    } catch (error) {
      stopCamera();
      const message =
        error instanceof Error && error.message.startsWith("Não foi")
          ? error.message
          : timeClockCameraErrorMessage(error);
      setCameraError(message);
      setMode("idle");
    }
  }

  async function capture() {
    const video = videoRef.current;
    if (!video) return;
    try {
      const file = await captureVideoFrame(video);
      stopCamera();
      setMode("review");
      onCapture(file);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Não foi possível capturar a foto.";
      setCameraError(message);
    }
  }

  function retake() {
    onClear();
    void openCamera();
  }

  function confirmFallback(files: File[]) {
    const file = files[0];
    if (!file) return;
    setMode("review");
    onCapture(file);
  }

  const showLive = mode === "live" || mode === "starting";

  return (
    <div className="time-clock-camera">
      <div
        className={
          showLive
            ? "time-clock-camera-frame"
            : "time-clock-camera-frame is-hidden"
        }
      >
        <video
          ref={videoRef}
          className={`time-clock-camera-preview is-mirrored${showLive ? "" : " is-hidden"}`}
          playsInline
          muted
          autoPlay
          aria-label="Prévia ao vivo da câmera frontal"
          aria-describedby={mode === "live" ? guideId : undefined}
        />
        {mode === "live" && (
          <div className="time-clock-camera-guide">
            <span className="time-clock-camera-oval" aria-hidden="true" />
            <span id={guideId} className="time-clock-camera-guide-text">
              Posicione seu rosto dentro do contorno
            </span>
          </div>
        )}
      </div>
      {previewUrl && mode === "review" && (
        <Image
          src={previewUrl}
          alt="Prévia da foto do ponto"
          width={320}
          height={240}
          className="time-clock-camera-preview"
          unoptimized
        />
      )}
      {mode === "idle" && !previewUrl && (
        <button
          type="button"
          className="btn btn-secondary"
          disabled={disabled}
          onClick={() => void openCamera()}
        >
          <Icon name="camera" />
          Tirar foto agora
        </button>
      )}
      {mode === "starting" && (
        <p className="muted text-sm" role="status">
          Abrindo a câmera…
        </p>
      )}
      {mode === "live" && (
        <div className="time-clock-camera-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={disabled}
            onClick={() => void capture()}
          >
            Capturar foto
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={disabled}
            onClick={() => {
              stopCamera();
              setMode("idle");
            }}
          >
            Cancelar
          </button>
        </div>
      )}
      {mode === "review" && previewUrl && (
        <div className="time-clock-camera-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={disabled}
            onClick={retake}
          >
            Tirar outra foto
          </button>
        </div>
      )}
      {mode === "fallback" && (
        <>
          <p className="muted text-sm">
            Este aparelho não abre a câmera na tela. Use a câmera frontal para
            tirar a foto agora.
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={disabled}
            onClick={() =>
              void (async () => {
                if (beforeOpen && !(await beforeOpen())) return;
                fallbackInput.current?.click();
              })()
            }
          >
            <Icon name="camera" />
            Tirar foto agora
          </button>
          <input
            hidden
            ref={fallbackInput}
            type="file"
            accept="image/*"
            capture="user"
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              if (files.length) confirmFallback(files);
            }}
          />
        </>
      )}
      {cameraError && (
        <p className="notice" role="alert">
          {cameraError}
        </p>
      )}
      <small className="text-muted">
        {previewUrl
          ? "Confira a foto ao vivo antes de registrar."
          : "A foto precisa ser tirada na hora, pela câmera. Não use imagem da galeria."}
      </small>
    </div>
  );
}
