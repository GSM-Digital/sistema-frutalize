import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD.");
const expenseCategory = z.enum([
  "funcionarios",
  "energia",
  "manutencao",
  "embalagens",
  "materia_prima",
  "outras",
]);

export const financeEntrySchema = z.object({
  kind: z.enum(["payable", "receivable"]),
  description: z.string().trim().min(3).max(240),
  amount: z.number().positive().max(999999999),
  competence_on: isoDate.optional(),
  due_on: isoDate.optional(),
  paid: z.boolean(),
  paid_on: isoDate.optional(),
  expense_category: expenseCategory.optional(),
  payment_method: z.string().trim().max(80).optional(),
  payment_notes: z.string().trim().max(240).optional(),
  invoice_reference: z.string().trim().max(80).optional(),
  account_id: z
    .string()
    .uuid()
    .optional()
    .describe(
      "Ignorado. A conta vem da forma de pagamento cadastrada em Contas e pagamentos.",
    ),
  attachment_ids: z.array(z.string().uuid()).max(5).optional(),
});

export const financeListSchema = z.object({
  limite: z.number().int().min(1).max(20).optional(),
});

export const financeCorrectSchema = z.object({
  title_id: z.string().uuid(),
  description: z.string().trim().min(3).max(240).optional(),
  amount: z.number().positive().max(999999999).optional(),
  competence_on: isoDate.optional(),
  due_on: isoDate.optional(),
  paid: z.boolean().optional(),
  paid_on: isoDate.optional(),
  expense_category: expenseCategory.optional(),
  payment_method: z.string().trim().max(80).optional(),
  payment_notes: z.string().trim().max(240).optional(),
  invoice_reference: z.string().trim().max(80).optional(),
  account_id: z
    .string()
    .uuid()
    .optional()
    .describe(
      "Ignorado. A conta vem da forma de pagamento cadastrada em Contas e pagamentos.",
    ),
  void: z.boolean().optional(),
});

export type FinanceEntryInput = z.infer<typeof financeEntrySchema>;
export type FinanceCorrectInput = z.infer<typeof financeCorrectSchema>;

export function financeEntryReady(input: FinanceEntryInput) {
  if (input.kind === "payable" && !input.expense_category) return false;
  if (!input.paid && !input.due_on) return false;
  return true;
}
