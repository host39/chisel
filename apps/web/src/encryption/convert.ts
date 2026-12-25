// After a rotation, resume unfinished records on any device.
import { type Envelope, type Keys, keyId } from "@rsauth/vault";
import { ApiError } from "@web/api/client";
import { encryptedState, putRecord, readRecords, recordFile } from "@web/api/routes/encrypted";
import { type Head, openPart, openPicture, sealPart, sealPicture } from "@web/encryption/records";
import type { Session } from "@web/encryption/session";
import { log } from "@web/logging";

export type Step = (done: number, total: number) => void;

/** Another device was faster. What it did is read again afterwards. */
function unlessChanged(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== "RECORD_CHANGED") throw error;
}

export async function findUnsealed({ keys }: Pick<Session, "keys">) {
  const { records } = await encryptedState();
  const current = keyId(keys);
  return records.filter(({ kid }) => kid !== current);
}

/** One pass per opening. Leave any still-stale records for inspection. */
export async function resealRecords(session: Session, step: Step) {
  const waiting = await findUnsealed(session);
  const stuck = new Set<string>();
  if (!waiting.length) return stuck;
  const keys = await session.allKeys();
  for (const [index, record] of waiting.entries()) {
    step(index, waiting.length);
    if (!(await reseal(session.keys, keys, record))) stuck.add(record.id);
  }
  for (const record of await findUnsealed(session)) stuck.add(record.id);
  return stuck;
}

/** False when the record does not open. */
async function reseal(current: Keys, keys: Map<string, Keys>, { id, home, kind }: Head) {
  const [record] = await readRecords([id]);
  if (!record || record.envelope.kid === keyId(current)) return true;
  const head = { id, home, kind, version: record.version };
  const file = kind === "photo" || kind === "view" ? await recordFile(id) : undefined;
  const opened = await open(keys.get(record.envelope.kid), head, record.envelope, file);
  if (!opened) return false;
  await putRecord(id, {
    home,
    kind,
    version: head.version,
    envelope: sealPart(current, { ...head, version: head.version + 1 }, opened.part),
    file: opened.picture ? await sealPicture(current, id, opened.picture) : null,
  }).catch(unlessChanged);
  return true;
}

async function open(keys: Keys | undefined, head: Head, envelope: Envelope, file?: Blob) {
  if (!keys) return undefined;
  try {
    const picture = file && (await openPicture(keys, head.id, head.kind, file));
    return { part: openPart(keys, head, envelope), picture };
  } catch {
    log("warn", "web.encryption.record.damaged", { id: head.id, kind: head.kind });
    return undefined;
  }
}
