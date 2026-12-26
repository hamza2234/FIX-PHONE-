import { Hono } from "hono";
import type { AppEnv, Env } from "../env";
import { meterCatalog } from "../middleware/meter-catalog";
import { requireAuth } from "../middleware/require-auth";
import { bumpBudget } from "../lib/request-budget";

/**
 * The assistant is a router, not a search engine: every fact in the reply comes
 * from D1, and the model is asked only when the rule-based reading cannot tell
 * what was meant. A chat that answers "أهلاً" with a list of PDFs is worse than
 * no chat at all.
 */
/**
 * Open-weights models on Workers AI, best first. Every one is free to self-host
 * and Apache/MIT-style licensed; the chain means a retired id costs one retry,
 * not a dead assistant.
 */
const MODEL_CHAIN = [
  "@cf/deepseek-ai/deepseek-v4.1-flash-1214",
  "@cf/openai/gpt-oss-120b",
  "@cf/meta/llama-4-scout-17b-16e-instruct",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
];
const MAX_ITEMS = 10;
const MAX_HISTORY = 8;
const MAX_QUESTION = 300;

const BUCKETS = ["lcd", "battery", "ic", "flex", "cover"] as const;
type Bucket = (typeof BUCKETS)[number];

const BUCKET_LABEL: Record<Bucket, string> = {
  lcd: "الشاشة",
  battery: "البطارية",
  ic: "الآيسيهات",
  flex: "الفلكس والشحن",
  cover: "الكفر",
};

/** Words that name a part, mapped to the bucket the compat docs use. */
const PART_WORDS: Record<string, Bucket> = {
  شاشه: "lcd", شاشة: "lcd", ديسپلاي: "lcd", ديسبلاي: "lcd", display: "lcd",
  lcd: "lcd", تاتش: "lcd", لمس: "lcd", screen: "lcd",
  اناره: "lcd", انارة: "lcd", اضاءه: "lcd", اضاءة: "lcd", إضاءه: "lcd", إضاءة: "lcd",
  backlight: "lcd", touch: "lcd",
  بطاريه: "battery", بطارية: "battery", بطاريات: "battery", battery: "battery",
  ايسي: "ic", ايسيه: "ic", ايسيهات: "ic", شريحه: "ic", شريحة: "ic", ic: "ic",
  فلاته: "flex", فلاتة: "flex", فليكس: "flex", flex: "flex", شحن: "flex",
  الشحن: "flex", بصمه: "flex", بصمة: "flex", شاحن: "flex", charger: "flex",
  كفر: "cover", غطاء: "cover", cover: "cover", خلفيه: "cover", خلفية: "cover",
};

/** "الشاشة" and "شاشة" are the same part; Arabic definite article is noise. */
function lookup<T>(table: Record<string, T>, word: string): T | undefined {
  return table[word] ?? (word.startsWith("ال") ? table[word.slice(2)] : undefined);
}

const BRAND_WORDS: Record<string, string> = {
  سامسونج: "samsung", سامسونغ: "samsung", شاومي: "xiaomi", ريدمي: "redmi",
  هونر: "honor", هواوي: "huawei", اوبو: "oppo", فيفو: "vivo", ريلمي: "realme",
  انفينكس: "infinix", تكنو: "tecno", ايتل: "itel", نوكيا: "nokia", سوني: "sony",
  لينوفو: "lenovo", جوجل: "google", موتورولا: "motorola", ونبلس: "oneplus",
  بوكو: "poco", ميزو: "meizu", ايفون: "iphone", ابل: "apple",
};

/** Model-name words written in Arabic script; the catalogue stores them in Latin. */
const MODEL_WORDS: Record<string, string> = {
  // Numbers are written in words far more often than in digits.
  سفن: "7", سبعه: "7", سته: "6", ست: "6", خمسه: "5", اربعه: "4", ثلاثه: "3",
  تلاته: "3", اثنين: "2", اتنين: "2", واحد: "1", ثمانيه: "8", تمانيه: "8",
  تسعه: "9", عشره: "10", حداشر: "11", اتناشر: "12",
  سمارت: "smart", ذكي: "smart", نوت: "note", برو: "pro", بلس: "plus",
  بلسه: "plus", لايت: "lite", ايدج: "edge", ماكس: "max", الترا: "ultra",
  ميني: "mini", بلاي: "play", برايم: "prime", بلاس: "plus", شاومي: "xiaomi",
  // "هونر اكس 8" is the catalogue's HONOR X8.
  اكس: "x",
};

const COMPAT_WORDS = ["توافق", "متوافق", "ينفع", "تنفع", "بديل", "بدائل", "compat", "يقبل"];
const FILE_WORDS = [
  "مخطط", "مخططات", "بورده", "بوردة", "بورد", "ملف", "ملفات", "schematic",
  "board", "pdf", "صورة", "صوره", "عطل", "اعطال", "عطب", "بوردة",
];
const GREETING =
  /^(اهلا|اهلين|هلا|هلا والله|مرحبا|مرحبتين|السلام عليكم|وعليكم السلام|سلام|صباح الخير|صباح النور|مساء الخير|مساء النور|هاي|hi|hello|hey|شكرا|شكرا لك|مشكور|تسلم|يعطيك العافيه|كيف حالك|كيفك|اخبارك|من انت|ما اسمك|مساعدة|help|الو|تمام|اوك|ok)$/;

const STOP = new Set([
  "من", "في", "على", "عن", "الى", "لي", "ل", "اريد", "ابحث", "اعرض", "هات",
  "جيب", "هل", "يوجد", "عندي", "عايز", "عاوز", "ابغى", "بدي", "هاتلي",
  "من فضلك", "لو سمحت", "the", "for", "of", "show", "me", "and", "please",
  "want", "need", "ممكن", "ايه", "ما", "هي", "هو", "هذا", "هذه", "ده", "دي",
  "اسماء", "اسم", "قائمه", "قائمه الملفات", "جهاز", "لجهاز", "الجهاز", "هاتف",
  "اجهزه", "أجهزه", "الاجهزه", "الأجهزه", "هواتف", "موبايلات", "جهازي", "جهازى",
  "تليفوني", "موبايلي", "هاتفي", "لدي", "عندى",
  "الهاتف", "تليفون", "موبايل", "نفسه", "نفسها", "كل", "جميع", "اي", "وش",
]);

const fold = (value: string) =>
  value
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const like = (value: string) => `%${value.replace(/[%_]/g, " ")}%`;

interface AssistantItem {
  id: string;
  title: string;
  mime: string;
  device?: string | null;
  section?: string | null;
  bytes?: number | null;
}

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface Plan {
  intent: "greet" | "compat" | "files" | "ask";
  bucket?: Bucket;
  brand?: string;
  device: string;
  tokens: string[];
  /** A device name on its own: no part, no "دياجرام", no "توافق". */
  bare?: boolean;
}

/** A name with a number or a known brand is a catalogue lookup, not chit-chat. */
function looksLikeModel(plan: Plan): boolean {
  return Boolean(plan.brand) || plan.tokens.some((token) => /\d/.test(token));
}

/** Rule-based reading of the question; the model only fills the gaps. */
export function readQuestion(text: string): Plan {
  const folded = fold(text);
  // A greeting is never a search: it must not reach the catalogue at all.
  if (GREETING.test(folded)) return { intent: "greet", device: "", tokens: [] };
  const words = folded.split(" ").filter(Boolean);
  const bucket = words.map((w) => lookup(PART_WORDS, w)).find(Boolean);
  const brand = words.map((w) => lookup(BRAND_WORDS, w)).find(Boolean);
  const wantsCompat = COMPAT_WORDS.some((w) => folded.includes(w));

  const keep: string[] = [];
  for (const word of words) {
    if (STOP.has(word) || lookup(PART_WORDS, word)) continue;
    if (COMPAT_WORDS.some((w) => word.includes(w))) continue;
    if (FILE_WORDS.some((w) => word.includes(w))) continue;
    if (word.length < 2 && !/\d/.test(word)) continue;
    keep.push(lookup(BRAND_WORDS, word) ?? lookup(MODEL_WORDS, word) ?? word);
  }
  const merged: string[] = [];
  for (const word of keep) {
    const prev = merged[merged.length - 1];
    if (prev === "x" && /^\d/.test(word)) merged[merged.length - 1] = prev + word;
    else merged.push(word);
  }
  const tokens = [...new Set(merged)].slice(0, 6);

  if (!tokens.length) return { intent: "ask", device: "", tokens: [], brand };
  const wantsFiles = FILE_WORDS.some((w) => folded.includes(w));
  return {
    intent: wantsFiles ? "files" : wantsCompat || bucket ? "compat" : "files",
    bucket,
    brand,
    device: tokens.join(" "),
    tokens,
    bare: !wantsFiles && !wantsCompat && !bucket,
  };
}

