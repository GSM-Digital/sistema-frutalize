import Link from "next/link";
import { redirect } from "next/navigation";
import { AssistantChat } from "@/components/assistant/chat";
import { agentName } from "@/lib/agent/system-prompt";
import { getProductionAccess } from "@/lib/auth";

export const instant = false;

export default async function TerminalAssistant() {
  const access = await getProductionAccess();
  if (access.status !== "ready") redirect("/terminal");
  if (access.member.role === "admin") redirect("/dashboard/assistente");
  if (!["collaborator", "manager"].includes(access.member.role))
    return <Link href="/terminal">Voltar ao terminal</Link>;

  return (
    <main className="assistant-terminal">
      <AssistantChat isAdmin={false} inTerminal name={agentName()} />
    </main>
  );
}
