"use client";

import { useMemo, useState } from "react";
import { reportCategories, supportImageLimit } from "@/lib/support/types";
import { SubmitButton } from "@/components/submit-button";
import type { ReportErrorDraft } from "@/components/support/report-dialog";

export function ReportForm({
  sourcePath,
  errorDraft,
  action,
  pending,
  error,
}: {
  sourcePath: string;
  errorDraft?: ReportErrorDraft | null;
  action: (data: FormData) => void;
  pending: boolean;
  error?: string;
}) {
  const [fileError, setFileError] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("problem");
  const automatic = Boolean(errorDraft?.errorMessage);
  const errorContext = useMemo(() => {
    if (!errorDraft?.errorMessage) return "";
    return JSON.stringify({
      action: errorDraft.action ?? "ação na tela atual",
      error_message: errorDraft.errorMessage,
      error_code: errorDraft.errorCode,
      path: sourcePath,
      occurred_at: new Date().toISOString(),
      user_agent:
        typeof navigator === "undefined" ? undefined : navigator.userAgent,
      viewport:
        typeof window === "undefined"
          ? undefined
          : `${window.innerWidth}x${window.innerHeight}`,
      details: errorDraft.details,
    });
  }, [errorDraft, sourcePath]);

  return (
    <form action={action} className="inventory-form report-form">
      <input type="hidden" name="source_path" value={sourcePath} />
      {automatic && (
        <input type="hidden" name="error_context" value={errorContext} />
      )}
      <fieldset disabled={pending} className="report-fields">
        {automatic ? (
          <div className="report-error-summary">
            <p className="field-label">Erro encontrado</p>
            <p>{errorDraft?.errorMessage}</p>
            <p className="muted text-sm">
              Ação: {errorDraft?.action ?? "ação na tela atual"} · Tela:{" "}
              {sourcePath}
            </p>
            <p className="muted text-sm">
              O relato já inclui quem estava usando o sistema, a tela, o horário
              e os detalhes técnicos seguros do erro.
            </p>
          </div>
        ) : (
          <label className="field">
            <span className="field-label">Tipo de relato</span>
            <select
              name="category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {Object.entries(reportCategories).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {automatic && <input type="hidden" name="category" value="problem" />}
        <label className="field">
          <span className="field-label">
            {automatic ? "Comentário (opcional)" : "Descrição"}
          </span>
          <textarea
            name="description"
            required={!automatic}
            rows={automatic ? 3 : 5}
            maxLength={4000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={
              automatic
                ? "Se quiser, conte o que você estava tentando fazer."
                : undefined
            }
          />
        </label>
        <label className="field">
          <span className="field-label">Imagens (opcional)</span>
          <input
            name="images"
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            aria-describedby="support-image-limit"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              setFileError(
                files.length > 5 ||
                  files.reduce((sum, file) => sum + file.size, 0) >
                    supportImageLimit
                  ? "A seleção passou do limite de imagens."
                  : "",
              );
            }}
          />
          <span id="support-image-limit" className="report-field-help muted">
            Até 5 imagens PNG, JPG ou WebP, com 3,5 MB no total.
          </span>
        </label>
      </fieldset>
      {(fileError || error) && (
        <p role="alert" className="form-error">
          {fileError || error}
        </p>
      )}
      <fieldset
        disabled={
          (!automatic && !description.trim()) || Boolean(fileError) || pending
        }
      >
        <SubmitButton>
          {automatic ? "Enviar relato do erro" : "Enviar relato"}
        </SubmitButton>
      </fieldset>
    </form>
  );
}
