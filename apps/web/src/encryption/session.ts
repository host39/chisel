import {
  type Edit,
  findPasswordSlot,
  generateKeys,
  type Header,
  isVaultError,
  type Keys,
  keyId,
  loadVault,
  newSlotId,
  open,
  openRetired,
  passphraseSlot,
  passwordSlot,
  recoverySlot,
  rotate,
  type Secret,
  type Standing,
  standing,
  change as vaultChange,
  createVault as vaultCreate,
  disable as vaultDisable,
} from "@rsauth/vault";
import { ApiError } from "@web/api/client";
import type { Account } from "@web/api/routes/auth";
import { clearRecords } from "@web/api/routes/encrypted";
import {
  changeVault,
  checkDisable,
  createVault,
  disableVault,
  nextEpoch,
  readVault,
  retiredKeys,
  rotateVault,
  slotUsed,
} from "@web/api/routes/vault";
import { pause } from "@web/encryption/bytes";
import { saveEpoch, saveSealed, sealedWith, seenEpoch } from "@web/encryption/seen";
import { keysHere, unlockWithKey } from "@web/encryption/webauthn";

export type NewSecrets = {
  recovery: string;
  passphrase?: string;
  /** Also unlock with the sign-in password. */
  password: boolean;
};

export const slotNames = {
  recovery_key: "Recovery Key",
  password: "Sign-In Password",
  passphrase: "Passphrase",
  security_key: "Security Key",
};

/** A device that remembers encryption needs the owner's permission to open plaintext. */
export class ConfirmEncryptionOff extends Error {}

/** The vault of the signed-in account. Its key stays in memory and is never stored. */
export class Session {
  header?: Header;
  /** False when this server has encryption switched off. */
  offered = false;
  private held?: Keys;
  private seen: number;
  /** This device successfully disabled encryption. */
  private ended: boolean;

  constructor(readonly account: Account) {
    const seen = seenEpoch(account.username);
    this.seen = Math.abs(seen);
    this.ended = seen < 0;
  }

  /** Keep the last known vault and keys until the person confirms a change to plaintext. */
  async check(): Promise<Standing> {
    const header = await readVault();
    this.offered = header !== undefined;
    if (!header) {
      // Another tab may have enabled encryption since this session started.
      if (this.held || (!this.ended && this.seen) || seenEpoch(this.account.username) > 0)
        throw new ConfirmEncryptionOff();
      return "off";
    }
    await loadVault();
    const current = this.held && keyId(this.held) === header.kid;
    const retired = current ? [] : await retiredKeys();
    const result = standing(this.held ?? null, this.seen, header, retired);
    // A library status alone never authorizes switching to plaintext.
    if (["off", "ended"].includes(result)) throw new ConfirmEncryptionOff();
    if (result === "unlocked") this.remember(header);
    if (result === "locked") {
      // Another device replaced the key.
      this.header = header;
      this.held = undefined;
      // Nothing confirmed this vault yet. One is less than any epoch that a key confirms, so this
      // only stops the server from taking back that there is a vault.
      if (!this.seen || this.ended) this.see(this.seen || 1);
    }
    return result;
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
    return this.seen || null;
  }

  private remember(header: Header) {
    this.header = header;
    this.see(header.epoch);
  }

  private see(epoch: number) {
    this.seen = epoch;
    this.ended = false;
    saveEpoch(this.account.username, epoch);
  }

  /** Whether everything had the current key before. Then nobody writes anything else any more. */
  get complete() {
    return sealedWith(this.account.username) === keyId(this.keys);
  }

  set complete(complete: boolean) {
    saveSealed(this.account.username, complete ? keyId(this.keys) : undefined);
  }

  /** When the person confirms that encryption is off. */
  forget() {
    this.held = undefined;
    this.header = undefined;
    this.seen = 0;
    this.ended = false;
    saveEpoch(this.account.username);
    saveSealed(this.account.username);
  }

  /** After the vault of `epoch` was turned off. A server that still has it then is not believed. */
  private end(epoch: number) {
    this.forget();
    this.seen = epoch + 1;
    this.ended = true;
    saveEpoch(this.account.username, -this.seen);
  }

  private opened(keys: Keys, slot: string) {
    this.held = keys;
    this.remember(this.vault);
    void slotUsed(slot).catch(() => undefined);
  }

  /** Tries the password of this sign-in. False when the vault does not open with it. */
  unlockWithPassword() {
    const slot = this.header && findPasswordSlot(this.header);
    if (!slot) return false;
    try {
      const secret = { kind: "password", exportKey: this.account.exportKey } as const;
      this.opened(open(this.vault, slot.id, secret, this.epoch), slot.id);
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
        this.opened(open(this.vault, slot.id, secret, this.epoch), slot.id);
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
    this.opened(keys, slot);
    await this.renewPassword();
  }

  get keysHere() {
    return keysHere(this.header?.slots ?? []).length > 0;
  }

  /** A changed password no longer opens the vault. The one just used to sign in takes over. */
  private async renewPassword() {
    if (!findPasswordSlot(this.vault)) return;
    await this.savePassword().catch(() => undefined);
  }

  async savePassword() {
    await this.change((keys, header) => {
      const old = findPasswordSlot(header);
      const slot = passwordSlot(
        keys,
        old?.id ?? newSlotId(),
        slotNames.password,
        this.account.exportKey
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
        this.remember(next.header);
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
      slots.push(passwordSlot(keys, newSlotId(), slotNames.password, this.account.exportKey));
    if (passphrase) slots.push(passphraseSlot(keys, newSlotId(), slotNames.passphrase, passphrase));
    return slots;
  }

  /** Creates the vault. The homes are still in plaintext after this. */
  async create(secrets: NewSecrets) {
    await loadVault();
    await pause();
    // Records of an earlier vault would never open again.
    await clearRecords(true);
    const keys = generateKeys();
    const epoch = Math.max(await nextEpoch(), this.seen + 1);
    const vault = vaultCreate(keys, this.slots(keys, secrets), epoch);
    await createVault(vault);
    this.held = keys;
    this.remember(vault);
  }

  /** Replaces the key and every way to unlock. The records still have the old key after this. */
  async rotate(secrets: NewSecrets) {
    await pause();
    const next = generateKeys();
    const { rotation, header } = rotate(
      next,
      this.keys,
      this.vault,
      this.slots(next, secrets),
      this.epoch,
      null
    );
    await rotateVault(rotation);
    this.held = next;
    this.remember(header);
  }

  async disable() {
    const { epoch } = this.vault;
    // A signed end can't be taken back: a server that refuses it could show it later.
    await checkDisable();
    await disableVault(vaultDisable(this.keys, this.vault, this.epoch));
    this.end(epoch);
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
