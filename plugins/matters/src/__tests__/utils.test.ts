import { describe, it, expect } from "vitest";
import { simpleHash } from "../utils";

describe("simpleHash", () => {
  it("returns consistent hash for same input", () => {
    const hash1 = simpleHash("test");
    const hash2 = simpleHash("test");
    expect(hash1).toBe(hash2);
  });

  it("returns different hash for different inputs", () => {
    const hash1 = simpleHash("test1");
    const hash2 = simpleHash("test2");
    expect(hash1).not.toBe(hash2);
  });

  it("returns hexadecimal string", () => {
    const hash = simpleHash("test");
    expect(hash).toMatch(/^[0-9a-f]+$/);
  });

  it("handles empty string", () => {
    const hash = simpleHash("");
    expect(hash).toBe("0");
  });
});
