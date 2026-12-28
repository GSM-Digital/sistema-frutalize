import { redirect } from "next/navigation";
import { AssistantChat } from "@/components/assistant/chat";
import { agentName } from "@/lib/agent/system-prompt";
import { getProductionAccess } from "@/lib/auth";

export const instant = false;

export default async function TerminalAssistant() {
  const access = await getProductionAccess();
  if (access.status !== "ready") redirect("/portal");
  if (access.member.role === "admin") redirect("/dashboard/assistente");
  if (access.member.role === "collaborator") redirect("/dashboard/assistente");
  if (access.member.role !== "manager") redirect("/portal");

  return (
    <main className="assistant-terminal">
      <AssistantChat isAdmin={false} inTerminal name={agentName()} />
    </main>
  );
}
