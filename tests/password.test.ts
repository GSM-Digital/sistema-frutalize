import assert from "node:assert/strict";
import { test } from "node:test";
import {
  passwordHelp,
  passwordMaxLength,
  passwordMinLength,
  validPassword,
} from "../src/lib/password";

test("aceita senha só com números ou só com letras a partir de 8 caracteres", () => {
  assert.equal(passwordMinLength, 8);
  assert.equal(passwordMaxLength, 128);
  assert.equal(passwordHelp, "Mínimo de 8 caracteres.");
  assert.equal(validPassword("12345678"), true);
  assert.equal(validPassword("abcdefgh"), true);
  assert.equal(validPassword("ABCDEFGH"), true);
  assert.equal(validPassword("senha livre"), true);
  assert.equal(validPassword("a".repeat(passwordMaxLength)), true);
});

test("rejeita senha com menos de 8 caracteres ou acima do limite", () => {
  assert.equal(validPassword("1234567"), false);
  assert.equal(validPassword("abcdefg"), false);
  assert.equal(validPassword(""), false);
  assert.equal(validPassword("a".repeat(passwordMaxLength + 1)), false);
});
