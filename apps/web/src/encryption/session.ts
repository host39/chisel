import {
  DeviceKey,
  type Edit,
  findPasswordSlot,
  generateIdentity,
  generateKeys,
  type Header,
  isVaultError,
  type Keys,
  keyId,
  loadVault,
  type Memory,
  newSlotId,
  onlyMyDevices,
  open,
  openRetired,
  openSharing,
  passphraseSlot,
  passwordSlot,
  type RetiredKey,
  recoverySlot,
  repair,
  rotate,
  type Secret,
  standing,
  change as vaultChange,
  createVault as vaultCreate,
} from "@rsauth/vault";
import { type KeptKeys, keepUnlocked } from "@rsauth/vault/kept";
import { ApiError } from "@web/api/client";
import type { Account } from "@web/api/routes/auth";
import {
  changeVault,
  createVault,
  ensureNoGroups,
  nextEpoch,
  openVault,
  readVault,
  repairVault,
  retiredKeys,
  rotateVault,
  serverKey,
  sharing,
  slotUsed,
} from "@web/api/routes/vault";
import { API_ADDRESS } from "@web/config";
import { pause } from "@web/encryption/bytes";
import {
  cancelClosing,
  markClosing,
  markGrant,
  pendingClose,
  pendingUnlock,
  remember,
  remembered,
  requireUnlock,
  saveSealed,
  sealedWith,
  uncertainGrant,
} from "@web/encryption/seen";
import { keysHere, unlockWithKey } from "@web/encryption/webauthn";

export type NewSecrets = {
  recovery: string;
  passphrase?: string;
  /** Also unlock with the sign-in password. */
  password: boolean;
};

export const slotNames = {
  server: "Server",
  recovery_key: "Recovery Key",
  password: "Sign-In Password",
  passphrase: "Passphrase",
  security_key: "Security Key",
};

export function uncertainReply(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof ApiError && (error.status === 408 || error.status >= 500))
  );
}

function canRepair({ slots }: Header) {
  return (
    slots.some((slot) => slot.kind === "server" && slot.stale) &&
    slots.some((slot) => slot.kind !== "server")
  );
}

/** One signed-in account. Only RSAuth manages kept keys. */
export class Session {
  header?: Header;
  private held?: Keys;
  private closed = false;
  private keeping?: Promise<KeptKeys>;
  private pending?: Promise<"locked" | "unlocked">;

  constructor(readonly account: Account) {}

  close() {
    this.closed = true;
    this.held = undefined;
    void this.keeping?.then((kept) => kept.close());
  }

  private get kept() {
    this.keeping ??= keepUnlocked(API_ADDRESS, this.account.id, () => {
      this.close();
      window.dispatchEvent(new Event("chisel:locked"));
    });
    return this.keeping;
  }

  get serverSlot() {
    return this.header?.slots.find(({ kind }) => kind === "server");
  }

