import { getDashboardAccess } from "@/lib/auth";
import Link from "next/link";
import { EditForm } from "@/components/edit-form";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { MaskedInput } from "@/components/masked-input";
import { displayPhone, formatPhone } from "@/lib/formatters";
import { passwordHelp } from "@/lib/password";
import { getAdminUsers, roleName } from "./users";
import {
  changePassword,
  requestAccountEmailChange,
  resetAccountPassword,
  saveAccountPhone,
  saveAccountProfile,
} from "./actions";

export const instant = false;

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{
    erro?: string;
    enviado?: string;
    perfil?: string;
    telefone?: string;
    email?: string;
    email_confirmado?: string;
  }>;
}) {
  const access = await getDashboardAccess();
  if (access.status !== "ready") return null;
  const isAdmin = access.member.role === "admin";
  const users = isAdmin ? await getAdminUsers() : [];
  const { erro, enviado, perfil, telefone, email, email_confirmado } =
    await searchParams;
  const phone =
    typeof access.user.user_metadata?.phone === "string"
      ? access.user.user_metadata.phone
      : "";
  const roleLabel =
    access.member.role === "admin"
      ? "Administrador"
      : access.member.role === "manager"
        ? "Gestor"
        : "Colaborador";
  return (
    <div className="account-page layout-stack" data-tour="account-page">
      <h1>Minha conta</h1>
      <section
        className="panel panel-inset account-panel"
        aria-labelledby="account-details"
      >
        <h2 id="account-details">Dados da conta</h2>
        <dl className="account-details">
          <div>
            <dt>Nome</dt>
            <dd>{access.member.display_name}</dd>
          </div>
          <div>
            <dt>E-mail</dt>
            <dd>{access.user.email ?? "Não informado"}</dd>
          </div>
          <div>
            <dt>Telefone</dt>
            <dd>{phone ? displayPhone(phone) : "Não informado"}</dd>
          </div>
          <div>
            <dt>Perfil</dt>
            <dd>{roleLabel}</dd>
          </div>
        </dl>
        <div className="account-actions">
          <details
            className="account-edit-details"
            open={Boolean(
              erro || perfil || telefone || email || email_confirmado,
            )}
          >
            <summary className="btn btn-secondary">Editar</summary>
            <div className="account-edit-content">
              {erro && (
                <ErrorAlert
                  className="account-error"
                  message={erro.slice(0, 200)}
                  action="atualizar dados da conta"
                />
              )}
              {(perfil || telefone) && (
                <p role="status" className="account-success">
                  Dados da conta atualizados.
                </p>
              )}
              {email_confirmado && (
                <p role="status" className="account-success">
                  Confirmação recebida. Se o provedor solicitar duas
                  confirmações, conclua também o link enviado ao outro endereço.
                </p>
              )}
              {email && (
                <p role="status" className="account-success">
                  Confira os e-mails de confirmação para concluir a alteração do
                  endereço.
                </p>
              )}
              <EditForm
                key={JSON.stringify([
                  access.member.display_name,
                  access.member.role,
                ])}
                initialValues={{
                  display_name: access.member.display_name,
                  role: access.member.role,
                }}
                action={saveAccountProfile}
                className="account-password-form"
                saveLabel="Salvar nome e perfil"
              >
                <label>
                  Nome
                  <input
                    name="display_name"
                    defaultValue={access.member.display_name}
                    minLength={2}
                    maxLength={120}
                    required
                  />
                </label>
                {isAdmin ? (
                  <>
                    <label>
                      Perfil / permissões
                      <select
                        name="role"
                        defaultValue={access.member.role}
                        required
                      >
                        <option value="admin">Administrador</option>
                        <option value="manager">Gestor</option>
                        <option value="collaborator">Colaborador</option>
                      </select>
                    </label>
                    <p className="muted">
                      Alterar seu perfil pode mudar imediatamente o acesso a
                      esta área.
                    </p>
                  </>
                ) : (
                  <input type="hidden" name="role" value={access.member.role} />
                )}
              </EditForm>
              <EditForm
                key={phone}
                initialValues={{ phone: formatPhone(phone) }}
                action={saveAccountPhone}
                className="account-password-form"
                saveLabel="Salvar telefone"
              >
                <label>
                  Telefone
                  <MaskedInput
                    name="phone"
                    mask="phone"
                    type="tel"
                    autoComplete="tel"
                    defaultValue={phone}
                    placeholder="(00) 00000-0000"
                  />
                </label>
              </EditForm>
              <EditForm
                key={access.user.email ?? ""}
                initialValues={{ email: access.user.email ?? "" }}
                saveLabel="Alterar e-mail"
                action={requestAccountEmailChange}
                className="account-password-form"
              >
                <label>
                  E-mail
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    defaultValue={access.user.email ?? ""}
                    maxLength={254}
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                  />
                </label>
              </EditForm>
            </div>
          </details>
          <details
            className="account-password-details"
            open={Boolean(erro || enviado)}
          >
            <summary className="btn btn-secondary account-password-toggle">
              Trocar senha
            </summary>
            <div className="account-password-content">
              <p className="muted">
                {passwordHelp} Você entrará novamente após salvar.
              </p>
              {enviado === "1" && (
                <p role="status" className="account-success">
                  Solicitação enviada para {access.user.email}. Confira também a
                  caixa de spam.
                </p>
              )}
              {erro && (
                <ErrorAlert
                  className="account-error"
                  message={erro.slice(0, 200)}
                  action="trocar a senha"
                />
              )}
              <EditForm
                initialValues={{ password: "" }}
                action={changePassword}
                className="account-password-form"
                saveLabel="Salvar nova senha"
              >
                <label>
                  Senha atual
                  <input
                    type="password"
                    name="current_password"
                    autoComplete="current-password"
                    required
                  />
                </label>
                <label>
                  Nova senha
                  <input
                    type="password"
                    name="password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                  />
                </label>
                <label>
                  Repita a nova senha
                  <input
                    type="password"
                    name="confirmation"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                  />
                </label>
              </EditForm>
              <form
                action={resetAccountPassword}
                className="account-recovery-form"
              >
                <button type="submit" className="account-recovery-link">
                  Esqueci a senha
                </button>
              </form>
            </div>
          </details>
        </div>
      </section>
      {isAdmin && (
        <section
          className="panel panel-inset account-panel"
          aria-labelledby="account-users"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="account-users">Usuários</h2>
            <Link
              className="btn btn-primary"
              href="/dashboard/gestao/staff#convidar-pessoa"
            >
              Convidar pessoa
            </Link>
          </div>
          <p className="muted">Cadastros e acessos da equipe Frutalize.</p>
          <div className="account-user-list">
            {users.map((member) => (
              <details className="account-user-card" key={member.id}>
                <summary>
                  <span className="account-user-summary">
                    <strong>{member.display_name}</strong>
                    <small>{member.email ?? "E-mail não informado"}</small>
                  </span>
                  <span className="account-user-status">
                    {member.active ? "Ativo" : "Bloqueado"}
                  </span>
                  <span className="account-user-chevron" aria-hidden="true" />
                </summary>
                <div className="account-user-content">
                  <dl className="account-user-details">
                    <div>
                      <dt>Perfil</dt>
                      <dd>{roleName(member.role)}</dd>
                    </div>
                    <div>
                      <dt>Telefone</dt>
                      <dd>
                        {member.phone
                          ? displayPhone(member.phone)
                          : "Não informado"}
                      </dd>
                    </div>
                    <div>
                      <dt>Cadastro</dt>
                      <dd>
                        {new Intl.DateTimeFormat("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        }).format(new Date(member.created_at))}
                      </dd>
                    </div>
                  </dl>
                  <Link
                    className="btn btn-secondary"
                    href={`/dashboard/conta/usuarios/${member.id}`}
                  >
                    Abrir cadastro
                  </Link>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