/* ------------------------------------------------------------------ compat */

interface DocRow {
  id: string;
  brand: string;
  model: string;
  data: string;
  parts: number;
}

/** "6" must be the model's own number, not a digit inside "X6516". */
function wordIn(hay: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(hay);
}

function modelHits(row: DocRow, token: string): boolean {
  return wordIn(`${row.brand} ${row.model}`, token);
}

async function docsFor(env: Env, plan: Plan): Promise<DocRow[]> {
  if (!plan.tokens.length) return [];
  const sql = (joiner: " AND " | " OR ") =>
    `SELECT id, brand, model, data,
            (SELECT COUNT(*) FROM json_each(data, '$.lcd'))
          + (SELECT COUNT(*) FROM json_each(data, '$.battery'))
          + (SELECT COUNT(*) FROM json_each(data, '$.ic'))
          + (SELECT COUNT(*) FROM json_each(data, '$.flex'))
          + (SELECT COUNT(*) FROM json_each(data, '$.cover')) AS parts
       FROM compat_model_docs
      WHERE ${plan.tokens.map(() => `search_text LIKE ?`).join(joiner)}${bucketSql}
      ORDER BY parts DESC, LENGTH(model)
      LIMIT 60`;
  const binds = plan.tokens.map((t) => like(t));
  // Ask for a screen and the model without a screen bucket is the wrong answer,
  // even when it is the better name match.
  const bucketSql = plan.bucket
    ? ` AND EXISTS (SELECT 1 FROM json_each(data, '$.${plan.bucket}'))`
    : "";

  let rows = ((await env.DB.prepare(sql(" AND ")).bind(...binds).all<DocRow>()).results ?? []) as DocRow[];
  if (!rows.length) {
    const loose = ((await env.DB.prepare(sql(" OR ")).bind(...binds).all<DocRow>()).results ?? []) as DocRow[];
    // A single loose hit is noise; keep only docs that cover most of the name.
    rows = loose.filter((row) => {
      const hay = `${row.brand} ${row.model}`.toLowerCase();
      return plan.tokens.filter((t) => hay.includes(t) || row.data.toLowerCase().includes(t)).length >=
        Math.ceil(plan.tokens.length / 2);
    });
  }
  // A partial name match is how "Smart 6" turned into "Smart 7": every token
  // must be the model's own word before the row is allowed to answer.
  rows = rows.filter((row) => plan.tokens.every((token) => modelHits(row, token)));
  if (!rows.length) return [];
  const withParts = rows.filter((row) => row.parts > 0);
  const pool = withParts.length ? withParts : rows;
  const exact = pool.find((row) => fold(row.model) === plan.device);
  if (exact) return [exact, ...pool.filter((row) => row !== exact)];
  return [...pool].sort((a, b) => a.model.length - b.model.length);
}

const CATEGORY_OF: Record<Bucket, string> = {
  lcd: "LCD",
  battery: "BATTERY",
  ic: "IC",
  flex: "FLEX",
  cover: "COVER",
};
const LABEL_OF: Record<string, string> = {
  LCD: BUCKET_LABEL.lcd,
  SCREEN: BUCKET_LABEL.lcd,
  GLASS: BUCKET_LABEL.lcd,
  TOUCH: BUCKET_LABEL.lcd,
  INCASSABLE: BUCKET_LABEL.lcd,
  BATTERY: BUCKET_LABEL.battery,
  IC: BUCKET_LABEL.ic,
  FLEX: BUCKET_LABEL.flex,
  COVER: BUCKET_LABEL.cover,
};
/** Screen-family kinds answer the same question, so one filter covers them. */
const KIND_FAMILY: Record<string, string> = {
  LCD: "SCREEN", SCREEN: "SCREEN", GLASS: "SCREEN", TOUCH: "SCREEN", INCASSABLE: "SCREEN",
  BATTERY: "BATTERY", IC: "IC", FLEX: "FLEX", COVER: "COVER",
};

interface CompatRowOut {
  category: string;
  label: string;
  name: string;
  sku: string | null;
  models: { model: string; hit: boolean }[];
  modelCount: number;
  score: number;
  hit: string;
}

/** 100 for the model itself, then by how many of the typed words it carries. */
/** "+" is a word: "smart 7 plus" has to find "SMART 7+", as on the screen. */
const plain = (value: string) => fold(value.replace(/\+/g, " plus "));

/**
 * A token matches at a word start only, so "6" does not hit the 6 inside
 * "v60" — the same rule the compat screen applies.
 */
function tokenHits(text: string, token: string): boolean {
  if (!token) return false;
  const hay = plain(text);
  let at = hay.indexOf(token);
  while (at >= 0) {
    if (at === 0 || hay.charAt(at - 1) === " ") return true;
    at = hay.indexOf(token, at + 1);
  }
  return false;
}

function rowScore(model: string, plan: Plan): number {
  const hay = plain(model);
  const device = fold(plan.device);
  if (!device) return 0;
  if (hay === device || hay.endsWith(" " + device)) return 100;
  const hits = plan.tokens.filter((token) => tokenHits(model, token)).length;
  return Math.max(40, Math.round((hits / Math.max(1, plan.tokens.length)) * 96));
}

/**
 * The compat screen and the chat must answer from one table. The screen reads
 * parts/compatibilities (device_models), so the chat does the same: every part
 * of the closest models, with the models that fit it, ranked by the typed name.
 */
