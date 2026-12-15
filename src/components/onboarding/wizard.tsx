"use client";

import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { finishOnboarding } from "@/app/primeiro-acesso/actions";
import { Icon } from "@/components/inventory/icon";
import { businessDate } from "@/lib/inventory/validation";
import {
  defaultOnboardingProfile,
  onboardingQuestions,
  validateOnboardingAnswer,
} from "@/lib/onboarding";

const autocomplete = {
  first_name: "given-name",
  last_name: "family-name",
  phone: "tel",
  birth_date: "bday",
};

function CredentialField({
  name,
  label,
  visibilityName,
  pin = false,
  describedBy,
}: {
  name: string;
  label: string;
  visibilityName: string;
  pin?: boolean;
  describedBy?: string;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="onboarding-secret">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={pin ? "off" : "new-password"}
          autoCapitalize="none"
          spellCheck={false}
          inputMode={pin ? "numeric" : undefined}
          pattern={pin ? "[0-9]{4}" : undefined}
          minLength={pin ? 4 : 8}
          maxLength={pin ? 4 : 128}
          required
          aria-describedby={describedBy}
        />
        <button
          type="button"
          className="onboarding-secret-toggle"
          aria-controls={id}
          aria-label={`${visible ? "Ocultar" : "Mostrar"} ${visibilityName}`}
          onClick={() => setVisible(!visible)}
        >
          <Icon name={visible ? "eyeOff" : "eye"} size={20} />
        </button>
      </div>
    </div>
  );
}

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
  const [profile, setProfile] = useState(() =>
    defaultOnboardingProfile(invitedName),
  );
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [result, finish, pending] = useActionState(finishOnboarding, null);
  const transcript = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const count = onboardingQuestions.length;
  const question = onboardingQuestions[step];

  useEffect(() => {
    const log = transcript.current;
    if (log) log.scrollTop = log.scrollHeight;
    if (step > 0) inputRef.current?.focus({ preventScroll: true });
  }, [step]);

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const failure = validateOnboardingAnswer(
      question.field,
      profile[question.field],
    );
    if (failure) {
      setError(failure);
      inputRef.current?.focus();
      return;
    }
    setError("");
    setStep(step + 1);
  }

  function back() {
    setError("");
    setStep(step - 1);
  }

  return (
    <section className="onboarding-content" aria-label="Cadastro guiado">
      <dl className="onboarding-invite-info">
        <div>
          <dt>E-mail do convite</dt>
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
      <p className="onboarding-progress" aria-live="polite">
        Etapa {Math.min(step + 1, count + 1)} de {count + 1}
      </p>
      {question ? (
        <>
          <div
            ref={transcript}
            className="onboarding-transcript"
            role="log"
            aria-label="Perguntas e respostas do cadastro"
          >
            <p className="assistant-reply">
              Oi, eu sou a {name}. Vou te guiar pelo primeiro acesso ao Sistema
              Frutalize.
            </p>
            {onboardingQuestions.slice(0, step).map(
              ({ field, prompt }) =>
                profile[field].trim() && (
                  <div key={field} className="onboarding-exchange">
                    <p className="assistant-reply">{prompt}</p>
                    <p className="onboarding-answer">{profile[field].trim()}</p>
                  </div>
                ),
            )}
            <p className="assistant-reply" id="onboarding-question">
              {question.prompt}
            </p>
          </div>
          <form
            className="assistant-composer onboarding-composer"
            onSubmit={advance}
          >
            <label className="field-label" htmlFor="onboarding-answer">
              {question.label}
            </label>
            <input
              ref={inputRef}
              key={question.field}
              id="onboarding-answer"
              className="assistant-input"
              value={profile[question.field]}
              onChange={(event) => {
                setProfile({
                  ...profile,
                  [question.field]: event.target.value,
                });
                if (error) setError("");
              }}
              type={
                question.field === "birth_date"
                  ? "date"
                  : question.field === "phone"
                    ? "tel"
                    : "text"
              }
              max={question.field === "birth_date" ? businessDate() : undefined}
              autoComplete={autocomplete[question.field]}
              maxLength={question.maxLength}
              required
              aria-describedby={
                error
                  ? "onboarding-question onboarding-error"
                  : "onboarding-question"
              }
            />
            {error && (
              <p
                id="onboarding-error"
                role="alert"
                className="text-sm text-danger"
              >
                {error}
              </p>
            )}
            <div className="onboarding-buttons">
              {step > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={back}
                >
                  Voltar
                </button>
              )}
              <button className="btn btn-primary">Continuar</button>
            </div>
          </form>
        </>
      ) : (
        <>
          <div className="assistant-reply">
            <h2 className="text-lg font-semibold">Crie sua senha e seu PIN</h2>
            <p>
              O PIN de quatro números identifica você nos terminais touch de
              produção e preparo.
            </p>
          </div>
          <form
            className="onboarding-credentials panel panel-inset"
            action={finish}
          >
            {onboardingQuestions.map(({ field }) => (
              <input
                key={field}
                type="hidden"
                name={field}
                value={profile[field]}
              />
            ))}
            <fieldset disabled={pending}>
              <CredentialField
                name="password"
                label="Senha"
                visibilityName="senha"
                describedBy="onboarding-password-help"
              />
              <p className="muted text-sm" id="onboarding-password-help">
                Use pelo menos 8 caracteres, com maiúscula, minúscula, número e
                símbolo.
              </p>
              <CredentialField
                name="confirmation"
                label="Confirme a senha"
                visibilityName="confirmação da senha"
              />
              <div className="onboarding-pin-fields">
                <CredentialField
                  name="pin"
                  label="PIN"
                  visibilityName="PIN"
                  pin
                />
                <CredentialField
                  name="pin_confirmation"
                  label="Confirme o PIN"
                  visibilityName="confirmação do PIN"
                  pin
                />
              </div>
            </fieldset>
            {result?.error && (
              <p className="text-sm text-danger" role="alert">
                {result.error}
              </p>
            )}
            <div className="onboarding-buttons">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={back}
                disabled={pending}
              >
                Voltar
              </button>
              <button className="btn btn-primary" disabled={pending}>
                {pending ? "Salvando…" : "Concluir cadastro"}
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
