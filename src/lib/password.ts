export const passwordMinLength = 8;
export const passwordMaxLength = 128;
export const passwordHelp = "Mínimo de 8 caracteres.";

export function validPassword(password: string) {
  return (
    password.length >= passwordMinLength && password.length <= passwordMaxLength
  );
}
