"use client";

import { useState } from "react";
import Script from "next/script";

import { SubmitButton } from "@/components/submit-button";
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
  const [challengeUnlocked, setChallengeUnlocked] = useState(false);
  const emailReady = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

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
          onChange={(event) => {
            const value = event.currentTarget.value;
            setEmail(value);
            setPassword("");
            if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
              setChallengeUnlocked(true);
            }
          }}
          required
        />
      </label>

      {emailReady && (
        <label className="block">
          <span className="mb-2 block text-sm font-semibold text-foreground">
            Senha
          </span>
          <input
            className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-base text-foreground shadow-sm transition placeholder:text-muted hover:border-brand focus:border-brand focus:outline-none"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Digite sua senha"
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.currentTarget.value)}
            required
          />
          <span className="mt-2 block text-sm text-muted">
            Use pelo menos 8 caracteres.
          </span>
        </label>
      )}

      {!configured && (
        <p role="status" className="notice">
          O acesso está sendo preparado. O administrador precisa configurar a
          conexão com o Supabase.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-danger-line bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {error.slice(0, 240)}
        </p>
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
