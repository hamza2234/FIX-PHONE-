// Port of the PhoneX app's compat matcher so the worker ranks rows exactly like
// the client does: word-prefix scoring, strict-phrase gating, numeric guard.

const WORD_SEP = /[\s\-_/\\.,+()[\]]+/;
const DIACRITICS = /[\u064B-\u0652\u0670\u0640]/;

export const MIN_QUERY = 2;
/** Highest rank still counted as a phrase match; weaker hits only fill gaps. */
export const STRICT_MAX = 3;

function fold(ch: string): string {
  let c = ch.toLowerCase();
  if ("أإآٱ".includes(c)) c = "ا";
  else if (c === "ى") c = "ي";
  else if (c === "ة") c = "ه";
  else if (c === "ؤ" || c === "ئ") c = "ء";
  return c;
}

export function normAr(value: string): string {
  let out = "";
  for (const ch of String(value ?? "")) {
    if (DIACRITICS.test(ch)) continue;
    out += fold(ch);
  }
  return out.replace(/\s+/g, " ").trim();
}

function words(value: string): string[] {
  return normAr(value).split(WORD_SEP).filter(Boolean);
}

/** "01xiaomi" carries a sort prefix rather than part of the name. */
export function compatBrandName(brand: string): string {
  return normAr(brand).replace(/^[0-9]+/, "");
}

function wordQuality(word: string, token: string): number {
  if (word === token) return 3;
  if (word.startsWith(token)) {
    // "5" must match "5a"/"5+" but never "50"/"a50c": digits only start a word.
    if (/^[0-9]+$/.test(token) && /[0-9]/.test(word.charAt(token.length))) return 0;
    return 2;
  }
  if (token.length >= 3 && word.includes(token)) return 1;
  return 0;
}

export function compatScore(text: string, query: string): number {
  const tw = words(text);
  const qw = words(query);
  if (!qw.length || !tw.length) return 99;
  if (tw.join(" ") === qw.join(" ")) return 0;

  let best = 99;
  for (let i = 0; i + qw.length <= tw.length; i++) {
    let sum = 0;
    let ok = true;
    for (let k = 0; k < qw.length; k++) {
      const q = wordQuality(tw[i + k] ?? "", qw[k] ?? "");
      if (!q) {
        ok = false;
        break;
      }
      sum += q;
    }
    if (!ok) continue;
    const exact = qw.every((t, k) => tw[i + k] === t);
    const base = i === 0 ? (exact ? 1 : 2) : 3;
    best = Math.min(best, base - sum / 1000);
  }
  if (best < 99) return best;

  let at = 0;
  for (const w of tw) {
    if (at < qw.length && wordQuality(w, qw[at] ?? "")) at++;
  }
  if (at === qw.length) return 4;
  if (qw.every((t) => tw.some((w) => wordQuality(w, t)))) return 5;

  const single = qw.length === 1 ? qw[0] ?? "" : "";
  if (single.length >= 4) {
    const squashed = tw.join("");
    let j = 0;
    for (const ch of squashed) {
      if (ch === single[j]) j++;
      if (j === single.length) break;
    }
    if (j === single.length) return 6;
  }
  return 99;
}

export interface CompatRow {
  id: string;
  brand: string;
  type: string;
  sub: string;
  models: string[];
}

export function compatRowScore(row: CompatRow, query: string): number {
  const brand = compatBrandName(row.brand);
  let model = 99;
  for (const m of row.models) {
    const s = compatScore(m, query);
    if (s < model) model = s;
    if (brand) {
      const sb = compatScore(`${brand} ${m}`, query);
      if (sb < 99 && sb + 0.001 < model) model = sb + 0.001;
    }
    if (model === 0) break;
  }
  let meta = 99;
  if (row.sub) meta = Math.min(meta, compatScore(row.sub, query) + 0.5);
  if (brand) meta = Math.min(meta, compatScore(brand, query) + 1.5);
  return Math.min(model, meta);
}

function rowSignature(row: CompatRow): string {
  const models = row.models.map(normAr).sort().join("\u0001");
  return [row.brand, row.type, normAr(row.sub || ""), models].join("\u0002");
}

function modelSet(row: CompatRow): Set<string> {
  return new Set(row.models.map(normAr));
}

/** True when `big` carries every model `small` does, plus at least one more. */
function strictSuperset(big: Set<string>, small: Set<string>): boolean {
  if (big.size <= small.size) return false;
  for (const m of small) if (!big.has(m)) return false;
  return true;
}

export function searchCompatRows(rows: CompatRow[], query: string, limit?: number): CompatRow[] {
  const q = query.trim();
  if (q.length < MIN_QUERY) return [];
  const scored: { s: number; i: number; row: CompatRow }[] = [];
  rows.forEach((row, i) => {
    const s = compatRowScore(row, q);
    if (s < 99) scored.push({ s, i, row });
  });
  scored.sort((a, b) => a.s - b.s || a.i - b.i);
  const strict = scored.filter((x) => x.s <= STRICT_MAX);
  const seen = new Set<string>();
  const unique = (strict.length ? strict : scored)
    .map((x) => x.row)
    .filter((row) => {
      const key = rowSignature(row);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  // The catalog repeats a part as a shorter row of the same type ("bn56" alone);
  // showing the row that already lists every one of its models is enough.
  const sets = unique.map(modelSet);
  const out = unique.filter(
    (row, i) =>
      !unique.some(
        (other, j) => j !== i && other.type === row.type && strictSuperset(sets[j]!, sets[i]!),
      ),
  );
  return limit ? out.slice(0, limit) : out;
}

export function matchingModels(row: CompatRow, query: string): { shown: string[]; hidden: number } {
  const q = query.trim();
  if (!q) return { shown: row.models, hidden: 0 };
  const brand = compatBrandName(row.brand);
  const scored = row.models
    .map((m) => ({
      m,
      s: Math.min(compatScore(m, q), brand ? compatScore(`${brand} ${m}`, q) : 99),
    }))
    .filter((x) => x.s < 99);
  if (!scored.length) return { shown: row.models, hidden: 0 };
  scored.sort((a, b) => a.s - b.s);
  return { shown: scored.map((x) => x.m), hidden: row.models.length - scored.length };
}
