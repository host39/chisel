// How a record and its picture are sealed. The home and version are inside too, so a record that
// the server moves to another home or answers under another version does not open.
import { copySchema, type HomePart, type RecordKind } from "@chisel/contracts";
import {
  type Envelope,
  type Keys,
  openFile,
  openValue,
  sealedSize,
  sealFile,
  sealValue,
} from "@rsauth/vault";
import { toBase64, toBytes } from "@web/encryption/bytes";
import { z } from "zod";

const RECORD = "chisel/record/v1";
const FILE = "chisel/file/v1";

export type Head = { id: string; home: string; kind: RecordKind; version: number };

const contentSchema = z.object({ home: z.uuid(), version: z.int(), value: z.unknown() });

export function sealPart(keys: Keys, head: Omit<Head, "kind">, part: HomePart): Envelope {
  const content = { home: head.home, version: head.version, value: part.value };
  return sealValue(keys, RECORD, part.kind, head.id, content);
}

/** Throws for anything that is not exactly what a device sealed for this place. */
export function openPart(keys: Keys, head: Head, envelope: Envelope): HomePart {
  const content = contentSchema.parse(openValue(keys, RECORD, head.kind, head.id, envelope));
  if (content.home !== head.home || content.version !== head.version)
    throw new Error("web.encryption.record.moved");
  return copySchema.parse({ kind: head.kind, value: content.value });
}

/** The sealed picture as base64. */
export async function sealPicture(keys: Keys, id: string, picture: Blob) {
  const sealed = await new Response(sealFile(keys, FILE, id, picture)).blob();
  if (sealed.size !== sealedSize(picture.size)) throw new Error("web.encryption.file.short");
  return toBase64(sealed);
}

export async function openPicture(keys: Keys, id: string, kind: RecordKind, sealed: Blob) {
  const bytes = await openFile(
    keys,
    FILE,
    id,
    (start, end) => toBytes(sealed.slice(start, end)),
    sealed.size
  );
  const type = kind === "photo" ? "image/jpeg" : "image/png";
  return new Blob([new Uint8Array(bytes)], { type });
}