async function compatRows(env: Env, plan: Plan): Promise<CompatRowOut[]> {
  if (!plan.tokens.length) return [];
  // A word the library does not spell at all ("اتش" in "سمارت 7 اتش دي") is
  // dropped; a word it does spell must match, otherwise "ايفون 13" would answer
  // with A13 and Moto G13 just because they carry a 13.
  const likes = plan.tokens.map((token) => like(token));
  const counts = await env.DB.prepare(
    `SELECT ${plan.tokens
      .map((_, i) => `SUM(CASE WHEN lower(model) LIKE ?${i + 1} THEN 1 ELSE 0 END) AS t${i}`)
      .join(", ")} FROM device_models`,
  )
    .bind(...likes)
    .first<Record<string, number>>();
  const tokens = plan.tokens.filter((_, i) => Number(counts?.[`t${i}`] ?? 0) > 0);
  if (!tokens.length) return [];
  // The library has no iPhone rows at all: matching "13" alone would answer a
  // different phone's screen, which reads like a wrong row.
  if (tokens.length < plan.tokens.length && tokens.every((token) => /^\d+$/.test(token))) return [];

  const modelRows = await env.DB.prepare(
    `SELECT id, brand, model FROM device_models
      WHERE ${tokens.map(() => "lower(model) LIKE ?").join(" AND ")}
      ORDER BY LENGTH(model)
      LIMIT 24`,
  )
    .bind(...tokens.map((token) => like(token)))
    .all<{ id: string; brand: string; model: string }>();
  // LIKE is lenient (it finds the 6 in "v60"); the strict word rule decides.
  const models = (modelRows.results ?? []).filter((row) =>
    tokens.every((token) => tokenHits(row.model, token)),
  );
  // No device_models hit does not end the search: the screen's own rows carry
  // names the normalised table never got ("INFINIX SMART 7+").

  const category = plan.bucket ? CATEGORY_OF[plan.bucket] : "";
  const ids = models.map((row) => row.id);
  const { results: parts } = ids.length
    ? await env.DB.prepare(
        `SELECT p.id, p.category, p.name, p.sku, c.model_id
           FROM compatibilities c JOIN parts p ON p.id = c.part_id
          WHERE c.model_id IN (${ids.map(() => "?").join(",")})
            AND (? = '' OR upper(p.category) = ?)
          ORDER BY p.category, p.name
          LIMIT 40`,
      )
        .bind(...ids, category, category)
        .all<{ id: string; category: string; name: string; sku: string | null; model_id: string }>()
    : { results: [] as { id: string; category: string; name: string; sku: string | null; model_id: string }[] };
  // An empty parts answer still leaves the screen's own rows to search below.
  const partIds = [...new Set((parts ?? []).map((row) => row.id))];
  const { results: fits } = partIds.length
    ? await env.DB.prepare(
        `SELECT c.part_id, m.model FROM compatibilities c
           JOIN device_models m ON m.id = c.model_id
          WHERE c.part_id IN (${partIds.map(() => "?").join(",")})
          ORDER BY m.model`,
      )
        .bind(...partIds)
        .all<{ part_id: string; model: string }>()
    : { results: [] as { part_id: string; model: string }[] };

  const byPart = new Map<string, string[]>();
  for (const fit of fits ?? []) {
    const list = byPart.get(fit.part_id) ?? [];
    list.push(fit.model);
    byPart.set(fit.part_id, list);
  }

  // One part can belong to several names we matched ("Smart 7" and its HD
  // variant): the row is labelled with the closest of them, not with whichever
  // row the query happened to return first.
  const owners = new Map<string, string[]>();
  for (const part of parts ?? []) {
    const list = owners.get(part.id) ?? [];
    list.push(models.find((row) => row.id === part.model_id)?.model ?? "");
    owners.set(part.id, list);
  }

  const scored = { ...plan, tokens };
  const rows = new Map<string, CompatRowOut>();
  for (const part of parts ?? []) {
    if (rows.has(part.id)) continue;
    const device = (owners.get(part.id) ?? [])
      .filter(Boolean)
      .sort((a, b) => rowScore(b, scored) - rowScore(a, scored))[0] ?? "";
    const all = byPart.get(part.id) ?? [];
    // The searched model goes first so the row reads "this is the one you asked about".
    const ordered = all
      .map((model) => ({ model, hit: fold(model) === fold(device) }))
      .sort((a, b) => Number(b.hit) - Number(a.hit));
    rows.set(part.id, {
      category: part.category,
      label: LABEL_OF[part.category] ?? part.category,
      name: part.name,
      sku: part.sku,
      models: ordered.slice(0, 40),
      modelCount: all.length,
      score: rowScore(device, scored),
      hit: device,
    });
  }

  // The screen's own library also stores "universal" rows — one screen that fits
  // 24 phones — which the parts table does not carry. They answer the same
  // question, so the chat shows them too; a phone list already shown is skipped.
  const family = category ? KIND_FAMILY[category] ?? category : "";
  const seen = [...rows.values()].map((row) => ({
    family: KIND_FAMILY[row.category] ?? row.category,
    set: new Set(row.models.map((m) => fold(m.model))),
  }));
  const legacyQuery = await env.DB.prepare(
    `SELECT id, brand, type, sub, models FROM compat_rows
      WHERE ${tokens.map(() => "lower(models) LIKE ?").join(" AND ")}
      ORDER BY LENGTH(models) DESC LIMIT 80`,
  )
    .bind(...tokens.map((token) => like(token)))
    .all<{ id: string; brand: string; type: string; sub: string; models: string }>();

  for (const row of legacyQuery.results ?? []) {
    const kind = (row.type || "").toUpperCase();
    if (family && KIND_FAMILY[kind] !== family) continue;
    let list: string[] = [];
    try {
      const parsed = JSON.parse(row.models) as unknown;
      if (Array.isArray(parsed)) list = parsed.map((m) => String(m)).filter(Boolean);
    } catch {
      continue;
    }
    if (!list.length) continue;
    const fitted = list.filter((model) => tokens.every((token) => tokenHits(model, token)));
    if (!fitted.length) continue;
    const set = new Set(list.map((model) => fold(model)));
    const twin = seen.find((other) => {
      if (other.family !== (KIND_FAMILY[kind] ?? kind)) return false;
      const hits = [...set].filter((model) => other.set.has(model)).length;
      return hits / Math.max(set.size, other.set.size) >= 0.8;
    });
    if (twin) continue;
    const hit = fitted.sort((a, b) => rowScore(b, scored) - rowScore(a, scored))[0]!;
    seen.push({ family: KIND_FAMILY[kind] ?? kind, set });
    rows.set("legacy:" + row.id, {
      category: kind,
      label: LABEL_OF[kind] ?? kind,
      name: row.sub ?? "",
      sku: null,
      models: list.slice(0, 40).map((model) => ({ model, hit: fold(model) === fold(hit) })),
      modelCount: list.length,
      score: rowScore(hit, scored),
      hit,
    });
  }

  return [...rows.values()].sort((a, b) => b.score - a.score || b.modelCount - a.modelCount).slice(0, 6);
}

function compatHead(rows: CompatRowOut[], device: string, prefix: string): string {
  const label = rows[0]!.label;
  const near = rows[0]!.score >= 100 ? "" : " القريبة من";
  const count = rows.length === 1 ? "صف واحد" : rows.length === 2 ? "صفّان" : `${rows.length} صفوف`;
  return `${prefix}توافقات ${label}${near} «${device}»: ${count} من المكتبة.`;
}

async function bestDoc(env: Env, plan: Plan): Promise<DocRow | null> {
  return (await docsFor(env, plan))[0] ?? null;
}

interface CompatGroup {
  title?: string;
  panel?: string;
  extra?: string;
  compat?: { brand?: string; model?: string }[];
}

interface CompatBlock {
  part: Bucket;
  label: string;
  variant?: string;
  groups: { title: string; extra: string; models: string[] }[];
}

/** One part of a compat doc, shaped for the chat instead of for a <pre>. */
function bucketBlock(doc: DocRow, bucket: Bucket): CompatBlock | null {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(doc.data) as Record<string, unknown>;
  } catch {
    return null;
  }
  const groups = Array.isArray(data[bucket]) ? (data[bucket] as CompatGroup[]) : [];
  if (!groups.length) return null;
  return {
    part: bucket,
    label: BUCKET_LABEL[bucket],
    groups: groups.slice(0, 5).map((group) => ({
      title: (group.panel || group.title || "").trim(),
      extra: (group.extra || "").trim(),
      models: (group.compat ?? []).map((c) => (c.model || "").trim()).filter(Boolean).slice(0, 10),
    })),
  };
}

interface CompatAnswer {
  answer: string;
  device?: string;
  compat?: { device: string; blocks: CompatBlock[] };
  choices?: { part: Bucket; label: string }[];
  items: AssistantItem[];
}

