"use client";

import { useEffect, useId, useMemo } from "react";

type Task = () => void;

let pointerActive = false;
let installed = false;
let timer: number | null = null;
const pending = new Map<string, Task>();

function flush() {
  if (timer !== null) {
    window.clearTimeout(timer);
    timer = null;
  }
  pointerActive = false;
  const tasks = [...pending.values()];
  pending.clear();
  for (const task of tasks) task();
}

function schedule(delay: number) {
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(flush, delay);
}

function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener(
    "pointerdown",
    () => {
      if (pending.size) flush();
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      pointerActive = true;
    },
    true,
  );
  // Mouse and touch compatibility events: wait until the click has finished,
  // so an inline error never moves the control between pressing and releasing.
  window.addEventListener(
    "click",
    () => {
      if (pointerActive || pending.size) schedule(0);
    },
    false,
  );
  window.addEventListener(
    "pointerup",
    (event) => {
      if (pointerActive) schedule(event.pointerType === "mouse" ? 100 : 800);
    },
    true,
  );
  window.addEventListener(
    "pointercancel",
    () => {
      if (pointerActive) schedule(100);
    },
    true,
  );
  window.addEventListener(
    "keydown",
    () => {
      if (pointerActive || pending.size) flush();
    },
    true,
  );
  window.addEventListener("blur", () => {
    if (pointerActive || pending.size) flush();
  });
}

/**
 * Runs blur validation immediately for keyboard navigation. When the blur is
 * caused by a pointer press, defers it until after the click so the layout does
 * not shift under the pointer.
 */
export function useDeferredBlur<K extends string = "default">() {
  const id = useId();

  useEffect(() => {
    install();
    return () => {
      for (const key of pending.keys()) {
        if (key.startsWith(id + ":")) pending.delete(key);
      }
    };
  }, [id]);

  return useMemo(() => {
    const keyOf = (name?: K) => id + ":" + (name ?? "default");
    return {
      run(task: Task, name?: K) {
        const key = keyOf(name);
        pending.delete(key);
        if (pointerActive) pending.set(key, task);
        else task();
      },
      cancel(name?: K) {
        return pending.delete(keyOf(name));
      },
    };
  }, [id]);
}
