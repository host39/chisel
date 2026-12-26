# Data on the Server

Chisel stores every account's home data in PostgreSQL as encrypted records. **By default the server can open them.** Choose **Settings → Who Can Open My Data → Only My Devices Can Open It** to remove server access. The switch protects future changes. It cannot take back copies the server has already read.

[ADR-012](./adr/012-end-to-end-encryption.md) explains the decision. [RSAuth's data inventory](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/server-data.md) covers accounts, sessions and keys.

## Encrypted Content

The [database schema](../packages/database/migrations/20261222150000_create_encrypted_records.up.sql) stores the encrypted record in `sealed` and the encrypted picture, if present, in `file`.

| Record kind | Encrypted content |
| --- | --- |
| Home | Name, context, archive status and the chosen option |
| Photo | Floor plan or reference picture and its purpose |
| Option | Request, summary, author, previous option, rooms, dimensions, openings, answers, design changes and crops |
| View | Picture, room, side, AI provider and model information |

## Visible Metadata

| Fields of `encrypted_records` | What the server learns |
| --- | --- |
| `owner_id`, `id`, `kind` | Which account owns each record and how many of each kind it has |
| `home_id` | Which records belong together |
| `version`, `created_at`, `updated_at` | When a record changes |
| `kid` and the lengths of `sealed` and `file` | Which key protects a record and its approximate size |

## Who Can Read Content

- **Server access.** RSAuth keeps a protected copy of the account key while the server slot exists. The running server can open records for authorized work. The server's encryption secret must be protected separately from database backups.
- **Device-only access.** The server cannot open the new vault for background jobs. An unlocked device encrypts existing records again. Until that finishes, older records may still be readable with a previous key. A password reset cannot recover a lost device-only key.
- **AI requests.** Even with device-only access, the server and selected provider see the request and the photos, plans or layout needed for it. Chisel passes requests and responses through without persisting their contents in server logs or temporary files. Providers apply their own retention policies.
- **Signed-in devices.** An unlocked page can read the content. The tab can keep its bearer in session storage. RSAuth can keep a wrapped data key in browser storage. A reload checks the account and vault before reopening your homes. Browsers can restore or duplicate tabs. Sign out before sharing a device.

## Copies and Deletion

Deleting a home removes its related records and files. Earlier database backups and write-ahead logs remain subject to the operator's retention policy. The request log records method, path, status and duration. Operators should also keep request bodies and credentials out of proxy logs.
