export const credentialMismatch = {
  password: "A nova senha e a confirmação precisam ser iguais.",
  pin: "O novo PIN e a confirmação precisam ser iguais.",
};

export function credentialsMatch(
  value: unknown,
  confirmation: unknown,
): value is string {
  return (
    typeof value === "string" && value.length > 0 && value === confirmation
  );
}
