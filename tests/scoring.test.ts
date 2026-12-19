import { describe, expect, it } from "vitest";
import { finalScore, questionWeight, scoreQuestion } from "../src/scoring/scoring.js";

describe("scoreQuestion", () => {
  describe("single correct answer", () => {
    it("gives 4 points for the correct option", () => {
      expect(scoreQuestion(["a"], ["a"])).toBe(4);
    });

    it("gives 0 points for a wrong option", () => {
      expect(scoreQuestion(["a"], ["b"])).toBe(0);
    });

    it("gives 0 points when nothing is selected", () => {
      expect(scoreQuestion(["a"], [])).toBe(0);
    });

    it("gives 0 points when the correct option is selected together with a wrong one", () => {
      expect(scoreQuestion(["a"], ["a", "b"])).toBe(0);
    });
  });

  describe("multiple correct answers", () => {
    it("gives 4 points when exactly the correct options are selected", () => {
      expect(scoreQuestion(["a", "b"], ["a", "b"])).toBe(4);
    });

    it("does not depend on the order of the selection", () => {
      expect(scoreQuestion(["a", "b"], ["b", "a"])).toBe(4);
    });

    it("gives a proportional score for a partial selection", () => {
      expect(scoreQuestion(["a", "b"], ["a"])).toBe(2);
    });

    it("subtracts one correct selection for each wrong selection", () => {
      expect(scoreQuestion(["a", "b"], ["a", "b", "c"])).toBe(2);
    });

    it("gives 0 points for one correct and one wrong selection", () => {
      expect(scoreQuestion(["a", "b"], ["a", "c"])).toBe(0);
    });

    it("gives 0 points when every option is selected", () => {
      expect(scoreQuestion(["a", "b"], ["a", "b", "c", "d"])).toBe(0);
    });

    it("never goes below 0", () => {
      expect(scoreQuestion(["a", "b"], ["c", "d"])).toBe(0);
    });

    it("handles three correct answers", () => {
      expect(scoreQuestion(["a", "b", "c"], ["a", "b"])).toBeCloseTo(8 / 3, 10);
    });

    it("counts a repeated selection only once", () => {
      expect(scoreQuestion(["a", "b"], ["a", "a"])).toBe(2);
    });
  });

  it("rejects a question without correct answers", () => {
    expect(() => scoreQuestion([], ["a"])).toThrow(RangeError);
  });
});

describe("questionWeight", () => {
  it("starts at 1.0 for the first question", () => {
    expect(questionWeight(0)).toBe(1);
  });

  it("grows 10% per question", () => {
    expect(questionWeight(1)).toBeCloseTo(1.1, 10);
    expect(questionWeight(2)).toBeCloseTo(1.21, 10);
    expect(questionWeight(4)).toBeCloseTo(1.4641, 10);
  });
});

describe("finalScore", () => {
  it("is 4 when every question is fully correct", () => {
    expect(finalScore([4, 4, 4, 4, 4])).toBeCloseTo(4, 10);
  });

  it("is 0 when every question is wrong", () => {
    expect(finalScore([0, 0, 0, 0, 0])).toBe(0);
  });

  it("weights later questions more than earlier ones", () => {
    const onlyFirstRight = finalScore([4, 0, 0, 0, 0]);
    const onlyLastRight = finalScore([0, 0, 0, 0, 4]);

    expect(onlyFirstRight).toBeCloseTo(4 / 6.1051, 10);
    expect(onlyLastRight).toBeCloseTo((4 * 1.4641) / 6.1051, 10);
    expect(onlyLastRight).toBeGreaterThan(onlyFirstRight);
  });

  it("gives exactly 3 when every question scores 3, whatever the quiz length", () => {
    // Without rounding, the weighted sum leaves 2.9999999999999996 and a
    // guest sitting exactly on the pass mark would be stored as failed.
    for (const length of [5, 6, 7, 9, 12]) {
      expect(finalScore(new Array<number>(length).fill(3))).toBe(3);
    }
  });

  it("computes the weighted average for a mixed five-question quiz", () => {
    // (4*1 + 2*1.1 + 0*1.21 + 4*1.331 + 2*1.4641) / 6.1051
    expect(finalScore([4, 2, 0, 4, 2])).toBeCloseTo(14.4522 / 6.1051, 10);
  });

  it("works for an eight-question quiz", () => {
    const weights = [1, 1.1, 1.21, 1.331, 1.4641, 1.61051, 1.771561, 1.9487171];
    const total = weights.reduce((sum, w) => sum + w, 0);

    expect(finalScore([4, 4, 4, 4, 0, 0, 0, 0])).toBeCloseTo((4 * 4.641) / total, 10);
  });

  it("rejects an empty list of scores", () => {
    expect(() => finalScore([])).toThrow(RangeError);
  });
});
