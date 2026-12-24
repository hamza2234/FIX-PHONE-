import {
  emptyUsage,
  evaluate,
  releaseStream,
  rollover,
  type QuotaDecision,
  type QuotaPolicy,
  type QuotaRequest,
  type UsageSnapshot,
} from "../lib/quota";

const STORAGE_KEY = "usage";

interface ReserveBody {
  op: "reserve";
  day: string;
  policy: QuotaPolicy;
  request: QuotaRequest;
}

interface ReleaseBody {
  op: "release";
  day: string;
}

interface SnapshotBody {
  op: "snapshot";
}

type Body = ReserveBody | ReleaseBody | SnapshotBody;

export class QuotaObject implements DurableObject {
  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const body = (await request.json()) as Body;

    if (body.op === "reserve") {
      const stored = await this.state.storage.get<UsageSnapshot>(STORAGE_KEY);
      const usage = stored ?? emptyUsage(body.day);
      const decision = evaluate(body.policy, usage, body.request, body.day);
      if (decision.allow) {
        await this.state.storage.put(STORAGE_KEY, decision.usage);
      }
      return json(decision);
    }

    if (body.op === "release") {
      const stored = await this.state.storage.get<UsageSnapshot>(STORAGE_KEY);
      const usage = releaseStream(stored ?? emptyUsage(body.day), body.day);
      await this.state.storage.put(STORAGE_KEY, usage);
      return json({ ok: true, usage });
    }

    const stored = await this.state.storage.get<UsageSnapshot>(STORAGE_KEY);
    return json({ usage: rollover(stored ?? emptyUsage(""), "") });
  }
}

function json(data: QuotaDecision | { ok: true; usage: UsageSnapshot } | { usage: UsageSnapshot }) {
  return new Response(JSON.stringify(data), {
    headers: { "content-type": "application/json" },
  });
}
