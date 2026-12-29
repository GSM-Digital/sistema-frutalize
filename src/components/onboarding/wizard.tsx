"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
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
  onboardingPasswordStep,
  onboardingSteps,
  validateOnboardingAnswer,
  validateOnboardingPassword,
} from "@/lib/onboarding";

const questions = onboardingSteps;
const autocomplete = {
  first_name: "given-name",
  last_name: "family-name",
  email: "email",
  phone: "tel",
  birth_date: "bday",
  password: "new-password",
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
    email,
    password: "",
    confirmation: "",
  }));
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmationVisible, setConfirmationVisible] = useState(false);
  const [result, finish, pending] = useActionState(finishOnboarding, null);
  const [dismissedResult, setDismissedResult] = useState<typeof result>(null);
  const content = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const confirmationField = useRef<HTMLInputElement>(null);
  const followLatest = useRef(true);
  const question = questions[step];
  const { field: answerKey } = question;
  const isPasswordStep = answerKey === onboardingPasswordStep.field;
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
      setPasswordVisible(false);
      setConfirmationVisible(false);
      setStep(next);
    });
    field.current?.focus({ preventScroll: true });
  }

  function validateAnswer() {
    if (answerKey === "password")
      return validateOnboardingPassword(answers.password, answers.confirmation);
    return validateOnboardingAnswer(answerKey, answers[answerKey]);
  }

  function focusInvalidField() {
    if (
      isPasswordStep &&
      answers.password &&
      answers.password !== answers.confirmation
    ) {
      confirmationField.current?.focus({ preventScroll: true });
      return;
    }
    field.current?.focus({ preventScroll: true });
  }

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const failure = validateAnswer();
    if (failure) {
      setError(failure);
      focusInvalidField();
      return;
    }
    if (!isLast) {
      move(step + 1);
      return;
    }

    setError("");
    setPasswordVisible(false);
    setConfirmationVisible(false);
    const data = new FormData();
    for (const [key, value] of Object.entries(answers)) data.set(key, value);
    startTransition(() => finish(data));
  }

  function clearFeedback() {
    if (error) setError("");
    if (message && result) setDismissedResult(result);
  }

  function updateAnswer(key: keyof typeof answers, value: string) {
    setAnswers({ ...answers, [key]: value });
    clearFeedback();
  }

  function focusConfirmation(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    confirmationField.current?.focus({ preventScroll: true });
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
              <dd>{answers.email.trim() || email}</dd>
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

      <form className="onboarding-composer" onSubmit={advance} noValidate>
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
        {isPasswordStep ? (
          <div className="onboarding-secret-fields">
            <div className="onboarding-secret-field">
              <label
                className="onboarding-field-label"
                htmlFor="onboarding-answer"
              >
                {onboardingPasswordStep.label}
              </label>
              <div className="onboarding-answer-field">
                <input
                  ref={field}
                  id="onboarding-answer"
                  name="password"
                  className="onboarding-answer-input onboarding-secret"
                  value={answers.password}
                  onChange={(event) =>
                    updateAnswer("password", event.target.value)
                  }
                  onKeyDown={focusConfirmation}
                  type={passwordVisible ? "text" : "password"}
                  enterKeyHint="next"
                  placeholder={onboardingPasswordStep.label}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={onboardingPasswordStep.maxLength}
                  disabled={pending}
                  required
                  aria-describedby={[
                    "onboarding-question",
                    "onboarding-help",
                    message && "onboarding-error",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                />
                <SecretVisibilityToggle
                  inputId="onboarding-answer"
                  label="senha"
                  visible={passwordVisible}
                  onToggle={() => setPasswordVisible(!passwordVisible)}
                />
              </div>
            </div>
            <div className="onboarding-secret-field">
              <label
                className="onboarding-field-label"
                htmlFor="onboarding-confirmation"
              >
                {onboardingPasswordStep.confirmationLabel}
              </label>
              <div className="onboarding-answer-field">
                <input
                  ref={confirmationField}
                  id="onboarding-confirmation"
                  name="confirmation"
                  className="onboarding-answer-input onboarding-secret"
                  value={answers.confirmation}
                  onChange={(event) =>
                    updateAnswer("confirmation", event.target.value)
                  }
                  type={confirmationVisible ? "text" : "password"}
                  enterKeyHint="done"
                  placeholder={onboardingPasswordStep.confirmationLabel}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={onboardingPasswordStep.maxLength}
                  disabled={pending}
                  required
                  aria-describedby={[
                    "onboarding-question",
                    message && "onboarding-error",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                />
                <SecretVisibilityToggle
                  inputId="onboarding-confirmation"
                  label="confirmação da senha"
                  visible={confirmationVisible}
                  onToggle={() => setConfirmationVisible(!confirmationVisible)}
                />
              </div>
            </div>
          </div>
        ) : (
          <>
            <label className="sr-only" htmlFor="onboarding-answer">
              {question.label}
            </label>
            <div className="onboarding-answer-field">
              <input
                ref={field}
                key={answerKey}
                id="onboarding-answer"
                name={answerKey}
                className="onboarding-answer-input"
                value={answers[answerKey]}
                onChange={(event) => {
                  const next =
                    answerKey === "phone"
                      ? applyMask("phone", event.target.value)
                      : answerKey === "email"
                        ? event.target.value.replace(/\s+/g, "")
                        : event.target.value;
                  updateAnswer(answerKey, next);
                }}
                type={
                  answerKey === "birth_date"
                    ? "date"
                    : answerKey === "phone"
                      ? "tel"
                      : answerKey === "email"
                        ? "email"
                        : "text"
                }
                enterKeyHint={isLast ? "done" : "next"}
                placeholder={
                  answerKey === "phone"
                    ? "(00) 00000-0000"
                    : answerKey === "birth_date"
                      ? undefined
                      : answerKey === "email"
                        ? "nome@empresa.com"
                        : question.label
                }
                max={answerKey === "birth_date" ? businessDate() : undefined}
                min={answerKey === "birth_date" ? "1900-01-01" : undefined}
                inputMode={
                  answerKey === "phone"
                    ? "tel"
                    : answerKey === "email"
                      ? "email"
                      : undefined
                }
                autoCapitalize={answerKey === "email" ? "none" : undefined}
                autoCorrect={answerKey === "email" ? "off" : undefined}
                spellCheck={answerKey === "email" ? false : undefined}
                autoComplete={autocomplete[answerKey]}
                maxLength={question.maxLength}
                disabled={pending}
                required
                aria-describedby={[
                  "onboarding-question",
                  message && "onboarding-error",
                ]
                  .filter(Boolean)
                  .join(" ")}
              />
            </div>
          </>
        )}
        {isPasswordStep && (
          <p className="muted text-xs" id="onboarding-help">
            {onboardingPasswordStep.help}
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
