"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/inventory/icon";
import {
  photoCaptureLabel,
  prefersCameraCapture,
} from "@/lib/inventory/photo-capture";

export function PhotoCapture({
  disabled,
  multiple = false,
  onSelect,
}: {
  disabled?: boolean;
  multiple?: boolean;
  onSelect: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);

  useEffect(() => {
    const update = () => setCamera(prefersCameraCapture());
    update();
    const coarse = window.matchMedia("(pointer: coarse)");
    const hover = window.matchMedia("(hover: none)");
    coarse.addEventListener("change", update);
    hover.addEventListener("change", update);
    return () => {
      coarse.removeEventListener("change", update);
      hover.removeEventListener("change", update);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Icon name="camera" />
        {photoCaptureLabel(camera)}
      </button>
      <input
        hidden
        ref={input}
        type="file"
        accept="image/*"
        capture={camera ? "environment" : undefined}
        multiple={!camera && multiple}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) onSelect(files);
        }}
      />
    </>
  );
}
