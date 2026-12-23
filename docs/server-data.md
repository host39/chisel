# Data on the Server

What a Chisel server stores, field by field, and what end-to-end encryption covers ([ADR-012](./adr/012-end-to-end-encryption.md)). This page follows the schema and the code as of December 2026. Accounts, sessions and keys are in [RSAuth's page](https://github.com/atb00ker/rsauth/blob/main/docs/server-data.md).

Encryption is a switch for the whole account and off by default. Everything, pictures included, is in PostgreSQL.

## Fields

| Table | Fields | Encryption off | Encryption on |
| --- | --- | --- | --- |
| `projects` (homes) | Name, context, archived, kept option, last change | Readable | Encrypted |
| `photos` | Floor plan or reference photo, its purpose | Readable. The server removes the metadata of the picture | Encrypted |
| `design_options` | The person's request in their words, summary, author, parent | Readable | Encrypted |
| `design_options.model` | Rooms with names and sizes, openings, changes to walls and furniture, answers to questions, crops of the plan | Readable | Encrypted |
| `room_views` | Generated picture, room, side, AI provider, requested and served model | Readable | Encrypted |

An encrypted account has none of these rows. Its data is in `encrypted_records`.

## Fields That Are Never Encrypted

| Field of `encrypted_records` | Why the server needs it | What it tells |
| --- | --- | --- |
| Owner, `id`, `kind` | Finds and checks records | How many homes, options, photos and views there are |
| `home_id` | Loads and deletes a home as a whole | Which records belong to the same home |
| `version`, times | Refuses a change that is based on an earlier version | When somebody works |
| `kid`, size of the record and its picture | Refuses content under a replaced key | About how large a picture is |

`encryption_endings` remembers that an account turned encryption off.

## Where End-to-End Encryption Does Not Apply

| Case | Why |
| --- | --- |
| Reading a plan, corrections, edits and room views with AI | The model needs the plan, the photos and the request. The device opens them and sends them through the server to the AI provider, also for an encrypted account. The server neither stores nor logs them. The provider has its own rules |
| MCP clients | They read through the server, which refuses them for an encrypted account |
| Local mode without accounts (`AUTH_DISABLED`) | There is no account that could have a key. Every row is readable |
| Sign-in and administration | The server does these before anybody unlocks |

## Leftovers and Copies

- Turning encryption on deletes the readable rows. Backups and write-ahead logs from before keep them until they expire, and PostgreSQL can keep deleted rows on disk until `VACUUM` reuses the space ([environment variables](./env.md)).
- The request log has the method, path, status and duration of each request, never a body or query.

## Differences From the Design

None found.
