// RSAuth owns vault storage and the server slot.
import {
  authRoutes,
  openVaultBodySchema,
  sharingBodySchema,
  sharingGroupListBodySchema,
  startOverRequestSchema,
  vaultBodySchema,
  vaultNextBodySchema,
  vaultRetiredListBodySchema,
  vaultServerBodySchema,
} from "@rsauth/contracts";
import type { Change, Header, NewVault, RetiredKey, Rotation } from "@rsauth/vault";
import { ApiError, apiFetch, request } from "@web/api/client";

export async function readVault(): Promise<Header | null> {
  try {
    const { data } = await apiFetch(authRoutes.vault, vaultBodySchema);
    // The response omits an empty server wrap. The vault adapter expects an empty string.
    const slots = data.slots.map((slot) => {
      if (slot.kind !== "server" && !slot.wrap) throw new Error("Missing unlock method.");
      return { ...slot, wrap: slot.wrap ?? "" };
    });
    return { ...data, slots };
  } catch (error) {
    if (error instanceof ApiError && error.code === "VAULT_MISSING") return null;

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

export async function startOver(kid: string) {
  const body = startOverRequestSchema.parse({ kid });
  const result = await request(authRoutes.startOver, undefined, { method: "POST", body });
  if (result.status !== 204) throw new Error("Couldn’t confirm the reset. Sign in again.");
}

export async function changeVault(body: Change) {
  await request(authRoutes.vault, undefined, { method: "PATCH", body });
}

export async function rotateVault(body: Rotation) {
  await request(authRoutes.rotateVault, undefined, { method: "POST", body });
}

export async function serverKey() {
  return (await apiFetch(authRoutes.vaultServer, vaultServerBodySchema)).data.publicKey;
}

export async function openVault(deviceKey: string) {
  return (
    await apiFetch(authRoutes.openVault, openVaultBodySchema, undefined, {
      method: "POST",
      body: { deviceKey },
    })
  ).data;
}

export async function repairVault(body: { proof: string; serverKey: string }) {
  await request(authRoutes.vaultServer, undefined, { method: "PUT", body });
}

export async function sharing() {
  return (await apiFetch(authRoutes.sharing, sharingBodySchema)).data;
}

export async function ensureNoGroups() {
  // Chisel does not yet create groups or renew their keys.
  const groups = await apiFetch(authRoutes.sharingGroups, sharingGroupListBodySchema);
  if (groups.items.length)
    throw new Error("Leave shared groups before switching to device-only access.");
}

export async function slotUsed(id: string) {
  await request(authRoutes.vaultSlotUsed(id), undefined, { method: "POST" });
}
