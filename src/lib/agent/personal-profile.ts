import { displayPhone, isValidPhone } from "../formatters";
import { shortDate } from "../inventory/format";
import { onboardingBirthDate } from "../onboarding";

const birthdayFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "numeric",
  month: "long",
});

export function personalProfileReply(
  text: string,
  profile: { phone?: unknown; birth_date?: unknown },
) {
  const question = text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
  const asksForInformation =
    /\?$|^(qual|quais|quando|que dia|em que dia|me (diga|mostre|informe)|me lembre (qual|quando|que dia)|voce (sabe|pode)|quero (saber|consultar|ver))\b/.test(
      question,
    );
  if (!asksForInformation) return null;

  const asksPhone =
    /\bmeu (?:numero(?: (?:de|do))? )?(?:telefone|celular|whatsapp)\b/.test(
      question,
    ) || /^qual (?:e )?o meu numero\??$/.test(question);
  const asksBirthDate =
    /\bminha data de nascimento\b|\b(?:quando|que dia) (?:eu )?nasci\b/.test(
      question,
    );
  const asksBirthday =
    /\bmeu aniversario\b|\b(?:quando|que dia) (?:eu )?faco aniversario\b/.test(
      question,
    );
  if (!asksPhone && !asksBirthDate && !asksBirthday) return null;

  const answers: string[] = [];
  if (asksPhone) {
    const phone = typeof profile.phone === "string" ? profile.phone.trim() : "";
    answers.push(
      isValidPhone(phone)
        ? `Seu telefone cadastrado é **${displayPhone(phone)}**.`
        : "Seu telefone ainda não está no cadastro.",
    );
  }
  if (asksBirthDate || asksBirthday) {
    const date = onboardingBirthDate.safeParse(profile.birth_date);
    answers.push(
      !date.success
        ? "Sua data de nascimento ainda não está no cadastro."
        : asksBirthDate
          ? `Sua data de nascimento é **${shortDate(date.data)}**.`
          : `Seu aniversário é em **${birthdayFormat.format(new Date(`${date.data}T12:00:00Z`))}**.`,
    );
  }
  return answers.join("\n\n");
}
