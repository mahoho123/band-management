import { describe, expect, it } from "vitest";
import { normalizeMemberName } from "./db";

describe("normalizeMemberName", () => {
  it("normalizes surrounding, repeated and full-width spaces", () => {
    expect(normalizeMemberName("  Karina\u3000 Lee  ")).toBe("Karina Lee");
  });

  it("removes zero-width characters and normalizes Unicode composition", () => {
    expect(normalizeMemberName("e\u0301\u200B")).toBe("é");
  });
});
