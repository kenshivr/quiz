import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { todayIn } from "../../src/updates/building-date.js";

describe("todayIn", () => {
  // 2026-06-15 23:30 in New York is already 2026-06-16 in UTC and in Tokyo.
  const instant = new Date("2026-06-16T03:30:00Z");

  it("returns the calendar date of the time zone, not of the machine", () => {
    expect(todayIn("America/New_York", instant)).toBe("2026-06-15");
    expect(todayIn("UTC", instant)).toBe("2026-06-16");
    expect(todayIn("Asia/Tokyo", instant)).toBe("2026-06-16");
  });

  it("pads month and day", () => {
    expect(todayIn("UTC", new Date("2026-01-05T12:00:00Z"))).toBe("2026-01-05");
  });
});

describe("BUILDING_TIME_ZONE", () => {
  it("defaults to UTC, also when empty", () => {
    expect(loadConfig({}).buildingTimeZone).toBe("UTC");
    expect(loadConfig({ BUILDING_TIME_ZONE: "" }).buildingTimeZone).toBe("UTC");
  });

  it("accepts an IANA time zone", () => {
    expect(loadConfig({ BUILDING_TIME_ZONE: "America/New_York" }).buildingTimeZone).toBe("America/New_York");
  });

  it("refuses to start with a time zone that does not exist", () => {
    expect(() => loadConfig({ BUILDING_TIME_ZONE: "Mars/Olympus" })).toThrow();
  });
});
