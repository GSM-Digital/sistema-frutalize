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
import { finishOnboarding } from "@/app/primeiro-acesso/actions";
import { Icon } from "@/components/inventory/icon";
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
    secret: "password",
    maxLength: 128,
  },
  {
    field: "confirmation",
    label: "Confirme a senha",
    prompt: "Digite a mesma senha mais uma vez.",
    secret: "password",
    maxLength: 128,
  },
  {
    field: "pin",
    label: "PIN",
    prompt: "Escolha um PIN de quatro números.",
    help: "Você vai usá-lo nos terminais de produção e preparo.",
    secret: "pin",
    maxLength: 4,
  },
  {
    field: "pin_confirmation",
    label: "Confirme o PIN",
    prompt: "Digite o mesmo PIN mais uma vez.",
    secret: "pin",
    maxLength: 4,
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
  pin: "off",
  pin_confirmation: "off",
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
    pin: "",
    pin_confirmation: "",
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
  const isPin = isSecret && question.secret === "pin";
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
      case "pin":
        return /^\d{4}$/.test(value) ? null : "O PIN deve ter quatro números.";
      case "pin_confirmation":
        return value === answers.pin ? null : "Os PINs estão diferentes.";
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
              setAnswers({ ...answers, [answerKey]: event.target.value });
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
            inputMode={isPin ? "numeric" : undefined}
            enterKeyHint={isLast ? "done" : "next"}
            placeholder={
              answerKey === "birth_date" ? undefined : question.label
            }
            max={answerKey === "birth_date" ? businessDate() : undefined}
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
            <button
              type="button"
              className="onboarding-secret-toggle"
              aria-controls="onboarding-answer"
              aria-label={visible ? "Ocultar resposta" : "Mostrar resposta"}
              onPointerDown={(event) => {
                if (document.activeElement === field.current)
                  event.preventDefault();
              }}
              onClick={() => setVisible(!visible)}
            >
              <Icon name={visible ? "eyeOff" : "eye"} size={20} />
            </button>
          )}
        </div>
        {"help" in question && (
          <p className="muted text-xs" id="onboarding-help">
            {question.help}
          </p>
        )}
        {message && (
          <p id="onboarding-error" role="alert" className="text-sm text-danger">
            {message}
          </p>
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
