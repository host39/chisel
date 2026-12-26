# ADR-012: End-to-End Encryption

## Status

Accepted. [Issue #94](https://github.com/host39/chisel/issues/94) replaces the original opt-in storage format with encrypted records for every account.

## Context

Floor plans, photos and design notes describe a private home. People need to know who can read them. Most people also expect access from a new device, even after resetting a password. Other people want their devices to hold the only keys and accept the risk of losing access.

## Decision

Use the [RSAuth vault](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/adr/029-server-vault-slot.md) for all accounts. Chisel adds no cryptography of its own.

### Who Can Open My Data

- **The server can open my data** is the default. The first sign-in creates a vault and a sharing key without asking a question. The vault includes a server slot. A fully signed-in device can request the data key through RSAuth and verify the answer against the vault. The server can read saved content, including for authorized jobs and after a password reset.
- **Only my devices can open it** replaces the data key and sharing key, removes the server slot and requires the person to save a recovery key. They choose the sign-in password or a separate passphrase and can add security keys later. Chisel cannot renew group keys yet, so the switch stops if the account belongs to a sharing group.
- **Switching back** adds a server slot with the current key. This gives the server access to existing and future records without rewriting them. An unlocked device can also restore a lost server copy while the slot exists.

### Records and Key Changes

Each home, option, photo and room picture has a [sealed record](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/adr/023-shared-record-encryption.md). Its home and version are sealed inside. Pictures use RSAuth's chunked file format. PostgreSQL stores the records and files together. There is no plaintext workspace or conversion route.

After a rotation, any unlocked device can resume encrypting records under the new key. Only after a full pass does the browser save the key ID and the IDs of records that stayed unreadable or still had an earlier key. It leaves those items out and asks before adding any other old-key records. Approval applies only to the list and versions just checked.

This history is local. A device that missed the end of the pass, or whose site storage is unavailable or cleared, cannot distinguish an interrupted pass from newly returned old-key records. After a reload, the browser also cannot detect a server returning an earlier valid version under the current key. The server can omit records entirely.

The browser runs the shared rules, drawing and photo preparation code through WebAssembly. An AI request opens only the required content. The device sends it through the server to the configured provider and encrypts the answer for storage. Declining the first disclosure sends nothing.

### Sign-In and Recovery

The browser remembers verified vault history by API address and the username the person entered. Once it has verified device-only access, it refuses missing or unproven replacements and older vaults. The user can retry or sign out. A fresh device must trust the first vault it sees.

If every unlock method is lost, [Start Over](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/integration.md#start-over) permanently deletes the vault and its contents. Show the key ID, require explicit confirmation and return to sign-in if RSAuth requires a recent session. A device that sees RSAuth’s `StartedOver` result keeps its verified history until the person confirms the reset there. The replacement vault starts with server access at the higher of the server’s next epoch and one above this device’s last verified epoch.

For [issue #95](https://github.com/host39/chisel/issues/95), keep the existing RSAuth bearer, account ID and username as typed in `sessionStorage` under the full API address, including any path prefix. Require a secure browser context and HTTPS API or local loopback. Fall back to memory if storage is unavailable. Keep passwords, OPAQUE export keys and raw data keys out of tab storage. A settings change that needs an absent export key asks for the password again.

On reload, request `GET /auth/me` from that API without following redirects. Require a matching account ID and username, and use the original typed name to find the vault history. A network failure leaves the workspace closed and allows retry. A rejected sign-in clears the token. Sign-out also asks RSAuth to revoke it. The server still controls expiration.

In secure contexts [RSAuth keeps the data key](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/adr/030-browser-stays-unlocked.md) in IndexedDB under a non-exportable WebCrypto key during the sign-in. The key belongs to one account per API address. Authenticated tabs hold a shared Web Lock for that address. A new tab without a valid sign-in asks for an exclusive lock before deleting the kept key, so other active tabs stay open. Without Web Locks, startup and session expiration leave the wrapped key in place. Explicit sign-out still clears it. Tabs never share bearer tokens by message.

Sign-out clears the shared kept key and signals other open tabs for the same API address through BroadcastChannel. Each tab clears and revokes its own session. An account change that ends the kept key also ends the affected tabs' sessions. Session expiration clears the affected tab’s sign-in and releases its shared lock. It deletes the kept key only when it can acquire an exclusive lock, so independently signed-in tabs stay open. If key deletion or revocation fails, the affected tab shows a warning. A browser without inter-tab messaging can only apply sign-out across tabs that share the same server token. RSAuth checks the current vault before using a kept key.

Scripts running on the app origin can read tab storage and use an unlocked vault. Serve only trusted code there and keep the content security policy in place. A browser can copy tab storage when duplicating a tab or opening a window with an opener and can restore it after a restart. Closing a tab is not reliable revocation. Sign out before sharing a device.

## Consequences

- Device-only access protects future changes. It cannot revoke earlier copies. An offline device learns of a rotation when it next checks the vault.
- Losing every way to unlock a device-only account loses the homes. A password reset alone cannot recover them.
- [Server data](../server-data.md) describes visible metadata and the contents disclosed for AI requests. Providers have their own retention policies.
- A script running in the page can access unlocked content. A compromised web server can deliver a changed app. The Android app bundles its client.
- Building the web app needs the Rust `wasm32-unknown-unknown` target and matching `wasm-bindgen` CLI. Run `make tools` before `make wasm`.

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Separate storage paths for plaintext and encrypted accounts | Every operation needs two implementations and changing access requires copying the whole account |
| Encrypt single homes | People must remember which home has which protection and search must span multiple policies |
| Send AI requests from the browser directly | This would expose the provider key to the browser |
