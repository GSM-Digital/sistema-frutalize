import assert from "node:assert/strict";
import test from "node:test";
import {
  applyMask,
  displayCnpj,
  displayPhone,
  formatCep,
  formatCnpj,
  formatCpf,
  formatCpfCnpj,
  formatMoneyInput,
  formatPhone,
  isPlausibleBirthDate,
  isValidCep,
  isValidCnpj,
  isValidCpf,
  isValidCpfCnpj,
  isValidEmail,
  isValidPhone,
  maskMoneyBlur,
  maskMoneyTyping,
  normalizeEmail,
  parseBrDate,
  parseMoney,
} from "../src/lib/formatters";

test("CNPJ aplica máscara, limita 14 caracteres e valida dígitos verificadores", () => {
  assert.equal(formatCnpj("11222333000181"), "11.222.333/0001-81");
  assert.equal(formatCnpj("11.222.333/0001-81"), "11.222.333/0001-81");
  assert.equal(applyMask("cnpj", "01010293103129391301"), "01.010.293/1031-29");
  assert.equal(formatCnpj("12ABC34501DE35"), "12.ABC.345/01DE-35");
  assert.equal(isValidCnpj("11.222.333/0001-81"), true);
  assert.equal(isValidCnpj("04.252.011/0001-10"), true);
  assert.equal(isValidCnpj("12.ABC.345/01DE-35"), true);
  assert.equal(isValidCnpj("11.222.333/0001-80"), false);
  assert.equal(isValidCnpj("00.000.000/0000-00"), false);
  assert.equal(isValidCnpj("01010293103129391301"), false);
  assert.equal(displayCnpj("11222333000181"), "11.222.333/0001-81");
});

test("CPF aplica máscara, limita 11 dígitos e valida dígitos verificadores", () => {
  assert.equal(formatCpf("39053344705"), "390.533.447-05");
  assert.equal(applyMask("cpf", "39053344705999"), "390.533.447-05");
  assert.equal(isValidCpf("390.533.447-05"), true);
  assert.equal(isValidCpf("529.982.247-25"), true);
  assert.equal(isValidCpf("390.533.447-00"), false);
  assert.equal(isValidCpf("111.111.111-11"), false);
});

test("campo híbrido troca de CPF para CNPJ depois de 11 dígitos", () => {
  assert.equal(formatCpfCnpj("39053344705"), "390.533.447-05");
  assert.equal(formatCpfCnpj("112223330001"), "11.222.333/0001");
  assert.equal(formatCpfCnpj("11222333000181"), "11.222.333/0001-81");
  assert.equal(isValidCpfCnpj("390.533.447-05"), true);
  assert.equal(isValidCpfCnpj("11.222.333/0001-81"), true);
  assert.equal(isValidCpfCnpj("390.533.447-00"), false);
});

test("telefone aceita 10 ou 11 dígitos e bloqueia o excesso", () => {
  assert.equal(formatPhone("6233334444"), "(62) 3333-4444");
  assert.equal(formatPhone("62999991234"), "(62) 99999-1234");
  assert.equal(applyMask("phone", "62999991234999"), "(62) 99999-1234");
  assert.equal(formatPhone("+55 62 99999-1234"), "(62) 99999-1234");
  assert.equal(isValidPhone("(62) 3333-4444"), true);
  assert.equal(isValidPhone("(62) 99999-1234"), true);
  assert.equal(isValidPhone("99999-1234"), false);
  assert.equal(displayPhone("62999991234"), "(62) 99999-1234");
});

test("moeda em real interpreta vírgula, milhar e prefixo sem aceitar negativo", () => {
  assert.equal(parseMoney("12,50"), 12.5);
  assert.equal(parseMoney("1.234,56"), 1234.56);
  assert.equal(parseMoney("R$ 1.234,56"), 1234.56);
  assert.equal(parseMoney("12.50"), 12.5);
  assert.equal(parseMoney("-1,00"), null);
  assert.equal(parseMoney("1.2345"), null);
  assert.equal(maskMoneyTyping("1234,5"), "1.234,5");
  assert.equal(maskMoneyTyping("12.50"), "12,50");
  assert.equal(maskMoneyBlur("1234,5"), "1.234,50");
  assert.equal(formatMoneyInput(12.5), "12,50");
});

test("data brasileira, nascimento e e-mail seguem o padrão pt-BR", () => {
  assert.equal(parseBrDate("29/02/2024"), "2024-02-29");
  assert.equal(parseBrDate("29/02/2023"), null);
  assert.equal(parseBrDate("31/04/2024"), null);
  assert.equal(isPlausibleBirthDate("1996-02-29", "2026-12-24"), true);
  assert.equal(isPlausibleBirthDate("2026-12-25", "2026-12-24"), false);
  assert.equal(isPlausibleBirthDate("1899-12-31", "2026-12-24"), false);
  assert.equal(
    normalizeEmail("  Ana@Frutalize.Example  "),
    "ana@frutalize.example",
  );
  assert.equal(isValidEmail("  Ana@Frutalize.Example  "), true);
  assert.equal(isValidEmail("ana@"), false);
});

test("CEP aplica máscara e limita 8 dígitos", () => {
  assert.equal(formatCep("74000000"), "74000-000");
  assert.equal(applyMask("cep", "74000000123"), "74000-000");
  assert.equal(isValidCep("74000-000"), true);
  assert.equal(isValidCep("74000-00"), false);
});
