import Link from "next/link";
import { notFound } from "next/navigation";
import { ReplyMarkdown } from "@/components/assistant/reply-markdown";
import { agentName } from "@/lib/agent/system-prompt";
import { getAccess } from "@/lib/auth";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { isUuid } from "@/lib/inventory/validation";

export const instant = false;

export default async function TeamConversation({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ before?: string }>;
}) {
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const admin = access.supabase;
  const { data: session } = await admin
    .from("agent_sessions")
    .select("id,user_id")
    .eq("id", id)
    .neq("user_id", access.user.id)
    .maybeSingle();
  if (!session) notFound();
  const { data: member } = await admin
    .from("staff_members")
    .select("display_name")
    .eq("user_id", session.user_id)
    .maybeSingle();
  const before = (await searchParams).before;
  if (before && (Number.isNaN(Date.parse(before)) || before.length > 40))
    notFound();
  let query = admin
    .from("agent_messages")
    .select("id,role,content,created_at")
    .eq("session_id", id)
    .order("created_at", { ascending: false })
    .limit(81);
  if (before) query = query.lt("created_at", before);
  const { data, error } = await query;
  if (error)
    return (
      <ErrorAlert
        message="Não foi possível carregar as mensagens desta conversa. Atualize a página e tente novamente."
        action="consultar conversa da equipe"
      />
    );
  const hasMore = data.length > 80;
  const messages = data.slice(0, 80).reverse();
  const name = agentName();
  const older = hasMore
    ? `/dashboard/assistente/equipe/${id}?before=${encodeURIComponent(messages[0].created_at)}`
    : null;
  const day = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "full",
    timeZone: "America/Sao_Paulo",
  });
  const time = new Intl.DateTimeFormat("pt-BR", {
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  });

  return (
    <section className="mx-auto grid w-full max-w-3xl gap-5">
      <div>
        <Link href="/dashboard/assistente/equipe" className="text-link">
          ← Histórico da equipe
        </Link>
        <h1 className="mt-4 text-2xl font-semibold">
          {member?.display_name ?? "Usuário sem nome"}
        </h1>
        <p className="muted mt-2 text-sm">
          Leitura exclusiva do administrador.
        </p>
      </div>
      <div className="grid gap-4">
        {older && (
          <Link href={older} className="text-link text-center">
            Mensagens anteriores
          </Link>
        )}
        {messages.map((message, index) => {
          const content = message.content;
          const text =
            content &&
            typeof content === "object" &&
            !Array.isArray(content) &&
            typeof content.text === "string"
              ? content.text
              : "";
          const currentDay = day.format(new Date(message.created_at));
          const previousDay = index
            ? day.format(new Date(messages[index - 1].created_at))
            : null;
          return (
            <div key={message.id} className="grid gap-2">
              {currentDay !== previousDay && (
                <p className="assistant-day-divider">{currentDay}</p>
              )}
              <div
                className={`panel min-w-0 max-w-[90%] p-3 ${message.role === "user" ? "ml-auto" : "mr-auto"}`}
              >
                <p className="text-xs font-semibold text-brand">
                  {message.role === "user"
                    ? (member?.display_name ?? "Usuário")
                    : name}
                </p>
                {message.role === "assistant" ? (
                  <div className="mt-1">
                    <ReplyMarkdown text={text} />
                  </div>
                ) : (
                  <p className="mt-1 whitespace-pre-wrap wrap-anywhere">
                    {text}
                  </p>
                )}
                <p className="muted mt-2 text-right text-xs">
                  {time.format(new Date(message.created_at))}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
