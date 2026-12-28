import { redirect } from "next/navigation";
import { getProductionAccess } from "@/lib/auth";

export const instant = false;

export default async function PausedPreparationPage() {
  const access = await getProductionAccess();
  if (access.status !== "ready") redirect("/portal");
  if (
    access.member.role === "collaborator" ||
    access.member.role === "manager" ||
    access.member.role === "admin"
  )
    redirect("/dashboard/assistente");
  redirect("/terminal/assistente");
}
