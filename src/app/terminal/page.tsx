import { redirect } from "next/navigation";
import { getProductionAccess } from "@/lib/auth";

export const instant = false;

export default async function PausedTerminalPage() {
  const access = await getProductionAccess();
  if (access.status !== "ready") redirect("/portal");
  if (access.member.role === "collaborator" || access.member.role === "manager")
    redirect("/dashboard");
  if (access.member.role === "admin") redirect("/dashboard/assistente");
  redirect("/terminal/assistente");
}
