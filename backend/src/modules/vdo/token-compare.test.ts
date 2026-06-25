import { describe, it, expect } from "vitest";
import { safeEqualStr } from "./token-compare.js";

describe("safeEqualStr", () => {
  it("matches equal strings", () => {
    expect(safeEqualStr("abc-123", "abc-123")).toBe(true);
  });
  it("rejects different strings of equal length", () => {
    expect(safeEqualStr("abc-123", "abc-124")).toBe(false);
  });
  it("rejects strings of different length", () => {
    expect(safeEqualStr("abc", "abcd")).toBe(false);
  });
  it("matches empty strings", () => {
    expect(safeEqualStr("", "")).toBe(true);
  });
});
