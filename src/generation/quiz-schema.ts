import { z } from "zod";

const optionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
});

const OPTIONS_PER_QUESTION = 4;

/**
 * One question as the model must return it. The refinements are the rules
 * that make a question answerable and scoreable: exactly four distinct
 * options, at least one correct answer, and never "everything is correct".
 */
export const questionSchema = z
  .object({
    prompt: z.string().min(1),
    options: z.array(optionSchema).length(OPTIONS_PER_QUESTION),
    correctOptionIds: z.array(z.string().min(1)).min(1),
    ruleQuote: z.string().min(1),
  })
  .superRefine((question, ctx) => {
    const optionIds = question.options.map((option) => option.id);
    if (new Set(optionIds).size !== optionIds.length) {
      ctx.addIssue({ code: "custom", message: "Option ids must be unique" });
    }
    if (new Set(question.correctOptionIds).size !== question.correctOptionIds.length) {
      ctx.addIssue({ code: "custom", message: "Correct option ids must be unique" });
    }
    if (!question.correctOptionIds.every((id) => optionIds.includes(id))) {
      ctx.addIssue({ code: "custom", message: "Every correct id must be one of the options" });
    }
    if (question.correctOptionIds.length === question.options.length) {
      ctx.addIssue({ code: "custom", message: "Not every option can be correct" });
    }
  });

export type GeneratedQuestion = z.infer<typeof questionSchema>;

/**
 * The payload is only checked for its outer shape here. Each question is
 * validated on its own, so one bad question does not discard the others.
 */
export const payloadSchema = z.object({ questions: z.array(z.unknown()) });
