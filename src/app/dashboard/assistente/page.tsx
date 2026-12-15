import { AssistantChat } from "@/components/assistant/chat";
import { agentName } from "@/lib/agent/system-prompt";
import { getAccess } from "@/lib/auth";

export const instant = false;

export default async function AssistantPage() {
  const access = await getAccess();
  if (access.status !== "ready") return null;

  return (
    <AssistantChat
      isAdmin={access.member.role === "admin"}
      name={agentName()}
    />
  );
}
