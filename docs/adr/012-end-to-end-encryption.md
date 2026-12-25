# ADR-012: End-to-End Encryption

## Status

Accepted

## Context

Floor plans, room photos and project notes describe a private home. The server stores them, so anyone who can read the database or a backup can read them too. Some people want only their own devices to read them. The [encryption issue](https://github.com/host39/chisel/issues/55) lists what they expect.

The server also does work with this content. It checks designs, cleans photos, draws rooms and sends requests to the AI provider.

## Decision

Encryption is a switch for a whole account, off by default. It uses the vault of [RSAuth](https://github.com/atb00ker/rsauth/blob/464cad149e5474587b33d5fb9c17f8f2bb41eddb/docs/adr/023-shared-record-encryption.md) for keys, records and files. Chisel adds no cryptography of its own.

- **Records.** Every home, option, photo and room picture becomes one sealed record in `encrypted_records`. Its home and version are sealed inside as well, so a record that the server moves or renumbers does not open. Pictures use RSAuth's chunked file format. The app leaves out a record that does not open and says so.
- **One kind of storage per account.** An encrypted account has no rows in the plaintext tables. The server answers `409` to every request that would write plaintext for it, and to MCP. The plaintext routes stay readable, because a device needs them to seal what the account had before.
- **Work on the device.** `packages/render` holds the room drawing, the photo cleaning and the change masks. The server uses it directly. `packages/wasm` compiles it and the rules of `packages/core` for the web app, so both kinds of account follow the same rules. The browser loads the modules only for encrypted accounts.
- **AI requests.** The device opens the plan, photo or layout that one request needs and sends it along. The server passes it to the configured provider, returns the answer and stores and logs nothing. The device seals the answer. The app explains this before the first request, and declining sends nothing. An answer that arrives after the page closes is lost.
- **Unlocking.** The sign-in password or a separate passphrase opens the homes, and security keys can be added. A recovery key is required. The app shows it once and asks for its last group. The keys stay in memory, so a reload asks for sign-in again.
- **Changes in steps.** Turning encryption on or off and replacing the key move one record at a time. The old copy stays until the server has checked that every new one arrived. After an interruption the next sign-in continues, on any device. The device signs the end of the key only after the server said that it would accept it.

- **A server that lies.** A device does not take the server's word for these:
  - Encryption is off, or nobody has to sign in, although an account here was encrypted. Unless this device successfully disabled encryption, Chisel keeps the last known vault and asks for confirmation before opening homes in plaintext. A signed end of the key is no proof either: a server can refuse to end encryption, keep the signed request and show it later. A vault library result of `off` or `ended` alone cannot grant permission.
  - The key changed or encryption ended, although the server still has the vault from before. The device refuses that vault.
  - There are homes in plaintext or records with an earlier key, although everything was sealed with the current one before. It asks the person whether to leave them out.
  - An AI edit used another photo than the person chose. The next room picture would send that photo, so the edit is refused.

## Consequences

- A person who turned off encryption on another device must confirm that choice here.
- Losing every way to unlock loses the homes. Neither the server nor its administrator can help.
- The server still sees the account, how many records it has, which home each belongs to, their kinds, sizes and times, and everything in an AI request while it passes through. The AI provider sees it too.
- The server delivers the web app, so a person who controls it could deliver a changed one. The Android app contains its own copy.
- A device notices an older key, or that the server hides the encryption, only when it has seen the account before. It remembers that by the address of the server and the username until its storage is cleared. In the same way, a page notices an older version of a record only if it has read the newer one.
- Backups and write-ahead logs from before encryption was turned on keep the plaintext until they expire.
- The app reads all records of the account into memory, except pictures. Search and lists run on the device.
- Connected assistants cannot use an encrypted account.
- Building the web app needs Rust with the `wasm32-unknown-unknown` target and the `wasm-bindgen` CLI (`make tools`).
- The Android app and pages opened through an IP address offer no security keys, because the platform does not support them there.

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Encrypt single homes | People would have to remember which home is safe, and lists, search and AI requests would need both paths at once |
| Encrypt the database on the server | The server holds the key, so its administrator and anyone who takes over the server can read everything |
| Rewrite the drawing and rules in TypeScript | Two versions would drift apart and the same option would look different |
| Send AI requests from the browser to the provider | The provider key would leave the server, and most providers refuse requests from browsers |

## References

- [RSAuth vault](https://github.com/atb00ker/rsauth/blob/464cad149e5474587b33d5fb9c17f8f2bb41eddb/docs/adr/007-e2ee-vault.md)
- [ADR-005: Authentication With rsauth](./005-authentication-with-rsauth.md)
- [ADR-007: Rendering and Room Consistency](./007-rendering-and-room-consistency.md)
- [ADR-009: AI Edit Loop, Options, and Model Providers](./009-ai-edit-loop-and-providers.md)
