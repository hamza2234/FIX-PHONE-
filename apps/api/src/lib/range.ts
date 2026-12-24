export interface ByteRange {
  start: number;
  end: number;
}

export type ParsedRange = ByteRange | null | "invalid";

export function parseRange(header: string | undefined, totalBytes: number): ParsedRange {
  if (!header) return null;
  if (!Number.isInteger(totalBytes) || totalBytes <= 0) return "invalid";

  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return "invalid";

  const [, rawStart, rawEnd] = match;
  const hasStart = rawStart !== "";
  const hasEnd = rawEnd !== "";

  if (!hasStart && !hasEnd) return "invalid";

  if (!hasStart) {
    const suffix = Number(rawEnd);
    if (!Number.isInteger(suffix) || suffix <= 0) return "invalid";
    const start = Math.max(0, totalBytes - suffix);
    return { start, end: totalBytes - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isInteger(start) || start < 0 || start >= totalBytes) return "invalid";

  if (!hasEnd) return { start, end: totalBytes - 1 };

  const end = Number(rawEnd);
  if (!Number.isInteger(end) || end < start) return "invalid";

  return { start, end: Math.min(end, totalBytes - 1) };
}

export function chunkSpan(range: ByteRange, chunkSize: number): { first: number; last: number } {
  if (!Number.isInteger(chunkSize) || chunkSize <= 0) throw new Error("invalid chunk size");
  if (range.start < 0 || range.end < range.start) throw new Error("invalid range");
  return {
    first: Math.floor(range.start / chunkSize),
    last: Math.floor(range.end / chunkSize),
  };
}

export function sliceWithinChunk(range: ByteRange, index: number, chunkSize: number): ByteRange {
  const chunkStart = index * chunkSize;
  const from = Math.max(0, range.start - chunkStart);
  const to = Math.min(chunkSize - 1, range.end - chunkStart);
  if (to < from) throw new Error("range does not intersect chunk");
  return { start: from, end: to };
}

export function chunkObjectKey(r2Key: string, index: number): string {
  if (!Number.isInteger(index) || index < 0) throw new Error("invalid chunk index");
  return `${r2Key}.${String(index).padStart(6, "0")}`;
}
