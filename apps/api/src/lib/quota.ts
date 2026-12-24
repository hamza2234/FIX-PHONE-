export interface QuotaPolicy {
  distinctItemsPerDay: number;
  sectionCoveragePct: number;
  maxConcurrent: number;
  maxBytesPerDay: number;
}

export interface QuotaRequest {
  itemId: string;
  sectionId: string;
  bytes: number;
  sectionTotal: number;
}

export interface UsageSnapshot {
  day: string;
  seenItems: string[];
  bytesUsed: number;
  activeStreams: number;
  sectionDistinct: Record<string, number>;
}

export type DenyReason = "concurrent" | "bytes" | "distinct_items" | "section_coverage";

export type QuotaDecision =
  | { allow: true; usage: UsageSnapshot }
  | { allow: false; reason: DenyReason };

// Coverage only means something once a section is big enough to measure; small
// sections would otherwise lock out a first legitimate view.
const MIN_COVERAGE_SECTION = 10;

export function emptyUsage(day: string): UsageSnapshot {
  return { day, seenItems: [], bytesUsed: 0, activeStreams: 0, sectionDistinct: {} };
}

export function rollover(usage: UsageSnapshot, day: string): UsageSnapshot {
  return usage.day === day ? usage : emptyUsage(day);
}

export function evaluate(
  policy: QuotaPolicy,
  usage: UsageSnapshot,
  request: QuotaRequest,
  day: string,
): QuotaDecision {
  const current = rollover(usage, day);

  if (current.activeStreams >= policy.maxConcurrent) {
    return { allow: false, reason: "concurrent" };
  }
  if (current.bytesUsed + request.bytes > policy.maxBytesPerDay) {
    return { allow: false, reason: "bytes" };
  }

  const isNewItem = !current.seenItems.includes(request.itemId);
  if (isNewItem && current.seenItems.length + 1 > policy.distinctItemsPerDay) {
    return { allow: false, reason: "distinct_items" };
  }

  const sectionSeen = current.sectionDistinct[request.sectionId] ?? 0;
  const sectionAfter = sectionSeen + (isNewItem ? 1 : 0);
  if (request.sectionTotal >= MIN_COVERAGE_SECTION) {
    const coverage = (sectionAfter / request.sectionTotal) * 100;
    if (coverage > policy.sectionCoveragePct) {
      return { allow: false, reason: "section_coverage" };
    }
  }

  return {
    allow: true,
    usage: {
      day: current.day,
      seenItems: isNewItem ? [...current.seenItems, request.itemId] : current.seenItems,
      bytesUsed: current.bytesUsed + request.bytes,
      activeStreams: current.activeStreams + 1,
      sectionDistinct: {
        ...current.sectionDistinct,
        [request.sectionId]: sectionAfter,
      },
    },
  };
}

export function releaseStream(usage: UsageSnapshot, day: string): UsageSnapshot {
  const current = rollover(usage, day);
  return {
    ...current,
    activeStreams: Math.max(0, current.activeStreams - 1),
  };
}
