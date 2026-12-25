// What an encrypted account sends and reads. Only `@web/encryption` calls these.
import {
  type CorrectPlanInput,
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

export async function encryptedState(signal?: AbortSignal) {
  return (await apiFetch("/encrypted", detailsResponseSchema(encryptedSchema), signal)).data;
}
/** Up to 50 at once. */
export async function readRecords(ids: string[], signal?: AbortSignal) {
  return (
    await apiFetch("/encrypted/read", listResponseSchema(recordSchema), signal, {
      method: "POST",
      body: { ids },
    })
  ).items;
}
export async function putRecord(id: string, body: RecordInput) {
  await request(record(id), undefined, { method: "PUT", body });
}
export async function deleteRecord(id: string, expected?: { version: number; kid: string }) {
  const query = expected
    ? `?${new URLSearchParams({ version: String(expected.version), kid: expected.kid })}`
    : "";
  await request(record(id) + query, undefined, { method: "DELETE" });
}
export async function recordFile(id: string, signal?: AbortSignal) {
  return (await request(`${record(id)}/file`, signal)).blob();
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
