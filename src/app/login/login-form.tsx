"use client";

import { useState } from "react";
import Script from "next/script";

import { SecretVisibilityToggle } from "@/components/secret-visibility-toggle";
import { SubmitButton } from "@/components/submit-button";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { isValidEmail, normalizeEmail } from "@/lib/formatters";
import { validateInlineField } from "@/lib/inline-validation";
import { login } from "./actions";

type LoginFormProps = {
  configured: boolean;
  error?: string;
  returnPath: string;
  turnstile: {
    enabled: boolean;
    ready: boolean;
    siteKey: string;
  };
};

export function LoginForm({
  configured,
  error,
  returnPath,
  turnstile,
}: LoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [challengeUnlocked, setChallengeUnlocked] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const emailReady = isValidEmail(email);

  return (
    <form action={login} className="mt-9 space-y-5">
      <input type="hidden" name="retorno" value={returnPath} />
      <label className="block">
        <span className="mb-2 block text-sm font-semibold text-foreground">
          E-mail
        </span>
        <input
          className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-base text-foreground shadow-sm transition placeholder:text-muted hover:border-brand focus:border-brand focus:outline-none"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="voce@frutalize.com.br"
          value={email}
          aria-invalid={Boolean(emailError) || undefined}
          aria-describedby={emailError ? "login-email-error" : undefined}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setEmail(value);
            setPassword("");
            setPasswordError("");
            setPasswordVisible(false);
            if (emailError) {
              setEmailError(
                validateInlineField({ value, required: true, type: "email" }),
              );
            }
            if (isValidEmail(value)) {
              setChallengeUnlocked(true);
            }
          }}
          onBlur={(event) => {
            const normalized = normalizeEmail(event.currentTarget.value);
            setEmail(normalized);
            setEmailError(
              validateInlineField({
                value: normalized,
                required: true,
                type: "email",
              }),
            );
          }}
          required
        />
        <p
          id="login-email-error"
          className="field-error"
          role={emailError ? "alert" : undefined}
          aria-hidden={emailError ? undefined : true}
        >
          {emailError || "\u00a0"}
        </p>
      </label>

      {emailReady && (
        <div>
          <label
            className="mb-2 block text-sm font-semibold text-foreground"
            htmlFor="login-password"
          >
            Senha
          </label>
          <div className="relative">
            <input
              id="login-password"
              className="h-12 w-full rounded-xl border border-line bg-surface ps-4 pe-12 text-base text-foreground shadow-sm transition placeholder:text-muted hover:border-brand focus:border-brand focus:outline-none"
              name="password"
              type={passwordVisible ? "text" : "password"}
              autoComplete="current-password"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="Digite sua senha"
              minLength={8}
              value={password}
              aria-invalid={Boolean(passwordError) || undefined}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setPassword(value);
                if (passwordError) {
                  setPasswordError(
                    validateInlineField({
                      value,
                      required: true,
                      minLength: 8,
                    }),
                  );
                }
              }}
              onBlur={(event) =>
                setPasswordError(
                  validateInlineField({
                    value: event.currentTarget.value,
                    required: true,
                    minLength: 8,
                  }),
                )
              }
              aria-describedby={
                passwordError
                  ? "login-password-error login-password-help"
                  : "login-password-help"
              }
              required
            />
            <SecretVisibilityToggle
              inputId="login-password"
              label="senha"
              visible={passwordVisible}
              onToggle={() => setPasswordVisible(!passwordVisible)}
            />
          </div>
          <p
            id="login-password-error"
            className="field-error"
            role={passwordError ? "alert" : undefined}
            aria-hidden={passwordError ? undefined : true}
          >
            {passwordError || "\u00a0"}
          </p>
          <p className="mt-2 text-sm text-muted" id="login-password-help">
            Use pelo menos 8 caracteres.
          </p>
        </div>
      )}

      {!configured && (
        <p role="status" className="notice">
          O acesso está sendo preparado. O administrador precisa configurar a
          conexão com o Supabase.
        </p>
      )}
      {error && (
        <ErrorAlert
          className="rounded-xl border border-danger-line bg-danger-bg px-4 py-3 text-sm text-danger"
          message={error.slice(0, 240)}
          action="entrar no sistema"
          reportable={false}
        />
      )}

      {turnstile.enabled && turnstile.ready && challengeUnlocked && (
        <>
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js"
            strategy="afterInteractive"
          />
          <div
            className="cf-turnstile"
            data-sitekey={turnstile.siteKey}
            data-action="login"
            data-size="flexible"
            data-language="pt-br"
            data-theme="light"
          />
        </>
      )}
      {turnstile.enabled && !turnstile.ready && (
        <p role="status" className="notice text-sm">
          A verificação adicional está configurada parcialmente. Contate o
          administrador.
        </p>
      )}
      {emailReady && password.length >= 8 && (
        <div className="login-submit">
          <SubmitButton
            disabled={!configured || (turnstile.enabled && !turnstile.ready)}
          >
            Entrar no sistema
          </SubmitButton>
        </div>
      )}
    </form>
  );
}
