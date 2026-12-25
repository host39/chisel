// The key vault of an encrypted account. RSAuth stores it and never sees what opens it.
import {
  authRoutes,
  vaultBodySchema,
  vaultNextBodySchema,
  vaultRetiredListBodySchema,
} from "@rsauth/contracts";
import type { Change, Disable, Header, NewVault, RetiredKey, Rotation } from "@rsauth/vault";
import { ApiError, apiFetch, request } from "@web/api/client";

/** `null` without a vault, `undefined` when this server has encryption switched off. */
export async function readVault(): Promise<Header | null | undefined> {
  try {
    return (await apiFetch(authRoutes.vault, vaultBodySchema)).data;
  } catch (error) {
    if (error instanceof ApiError && error.code === "VAULT_MISSING") return null;
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

export async function retiredKeys(): Promise<RetiredKey[]> {
  return (await apiFetch(authRoutes.vaultRetired, vaultRetiredListBodySchema)).items;
}

export async function nextEpoch() {
  return (await apiFetch(authRoutes.vaultNext, vaultNextBodySchema)).data.epoch;
}

export async function createVault(body: NewVault) {
  await request(authRoutes.vault, undefined, { method: "POST", body });
}

export async function changeVault(body: Change) {
  await request(authRoutes.vault, undefined, { method: "PATCH", body });
}

export async function rotateVault(body: Rotation) {
  await request(authRoutes.rotateVault, undefined, { method: "POST", body });
}

// Chisel's own routes for the end: both refuse until every home is written back.

/** Whether the server would accept `disableVault`. Ask before the end is signed. */
export async function checkDisable() {
  await request("/encrypted/disable");
}

export async function disableVault(body: Disable) {
  await request("/encrypted/disable", undefined, { method: "POST", body });
}

export async function slotUsed(id: string) {
  await request(authRoutes.vaultSlotUsed(id), undefined, { method: "POST" });
}
