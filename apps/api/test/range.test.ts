import { describe, expect, it } from "vitest";
import { chunkObjectKey, chunkSpan, parseRange, sliceWithinChunk } from "../src/lib/range";

const MB = 1024 * 1024;

describe("parseRange", () => {
  it("returns null without a header", () => {
    expect(parseRange(undefined, 1000)).toBeNull();
  });

  it("parses closed, open-ended and suffix ranges", () => {
    expect(parseRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=500-", 1000)).toEqual({ start: 500, end: 999 });
    expect(parseRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
  });

  it("clamps an end beyond the file", () => {
    expect(parseRange("bytes=900-5000", 1000)).toEqual({ start: 900, end: 999 });
  });

  it("rejects malformed or unsatisfiable ranges", () => {
    for (const header of ["bytes=", "bytes=abc", "items=0-10", "bytes=1000-", "bytes=900-100", "bytes=-0"]) {
      expect(parseRange(header, 1000)).toBe("invalid");
    }
  });
});

describe("chunk math", () => {
  it("maps byte ranges to chunk spans", () => {
    expect(chunkSpan({ start: 0, end: MB - 1 }, MB)).toEqual({ first: 0, last: 0 });
    expect(chunkSpan({ start: MB - 10, end: MB + 10 }, MB)).toEqual({ first: 0, last: 1 });
    expect(chunkSpan({ start: 0, end: 3 * MB }, MB)).toEqual({ first: 0, last: 3 });
  });

  it("slices the requested bytes inside a chunk", () => {
    expect(sliceWithinChunk({ start: MB + 5, end: MB + 9 }, 1, MB)).toEqual({ start: 5, end: 9 });
    expect(sliceWithinChunk({ start: 0, end: 10 }, 0, MB)).toEqual({ start: 0, end: 10 });
  });

  it("builds stable padded chunk keys", () => {
    expect(chunkObjectKey("items/abc", 7)).toBe("items/abc.000007");
    expect(chunkObjectKey("items/abc", 0)).toBe("items/abc.000000");
  });
});
