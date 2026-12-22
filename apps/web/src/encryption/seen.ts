// The highest vault epoch this browser has read for an account. It shows when a server presents
// an older vault, or none, for an account that has one. The Android app keeps web storage off, so
// there it lasts until the app closes.
import { API_URL } from "@web/config";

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

const epochKey = (account: string) => `chisel.vault.${API_URL}.${account}`;
const consentKey = (account: string) => `chisel.ai-notice.${API_URL}.${account}`;

export function seenEpoch(account: string) {
  const epoch = Number(load(epochKey(account)));
  return Number.isSafeInteger(epoch) && epoch > 0 ? epoch : 0;
}
export function saveEpoch(account: string, epoch?: number) {
  save(epochKey(account), epoch?.toString());
}

/** Whether this account was told what an AI request sends. */
export function aiNoticeRead(account: string) {
  return load(consentKey(account)) === "read";
}
export function saveAiNotice(account: string) {
  save(consentKey(account), "read");
}
