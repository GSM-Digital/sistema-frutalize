"use client";

import { useState } from "react";
import { inviteWhatsAppShareUrl } from "@/lib/invite-share";

export function InviteLinkShare({
  inviteLink,
  displayName,
}: {
  inviteLink: string;
  displayName?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const whatsappHref = inviteWhatsAppShareUrl({
    name: displayName,
    inviteLink,
  });

  return (
    <div className="invite-share">
      <label>
        Link individual para o primeiro acesso
        <input
          className="mt-2 w-full"
          type="text"
          readOnly
          value={inviteLink}
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>
      <p className="muted mt-2 text-sm">
        Este link abre a configuração inicial da conta. Compartilhe-o somente
        com a pessoa convidada.
      </p>
      <div className="invite-share-actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(inviteLink);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Link copiado" : "Copiar link"}
        </button>
        <a
          className="btn btn-primary"
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
        >
          Compartilhar no WhatsApp
        </a>
      </div>
    </div>
  );
}