async function compatAnswer(env: Env, plan: Plan, docs: DocRow[]): Promise<CompatAnswer> {
  // The model exists but has no row for the requested part: answer with what it
  // does have instead of "not found", which reads like a broken search.
  if (!docs.length && plan.bucket) {
    const relaxed = await docsFor(env, { ...plan, bucket: undefined });
    if (relaxed.length) {
      const rest = await compatAnswer(env, { ...plan, bucket: undefined }, relaxed);
      const model = rest.device ?? relaxed[0]!.model;
      return {
        ...rest,
        answer: `لا توجد ${BUCKET_LABEL[plan.bucket]} مسجّلة لـ ${model}. ` + rest.answer,
      };
    }
  }
  if (!docs.length) {
    const hint = await similarModels(env, plan);
    // The compat library is parts-oriented and has no iPhone rows at all; when
    // the model is missing here but its diagrams exist, say so.
    const files = await deviceGroups(env, { ...plan, bucket: undefined });
    const diagrams = files.length
      ? ` لكن عندي ${files.reduce((sum, row) => sum + row.count, 0)} مخططاً له: اكتب «مخطط ${plan.tokens.join(" ")}».`
      : "";
    return {
      answer:
        (hint
          ? `لم أجد توافقات مطابقة. أقرب ما في المكتبة: ${hint}.`
          : "لم أجد هذا الموديل في مكتبة التوافقات.") + diagrams,
      items: [] as AssistantItem[],
    };
  }

  const first = docs[0]!;
  const name = first.model.trim();
  const label = name.toLowerCase().startsWith(first.brand.toLowerCase())
    ? name
    : `${first.brand} ${name}`.replace(/\s+/g, " ").trim();

  // Only rows that are this exact model, or the same model with a part code in
  // brackets ("Smart 7" + "Smart 7 (X6515)"); "Smart 7 HD" is another device.
  const base = name.toLowerCase();
  const family = docs.filter((doc) => {
    const model = doc.model.trim().toLowerCase();
    if (model === base) return true;
    if (!model.startsWith(base)) return false;
    return /^\([^)]*\)$/.test(model.slice(base.length).trim());
  });
  const pool = family.length ? family : [first];

  // The library keeps one row per variant, so the parts of one device are
  // spread across rows: gather them all.
  const parts = new Map<Bucket, { doc: DocRow; block: CompatBlock }[]>();
  for (const doc of pool.slice(0, 8)) {
    for (const bucket of BUCKETS) {
      const block = bucketBlock(doc, bucket);
      if (!block) continue;
      block.variant = doc.model.trim() === name ? "" : doc.model.trim();
      parts.set(bucket, [...(parts.get(bucket) ?? []), { doc, block }]);
    }
  }

  const available = [...parts.keys()];
  const choices = available.map((part) => ({ part, label: BUCKET_LABEL[part] }));

  if (!available.length) {
    return {
      answer: "لا توجد تفاصيل توافق مسجّلة لهذا الموديل في المكتبة.",
      device: label,
      items: [] as AssistantItem[],
    };
  }

  // "توافقات Smart 7" without a part is a question, not an answer: ask which
  // part before spending the screen on five unrelated tables.
  if (!plan.bucket) {
    if (available.length === 1) {
      const only = available[0]!;
      return {
        answer: `توافقات ${BUCKET_LABEL[only]}:`,
        device: label,
        compat: { device: label, blocks: (parts.get(only) ?? []).map((p) => p.block) },
        items: [] as AssistantItem[],
      };
    }
    return {
      answer: "أي قطعة تريد توافقها؟",
      device: label,
      choices,
      items: [] as AssistantItem[],
    };
  }

  const found = parts.get(plan.bucket);
  if (!found) {
    const near = await nearestWithPart(env, plan, plan.bucket);
    return {
      answer:
        `لا توجد ${BUCKET_LABEL[plan.bucket]} مسجّلة لـ ${label} في المكتبة.` +
        (near ? ` أقرب موديل فيه ${BUCKET_LABEL[plan.bucket]}: ${near}.` : "") +
        " أو اختر قطعة أخرى:",
      device: label,
      choices,
      items: [] as AssistantItem[],
    };
  }

  // Mixed Arabic/Latin in one line scrambles under bidi, so the device name and
  // the part names travel as data and the chat lays them out itself.
  return {
    answer: `توافقات ${BUCKET_LABEL[plan.bucket]}:`,
    device: label,
    compat: { device: label, blocks: found.map((p) => p.block) },
    items: [] as AssistantItem[],
  };
}

/** A model of the same family that does have the part, for a useful hint. */
async function nearestWithPart(env: Env, plan: Plan, bucket: Bucket): Promise<string | null> {
  const word = plan.tokens.find((token) => !/^\d+$/.test(token));
  if (!word) return null;
  const { results } = await env.DB.prepare(
    `SELECT brand, model FROM compat_model_docs
      WHERE lower(brand || ' ' || model) LIKE ?
        AND EXISTS (SELECT 1 FROM json_each(data, '$.${bucket}'))
      ORDER BY LENGTH(model) LIMIT 3`,
  )
    .bind(like(word))
    .all<{ brand: string; model: string }>();
  // Skip the model the user already asked about: the hint must be a neighbour.
  const hit = (results ?? []).find((row) => !plan.tokens.every((t) => modelHits(row as DocRow, t)));
  if (!hit) return null;
  return hit.model.trim().toLowerCase().startsWith(hit.brand.toLowerCase())
    ? hit.model.trim()
    : `${hit.brand} ${hit.model}`.trim();
}

async function similarModels(env: Env, plan: Plan): Promise<string> {
  // Numbers alone match half the catalogue ("6" is inside X6516), so the hint
  // leans on the name words and keeps only whole-word hits.
  const words = plan.tokens.filter((token) => !/^\d+$/.test(token));
  if (!words.length) return "";
  const { results } = await env.DB.prepare(
    `SELECT brand, model FROM compat_model_docs
      WHERE ${words.map(() => "lower(brand || ' ' || model) LIKE ?").join(" AND ")}
      ORDER BY LENGTH(model) LIMIT 40`,
  )
    .bind(...words.map(like))
    .all<{ brand: string; model: string }>();
  const seen = new Set<string>();
  const names: string[] = [];
  for (const row of results ?? []) {
    if (!words.every((word) => modelHits(row as DocRow, word))) continue;
    const name = row.model.trim();
    const full = name.toLowerCase().startsWith(row.brand.toLowerCase())
      ? name
      : `${row.brand} ${name}`.trim();
    if (seen.has(full.toLowerCase())) continue;
    seen.add(full.toLowerCase());
    names.push(full);
    if (names.length === 3) break;
  }
  return names.join("، ");
}

/* ------------------------------------------------------------------- files */

const BUCKET_FILE_WORDS: Record<Bucket, string[]> = {
  lcd: ["lcd", "display", "screen", "backlight", "touch"],
  battery: ["battery", "batt"],
  ic: ["ic", "power"],
  flex: ["flex", "charging", "charger", "fingerprint"],
  cover: ["cover", "housing"],
};

