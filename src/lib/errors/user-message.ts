export function databaseUserMessage(
  error: unknown,
  fallback = "Não foi possível concluir esta ação. Tente novamente. Se o problema continuar, reporte o problema.",
) {
  if (error && typeof error === "object" && "code" in error) {
    const code = String(error.code);
    if (code === "42501")
      return "Seu acesso não permite esta operação. Entre novamente ou peça ajuda a um administrador.";
    if (code === "P0001" && "message" in error)
      return String(error.message).slice(0, 350);
    if (code === "23505")
      return "Este registro já existe. Confira o histórico antes de repetir a operação.";
    if (
      ["23514", "23502", "23503", "22P02", "22007", "22008", "22003"].includes(
        code,
      )
    )
      return "Confira os valores, datas e vínculos informados e tente novamente.";
    if (code === "57014" || code === "PGRST301")
      return "A consulta demorou demais. Verifique a conexão e tente novamente.";
  }
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (message.includes("network") || message.includes("fetch"))
      return "Não foi possível conectar ao sistema. Verifique a internet e tente novamente.";
  }
  return fallback;
}

export function saveFailureMessage(
  error: unknown,
  action = "salvar estes dados",
) {
  if (error && typeof error === "object" && "code" in error)
    return databaseUserMessage(error);
  return `Não foi possível ${action}. Verifique a conexão e tente novamente. Se o problema continuar, reporte o problema.`;
}
