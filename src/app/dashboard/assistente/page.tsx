import { AssistantChat } from "@/components/assistant/chat";
import { getAccess } from "@/lib/auth";

export const instant = false;

export default async function AssistantPage() {
  const access = await getAccess();
  if (access.status !== "ready") return null;

  return <AssistantChat userName={access.member.display_name} isAdmin />;
}
