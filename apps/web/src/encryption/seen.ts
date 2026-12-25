// What this browser remembers about an account.
//
// The highest vault epoch it has read for an account. It shows when a server presents
// an older vault, or none, for an account that has one. Accounts go by the name that the person
// typed, because the server chooses the id.
import { API_STORAGE_SCOPE } from "@web/config";

const memory = new Map<string, string>();

function load(key: string) {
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
    if (value === undefined) window.localStorage?.removeItem(key);
    else window.localStorage?.setItem(key, value);
  } catch {
    // It still holds until the page closes.
  }
}

const place = (what: string, account: string) =>
  `chisel.${what}.${API_STORAGE_SCOPE}.${account.toLowerCase()}`;
const epochKey = (account: string) => place("vault", account);
const sealedKey = (account: string) => place("sealed", account);
const consentKey = (account: string) => place("ai-notice", account);
const deviceKey = (account: string) => place("device", account);
/** Set once any account of this server was encrypted. */
const serverKey = `chisel.encrypted.${API_STORAGE_SCOPE}`;

/** Below zero once encryption was turned off with proof, so that no vault is an answer to believe. */
export function seenEpoch(account: string) {
  const epoch = Number(load(epochKey(account)));
  return Number.isSafeInteger(epoch) ? epoch : 0;
}
export function saveEpoch(account: string, epoch?: number) {
  save(epochKey(account), epoch?.toString());
  if (epoch) save(serverKey, "yes");
}

/** Whether an account of this server was encrypted, for a server that asks nobody to sign in. */
export function sawEncryption() {
  return load(serverKey) === "yes";
}
export function forgetEncryption() {
  save(serverKey);
}

/** The key that everything of this account was sealed with when this device last looked. */
export function sealedWith(account: string) {
  return load(sealedKey(account));
}
export function saveSealed(account: string, kid?: string) {
  save(sealedKey(account), kid);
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
