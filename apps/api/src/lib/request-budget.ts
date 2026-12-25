export interface Budget {
  hourCount: number;
  dayCount: number;
}

export interface Verdict {
  allowed: boolean;
  reason?: "hour" | "day";
  retryAfterSeconds?: number;
}

// A technician browsing all day stays in the low hundreds: searching a model,
// opening its sections and reading a few files. 300 reads an hour and 1500 a
// day are far above that and far below what walking the catalogue needs.
export const READS_PER_HOUR = 300;
export const READS_PER_DAY = 1500;

export function catalogBudget({ hourCount, dayCount }: Budget): Verdict {
  if (dayCount >= READS_PER_DAY) {
    return { allowed: false, reason: "day", retryAfterSeconds: 3600 };
  }
  if (hourCount >= READS_PER_HOUR) {
    return { allowed: false, reason: "hour", retryAfterSeconds: 600 };
  }
  return { allowed: true };
}
