"use client";

import { useState } from "react";
import { regenerateInviteLink } from "@/app/dashboard/conta/usuarios/actions";
import { InviteLinkShare } from "@/components/invite-link-share";

export function PendingInviteLink({
  userId,
  displayName,
}: {
  userId: string;
  displayName: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [inviteLink, setInviteLink] = useState("");

  async function generate() {
    const data = new FormData();
    data.set("user_id", userId);
    setPending(true);
    setError("");
    setSuccess("");
    try {
      const result = await regenerateInviteLink(data);
      if (result.error) {
        setError(result.error);
        setInviteLink("");
        return;
      }
      setSuccess(result.success ?? "");
      setInviteLink(result.inviteLink ?? "");
    } catch {
      setError("Não foi possível gerar um novo link agora. Tente novamente.");
      setInviteLink("");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel panel-inset account-panel">
      <h2>Primeiro acesso</h2>
      <p className="muted">
        O cadastro ainda está pendente. Gere um novo link para a pessoa definir
        a senha e concluir o primeiro acesso.
      </p>
      <div className="account-password-form">
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending}
          onClick={generate}
        >
          {pending ? "Gerando…" : "Gerar novo link"}
        </button>
        {error && (
          <p className="account-error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="account-success" role="status">
            {success}
          </p>
        )}
        {inviteLink && (
          <InviteLinkShare inviteLink={inviteLink} displayName={displayName} />
        )}
      </div>
    </section>
  );
}
