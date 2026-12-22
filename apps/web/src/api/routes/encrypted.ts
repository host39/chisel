// What an encrypted account sends and reads. Only `@web/encryption` calls these.
import {
  type CopyDto,
  type CorrectPlanInput,
  copyEntrySchema,
  detailsResponseSchema,
  type EditInput,
  editResponseSchema,
  encryptedSchema,
  layoutSchema,
  listResponseSchema,
  type PhotographInput,
  type RecordInput,
  recordSchema,
  sampleSchema,
  viewImageSchema,
} from "@chisel/contracts";
import { apiFetch, request } from "@web/api/client";

const record = (id: string) => `/encrypted/records/${encodeURIComponent(id)}`;
const plain = (home: string) => `/encrypted/plain/${encodeURIComponent(home)}`;

export async function encryptedState() {
  return (await apiFetch("/encrypted", detailsResponseSchema(encryptedSchema))).data;
}
/** Up to 50 at once. */
export async function readRecords(ids: string[]) {
  return (
    await apiFetch("/encrypted/read", listResponseSchema(recordSchema), undefined, {
      method: "POST",
      body: { ids },
    })
  ).items;
}
export async function putRecord(id: string, body: RecordInput) {
  await request(record(id), undefined, { method: "PUT", body });
}
export async function deleteRecord(id: string) {
  await request(record(id), undefined, { method: "DELETE" });
}
export async function recordFile(id: string, signal?: AbortSignal) {
  return (await request(`${record(id)}/file`, signal)).blob();
}

export async function plainHome(home: string) {
  return (await apiFetch(plain(home), listResponseSchema(copyEntrySchema))).items;
}
export async function finishPlainHome(home: string) {
  await request(plain(home), undefined, { method: "DELETE" });
}
export async function restorePart(home: string, id: string, copy: CopyDto, file: string | null) {
  await request(`${plain(home)}/${encodeURIComponent(id)}`, undefined, {
    method: "PUT",
    body: { copy, file },
  });
}
export async function setEnding(copied: boolean) {
  await request("/encrypted/ending", undefined, { method: "PUT", body: { copied } });
}
export async function cancelEnding() {
  await request("/encrypted/ending", undefined, { method: "DELETE" });
}
/** Deletes sealed records that no vault opens any more. */
export async function clearRecords(forget: boolean) {
  await request("/encrypted/clear", undefined, { method: "POST", body: { forget } });
}

export async function bundledSample() {
  return (await apiFetch("/encrypted/sample", detailsResponseSchema(sampleSchema))).data;
}
export async function askPlan(photo: string) {
  return (
    await apiFetch("/encrypted/ai/read-plan", detailsResponseSchema(layoutSchema), undefined, {
      method: "POST",
      body: { photo },
    })
  ).data;
}
export async function askCorrection(body: CorrectPlanInput) {
  return (
    await apiFetch("/encrypted/ai/correct-plan", detailsResponseSchema(layoutSchema), undefined, {
      method: "POST",
      body,
    })
  ).data;
}
export async function askEdit(body: EditInput) {
  return (
    await apiFetch("/encrypted/ai/edit", detailsResponseSchema(editResponseSchema), undefined, {
      method: "POST",
      body,
    })
  ).data;
}
export async function askPhotograph(body: PhotographInput, signal: AbortSignal) {
  return (
    await apiFetch("/encrypted/ai/photograph", detailsResponseSchema(viewImageSchema), signal, {
      method: "POST",
      body,
    })
  ).data;
}
