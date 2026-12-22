// Moves whole homes between plaintext and sealed. Each step can stop at any point and starts
// again from what the server holds, on this device or another one.
import type { HomePart } from "@chisel/contracts";
import { type Envelope, type Keys, keyId } from "@rsauth/vault";
import { ApiError } from "@web/api/client";
import { roomPhoto } from "@web/api/routes/design";
import {
  cancelEnding,
  encryptedState,
  finishPlainHome,
  plainHome,
  putRecord,
  readRecords,
  recordFile,
  restorePart,
  setEnding,
} from "@web/api/routes/encrypted";
import { fetchPhoto } from "@web/api/routes/photos";
import { toBase64 } from "@web/encryption/bytes";
import { type Head, openPart, openPicture, sealPart, sealPicture } from "@web/encryption/records";
import type { Session } from "@web/encryption/session";
import type { Entry, Store } from "@web/encryption/store";
import { log } from "@web/logging";

export type Step = (done: number, total: number) => void;

/** Another device was faster. What it did is read again afterwards. */
function unlessChanged(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== "RECORD_CHANGED") throw error;
}

async function plainPicture(home: string, id: string, { kind, value }: HomePart) {
  const { signal } = new AbortController();
  if (kind === "photo") return fetchPhoto(home, id, signal);
  if (kind !== "view") return undefined;
  const picture = await roomPhoto(home, value.option, value, signal, false);
  if (!picture) throw new Error("web.encryption.view.missing");
  return picture;
}

/** Seals the homes that are still in plaintext, after encryption was turned on. */
export async function sealHomes({ keys }: Session, step: Step) {
  const { homes, records } = await encryptedState();
  const sealed = new Set(records.map(({ id }) => id));
  for (const [index, home] of homes.entries()) {
    step(index, homes.length);
    const parts = await plainHome(home).catch((error: unknown) => {
      // Another device was faster.
      if (error instanceof ApiError && error.status === 404) return [];
      throw error;
    });
    for (const { id, copy } of parts) {
      if (sealed.has(id)) continue;
      const picture = await plainPicture(home, id, copy);
      await putRecord(id, {
        home,
        kind: copy.kind,
        version: 0,
        envelope: sealPart(keys, { id, home, version: 1 }, copy),
        file: picture ? await sealPicture(keys, id, picture) : null,
      }).catch(unlessChanged);
    }
    // The server checks that every part arrived before it deletes the plaintext.
    await finishPlainHome(home);
  }
}

/**
 * What the server holds without the current key: homes in plaintext, and the ids of records with an
 * earlier key. Once everything was sealed, only a restored backup or a server that lies has any.
 */
export async function findUnsealed({ keys }: Pick<Session, "keys">) {
  const { homes, records } = await encryptedState();
  const current = keyId(keys);
  const stale = records.filter(({ kid }) => kid !== current).map(({ id }) => id);
  return { homes, stale };
}

/** Seals records again that still have a replaced key. Returns those that no key opens. */
export async function resealRecords(session: Session, step: Step) {
  const stuck = new Set<string>();
  const current = keyId(session.keys);
  const stale = async () =>
    (await encryptedState()).records.filter(({ id, kid }) => kid !== current && !stuck.has(id));
  let waiting = await stale();
  if (!waiting.length) return stuck;
  const keys = await session.allKeys();
  const total = waiting.length;
  while (waiting.length) {
    for (const [index, record] of waiting.entries()) {
      step(total - waiting.length + index, total);
      if (!(await reseal(session.keys, keys, record))) stuck.add(record.id);
    }
    // Another device may have changed one meanwhile.
    waiting = await stale();
  }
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

/** Two devices can make the same photo at once. The plaintext tables hold one of them. */
function surplusViews(store: Store) {
  const options = new Set(store.all("option").map(({ id }) => id));
  const taken = new Set<string>();
  return store
    .all("view")
    .sort((one, two) => two.value.created.localeCompare(one.value.created))
    .filter(({ value: { option, room, side } }) => {
      const place = [option, room, side].join();
      if (!options.has(option) || taken.has(place)) return true;
      taken.add(place);
      return false;
    });
}

/** Options after the ones they follow. */
function byParent(options: Entry<"option">[]) {
  const ids = new Set(options.map(({ id }) => id));
  const sorted: Entry<"option">[] = [];
  const done = new Set<string>();
  let waiting = options.map((option) =>
    option.value.parent && !ids.has(option.value.parent)
      ? { ...option, value: { ...option.value, parent: null } }
      : option
  );
  while (waiting.length) {
    const ready = waiting.filter(({ value }) => !value.parent || done.has(value.parent));
    if (!ready.length) throw new Error("web.encryption.options.circular");
    for (const option of ready) done.add(option.id);
    sorted.push(...ready);
    waiting = waiting.filter(({ id }) => !done.has(id));
  }
  return sorted;
}

/** Writes every home back in plaintext. The sealed records and the vault stay until the end. */
export async function restoreHomes(store: Store, step: Step) {
  await store.refresh();
  if (!(await encryptedState()).ending) {
    for (const { id } of surplusViews(store)) await store.drop(id);
    await setEnding(false);
    await store.refresh();
  }
  if (store.damaged.length || surplusViews(store).length) {
    await cancelEnding();
    throw new Error(
      store.damaged.length
        ? "Some saved items don’t open. Delete them in Your Homes first, then turn encryption off."
        : "Another device is making changes. Wait for it, then try again."
    );
  }
  const homes = store.all("home");
  for (const [index, home] of homes.entries()) {
    step(index, homes.length);
    await restoreHome(store, home);
  }
  await setEnding(true);
}

async function restoreHome(store: Store, home: Entry<"home">) {
  const write = async ({ id, kind, value }: Entry) => {
    const picture = kind === "photo" || kind === "view" ? await store.picture(id) : undefined;
    const copy = { kind, value } as HomePart;
    await restorePart(home.id, id, copy, picture ? await toBase64(picture) : null);
  };
  await write(home);
  for (const option of byParent(store.all("option", home.id))) await write(option);
  const photos = store
    .all("photo", home.id)
    .sort((one, two) => two.value.created.localeCompare(one.value.created));
  // Two devices can add a plan at once. A home in plaintext has one, so the older one becomes a
  // reference photo.
  const plan = photos.find(({ value }) => value.purpose === "plan");
  for (const photo of photos) {
    const spare = photo.value.purpose === "plan" && photo !== plan;
    await write(spare ? { ...photo, value: { ...photo.value, purpose: "reference" } } : photo);
  }
  for (const view of store.all("view", home.id)) await write(view);
}
