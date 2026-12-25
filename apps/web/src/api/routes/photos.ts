import { detailsResponseSchema, listResponseSchema, photoSchema } from "@chisel/contracts";
import { apiFetch, request } from "@web/api/client";
import API from "@web/api/endpoints";

export type Purpose = "plan" | "reference";
const project = (id: string) => `${API.projects}/${encodeURIComponent(id)}`;
const resource = (id: string, photo: string) =>
  `${project(id)}/photos/${encodeURIComponent(photo)}`;
export async function listPhotos(id: string, signal: AbortSignal) {
  return (await apiFetch(`${project(id)}/photos`, listResponseSchema(photoSchema), signal)).items;
}
export async function addPhoto(id: string, purpose: Purpose, body: Blob, previous?: string) {
  const upload = `${project(id)}/uploads/${purpose}`;
  return (
    await apiFetch(
      previous ? `${upload}/${encodeURIComponent(previous)}` : upload,
      detailsResponseSchema(photoSchema),
      undefined,
      { method: previous ? "PUT" : "POST", body }
    )
  ).data;
}
export async function fetchPhoto(id: string, photo: string, signal: AbortSignal) {
  return (await request(resource(id, photo), signal)).blob();
}
export async function removePhoto(id: string, photo: string) {
  await request(resource(id, photo), undefined, { method: "DELETE" });
}
