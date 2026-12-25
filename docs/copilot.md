# Chisel on Your Device in Copilot

Use this plugin with [Copilot's on-device plugin host](https://github.com/host39/copilot/blob/476c9d5211aa70d998841d917f148b340cb53f2f/docs/adr/014-plugins-on-your-device.md). It works with either choice of [Who Can Open My Data](./adr/012-end-to-end-encryption.md). The plugin signs in directly to your Chisel API and opens records on your device.

**Copilot sees the tool results.** They can include home names, notes, floor plans, room dimensions and option details. Only connect a trusted installation and review its model and retention policies. Enter credentials only in the plugin's secret fields. Never include a password, passphrase or recovery key in chat.

## Prepare a Plugin Source

Use a trusted checkout, the workspace Rust toolchain, Node.js 22 or later, and Bash.

```sh
rustup target add wasm32-unknown-unknown
bash scripts/copilot-plugin.sh target/copilot
```

The build produces `chisel.wasm` and `copilot-plugins.json` in the output directory. It checks the module's size and compares its exported tools with the declared list. Keep the two files together at the root of a plugin source repository you control. The build does not publish them. Review a new module and its checksum before updating a source.

## Connect

1. Sign in to Chisel first so it can initialize your vault. If you have just replaced a key, let Chisel finish encrypting the records.
2. In Copilot add the trusted plugin source, review the **Chisel** tools and enable the plugin.
3. In the plugin settings enter your Chisel API address. For example, use `https://homes.example.com/api` for Chisel's default same-origin proxy, or `https://api.example.com` for a dedicated API origin. The origin must match `AUTH_PUBLIC_URL`. HTTP is limited to loopback development. Browser clients need their exact Copilot origin in [CORS_ALLOWED_ORIGINS](./env.md).
4. Enter your Chisel username and sign-in password in the secret fields. If only your devices can open the account and the sign-in password does not unlock it, also enter the separate passphrase or recovery key. Security key prompts and second factors are unavailable in this plugin.
5. Ask Copilot to list your homes. Choose one to inspect. Review proposed edits in Chisel before accepting them.

## Tools

| Tool | Result |
| --- | --- |
| `list_homes` | Home IDs, names and archive status |
| `inspect_home` | Notes, saved options, room layouts, changes and plan review information |
| `edit_room` | A new pending change to a saved option. Only the owner can approve it in Chisel |

The pinned plugin host returns text. Use Chisel to see photos and compare views. The [hosted assistant](./product/assistant.md) can return pictures when the server has access. The device plugin requests no photo bytes and makes no AI calls of its own.

A call reads at most 256 selected records, 8 MiB of sealed record text and returns at most 256 KiB of JSON. It stops if the records cannot be verified or need a different key. Open Chisel to finish a rotation or inspect damaged records.

## Sign-In and Storage

RSAuth performs password sign-in with OPAQUE. The plugin consumes the password and optional unlock secret once. It saves the session, device token and current data key through Copilot's device secret store. Browser hosts may forget those secrets when closed. The plugin also keeps verified vault history in local plugin storage, scoped to the address and username. It does not send credentials or data keys to the Copilot server.

After expiration, enter the password again in settings. To disconnect, revoke the session in RSAuth and forget the plugin's data on the device. Forgetting local data also removes the history used to recognize an older vault.
