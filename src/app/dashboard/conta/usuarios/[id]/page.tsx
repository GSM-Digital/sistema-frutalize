import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/inventory/icon";
import { EditForm } from "@/components/edit-form";
import { SubmitButton } from "@/components/submit-button";
import { getAdminUsers, getOnboardingDetails, roleName } from "../../users";
import type { SearchParams } from "@/lib/inventory/types";
import { StaffActivity } from "./staff-activity";
import { shortDate } from "@/lib/inventory/format";
import {
  saveMemberEmail,
  saveMemberPassword,
  saveMemberPhone,
  saveMemberPin,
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
  const onboarding = await getOnboardingDetails(id);
  const search = await searchParams;
  const { erro, ok } = search;

  return (
    <div className="account-page layout-stack">
      <Link className="text-link" href="/dashboard/gestao/staff">
        ← Voltar para equipe e acessos
      </Link>
      <h1>{user.display_name}</h1>
      {typeof erro === "string" && erro && (
        <p className="notice" role="alert">
          {erro.slice(0, 240)}
        </p>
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
            <dd>{user.phone || "Não informado"}</dd>
          </div>
          <div>
            <dt>Perfil</dt>
            <dd>{roleName(user.role)}</dd>
          </div>
          <div>
            <dt>Acesso</dt>
            <dd>{user.active ? "Ativo" : "Bloqueado"}</dd>
          </div>
          <div>
            <dt>PIN operacional</dt>
            <dd>{user.pin_configured ? "Configurado" : "Não configurado"}</dd>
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
        </dl>
      </section>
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
              required
            />
          </label>
        </EditForm>
        <EditForm
          key={user.phone}
          initialValues={{ phone: user.phone }}
          action={saveMemberPhone}
          className="account-password-form account-section-divider"
          saveLabel="Salvar telefone"
        >
          <input type="hidden" name="user_id" value={user.id} />
          <label>
            Telefone
            <input
              name="phone"
              type="tel"
              defaultValue={user.phone}
              maxLength={30}
              autoComplete="tel"
            />
          </label>
        </EditForm>
      </section>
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
          <p className="muted">
            Mínimo de 8 caracteres, com maiúscula, minúscula, número e símbolo.
          </p>
          <SubmitButton>Redefinir senha de acesso</SubmitButton>
        </form>
        <form
          action={saveMemberPin}
          className="account-password-form account-section-divider"
        >
          <input type="hidden" name="user_id" value={user.id} />
          <label>
            Novo PIN operacional
            <input
              name="pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              minLength={4}
              maxLength={4}
              autoComplete="new-password"
              required
            />
          </label>
          <label>
            Confirme o PIN
            <input
              name="confirmation"
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              minLength={4}
              maxLength={4}
              autoComplete="new-password"
              required
            />
          </label>
          <SubmitButton>Redefinir PIN de quatro dígitos</SubmitButton>
        </form>
      </section>
    </div>
  );
}
