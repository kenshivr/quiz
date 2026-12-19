import type { GeneratedQuestion } from "./quiz-schema.js";

/** Returns a number in [0, 1), like Math.random. Injected so tests are repeatable. */
export type RandomFn = () => number;

/**
 * Puts the option texts in a random order and keeps the ids where they were,
 * so the guest still reads a, b, c, d but the correct answer lands on a random
 * letter.
 *
 * Models tend to put the correct answer on the same letter (in one real quiz
 * it was "b" in five of six questions), which let a guest pass by choosing
 * that letter every time without reading the rules.
 */
export function shuffleOptions(question: GeneratedQuestion, random: RandomFn): GeneratedQuestion {
  const ids = question.options.map((option) => option.id);

  // Fisher-Yates shuffle on a copy.
  const shuffled = [...question.options];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }

  const wasCorrect = new Set(question.correctOptionIds);
  const options = shuffled.map((option, position) => ({ id: ids[position]!, text: option.text }));
  const correctOptionIds = shuffled
    .map((option, position) => (wasCorrect.has(option.id) ? ids[position]! : null))
    .filter((id): id is string => id !== null);

  return { ...question, options, correctOptionIds };
}