  check() {
    this.pending ??= this.inspect().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private get history() {
    return pendingClose(this.account.username) ?? remembered(this.account.username);
  }

  get grantUncertain() {
    return !!uncertainGrant(this.account.username);
  }

  get closingUnconfirmed() {
    return !!pendingClose(this.account.username);
  }

  private previousServer?: Header;

  get canKeepServer() {
    if (!this.previousServer) return false;
    const previous = remembered(this.account.username);
    return !!(
      pendingClose(this.account.username) &&
      previous?.access === "server" &&
      previous.kid === this.previousServer.kid &&
      previous.epoch === this.previousServer.epoch &&
      previous.verifier === this.previousServer.verifier
    );
  }

  keepServer() {
    if (this.canKeepServer) cancelClosing(this.account.username);
  }

  private async latestHeader() {
    this.previousServer = undefined;
    const header = await readVault();
    const closing = pendingClose(this.account.username);
    if (closing && (header?.kid !== closing.kid || header.verifier !== closing.verifier)) {
      if (header?.slots.some(({ kind }) => kind === "server")) this.previousServer = header;
      throw new Error(
        "Couldn’t confirm the switch to device-only access. Check the key on another unlocked device or ask the server administrator before retrying."
      );
    }
    return header;
  }

  private async inspect(): Promise<"locked" | "unlocked"> {
    if (this.closed) throw new Error("Sign in again.");
    const kept = await this.kept;
    await loadVault();
    const header = await this.latestHeader();
    const retired = this.held && header?.kid === keyId(this.held) ? [] : await retiredKeys();
    const memory = this.history;
    const result = await kept.standing(memory, header, retired, this.held);
    if (JSON.stringify(this.history) !== JSON.stringify(memory))
      throw new Error("Vault history changed on this device. Try again.");
    const pending = pendingUnlock(this.account.username);
    if (!header) {
      if (result.standing !== "create" || memory || this.header || retired.length || pending)
        throw new Error("The vault is missing. Check the server before continuing.");
      return this.create();
    }
    switch (result.standing) {
      case "locked":
        requireUnlock(this.account.username);
        return this.lock(header);
      case "ask_server":
        // Prefer a local slot to repair a lost server key or complete an earlier unlock.
        if (pending || canRepair(header)) return this.lock(header);
        await this.askServer(header);
        return "unlocked";
      case "ready":
        if (!result.memory) throw new Error("Couldn’t verify the account vault.");
        this.save(header, result.keys, result.memory);
        return "unlocked";
      default:
        throw new Error("Couldn’t verify the account vault.");
    }
  }

  private lock(header: Header) {
    if (!header.slots.some((slot) => slot.kind !== "server"))
      throw new Error(
        "The vault changed before this device could unlock it. Check with the server administrator."
      );
    this.header = header;
    this.held = undefined;
    return "locked" as const;
  }

  private async askServer(header: Header) {
    const device = new DeviceKey();
    try {
      const { sealed, kid } = await openVault(device.publicKey());
      if (kid !== header.kid) throw new Error("The vault changed. Try again.");
      const keys = device.open(this.history, header, this.account.id, sealed);
      await this.accept(keys, header);
    } finally {
      device.free();
    }
  }

  private async create(): Promise<"locked" | "unlocked"> {
    const keys = generateKeys();
    const body = vaultCreate(
      keys,
      generateIdentity(this.account.id),
      [],
      await serverKey(),
      await nextEpoch()
    );
    try {
      await createVault(body);
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "VAULT_CONFLICT")) throw error;
      throw new Error("Another sign-in created your vault. Try again.");
    }
    await this.accept(keys, body);
    return "unlocked";
  }

  private save(header: Header, keys: Keys, memory: NonNullable<Memory>) {
    if (this.closed) throw new Error("Sign in again.");
    remember(this.account.username, memory);
    this.header = header;
    this.held = keys;
  }

  /** Verify unlocked or locally generated keys before using them. */
  private async accept(keys: Keys, header: Header) {
    this.save(header, keys, this.verify(keys, header, await retiredKeys()));
    await (await this.keeping)?.save(keys);
  }

  private verify(keys: Keys, header: Header, retired: RetiredKey[]) {
    const result = standing(keys, this.history, header, retired);
    if (result.standing !== "ready" || !result.memory)
      throw new Error("Couldn’t verify the vault key.");
    return result.memory;
  }

  get keys(): Keys {
    if (!this.held) throw new Error("web.encryption.locked");
    return this.held;
  }

  private get vault(): Header {
    if (!this.header) throw new Error("web.encryption.vault.missing");
    return this.header;
  }

  private get epoch() {
    return this.history?.epoch ?? null;
  }

  /** Whether everything had the current key before. Then nobody writes anything else any more. */
  get complete() {
    return sealedWith(this.account.username) === keyId(this.keys);
  }

  set complete(complete: boolean) {
    saveSealed(this.account.username, complete ? keyId(this.keys) : undefined);
  }

  private async opened(keys: Keys, slot: string) {
    await this.accept(keys, this.vault);
    void slotUsed(slot).catch(() => undefined);
  }

  /** Tries the password of this sign-in. False when the vault does not open with it. */
  async unlockWithPassword() {
    const slot = this.header && findPasswordSlot(this.header);
    if (!slot || !this.account.exportKey) return false;
    try {
      const secret = { kind: "password", exportKey: this.account.exportKey } as const;
      await this.opened(open(this.vault, slot.id, secret, this.epoch), slot.id);
      return true;
    } catch (error) {
      if (isVaultError(error, "StalePassword") || isVaultError(error, "WrongSecret")) return false;
      throw error;
    }
  }

  /** Tries a passphrase or the recovery key. Throws `WrongSecret` when no slot opens with it. */
  async unlock(secret: Exclude<Secret, { kind: "password" | "security_key" }>) {
    // Stretching a passphrase blocks the page for up to a few seconds.
    await pause();
    let failure: unknown;
    for (const slot of this.vault.slots.filter(({ kind }) => kind === secret.kind)) {
      try {
        await this.opened(open(this.vault, slot.id, secret, this.epoch), slot.id);
        return this.renewPassword();
      } catch (error) {
        if (!isVaultError(error, "WrongSecret")) throw error;
        failure = error;
      }
    }
    throw failure;
  }

  async unlockWithKey() {
    const { keys, slot } = await unlockWithKey(this.vault, this.epoch);
    await this.opened(keys, slot);
    await this.renewPassword();
  }

  get keysHere() {
    return keysHere(this.header?.slots ?? []).length > 0;
  }

  /** A changed password no longer opens the vault. The one just used to sign in takes over. */
  private async renewPassword() {
    if (!this.account.exportKey || !findPasswordSlot(this.vault)) return;
    await this.savePassword().catch(() => undefined);
  }

  private passwordKey() {
    if (!this.account.exportKey) throw new Error("Confirm your sign-in password first.");
    return this.account.exportKey;
  }

  async savePassword() {
    await this.change((keys, header) => {
      const old = findPasswordSlot(header);
      const slot = passwordSlot(
        keys,
        old?.id ?? newSlotId(),
        slotNames.password,
        this.passwordKey()
      );
      return old ? { replace: [slot] } : { insert: [slot] };
    });
  }

  /** Changes the ways to unlock. Starts over once when another device changed them first. */
  async change(edit: (keys: Keys, header: Header) => Edit) {
    await pause();
    for (let attempt = 0; ; attempt += 1) {
      const next = vaultChange(this.keys, this.vault, edit(this.keys, this.vault), this.epoch);
      try {
        await changeVault(next.change);
        await this.accept(this.keys, next.header);
        return;
      } catch (error) {
        const again = error instanceof ApiError && error.code === "VAULT_CONFLICT" && !attempt;
        if (!again || (await this.check()) !== "unlocked") throw error;
      }
    }
  }

  private slots(keys: Keys, { recovery, passphrase, password }: NewSecrets) {
    const slots = [recoverySlot(keys, newSlotId(), slotNames.recovery_key, recovery)];
    if (password)
      slots.push(passwordSlot(keys, newSlotId(), slotNames.password, this.passwordKey()));
    if (passphrase) slots.push(passphraseSlot(keys, newSlotId(), slotNames.passphrase, passphrase));
    return slots;
  }

  /** Replace the sharing key as well when removing server access. */
  async rotate(secrets: NewSecrets) {
    await pause();
    const next = generateKeys();
    const access = this.serverSlot ? "server" : "only_my_devices";
    const shared = await sharing();
    const state = {
      ...openSharing(shared, this.keys, this.account.id, 0, access),
      revision: shared.revision,
    };
    const slots = this.slots(next, secrets);
    if (this.serverSlot) await ensureNoGroups();
    const { rotation, header } = this.serverSlot
      ? onlyMyDevices(next, this.keys, this.vault, slots, this.epoch, state, [])
      : rotate(next, this.keys, this.vault, slots, this.epoch, state, null);
    // The rotation already carries the proof for standing. No network read may come
    // between accepting the change and remembering the new device-only key.
    const retired = [
      {
        kid: keyId(this.keys),
        epoch: rotation.epoch,
        nextKid: rotation.kid,
        seal: rotation.retiredSeal,
        wrap: rotation.retiredWrap,
      },
    ];
    const target = this.verify(next, header, retired);
    const closing = !!this.serverSlot;
    if (closing) markClosing(this.account.username, target);
    try {
      await rotateVault(rotation);
    } catch (error) {
      // A transport failure can mean the server changed keys but the reply was lost.
      if (closing && error instanceof ApiError && !uncertainReply(error))
        cancelClosing(this.account.username);
      throw error;
    }
    this.save(header, next, this.verify(next, header, retired));
    await (await this.kept).save(next);
  }

  async allowServer() {
    // A refused grant can already have disclosed this key. Never retry a grant
    // on a later vault or silently extend consent to the next key.
    const keys = this.keys;
    const header = this.vault;
    const server = await serverKey();
    if (this.closed || header !== this.vault || this.serverSlot)
      throw new Error("The vault changed. Check who can open your homes.");
    this.verify(keys, header, []);
    const next = vaultChange(
      keys,
      header,
      { openToServer: { server, account: this.account.id } },
      this.epoch
    );
    markGrant(this.account.username, keyId(keys));
    await changeVault(next.change);
    this.save(next.header, keys, this.verify(keys, next.header, []));
  }

  async repairServer() {
    await repairVault(repair(this.keys, this.vault, await serverKey(), this.account.id));
  }

  /** The current key and those it replaced, by key id. */
  async allKeys() {
    const found = new Map([[keyId(this.keys), this.keys]]);
    const items = await retiredKeys();
    for (let before = 0; before < found.size; ) {
      before = found.size;
      for (const item of items) {
        const next = item.nextKid && found.get(item.nextKid);
        if (next && item.wrap && !found.has(item.kid)) found.set(item.kid, openRetired(next, item));
      }
    }
    return found;
  }
}
