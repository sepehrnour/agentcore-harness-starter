import { describe, expect, it } from "vitest";
import { createSseParser } from "../sse";

describe("createSseParser", () => {
  it("emits one payload per complete event", () => {
    const out: string[] = [];
    const p = createSseParser((d) => out.push(d));
    p.push('data: {"type":"delta","text":"a"}\n\n');
    expect(out).toEqual(['{"type":"delta","text":"a"}']);
  });

  it("buffers events split across chunks", () => {
    const out: string[] = [];
    const p = createSseParser((d) => out.push(d));
    p.push('data: {"type":"del');
    p.push('ta","text":"a"}\n');
    p.push("\n");
    expect(out).toEqual(['{"type":"delta","text":"a"}']);
  });

  it("joins multi-line data fields with newlines", () => {
    const out: string[] = [];
    const p = createSseParser((d) => out.push(d));
    p.push("data: line1\ndata: line2\n\n");
    expect(out).toEqual(["line1\nline2"]);
  });

  it("ignores comments and other fields", () => {
    const out: string[] = [];
    const p = createSseParser((d) => out.push(d));
    p.push(": keepalive\nevent: message\ndata: x\n\n");
    expect(out).toEqual(["x"]);
  });
});
