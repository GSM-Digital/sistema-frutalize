import Link from "next/link";
import { getAccess } from "@/lib/auth";
import { ErrorAlert } from "@/components/feedback/error-alert";

export const instant = false;

export default async function TeamAssistantHistory() {
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const admin = access.supabase;

  const { data: sessions, error } = await admin
    .from("agent_sessions")
    .select("id,user_id,updated_at")
    .neq("user_id", access.user.id)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error)
    return (
      <ErrorAlert
        message="Não foi possível carregar o histórico da equipe. Atualize a página e tente novamente."
        action="consultar histórico do assistente da equipe"
      />
    );
  const userIds = sessions.map(({ user_id }) => user_id);
  const { data: members } = userIds.length
    ? await admin
        .from("staff_members")
        .select("user_id,display_name")
        .in("user_id", userIds)
    : { data: [] };
  const names = new Map(
    members?.map((member) => [member.user_id, member.display_name]),
  );

  return (
    <section className="mx-auto grid w-full max-w-3xl gap-5">
      <div>
        <Link href="/dashboard/assistente" className="text-link">
          ← Voltar ao meu chat
        </Link>
        <h1 className="mt-4 text-2xl font-semibold">Histórico da equipe</h1>
        <p className="muted mt-2 text-sm">
          Visualização exclusiva do administrador. Cada pessoa tem um único
          chat.
        </p>
      </div>
      {sessions.length === 0 ? (
        <p className="panel p-5">
          Nenhum outro usuário conversou com o assistente.
        </p>
      ) : (
        <ul className="grid gap-2">
          {sessions.map((session) => (
            <li key={session.id}>
              <Link
                href={`/dashboard/assistente/equipe/${session.id}`}
                className="panel block p-4 hover:border-brand"
              >
                <span className="font-semibold">
                  {names.get(session.user_id) ?? "Usuário sem nome"}
                </span>
                <span className="muted mt-1 block text-xs">
                  Última atividade:{" "}
                  {new Intl.DateTimeFormat("pt-BR", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "America/Sao_Paulo",
                  }).format(new Date(session.updated_at))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