async function fileRows(env: Env, plan: Plan, withPart: boolean) {
  const clause = plan.tokens.map(() => "lower(i.device) LIKE ?").join(" AND ");
  const binds: string[] = plan.tokens.map((t) => like(t));
  let partSql = "";
  const partWords = plan.bucket ? BUCKET_FILE_WORDS[plan.bucket] : undefined;
  if (withPart && partWords) {
    partSql = " AND (" + partWords.map(() => "lower(i.title) LIKE ?").join(" OR ") + ")";
    binds.push(...partWords.map((w) => like(w)));
  }
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.title, i.mime, i.device, i.bytes, s.title AS section
       FROM items i JOIN sections s ON s.id = i.section_id
      WHERE i.is_honeytoken = 0 AND ${clause}${partSql}
      ORDER BY i.device, i.title
      LIMIT ${MAX_ITEMS}`,
  )
    .bind(...binds)
    .all<AssistantItem>();
  // "SMART 6" must not land on "SMART 7" through a shared digit.
  return (results ?? []).filter((item) =>
    plan.tokens.every((token) => wordIn(String(item.device ?? ""), token)),
  );
}

/** "IPHONE 12 — LCD A (مخطط عطل الشاشة أ)" reads as "الشاشة أ" in a chip. */
function shortLabel(title: string, device: string): string {
  const escaped = device.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let tail = title.replace(new RegExp(`^${escaped}\\s*[\u2014\u2013-]*\\s*`, "i"), "").trim();
  // Prefer the Arabic gloss; a Latin bracket is usually a tool name like SANWA.
  const arabic = tail.match(/\(([^)]*[\u0600-\u06FF][^)]*)\)/);
  tail = arabic ? arabic[1]!.trim() : tail.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  return tail.replace(/^مخطط عطل\s+/, "").replace(/^مخطط\s+/, "").trim();
}

/** The file names of a folder, deduped, as the fault options the tech picks from. */
async function folderOptions(env: Env, device: string, bucket?: Bucket) {
  const words = bucket ? BUCKET_FILE_WORDS[bucket] : undefined;
  const partSql = words ? " AND (" + words.map(() => "lower(title) LIKE ?").join(" OR ") + ")" : "";
  const { results } = await env.DB.prepare(
    `SELECT id, title, mime FROM items
      WHERE is_honeytoken = 0 AND device = ? COLLATE NOCASE${partSql}
      ORDER BY title LIMIT 120`,
  )
    .bind(device, ...(words ?? []).map(like))
    .all<{ id: string; title: string; mime: string }>();
  const seen = new Set<string>();
  const options: { id: string; label: string; title: string; mime: string }[] = [];
  for (const row of results ?? []) {
    const label = shortLabel(row.title, device);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    options.push({ id: row.id, label, title: row.title, mime: row.mime });
    if (options.length === 18) break;
  }
  return options;
}

/**
 * The library stores the same board under several casings ("IPHONE 11" and
 * "iPhone 11"); every list of devices folds them into one row.
 */
function mergeVariants(rows: { device: string; count: number }[]): { device: string; count: number }[] {
  const merged = new Map<string, { device: string; count: number }>();
  for (const row of rows) {
    const name = (row.device ?? "").trim();
    if (!name) continue;
    const key = name.toUpperCase();
    const seen = merged.get(key);
    if (!seen) merged.set(key, { device: name, count: row.count });
    else {
      if (row.count > seen.count) seen.device = name;
      seen.count += row.count;
    }
  }
  return [...merged.values()].sort((a, b) => b.count - a.count || a.device.length - b.device.length);
}

/** Every device that matches, so "iPhone 7 Plus" shows INTEL and QCM both. */
/** The shelf a brand lives on: Samsung devices are filed as SM-…, not "samsung". */
async function sectionIdFor(env: Env, brand: string): Promise<string | null> {
  const key = fold(brand).replace(/ /g, "");
  if (!key) return null;
  const row = await env.DB.prepare(
    `SELECT id FROM sections
      WHERE lower(replace(id, ' ', '')) = ? OR lower(replace(title, ' ', '')) = ?
         OR lower(replace(title, ' ', '')) LIKE ?
      ORDER BY (parent_id IS NULL) DESC, sort LIMIT 1`,
  )
    .bind(key, key, key + "%")
    .first<{ id: string }>();
  return row?.id ?? null;
}

/** True when the question names a brand and nothing more specific. */
function brandOnly(plan: Plan): string {
  const brand = plan.brand ?? "";
  if (!brand) return "";
  const rest = plan.tokens.filter((token) => token !== fold(brand));
  return rest.length ? "" : brand;
}

const SECTION_ROWS = `WITH RECURSIVE sub(id) AS (
    SELECT ?
    UNION ALL SELECT s.id FROM sections s JOIN sub ON s.parent_id = sub.id)`;

async function sectionDevices(env: Env, section: string, cap: number): Promise<{ device: string; count: number }[]> {
  const { results } = await env.DB.prepare(
    `${SECTION_ROWS}
     SELECT i.device AS device, COUNT(DISTINCT i.title) AS count
       FROM items i
      WHERE i.is_honeytoken = 0 AND i.section_id IN (SELECT id FROM sub)
      GROUP BY i.device ORDER BY count DESC LIMIT 1000`,
  )
    .bind(section)
    .all<{ device: string; count: number }>();
  return mergeVariants((results ?? []).filter((row) => row.device)).slice(0, cap);
}

async function sectionDeviceTotal(env: Env, section: string): Promise<number> {
  const row = await env.DB.prepare(
    `${SECTION_ROWS} SELECT COUNT(DISTINCT i.device) AS devices FROM items i
      WHERE i.is_honeytoken = 0 AND i.section_id IN (SELECT id FROM sub)`,
  )
    .bind(section)
    .first<{ devices: number }>();
  return row?.devices ?? 0;
}

async function deviceGroups(env: Env, plan: Plan): Promise<{ device: string; count: number }[]> {
  const brand = brandOnly(plan);
  if (brand) {
    const section = await sectionIdFor(env, brand);
    if (section) return sectionDevices(env, section, DEVICE_LIST_CAP);
  }
  const clause = plan.tokens.map(() => "lower(i.device) LIKE ?").join(" AND ");
  const binds: string[] = plan.tokens.map((token) => like(token));
  let partSql = "";
  const partWords = plan.bucket ? BUCKET_FILE_WORDS[plan.bucket] : undefined;
  if (partWords) {
    partSql = " AND (" + partWords.map(() => "lower(i.title) LIKE ?").join(" OR ") + ")";
    binds.push(...partWords.map((word) => like(word)));
  }
  const { results } = await env.DB.prepare(
    `SELECT i.device AS device, COUNT(DISTINCT i.title) AS count
       FROM items i
      WHERE i.is_honeytoken = 0 AND ${clause}${partSql}
      GROUP BY i.device
      LIMIT 1000`,
  )
    .bind(...binds)
    .all<{ device: string; count: number }>();
  return mergeVariants(
    (results ?? []).filter((row) => row.device && plan.tokens.every((token) => wordIn(row.device, token))),
  ).slice(0, DEVICE_LIST_CAP);
}

/** Every device the brand/family holds, including the ones past the list cap. */
async function deviceTotal(env: Env, plan: Plan): Promise<number> {
  if (!plan.tokens.length) return 0;
  const brand = brandOnly(plan);
  if (brand) {
    const section = await sectionIdFor(env, brand);
    if (section) return sectionDeviceTotal(env, section);
  }
  const clause = plan.tokens.map(() => "lower(device) LIKE ?").join(" AND ");
  const row = await env.DB.prepare(
    `SELECT COUNT(DISTINCT device) AS devices FROM items WHERE is_honeytoken = 0 AND ${clause}`,
  )
    .bind(...plan.tokens.map((token) => like(token)))
    .first<{ devices: number }>();
  return row?.devices ?? 0;
}

async function countFiles(env: Env, plan: Plan): Promise<number> {
  const clause = plan.tokens.map(() => "lower(device) LIKE ?").join(" AND ");
  const { results } = await env.DB.prepare(
    `SELECT COUNT(*) AS files FROM items WHERE is_honeytoken = 0 AND ${clause}`,
  )
    .bind(...plan.tokens.map((t) => like(t)))
    .all<{ files: number }>();
  return results?.[0]?.files ?? 0;
}

async function filesAnswer(env: Env, plan: Plan, pin?: string) {
  if (!plan.tokens.length) {
    return {
      answer: "أي جهاز تقصد؟ اكتب الموديل كما هو على الجهاز، مثل: REDMI 12 أو A32.",
      items: [] as AssistantItem[],
    };
  }
  let groups = await deviceGroups(env, plan);
  // The part filter must not hide a second board: "iPhone 7 Plus" stays a
  // question about INTEL vs QCM even when only one of them has LCD files.
  const allGroups = await deviceGroups(env, { ...plan, bucket: undefined });
  // A brand is hundreds of devices: the answer names the true count, the list
  // carries every one of them, and the phone filters it as the user types.
  // Duplicate spellings are already merged in the list, so the count follows it
  // unless the list itself was cut off.
  const rawTotal = await deviceTotal(env, { ...plan, bucket: undefined });
  const total = allGroups.length >= DEVICE_LIST_CAP
    ? Math.max(rawTotal, allGroups.length)
    : allGroups.length;
  const upper = (name: string) => name.trim().toUpperCase();
  // A tapped card is a folder the user already chose: no second question.
  const pinned = pin ? allGroups.find((row) => upper(row.device) === upper(pin)) : undefined;
  const exact = allGroups.find((row) => upper(row.device) === upper(plan.device));
  if (!pinned && (total > 1 || allGroups.length > 1)) {
    // "ايفون 12" is a family, not a folder: the plain model exists next to PRO,
    // PRO MAX and MINI, and only the user knows which board is on the bench.
    const ordered = exact ? [exact, ...allGroups.filter((row) => row !== exact)] : allGroups;
    const shown = ordered.length < total ? ` (المعروض ${ordered.length} في القائمة)` : "";
    return {
      answer: `«${plan.device.toUpperCase()}» — ${total} جهازاً في مكتبتك${shown}. اكتب اسم الموديل أو اختر من القائمة.`,
      items: [] as AssistantItem[],
      options: [] as { id: string; label: string; title: string; mime: string }[],
      versions: ordered.map((row) => ({ device: row.device, files: row.count })),
      total,
    };
  }
  if (!groups.length && plan.bucket) groups = allGroups;

  if (!groups.length) {
    const hint = await similarDevices(env, plan);
    return {
      answer: hint
        ? `لا توجد مخططات بهذا الاسم. أسماء قريبة في المكتبة: ${hint}.`
        : "لا توجد مخططات بهذا الاسم في المكتبة. جرّب اسم الموديل كما هو مكتوب على الجهاز.",
      items: [] as AssistantItem[],
    };
  }

  const first = pinned ?? exact ?? groups[0]!;
  const options = await folderOptions(env, first.device, plan.bucket);
  return {
    answer: `مكتبة ${first.device} — ${first.count} ملفاً.`,
    items: [] as AssistantItem[],
    options,
    versions: [] as Variant[],
    group: { device: first.device, count: first.count, devices: [first], bucket: plan.bucket ?? null },
  };
}

async function similarDevices(env: Env, plan: Plan): Promise<string> {
  const token = plan.tokens[0];
  if (!token) return "";
  const { results } = await env.DB.prepare(
    `SELECT device, COUNT(*) AS count FROM items
      WHERE device IS NOT NULL AND lower(device) LIKE ?
      GROUP BY device LIMIT 40`,
  )
    .bind(like(token))
    .all<{ device: string; count: number }>();
  return mergeVariants(results ?? [])
    .slice(0, 4)
    .map((row) => row.device)
    .join("، ");
}

/* -------------------------------------------------------------------- chat */

/** The model reads a messy question and returns a plan; anything it cannot
 *  state cleanly is dropped rather than guessed. */
interface AIMessage {
  content?: unknown;
  tool_calls?: { id: string; type?: string; function: { name: string; arguments: string } }[];
}

/** Raw assistant message, so tool calls survive; null when every model failed. */
async function runAIMessage(env: Env, input: Record<string, unknown>): Promise<AIMessage | null> {
  if (!env.AI) return null;
  const chain = env.AI_MODEL ? [env.AI_MODEL, ...MODEL_CHAIN] : MODEL_CHAIN;
  for (const model of chain) {
    try {
      const out = (await env.AI.run(model, input)) as {
        response?: unknown;
        choices?: { message?: AIMessage }[];
      };
      const message = out.choices?.[0]?.message;
      if (message?.tool_calls?.length) return message;
      const raw = message?.content ?? out.response;
      const text = typeof raw === "string" ? raw : Array.isArray(raw) ? raw.map(String).join(" ") : "";
      if (text.trim()) return { ...message, content: text.trim() };
    } catch {
      // Model retired or unavailable on this account: fall through to the next.
    }
  }
  return null;
}

async function runAI(env: Env, input: Record<string, unknown>): Promise<string> {
  const message = await runAIMessage(env, input);
  const raw = message?.content;
  return typeof raw === "string" ? raw : "";
}

const PLAN_PROMPT = [
  "اقرأ سؤال فني صيانة هواتف وأعد JSON فقط بلا شرح ولا علامات كود:",
  '{"device":"اسم الموديل بحروف إنجليزية صغيرة كما يُكتب في المكتبة أو \"\"",' +
    '"part":"lcd|battery|ic|flex|cover|\"\"",' +
    '"intent":"compat|files|greet"}',
  "الأرقام المكتوبة بالحروف تُحوَّل لأرقام: سفن=7، عشرة=10، بلس=plus، برو=pro.",
  "part: الشاشة/التاتش/اللمس=lcd، البطارية=battery، آيسي/شريحة/بصمة=ic،" +
    " فلاتة/شحن/سوكت/هاندز فري=flex، كفر/غطاء=cover.",
  "intent=compat إذا سأل عن توافق أو بديل قطعة، files إذا طلب مخطط/عطل/بوردة،" +
    " greet للتحية أو الكلام العام.",
  "أمثلة:",
  '«عطل لجهاز ايفون سفن بلس» -> {"device":"iphone 7 plus","part":"","intent":"files"}',
  '«توافق شاشة سمارت 7» -> {"device":"smart 7","part":"lcd","intent":"compat"}',
  '«هونر اكس 8 مش بيشحن عايز فلاتة» -> {"device":"honor x8","part":"flex","intent":"files"}',
  '«السلام عليكم» -> {"device":"","part":"","intent":"greet"}',
].join("\n");

async function modelPlan(env: Env, question: string): Promise<Plan | null> {
  if (!env.AI) return null;
  try {
    const text = await runAI(env, {
      messages: [
        { role: "system", content: PLAN_PROMPT },
        { role: "user", content: question.slice(0, MAX_QUESTION) },
      ],
      max_tokens: 120,
      temperature: 0.1,
    });
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as { device?: string; part?: string; intent?: string };
    const device = fold(String(parsed.device ?? "")).trim();
    const part = String(parsed.part ?? "").toLowerCase();
    const bucket = (BUCKETS as readonly string[]).includes(part) ? (part as Bucket) : undefined;
    const intent = parsed.intent === "compat" ? "compat" : parsed.intent === "files" ? "files" : "ask";
    if (!device && !bucket) return null;
    return {
      intent,
      bucket,
      device,
      tokens: device
        .split(" ")
        .filter((t) => t.length > 1 || /\d/.test(t))
        .slice(0, 6),
    };
  } catch {
    return null;
  }
}

const SYSTEM_CHAT = [
  "أنت «مساعد تيكو»، فني صيانة هواتف خبير يتحدث العربية ببساطة.",
  "أجب من خبرتك عن الأعطال وخطوات الفحص عندما يسأل سؤالاً عاماً، بجمل قصيرة عملية.",
  "إن احتجت موديل الجهاز فاطلبه بسؤال واحد.",
  "لا تخترع أسماء ملفات أو مخططات أو موديلات؛ الملفات تأتي من مكتبة التطبيق فقط.",
  "لا تكرر تحذيرات قانونية، واذكر تحذير السلامة مرة واحدة عند التعامل مع البطارية أو الحرارة.",
].join("\n");

/** Free-form repair talk: the model's own knowledge, no catalogue needed. */
async function chatReply(env: Env, history: ChatMessage[], question: string, context = ""): Promise<string | null> {
  const text = await runAI(env, {
    messages: [
      { role: "system", content: SYSTEM_CHAT + (context ? `\n\nمعلومات من مكتبة التطبيق (اذكرها إن كانت مفيدة):\n${context}` : "") },
      ...history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
    ],
    max_tokens: 400,
    temperature: 0.4,
  });
  return text || null;
}

/* ------------------------------------------------------------------- agent */

/**
 * The model drives the catalogue: it decides which query to run and the reply is
 * built only from what came back. That is what makes dialect-heavy questions
 * ("مش بياخد شحن") land on real files instead of a generic lecture.
 */
/** How many device rows reach the phone; the count next to them is the true total. */
const DEVICE_LIST_CAP = 400;

/** A device name with the number of files this library actually holds for it. */
type Variant = { device: string; files: number };

interface AgentUi {
  answer?: string;
  items?: AssistantItem[];
  options?: { id: string; label: string; title: string; mime: string }[];
  versions?: Variant[];
  /** How many devices the brand/family holds in total, before the list cap. */
  total?: number;
  group?: {
    device: string;
    count: number;
    devices: { device: string; count: number }[];
    bucket: Bucket | null;
  };
  compat?: CompatAnswer["compat"];
  choices?: { part: Bucket; label: string }[];
  device?: string;
}

const AGENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "find_diagrams",
      description:
        "مخططات وملفات جهاز موجودة فعلاً في مكتبة التطبيق. استخدمها في أي طلب مخطط أو عطل أو بوردة أو أسماء ملفات.",
      parameters: {
        type: "object",
        properties: {
          device: { type: "string", description: "اسم الموديل كما كتبه المستخدم أو بالإنجليزية" },
          part: { type: "string", description: "lcd|battery|ic|flex|cover عند تحديد قطعة" },
        },
        required: ["device"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find_compat",
      description: "توافقات القطع (شاشة/بطارية/آيسي/فلكس/كفر) لجهاز من قاعدة التوافقات.",
      parameters: {
        type: "object",
        properties: {
          device: { type: "string" },
          part: { type: "string", description: "lcd|battery|ic|flex|cover" },
        },
        required: ["device"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_devices",
      description: "أسماء الأجهزة الموجودة في المكتبة، للتحقق من كتابة الموديل قبل الحكم بأنه غير موجود.",
      parameters: {
        type: "object",
        properties: { q: { type: "string", description: "اسم الجهاز أو الماركة أو جزء منها" } },
        required: ["q"],
      },
    },
  },
];

const AGENT_PROMPT = [
  "أنت «مساعد تيكو»، فني صيانة هواتف خبير. تفهم كل اللهجات العربية (مصرية، خليجية، شامية، مغربية) والإنجليزية.",
  "قبل أي كلام عن مكتبة التطبيق (مخططات، ملفات، توافقات) استخدم الأدوات: find_diagrams أو find_compat أو list_devices.",
  "كل اسم ملف أو موديل أو توافق تذكره يجب أن يكون مأخوذاً من نتيجة أداة. لا تخترع شيئاً.",
  "لو رجعت الأداة «لا يوجد»، قل ذلك بصراحة واقترح أقرب اسم رجعته، واطلب من المستخدم تأكيده.",
  "بعد نتيجة الأداة: قل ماذا وجدت باختصار، واقترح خطوة واحدة واضحة (مثلاً: افتح مخطط الشحن).",
  "لو رجعت الأداة variants: اعرض الأسماء كسؤال اختيار فقط، ولا تختر إصداراً بدل المستخدم.",
  "لا تضف إصداراً من عندك (INTEL، QCM، INDIA، PRO…) إن لم يذكره المستخدم؛ استخدم اسمه كما قاله حرفياً.",
  "لا تكتب «ماذا تريد بالضبط؟» ولا تسرد أسماء الملفات: الواجهة تعرضها كأزرار تحت ردك. اكتب سطراً واحداً فقط: «مكتبة <الجهاز> — <العدد> ملفاً.»",
  "لأسئلة الأعطال العامة أجب من خبرتك بخطوات فحص قصيرة مرتبة، وبتحذير سلامة واحد فقط عند البطارية أو الحرارة.",
  "سؤال عن ماركة أو عائلة (مثل «أجهزة هونر» أو «كل موديلات سامسونج») يُجاب من list_devices: اذكر العدد الحقيقي «الإجمالي» الذي رجعته الأداة، والقائمة الكاملة تُعرض في الواجهة تحت ردك. لا تقل «هذه كلها» إن كانت الأداة قالت إنها أول صفحة فقط.",
  "لا تسرد أسماء الأجهزة في النص عند سؤال ماركة: اكتب سطراً واحداً «<الماركة> — <الإجمالي> جهازاً، اختر من القائمة أو اكتب الموديل.»",
  "الماركة تُجاب من رفها في المكتبة (list_devices)، حتى لو كانت أسماء أجهزتها بصيغة أخرى (SM-… لسامسونج). لا تقل «لا توجد» إن رجع الرف أجهزة.",
  "لا تكتب «المعروض أول 80» ولا أي عبارة عن الاختصار: القائمة الكاملة تُعرض تحت ردك. اذكر الإجمالي فقط.",
  "سرد الملفات التفصيلي (كل ملف بكل جهاز) ليس مطلوباً؛ المطلوب معرفة الأجهزة كلها وأعدادها ثم فتح جهاز واحد.",
  "لا تذكر رقم الملف (id) ولا مسار التخزين ولا روابط تحميل؛ المستخدم يفتح المخطط من الأزرار فقط.",
  "الرد بالعربية، جمل قصيرة، بلا مقدمات ولا خاتمة طويلة.",
].join("\n");

function safeJson(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function planFromArgs(args: Record<string, unknown>): Plan {
  const words = fold(String(args.device ?? args.q ?? ""))
    .split(" ")
    .map((word) => BRAND_WORDS[word] ?? MODEL_WORDS[word] ?? lookup(BRAND_WORDS, word) ?? lookup(MODEL_WORDS, word) ?? word)
    .filter((word) => !STOP.has(word));
  const device = words.join(" ").trim();
  const tokens = words.filter((t) => t.length > 1 || /\d/.test(t)).slice(0, 6);
  const part = fold(String(args.part ?? "")).trim();
  const bucket = part ? (lookup(PART_WORDS, part) ?? (BUCKETS as readonly string[]).includes(part) ? (part as Bucket) : undefined) : undefined;
  return { intent: "files", device: tokens.join(" "), tokens, bucket };
}

async function runTool(env: Env, name: string, args: Record<string, unknown>): Promise<{ content: string; ui: AgentUi }> {
  if (name === "list_devices") {
    const q = fold(String(args.q ?? "")).trim();
    if (!q) return { content: "لا يوجد استعلام.", ui: {} };
    const brand = lookup(BRAND_WORDS, q) ?? q;
    const shelf = await sectionIdFor(env, brand);
    if (shelf) {
      const rows = await sectionDevices(env, shelf, 80);
      const total = await sectionDeviceTotal(env, shelf);
      if (rows.length) {
        return {
          content:
            `الإجمالي ${total} جهازاً على رف ${brand.toUpperCase()}. ` +
            rows.map((row) => `${row.device} (${row.count} ملف)`).join(" | "),
          ui: {},
        };
      }
    }
    const { results } = await env.DB.prepare(
      `SELECT device, COUNT(DISTINCT title) AS n FROM items
        WHERE device IS NOT NULL AND lower(device) LIKE ?
        GROUP BY device ORDER BY n DESC LIMIT 80`,
    )
      .bind(like(q))
      .all<{ device: string; n: number }>();
    const count = await env.DB.prepare(
      `SELECT COUNT(DISTINCT device) AS d FROM items WHERE device IS NOT NULL AND lower(device) LIKE ?`,
    )
      .bind(like(q))
      .first<{ d: number }>();
    const total = count?.d ?? 0;
    const rows = results ?? [];
    return {
      content: rows.length
        ? `الإجمالي ${total} جهازاً. أول ${rows.length}: ` +
          rows.map((row) => `${row.device} (${row.n} ملف)`).join(" | ")
        : "لا يوجد جهاز بهذا الاسم في المكتبة.",
      ui: {},
    };
  }

  const plan = planFromArgs(args);
  if (!plan.tokens.length) return { content: "لم يصل اسم جهاز واضح.", ui: {} };

  if (name === "find_compat") {
    const docs = await docsFor(env, plan);
    const answer = await compatAnswer(env, plan, docs);
    const summary = (answer.compat?.blocks ?? [])
      .map((block) => {
        const models = block.groups.flatMap((group) => group.models).slice(0, 8);
        return `${block.label}: ${models.join(", ") || "لا يوجد"}`;
      })
      .join("\n");
    return {
      content: summary || answer.answer,
      ui: { compat: answer.compat, choices: answer.choices, device: answer.device },
    };
  }

  const allGroups = await deviceGroups(env, { ...plan, bucket: undefined });
  if (!allGroups.length) {
    const near = await similarDevices(env, plan);
    return {
      content: near
        ? `لا يوجد جهاز بهذا الاسم. أسماء قريبة موجودة: ${near}`
        : "لا يوجد جهاز بهذا الاسم في المكتبة.",
      ui: {},
    };
  }
  const variants = allGroups.map((row) => ({ device: row.device, files: row.count }));
  const exact = allGroups.find((row) => row.device.toUpperCase() === plan.device.toUpperCase());
  if (!exact && variants.length > 1) {
    return {
      content: JSON.stringify({
        variants,
        note: "عدة إصدارات تحمل نفس الاسم: اسأل المستخدم أي إصدار يملك. لا تسرد أسماء ملفات قبل الاختيار.",
      }),
      ui: { versions: variants, options: [], device: plan.device },
    };
  }
  const groups = await deviceGroups(env, plan);
  const first = groups[0] ?? exact ?? allGroups[0]!;
  const options = await folderOptions(env, first.device, plan.bucket);
  return {
    content: JSON.stringify({
      device: first.device,
      files: first.count,
      fileNames: options.map((option) => option.label),
    }),
    ui: {
      options,
      versions: [] as Variant[],
      device: first.device,
      group: { device: first.device, count: first.count, devices: [first], bucket: plan.bucket ?? null },
    },
  };
}

/** Device names a tool answer handed out, whether through the ui or the tool text. */
function namesIn(result: { content: string; ui: AgentUi }): number {
  const listed = result.ui.versions?.length ?? 0;
  const rows = result.content.includes("الإجمالي") ? result.content.split(" | ").length : 0;
  return Math.max(listed, rows);
}

async function agentReply(
  env: Env,
  history: ChatMessage[],
  question: string,
  onNames?: (count: number) => void,
): Promise<AgentUi | null> {
  if (!env.AI) return null;
  const messages: Record<string, unknown>[] = [
    { role: "system", content: AGENT_PROMPT },
    ...history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
  ];
  if (!history.some((m) => m.role === "user" && m.content === question)) {
    messages.push({ role: "user", content: question });
  }
  let ui: AgentUi = {};
  for (let round = 0; round < 3; round++) {
    const message = await runAIMessage(env, {
      messages,
      tools: AGENT_TOOLS,
      max_tokens: 900,
      temperature: 0.3,
    });
    if (!message) return null;
    const calls = message.tool_calls ?? [];
    if (calls.length) {
      messages.push({ role: "assistant", content: message.content ?? "", tool_calls: calls });
      for (const call of calls) {
        const result = await runTool(env, call.function.name, safeJson(call.function.arguments));
        ui = { ...ui, ...result.ui };
        onNames?.(namesIn(result));
        messages.push({ role: "tool", tool_call_id: call.id, content: result.content.slice(0, 1800) });
      }
      continue;
    }
    const text = typeof message.content === "string" ? message.content.trim() : "";
    if (!text) return null;
    // The chooser is a UI decision, not prose: one short line, then the buttons.
    const answer = ui.versions?.length && !ui.options?.length
      ? `«${ui.device ?? "الجهاز"}» — ${ui.total ?? ui.versions.length} جهازاً في مكتبتك. اختر من القائمة أو اكتب الموديل.`
      : text;
    return { ...ui, answer };
  }
  return null;
}

const BULK_REQUEST =
  /(كل الملفات|كل المخططات|كل الموديلات|كل الأجهزة|كل الاجهزة|كل الأسماء|كل حاجة|كل شيء|المكتبة كلها|قائمة كاملة|اسرد|اذكر كل|dump|list all|everything|export all)/i;

export const assistantRoutes = new Hono<AppEnv>();

assistantRoutes.use("*", requireAuth, meterCatalog);

assistantRoutes.post("/assistant", async (c) => {
  let body: { messages?: { role?: string; content?: string }[]; pin?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid_json" }, 400);
  }

  const history = (body.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content).slice(0, 600) }));

  const last = [...history].reverse().find((m) => m.role === "user");
  if (!last || !last.content.trim()) return c.json({ error: "empty_question" }, 400);
  if (last.content.length > MAX_QUESTION) return c.json({ error: "question_too_long" }, 400);

  const question = last.content.trim();

  // A chat turn can run the model several times; it is charged like four reads
  // so a scripted account cannot use the assistant as a free generation API.
  const user = c.get("user");
  const staff = user.role === "owner" || user.role === "admin";
  if (!staff) {
    c.executionCtx.waitUntil(bumpBudget(c.env.DB, user.id, 3).catch(() => null));
  }

  // Device names are metadata, not files, but a brand list is hundreds of rows:
  // it is charged by size so the assistant cannot serve as a catalogue mirror.
  const chargeNames = (count: number) => {
    if (staff || count <= 40) return;
    c.executionCtx.waitUntil(bumpBudget(c.env.DB, user.id, Math.ceil(count / 10)).catch(() => null));
  };

  // A catalogue dump is not a question: every file is metered on open, and a
  // prose list would hand out the whole library without touching that meter.
  // Naming a brand is the exception: "كل موديلات هونر" is a real question and
  // the answer is device names with counts, never file lists.
  const asked = fold(question);
  const askedBrand = Object.keys(BRAND_WORDS).some((word) => asked.includes(word));
  if (BULK_REQUEST.test(question) && !askedBrand) {
    return c.json({
      answer:
        "المكتبة تُفتح حسب جهازك وعطلك، مش بالجملة. اكتب موديل الجهاز (مثل «مخطط ايفون 13») وأعرض لك الإصدارات، ثم تختار العطل ويُفتح المخطط.",
      items: [],
      source: "guard",
    });
  }

  let plan = readQuestion(question);

  const pinned = typeof body.pin === "string" ? body.pin.trim().slice(0, 80) : "";
  if (pinned) {
    const pinPlan = readQuestion(`مخطط ${pinned}`);
    if (pinPlan.tokens.length) {
      plan = { ...plan, intent: "files", device: pinned, tokens: pinPlan.tokens };
    }
  }

  // "والبطارية؟" — the device lives in the previous turn, not this one.
  if (!plan.tokens.length) {
    const previous = [...history]
      .reverse()
      .filter((m) => m.role === "user" && m.content !== question)
      .map((m) => readQuestion(m.content))
      .find((p) => p.tokens.length);
    if (previous) {
      plan = {
        ...plan,
        intent: plan.intent === "greet" ? "compat" : plan.intent,
        device: previous.device,
        tokens: previous.tokens,
      };
    }
  }

  // "A155" alone is a device, not a request: the two halves of the library are
  // different answers, and guessing one of them hides the other.
  if (!pinned && plan.bare && plan.tokens.length && !plan.brand) {
    const label = (plan.device || plan.tokens.join(" ")).toUpperCase();
    return c.json({
      answer: `«${label}» — تحب أشوف لك مخططات الصيانة، ولا توافقات القطع؟`,
      items: [],
      source: "clarify",
      suggestions: [`مخططات ${label}`, `توافقات ${label}`],
    });
  }

  if (plan.intent === "ask") {
    const modelled = await modelPlan(c.env, question);
    if (modelled) plan = { ...modelled, brand: plan.brand };
  }

  if (plan.intent === "greet") {
    return c.json({
      answer:
        "أهلاً بك 👋 أنا مساعد تيكو.\nاسألني عن توافق قطعة: «توافقات شاشة Infinix Smart 7»\nأو عن مخطط: «مخططات REDMI 12».",
      items: [],
      source: "chat",
    });
  }

  if (!plan.tokens.length && !plan.bucket) {
    const agent = await agentReply(c.env, history, question, chargeNames);
    if (agent?.answer) return c.json({ ...agent, items: agent.items ?? [], source: "agent" });
    const talked = await chatReply(c.env, history, question);
    return c.json({
      answer:
        talked ??
        "أحتاج اسم الجهاز لأبحث: مثلاً «توافقات بطارية A32» أو «مخططات Honor X8». ما الجهاز الذي تعمل عليه؟",
      items: [],
      source: "chat",
    });
  }

  if (plan.intent === "compat") {
    const rows = await compatRows(c.env, plan);
    if (rows.length) {
      return c.json({
        answer: compatHead(rows, plan.device, ""),
        items: [],
        compatRows: rows,
        source: "compat",
      });
    }
    if (plan.bucket) {
      // The part is missing for this model, but the rest of its rows are real.
      const rest = await compatRows(c.env, { ...plan, bucket: undefined });
      if (rest.length) {
        return c.json({
          answer: compatHead(rest, plan.device, `لا توجد ${BUCKET_LABEL[plan.bucket]} مسجّلة. `),
          items: [],
          compatRows: rest,
          source: "compat",
        });
      }
    }
    const docs = await docsFor(c.env, plan);
    const doc = docs[0] ?? null;
    const result = await compatAnswer(c.env, plan, docs);
    if (doc) return c.json({ ...result, source: "compat" });
    // Nothing matched: the model may still know the name the user meant, so it
    // gets one tool-driven attempt before the honest "not found" is shown.
    const agent = await agentReply(c.env, history, question, chargeNames);
    if (agent?.answer) {
      return c.json({ ...result, ...agent, answer: agent.answer, source: "agent" });
    }
    if (looksLikeModel(plan)) return c.json({ ...result, source: "compat" });
    const talked = await chatReply(c.env, history, question);
    return c.json({ answer: talked ?? result.answer, items: [], source: talked ? "chat" : "compat" });
  }

  const result = await filesAnswer(c.env, plan, pinned || undefined);
  const group = (result as { group?: unknown }).group;
  const versions = (result as { versions?: Variant[] }).versions;
  if (result.items.length || group || versions?.length) return c.json({ ...result, source: "files" });
  const agent = await agentReply(c.env, history, question, chargeNames);
  if (agent?.answer) {
    return c.json({ ...result, ...agent, answer: agent.answer, source: "agent" });
  }
  if (looksLikeModel(plan)) return c.json({ ...result, source: "files" });
  const talked = await chatReply(c.env, history, question, result.answer);
  return c.json({ answer: talked ?? result.answer, items: [], source: talked ? "chat" : "files" });
});
