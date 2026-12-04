"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";

const whatsappNumber = "5562982108841";

export default function ForgotPasswordPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const trimmedName = name.trim();
  const trimmedEmail = email.trim().toLowerCase();
  const nameReady = trimmedName.replace(/\s/g, "").length >= 4;
  const canContact =
    nameReady && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
  const message = `Olá, tudo bem? Meu nome é ${trimmedName}. Esqueci a minha senha. Meu e-mail é ${trimmedEmail}.`;
  const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;

  return (
    <main className="page-inset flex min-h-screen items-center justify-center">
      <section className="w-full max-w-md">
        <Image
          className="mb-10 h-auto w-[116.16px]"
          src="/frutalize-logo.svg"
          alt="Frutalize, polpas de frutas"
          width={176}
          height={71}
          priority
          unoptimized
        />

        <h1 className="text-3xl font-semibold tracking-[-0.035em] text-foreground">
          Esqueceu a senha?
        </h1>
        <p className="mt-3 leading-7 text-muted">
          Informe o seu nome e e-mail para solicitar ajuda ao suporte pelo
          WhatsApp.
        </p>

        <div className="mt-9 space-y-5">
          <label className="block">
            <span className="mb-2 block text-sm font-semibold text-foreground">
              Seu nome
            </span>
            <input
              className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-base text-foreground shadow-sm transition placeholder:text-muted hover:border-brand focus:border-brand focus:outline-none"
              type="text"
              autoComplete="name"
              minLength={4}
              maxLength={120}
              placeholder="Como podemos chamar você?"
              value={name}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setName(value);
                if (value.trim().replace(/\s/g, "").length < 4) setEmail("");
              }}
              required
            />
            <span className="mt-2 block text-sm text-muted">
              Use pelo menos 4 caracteres no nome.
            </span>
          </label>
          {nameReady && (
            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-foreground">
                E-mail
              </span>
              <input
                className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-base text-foreground shadow-sm transition placeholder:text-muted hover:border-brand focus:border-brand focus:outline-none"
                type="email"
                autoComplete="email"
                inputMode="email"
                maxLength={254}
                placeholder="voce@frutalize.com.br"
                value={email}
                onChange={(event) => setEmail(event.currentTarget.value)}
                required
              />
            </label>
          )}

          {canContact && (
            <a
              className="btn btn-primary flex min-h-12 items-center justify-center text-center"
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Continuar no WhatsApp
            </a>
          )}
        </div>

        <p className="mt-7 text-sm">
          <Link className="text-link" href="/login">
            Voltar para o login
          </Link>
        </p>
      </section>
    </main>
  );
}
