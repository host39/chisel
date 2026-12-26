import { type Memory, memoryPlace } from "@rsauth/vault";
import { API_ADDRESS } from "@web/config";

const memory = new Map<string, string>();
const failed = new Set<string>();

function load(key: string) {
  if (failed.has(key)) return memory.get(key);
  try {
    return window.localStorage?.getItem(key) ?? memory.get(key);
  } catch {
    return memory.get(key);
  }
}

function save(key: string, value?: string) {
  if (value === undefined) memory.delete(key);
  else memory.set(key, value);
  try {
    if (value === undefined) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    failed.delete(key);
  } catch {
    // The persistent value may be older than what we verified in this tab.
    failed.add(key);
  }
}

const place = (what: string, account: string) =>
  `chisel.${what}.${API_ADDRESS}.${account.toLowerCase()}`;

const sealedKey = (account: string) => place("sealed", account);
const consentKey = (account: string) => place("ai-notice", account);
const deviceKey = (account: string) => place("device", account);

// A locked vault is unverified. Its ID ties a later reset to this pending unlock.
const pendingKey = (account: string) => place("locked", account);

export function pendingUnlock(account: string) {
  return load(pendingKey(account));
}

export function requireUnlock(account: string, kid: string) {
  save(pendingKey(account), kid);
}

// A confirmed reset discards the old key, but creation still has to advance its epoch,
// even if the request is interrupted and another tab finishes it.
const resetKey = (account: string) => place("reset", account);

export function resetEpoch(account: string) {
  return Number(load(resetKey(account)) ?? 0);
}

export function forgetVault(account: string, epoch: number) {
  save(resetKey(account), String(Math.max(resetEpoch(account), epoch)));
  save(memoryPlace(API_ADDRESS, account));
  cancelClosing(account);
  save(grantKey(account));
  save(pendingKey(account));
  save(sealedKey(account));
}

/** The last checked vault, scoped by server and the name entered at sign-in. */
export function remembered(account: string): Memory {
  return readMemory(memoryPlace(API_ADDRESS, account));
}

function readMemory(key: string): Memory {
  const saved = load(key);
  if (saved === undefined) return null;
  const entry = JSON.parse(saved);
  if (
    !entry ||
    !["server", "only_my_devices"].includes(entry.access) ||
    !Number.isSafeInteger(entry.epoch) ||
    typeof entry.kid !== "string" ||
    typeof entry.verifier !== "string"
  )
    throw new Error("Couldn’t read this device’s vault history.");
  return entry;
}

export function remember(account: string, state: NonNullable<Memory>) {
  const key = memoryPlace(API_ADDRESS, account);
  const grant = uncertainGrant(account);
  if (pendingClose(account) || grant) {
    persist(key, JSON.stringify(state));
    cancelClosing(account);
    if (state.access === "server" || state.kid !== grant) save(grantKey(account));
  } else save(key, JSON.stringify(state));
  save(resetKey(account));
  save(pendingKey(account));
}

/** No entry for the current key means the pass can still be resumed here. */
export function finishedPass(account: string, kid: string): ReadonlySet<string> | undefined {
  const saved = load(sealedKey(account));
  // Older clients saved just the key ID after a pass with no unreadable records.
  if (saved === kid) return new Set();
  if (!saved?.startsWith("{")) return;
  const entry = JSON.parse(saved);
  if (!Array.isArray(entry.stuck) || !entry.stuck.every((id: unknown) => typeof id === "string"))
    throw new Error("Couldn’t read this device’s key change history.");
  if (entry.kid === kid) return new Set<string>(entry.stuck);
}

/** Record completion and the exceptions together, only after the pass finishes. */
export function finishPass(account: string, kid: string, stuck: ReadonlySet<string>) {
  const key = sealedKey(account);
  if (stuck.size) {
    try {
      persist(key, JSON.stringify({ kid, stuck: [...stuck] }));
      return;
    } catch {
      // If the list exceeded the quota, try the compact marker. Ask about every old-key item.
    }
  }
  save(key, kid);
}

/**
 * What the server knows this browser by after a sign-in with the password. Attempts that send it
 * have a lockout of their own, so a stranger who guesses can't lock the person out here. It opens
 * nothing and stays after signing out.
 */
export function deviceToken(account: string) {
  return load(deviceKey(account));
}
export function saveDevice(account: string, token: string) {
  save(deviceKey(account), token);
}

/** Whether this account was told what an AI request sends. */
export function aiNoticeRead(account: string) {
  return load(consentKey(account)) === "read";
}
export function saveAiNotice(account: string) {
  save(consentKey(account), "read");
}

// An interrupted access change must survive a reload. Stop before sending anything if it can't.
function persist(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
    if (window.localStorage.getItem(key) === value) {
      failed.delete(key);
      memory.set(key, value);
      return;
    }
  } catch {
    // Give the person a recovery action instead of exposing a browser exception.
  }
  throw new Error("Enable site storage before changing who can open your homes.");
}

const grantKey = (account: string) => place("grant", account);
const closingKey = (account: string) => place("closing", account);

export function markGrant(account: string, kid: string) {
  persist(grantKey(account), kid);
}

export function uncertainGrant(account: string) {
  return load(grantKey(account));
}

/** The locally verified target of a closing request whose reply may never arrive. */
export function markClosing(account: string, target: NonNullable<Memory>) {
  persist(closingKey(account), JSON.stringify(target));
}

export function pendingClose(account: string) {
  return readMemory(closingKey(account));
}

export function cancelClosing(account: string) {
  save(closingKey(account));
}
