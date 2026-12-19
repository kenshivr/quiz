/** Points awarded for a fully correct question. */
export const MAX_POINTS = 4;

/** Each question weighs 10% more than the previous one. */
export const WEIGHT_GROWTH = 1.1;

/**
 * Scores one question from 0 to MAX_POINTS.
 *
 * Every wrong selection cancels one correct selection, so selecting every
 * option never beats knowing the answer. A single-answer question is the
 * same formula with one correct option: 4 or 0.
 */
export function scoreQuestion(
  correctOptionIds: readonly string[],
  selectedOptionIds: readonly string[],
): number {
  const correct = new Set(correctOptionIds);
  if (correct.size === 0) {
    throw new RangeError("A question needs at least one correct option");
  }

  const selected = new Set(selectedOptionIds);
  let hits = 0;
  let misses = 0;
  for (const optionId of selected) {
    if (correct.has(optionId)) hits += 1;
    else misses += 1;
  }

  const net = Math.max(0, hits - misses);
  return (MAX_POINTS * net) / correct.size;
}

/** Weight of the question at a zero-based position: 1.0, 1.1, 1.21, ... */
export function questionWeight(index: number): number {
  return WEIGHT_GROWTH ** index;
}

/**
 * Weighted average of the question scores, in quiz order.
 * The result stays on the same 0 to MAX_POINTS scale.
 */
export function finalScore(questionScores: readonly number[]): number {
  if (questionScores.length === 0) {
    throw new RangeError("Cannot compute a final score without questions");
  }

  let weightedSum = 0;
  let weightTotal = 0;
  questionScores.forEach((score, index) => {
    const weight = questionWeight(index);
    weightedSum += score * weight;
    weightTotal += weight;
  });

  return roundScore(weightedSum / weightTotal);
}

/**
 * Rounds to twelve decimals. Floating-point sums leave noise such as
 * 2.9999999999999996 for an exact 3, and that noise would decide whether a
 * guest on the pass mark passes. Twelve decimals removes the noise without
 * changing any score a person could tell apart.
 */
function roundScore(score: number): number {
  return Math.round(score * 1e12) / 1e12;
}
