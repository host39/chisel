// Security keys and passkeys that unlock encryption through the WebAuthn PRF extension.
// `@rsauth/vault` builds every option and reads every credential. The PRF output in a credential
// opens the vault, so nothing here sends or logs one.
import {
  type CreationOptionsJson,
  confirmSlot,
  type Header,
  isVaultError,
  type Keys,
  newPrfSalt,
  newSlotId,
  openWithSecurityKey,
  type RequestOptionsJson,
  readAsserted,
  readCreated,
  type Slot,
  securityKeyCreationOptions,
  securityKeyEvaluationOptions,
  securityKeyRequestOptions,
  securityKeySlot,
} from "@rsauth/vault";
import type { Account } from "@web/api/routes/auth";
import { isAndroidClient } from "@web/config";

/** WebAuthn Level 3 helpers that some browsers lack. */
type Helpers = {
  getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>;
  parseCreationOptionsFromJSON?: (options: unknown) => PublicKeyCredentialCreationOptions;
  parseRequestOptionsFromJSON?: (options: unknown) => PublicKeyCredentialRequestOptions;
};

const helpers = () => (window as { PublicKeyCredential?: Helpers }).PublicKeyCredential;
const site = () => window.location.hostname;

/** The Android app's web view has no WebAuthn, and an IP address cannot own a key. */
export async function keysWork() {
  const api = helpers();
  if (isAndroidClient || !api || !navigator.credentials) return false;
  if (site() !== "localhost" && !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(site())) return false;
  const known = await api.getClientCapabilities?.().catch(() => undefined);
  return known?.["extension:prf"] !== false;
}

/** The security keys made for this site. */
export function keysHere(slots: Slot[]) {
  return slots.filter((slot) => slot.kind === "security_key" && slot.rpId === site());
}

function bytes(base64url: string) {
  const text = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function creation(options: CreationOptionsJson): PublicKeyCredentialCreationOptions {
  const parsed = helpers()?.parseCreationOptionsFromJSON?.(options);
  if (parsed) return parsed;
  return {
    ...options,
    challenge: bytes(options.challenge),
    user: { ...options.user, id: bytes(options.user.id) },
    excludeCredentials: options.excludeCredentials.map(({ id }) => ({
      type: "public-key",
      id: bytes(id),
    })),
    extensions: {
      credProps: true,
      prf: { eval: { first: bytes(options.extensions.prf.eval.first) } },
    },
  };
}

function request(options: RequestOptionsJson): PublicKeyCredentialRequestOptions {
  const parsed = helpers()?.parseRequestOptionsFromJSON?.(options);
  if (parsed) return parsed;
  const salts = Object.entries(options.extensions.prf.evalByCredential);
  return {
    ...options,
    challenge: bytes(options.challenge),
    allowCredentials: options.allowCredentials.map(({ id }) => ({
      type: "public-key",
      id: bytes(id),
    })),
    extensions: {
      prf: {
        evalByCredential: Object.fromEntries(
          salts.map(([id, { first }]) => [id, { first: bytes(first) }])
        ),
      },
    },
  };
}

/** Browsers word their refusals badly, so they get ours. */
async function ask(prompt: () => Promise<Credential | null>) {
  try {
    return await prompt();
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError" || name === "AbortError")
      throw new Error("The key didn’t answer in time, or you canceled.");
    if (name === "InvalidStateError") throw new Error("This key already unlocks your homes.");
    throw new Error("This key couldn’t be used. Try again or use another one.");
  }
}

const read = (options: RequestOptionsJson) =>
  ask(() => navigator.credentials.get({ publicKey: request(options) }));

/** Registers a key and proves that it opens the vault. The key is touched twice. */
export async function makeKeySlot(keys: Keys, slots: Slot[], account: Account, label: string) {
  const salt = newPrfSalt();
  const setup = { rpId: site(), rpName: "Chisel", account: account.id, name: account.username };
  const options = securityKeyCreationOptions(setup, salt, slots);
  try {
    const { credentialId } = readCreated(
      await ask(() => navigator.credentials.create({ publicKey: creation(options) }))
    );
    // Some keys answer differently when they are made, so only a later answer counts.
    const { output } = readAsserted(
      await read(securityKeyEvaluationOptions(site(), credentialId, salt))
    );
    const slot = securityKeySlot(keys, newSlotId(), label, credentialId, salt, output, site());
    confirmSlot(keys, slot, { kind: "security_key", output });
    return slot;
  } catch (error) {
    if (isVaultError(error, "NoPrf"))
      throw new Error("This browser or key can’t unlock encryption. Try another one.");
    throw error;
  }
}

export async function unlockWithKey(header: Header, seen: number | null) {
  const options = securityKeyRequestOptions(site(), keysHere(header.slots));
  return openWithSecurityKey(header, await read(options), seen);
}
