import { CONTRIBUTION_DATES, contributionInput, ContributionError, type ContributionInput, type PublicContribution } from "../app/contribution-logic.js";

export type StoredContribution = ContributionInput & { schema: 1; recordKind: "event"; id: string; revision: number; status: "pending" | "approved" | "not-used"; createdAt: string; updatedAt: string; lastActionId?: string; titleEn?: string; excerptEn?: string };
type Version<T> = { value: T; etag: string };
type PublicationIndex = { schema: 1; entries: Record<string, { revision: number; item: PublicContribution | null }> };
export type ContributionStore = {
  read<T>(path: string): Promise<Version<T> | null>;
  create(path: string, value: unknown): Promise<boolean>;
  replace(path: string, value: unknown, etag: string): Promise<boolean>;
  list<T>(prefix: string): Promise<T[]>;
};
const PREFIX = "contributions/v1/records/", INDEX = "contributions/v1/public.json";
function recordPath(id: string) { if (!/^[a-f0-9-]{20,80}$/i.test(id)) throw new ContributionError(400, "invalid_id"); return `${PREFIX}${id}.json`; }
export function publicContribution(record: StoredContribution): PublicContribution {
  return { id: record.id, revision: record.revision, date: record.date, url: record.url, title: record.title, excerpt: record.excerpt, name: record.name, createdAt: record.createdAt, ...(record.titleEn ? { titleEn: record.titleEn } : {}), ...(record.excerptEn ? { excerptEn: record.excerptEn } : {}) };
}
export function createContributionService(store: ContributionStore, now = () => new Date().toISOString()) {
  async function index() {
    let found = await store.read<PublicationIndex>(INDEX);
    if (!found) { await store.create(INDEX, { schema: 1, entries: {} }); found = await store.read<PublicationIndex>(INDEX); }
    if (!found || found.value.schema !== 1 || !found.value.entries || typeof found.value.entries !== "object") throw new ContributionError(503, "publication_unconfirmed");
    return found;
  }
  async function sync(record: StoredContribution) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const current = await index(), existing = current.value.entries[record.id];
      if (existing && existing.revision > record.revision) throw new ContributionError(409, "review_conflict");
      const entry = { revision: record.revision, item: record.status === "approved" ? publicContribution(record) : null };
      if (existing && JSON.stringify(existing) === JSON.stringify(entry)) break;
      const next = { ...current.value, entries: { ...current.value.entries, [record.id]: entry } };
      if (await store.replace(INDEX, next, current.etag)) break;
      if (attempt === 7) throw new ContributionError(503, "publication_unconfirmed");
    }
    const [latest, visible] = await Promise.all([store.read<StoredContribution>(recordPath(record.id)), index()]);
    if (latest?.value.revision !== record.revision) throw new ContributionError(409, "review_conflict");
    const entry = visible.value.entries[record.id];
    if (!entry || entry.revision !== record.revision || JSON.stringify(entry.item) !== JSON.stringify(record.status === "approved" ? publicContribution(record) : null)) throw new ContributionError(503, "publication_unconfirmed");
    return { confirmed: true, publicPath: record.status === "approved" ? `/?day=${record.date}&publication=${record.id}-${record.revision}#week-contributions` : null };
  }
  return {
    async submit(id: string, input: Record<string, unknown>) {
      const path = recordPath(id), fields = contributionInput(input);
      const createdAt = now();
      const record: StoredContribution = { ...fields, schema: 1, recordKind: "event", id, revision: 1, status: "pending", createdAt, updatedAt: createdAt };
      const previous = await store.read<StoredContribution>(path);
      if (previous || !await store.create(path, record)) {
        const existing = previous || await store.read<StoredContribution>(path);
        if (!existing || existing.value.participantKey !== fields.participantKey || ["date", "url", "title", "excerpt", "name"].some(key => existing.value[key as keyof ContributionInput] !== fields[key as keyof ContributionInput])) throw new ContributionError(409, "submission_conflict");
        return { id, createdAt: existing.value.createdAt, accepted: true, duplicate: true };
      }
      return { id, createdAt, accepted: true, duplicate: false };
    },
    async publicList() {
      const found = await store.read<PublicationIndex>(INDEX);
      if (!found) return { items: [] as PublicContribution[], version: "empty" };
      if (found.value.schema !== 1 || !found.value.entries) throw new ContributionError(503, "unavailable");
      return { version: found.etag, items: Object.values(found.value.entries).flatMap(entry => entry.item ? [entry.item] : []).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) };
    },
    async reviewList() {
      const [records, published] = await Promise.all([store.list<StoredContribution>(PREFIX), store.read<PublicationIndex>(INDEX)]);
      return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(record => {
        const entry = published?.value.entries?.[record.id];
        const confirmed = record.status === "pending" || Boolean(entry && entry.revision === record.revision && (record.status === "approved" ? entry.item && JSON.stringify(entry.item) === JSON.stringify(publicContribution(record)) : !entry.item));
        return { ...publicContribution(record), status: record.status, confirmed };
      });
    },
    async review(input: Record<string, unknown>) {
      const id = typeof input.id === "string" ? input.id : "", path = recordPath(id), current = await store.read<StoredContribution>(path);
      if (!current) throw new ContributionError(404, "not_found");
      const action = input.action;
      if (action !== "approve" && action !== "decline") throw new ContributionError(400, "invalid_action");
      const actionId = typeof input.actionId === "string" && /^[a-f0-9-]{20,80}$/i.test(input.actionId) ? input.actionId : "";
      if (!actionId || !Number.isSafeInteger(input.expectedRevision)) throw new ContributionError(400, "invalid_action");
      let record = current.value;
      if (record.lastActionId !== actionId) {
        if (record.revision !== input.expectedRevision) throw new ContributionError(409, "review_conflict");
        const fields = action === "approve" ? contributionInput({ ...record, ...input }) : record;
        const titleEn = typeof input.titleEn === "string" ? input.titleEn.trim() : record.titleEn;
        const excerptEn = typeof input.excerptEn === "string" ? input.excerptEn.trim() : record.excerptEn;
        if ((titleEn?.length || 0) > 160 || (excerptEn?.length || 0) > 500 || !CONTRIBUTION_DATES.includes(fields.date)) throw new ContributionError(400, "invalid_fields");
        record = { ...record, ...fields, titleEn, excerptEn, revision: record.revision + 1, status: action === "approve" ? "approved" : "not-used", lastActionId: actionId, updatedAt: now() };
        if (!await store.replace(path, record, current.etag)) throw new ContributionError(409, "review_conflict");
      } else if ((action === "approve") !== (record.status === "approved")) throw new ContributionError(409, "review_conflict");
      const receipt = await sync(record);
      return { item: publicContribution(record), status: record.status, ...receipt };
    },
    async ownRecords(key: string) { return (await store.list<StoredContribution>(PREFIX)).filter(record => record.participantKey === key); },
  };
}
