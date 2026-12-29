import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/inventory/icon";
import { EditForm } from "@/components/edit-form";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { MaskedInput } from "@/components/masked-input";
import { displayPhone, formatPhone } from "@/lib/formatters";
import { SubmitButton } from "@/components/submit-button";
import {
  getAdminUsers,
  getMemberWorkSchedule,
  getOnboardingDetails,
  roleName,
} from "../../users";
import { formatWorkScheduleSummary } from "@/lib/time-clock/work-schedule";
import { WorkScheduleEditor } from "./work-schedule-editor";
import type { SearchParams } from "@/lib/inventory/types";
import { teamNavigationLink } from "@/lib/navigation";
import { StaffActivity } from "./staff-activity";
import { shortDate } from "@/lib/inventory/format";
import { passwordHelp } from "@/lib/password";
import { canRegenerateFirstAccessLink } from "@/lib/invite-share";
import { PendingInviteLink } from "@/components/pending-invite-link";
import {
  saveMemberEmail,
  saveMemberPassword,
  saveMemberPhone,
  saveMemberProfile,
  setMemberActive,
} from "../actions";

export const instant = false;

export default async function UserAccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const user = (await getAdminUsers()).find((item) => item.id === id);
  if (!user) notFound();
  const [onboarding, workScheduleRows] = await Promise.all([
    getOnboardingDetails(id),
    user.role === "admin" ? Promise.resolve([]) : getMemberWorkSchedule(id),
  ]);
  const search = await searchParams;
  const { erro, ok } = search;

  return (
    <div className="account-page layout-stack">
      <Link className="text-link" href={teamNavigationLink.href}>
        ← Voltar para {teamNavigationLink.label}
      </Link>
      <h1>{user.display_name}</h1>
      {typeof erro === "string" && erro && (
        <ErrorAlert
          className="notice"
          message={erro.slice(0, 240)}
          action="atualizar cadastro da equipe"
        />
      )}
      {typeof ok === "string" && ok && (
        <p className="account-success" role="status">
          {ok.slice(0, 240)}
        </p>
      )}
      <section className="panel panel-inset account-panel">
        <h2>Cadastro do usuário</h2>
        <dl className="account-details">
          <div>
            <dt>Nome</dt>
            <dd>{user.display_name}</dd>
          </div>
          <div>
            <dt>E-mail</dt>
            <dd>{user.email ?? "Não informado"}</dd>
          </div>
          <div>
            <dt>Telefone</dt>
            <dd>{user.phone ? displayPhone(user.phone) : "Não informado"}</dd>
          </div>
          <div>
            <dt>Perfil</dt>
            <dd>{roleName(user.role)}</dd>
          </div>
          <div>
            <dt>Acesso</dt>
            <dd>{user.active ? "Ativo" : "Bloqueado"}</dd>
          </div>
          {onboarding && (
            <div>
              <dt>Primeiro acesso</dt>
              <dd>
                {onboarding.completedAt
                  ? shortDate(onboarding.completedAt)
                  : "Cadastro pendente"}
              </dd>
            </div>
          )}
          {onboarding?.jobTitle && (
            <div>
              <dt>Função</dt>
              <dd>{onboarding.jobTitle}</dd>
            </div>
          )}
          {onboarding?.department && (
            <div>
              <dt>Setor</dt>
              <dd>{onboarding.department}</dd>
            </div>
          )}
          <div>
            <dt>Data de nascimento</dt>
            <dd>
              {onboarding?.birthDate
                ? shortDate(onboarding.birthDate)
                : "Não informada"}
            </dd>
          </div>
          {user.role !== "admin" && (
            <div>
              <dt>Jornada</dt>
              <dd>{formatWorkScheduleSummary(workScheduleRows)}</dd>
            </div>
          )}
        </dl>
      </section>
      {onboarding && canRegenerateFirstAccessLink(onboarding.completedAt) && (
        <PendingInviteLink userId={user.id} displayName={user.display_name} />
      )}
      <StaffActivity userId={user.id} search={search} />
      <section className="panel panel-inset account-panel">
        <h2>Editar cadastro</h2>
        <EditForm
          key={`${user.display_name}-${user.role}`}
          initialValues={{ display_name: user.display_name, role: user.role }}
          action={saveMemberProfile}
          className="account-password-form"
          saveLabel="Salvar nome e perfil"
        >
          <input type="hidden" name="user_id" value={user.id} />
          <label>
            Nome
            <input
              name="display_name"
              defaultValue={user.display_name}
              minLength={2}
              maxLength={120}
              required
            />
          </label>
          <label>
            Perfil
            <select name="role" defaultValue={user.role} required>
              <option value="admin">Administrador</option>
              <option value="manager">Gestor</option>
              <option value="collaborator">Colaborador</option>
            </select>
          </label>
        </EditForm>
        <form
          action={setMemberActive}
          className="account-password-form account-section-divider"
        >
          <input type="hidden" name="user_id" value={user.id} />
          <input type="hidden" name="active" value={String(!user.active)} />
          {user.active ? (
            <SubmitButton variant="danger">
              <Icon name="lock" size={16} />
              Bloquear acesso
            </SubmitButton>
          ) : (
            <SubmitButton>Reativar acesso</SubmitButton>
          )}
        </form>
        <EditForm
          key={user.email ?? ""}
          initialValues={{ email: user.email ?? "" }}
          action={saveMemberEmail}
          className="account-password-form account-section-divider"
          saveLabel="Salvar e-mail"
        >
          <input type="hidden" name="user_id" value={user.id} />
          <label>
            E-mail
            <input
              name="email"
              type="email"
              defaultValue={user.email ?? ""}
              maxLength={254}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </label>
        </EditForm>
        <EditForm
          key={user.phone}
          initialValues={{ phone: formatPhone(user.phone) }}
          action={saveMemberPhone}
          className="account-password-form account-section-divider"
          saveLabel="Salvar telefone"
        >
          <input type="hidden" name="user_id" value={user.id} />
          <label>
            Telefone
            <MaskedInput
              name="phone"
              mask="phone"
              type="tel"
              defaultValue={user.phone}
              autoComplete="tel"
              placeholder="(00) 00000-0000"
            />
          </label>
        </EditForm>
      </section>
      {user.role !== "admin" && (
        <WorkScheduleEditor userId={user.id} initialRows={workScheduleRows} />
      )}
      <section className="panel panel-inset account-panel">
        <h2>Senhas</h2>
        <p className="muted">
          As senhas atuais não são exibidas. Defina novas credenciais quando
          necessário.
        </p>
        <form action={saveMemberPassword} className="account-password-form">
          <input type="hidden" name="user_id" value={user.id} />
          <label>
            Nova senha de acesso
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
          </label>
          <label>
            Confirme a nova senha
            <input
              name="confirmation"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
          </label>
          <p className="muted">{passwordHelp}</p>
          <SubmitButton>Redefinir senha de acesso</SubmitButton>
        </form>
      </section>
    </div>
  );
}
