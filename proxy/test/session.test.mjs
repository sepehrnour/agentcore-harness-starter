import { describe, expect, it } from "vitest";
import { scopeSessionId } from "../src/session.mjs";

describe("scopeSessionId", () => {
  it("namespaces the client session id under the anon prefix", () => {
    expect(scopeSessionId("11111111-1111-4111-8111-111111111111"))
      .toBe("anon:11111111-1111-4111-8111-111111111111");
  });

  it("rejects client ids with disallowed characters", () => {
    expect(() => scopeSessionId("evil:other-user")).toThrow();
    expect(() => scopeSessionId("")).toThrow();
  });

  it("meets the runtime minimum session id length (33 chars)", () => {
    const scoped = scopeSessionId("abcdefabcdefabcdefabcdefabcdef123456");
    expect(scoped.length).toBeGreaterThanOrEqual(33);
  });

  it("rejects overlong ids", () => {
    expect(() => scopeSessionId("x".repeat(200))).toThrow();
  });
});
