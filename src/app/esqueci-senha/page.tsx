"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { isValidEmail, normalizeEmail } from "@/lib/formatters";

const whatsappNumber = "5562982108841";

export default function ForgotPasswordPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const trimmedName = name.trim();
  const trimmedEmail = normalizeEmail(email);
  const nameReady = trimmedName.replace(/\s/g, "").length >= 4;
  const canContact = nameReady && isValidEmail(trimmedEmail);
  const message = `Olá, tudo bem? Meu nome é ${trimmedName}. Gostaria de ajuda para recuperar a senha do sistema Frutalize, meu e-mail é ${trimmedEmail}. Consegue me ajudar?`;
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
                onBlur={(event) =>
                  setEmail(normalizeEmail(event.currentTarget.value))
                }
                autoCapitalize="none"
                spellCheck={false}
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
              <svg
                aria-hidden="true"
                focusable="false"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="currentColor"
                className="shrink-0"
              >
                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
              </svg>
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
