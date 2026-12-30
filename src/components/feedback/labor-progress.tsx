"use client";

import { useEffect, useState } from "react";

export function LaborProgress({
  steps,
  activeIndex,
  estimate,
  className = "",
}: {
  steps: readonly string[];
  activeIndex: number;
  estimate?: string;
  className?: string;
}) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const clampedIndex = Math.max(0, Math.min(activeIndex, steps.length - 1));

  return (
    <div
      className={`labor-progress ${className}`.trim()}
      role="status"
      aria-live="polite"
    >
      <ol className="labor-progress-steps">
        {steps.map((step, index) => {
          const state =
            index < clampedIndex
              ? "done"
              : index === clampedIndex
                ? "active"
                : "pending";
          return (
            <li
              key={step}
              className={`labor-progress-step is-${state}`}
              aria-current={state === "active" ? "step" : undefined}
            >
              <span className="labor-progress-dot" aria-hidden="true">
                {state === "done" ? "✓" : ""}
              </span>
              <span>{step}</span>
            </li>
          );
        })}
      </ol>
      {(estimate || elapsedSeconds >= 4) && (
        <p className="labor-progress-meta">
          {estimate}
          {estimate && elapsedSeconds >= 4 ? " · " : ""}
          {elapsedSeconds >= 4 ? `Em andamento há ${elapsedSeconds}s` : ""}
        </p>
      )}
    </div>
  );
}
