"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { flushSync } from "react-dom";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { finishOnboarding } from "@/app/primeiro-acesso/actions";
import { Icon } from "@/components/inventory/icon";
import { SecretVisibilityToggle } from "@/components/secret-visibility-toggle";
import { applyMask } from "@/lib/formatters";
import { shortDate } from "@/lib/inventory/format";
import { businessDate } from "@/lib/inventory/validation";
import {
  defaultOnboardingProfile,
  onboardingPasswordHelp,
  onboardingQuestions,
  validOnboardingPassword,
  validateOnboardingAnswer,
} from "@/lib/onboarding";

const credentialQuestions = [
  {
    field: "password",
    label: "Senha",
    prompt: "Crie a senha que você vai usar para entrar.",
    help: onboardingPasswordHelp,
    secret: true,
    maxLength: 128,
  },
  {
    field: "confirmation",
    label: "Confirme a senha",
    prompt: "Digite a mesma senha mais uma vez.",
    secret: true,
    maxLength: 128,
  },
] as const;

const questions = [...onboardingQuestions, ...credentialQuestions];
const autocomplete = {
  first_name: "given-name",
  last_name: "family-name",
  phone: "tel",
  birth_date: "bday",
  password: "new-password",
  confirmation: "new-password",
};

export function OnboardingWizard({
  name,
  invitedName,
  email,
  role,
  department,
  jobTitle,
}: {
  name: string;
  invitedName: string;
  email: string;
  role: string;
  department: string | null;
  jobTitle: string | null;
}) {
  const [answers, setAnswers] = useState(() => ({
    ...defaultOnboardingProfile(invitedName),
    password: "",
    confirmation: "",
  }));
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const [result, finish, pending] = useActionState(finishOnboarding, null);
  const [dismissedResult, setDismissedResult] = useState<typeof result>(null);
  const content = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const followLatest = useRef(true);
  const question = questions[step];
  const { field: answerKey } = question;
  const isSecret = "secret" in question;
  const isLast = step === questions.length - 1;
  const message =
    error ||
    (isLast && !pending && result !== dismissedResult
      ? result?.error
      : undefined);

  useLayoutEffect(() => {
    const log = transcript.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [step]);

  useEffect(() => {
    const log = transcript.current;
    const shell = content.current?.closest<HTMLElement>(
      ".onboarding-shell-guided",
    );
    const viewport = window.visualViewport;
    if (!log || !shell || !viewport) return;

    function syncViewport() {
      if (!shell || !viewport) return;
      const keyboardOpen =
        viewport.scale === 1 &&
        window.innerHeight - viewport.height > 80 &&
        (shell.hasAttribute("data-onboarding-keyboard") ||
          shell.contains(document.activeElement));
      shell.toggleAttribute("data-onboarding-keyboard", keyboardOpen);
      if (keyboardOpen) {
        shell.style.setProperty("--onboarding-height", `${viewport.height}px`);
        shell.style.setProperty("--onboarding-top", `${viewport.offsetTop}px`);
      }
    }

    const observer = new ResizeObserver(() => {
      if (followLatest.current) log.scrollTop = log.scrollHeight;
    });
    observer.observe(log);
    viewport.addEventListener("resize", syncViewport);
    viewport.addEventListener("scroll", syncViewport);
    shell.addEventListener("focusin", syncViewport);
    return () => {
      observer.disconnect();
      viewport.removeEventListener("resize", syncViewport);
      viewport.removeEventListener("scroll", syncViewport);
      shell.removeEventListener("focusin", syncViewport);
      shell.removeAttribute("data-onboarding-keyboard");
      shell.style.removeProperty("--onboarding-height");
      shell.style.removeProperty("--onboarding-top");
    };
  }, []);

  function move(next: number) {
    followLatest.current = true;
    // Commit the next input during the tap so Safari can keep the keyboard open.
    flushSync(() => {
      setError("");
      setDismissedResult(result);
      setVisible(false);
      setStep(next);
    });
    field.current?.focus({ preventScroll: true });
  }

  function validateAnswer() {
    const value = answers[answerKey];
    switch (answerKey) {
      case "password":
        return validOnboardingPassword(value) ? null : onboardingPasswordHelp;
      case "confirmation":
        return value === answers.password
          ? null
          : "As senhas estão diferentes.";
      default:
        return validateOnboardingAnswer(answerKey, value);
    }
  }

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const failure = validateAnswer();
    if (failure) {
      setError(failure);
      field.current?.focus({ preventScroll: true });
      return;
    }
    if (!isLast) {
      move(step + 1);
      return;
    }

    setError("");
    setVisible(false);
    const data = new FormData();
    for (const [key, value] of Object.entries(answers)) data.set(key, value);
    startTransition(() => finish(data));
  }

  return (
    <section
      className="onboarding-content"
      aria-label="Cadastro guiado"
      ref={content}
    >
      <div
        className="onboarding-transcript"
        aria-label="Histórico do cadastro"
        ref={transcript}
        onScroll={(event) => {
          const log = event.currentTarget;
          followLatest.current =
            log.scrollHeight - log.scrollTop - log.clientHeight < 32;
        }}
      >
        <details className="onboarding-invite">
          <summary>Dados do convite</summary>
          <dl className="onboarding-invite-info">
            <div>
              <dt>E-mail</dt>
              <dd>{email}</dd>
            </div>
            <div>
              <dt>Perfil de acesso</dt>
              <dd>{role}</dd>
            </div>
            {jobTitle && (
              <div>
                <dt>Função</dt>
                <dd>{jobTitle}</dd>
              </div>
            )}
            {department && (
              <div>
                <dt>Setor</dt>
                <dd>{department}</dd>
              </div>
            )}
          </dl>
        </details>
        <div
          className="onboarding-messages"
          role="log"
          aria-label="Perguntas respondidas"
        >
          <p className="assistant-reply">
            Oi, eu sou a {name}. Vamos configurar seu acesso à Frutalize.
          </p>
          {questions.slice(0, step).map((previous) => (
            <div key={previous.field} className="onboarding-exchange">
              <p className="assistant-reply">{previous.prompt}</p>
              <p className="onboarding-answer">
                {"secret" in previous
                  ? "Preenchido"
                  : previous.field === "birth_date"
                    ? shortDate(answers.birth_date)
                    : answers[previous.field].trim()}
              </p>
            </div>
          ))}
        </div>
      </div>

      <form className="onboarding-composer" onSubmit={advance}>
        <div className="onboarding-step-heading">
          <span className="onboarding-step-icon">
            <Icon name="bot" size={19} />
          </span>
          <div>
            <p className="onboarding-progress">
              Etapa {step + 1} de {questions.length}
            </p>
            <p id="onboarding-question">{question.prompt}</p>
          </div>
        </div>
        <label className="sr-only" htmlFor="onboarding-answer">
          {question.label}
        </label>
        <div className="onboarding-answer-field">
          <input
            ref={field}
            key={answerKey}
            id="onboarding-answer"
            name={answerKey}
            className={
              isSecret
                ? "onboarding-answer-input onboarding-secret"
                : "onboarding-answer-input"
            }
            value={answers[answerKey]}
            onChange={(event) => {
              const next =
                answerKey === "phone"
                  ? applyMask("phone", event.target.value)
                  : event.target.value;
              setAnswers({ ...answers, [answerKey]: next });
              if (error) setError("");
              if (message && result) setDismissedResult(result);
            }}
            type={
              isSecret
                ? visible
                  ? "text"
                  : "password"
                : answerKey === "birth_date"
                  ? "date"
                  : answerKey === "phone"
                    ? "tel"
                    : "text"
            }
            enterKeyHint={isLast ? "done" : "next"}
            placeholder={
              answerKey === "phone"
                ? "(00) 00000-0000"
                : answerKey === "birth_date"
                  ? undefined
                  : question.label
            }
            max={answerKey === "birth_date" ? businessDate() : undefined}
            min={answerKey === "birth_date" ? "1900-01-01" : undefined}
            inputMode={answerKey === "phone" ? "tel" : undefined}
            autoComplete={autocomplete[answerKey]}
            autoCapitalize={isSecret ? "none" : undefined}
            spellCheck={isSecret ? false : undefined}
            maxLength={question.maxLength}
            disabled={pending}
            required
            aria-describedby={[
              "onboarding-question",
              "help" in question && "onboarding-help",
              message && "onboarding-error",
            ]
              .filter(Boolean)
              .join(" ")}
          />
          {isSecret && (
            <SecretVisibilityToggle
              inputId="onboarding-answer"
              label="resposta"
              visible={visible}
              onToggle={() => setVisible(!visible)}
            />
          )}
        </div>
        {"help" in question && (
          <p className="muted text-xs" id="onboarding-help">
            {question.help}
          </p>
        )}
        {message && (
          <ErrorAlert
            className="text-sm text-danger"
            message={message}
            action="concluir o primeiro acesso"
          />
        )}
        <div className="onboarding-buttons">
          {step > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => move(step - 1)}
              disabled={pending}
            >
              Voltar
            </button>
          )}
          <button className="btn btn-primary" disabled={pending}>
            {pending ? "Salvando" : isLast ? "Concluir cadastro" : "Continuar"}
            {!pending && <Icon name="arrowUp" />}
          </button>
        </div>
      </form>
    </section>
  );
}
