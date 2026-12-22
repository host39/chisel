import {
  type Camera,
  detailsResponseSchema,
  type EditRequest,
  type LayoutDto,
  listResponseSchema,
  markSchema,
  optionSchema,
} from "@chisel/contracts";
import { apiFetch, request } from "@web/api/client";
import API from "@web/api/endpoints";

const project = (id: string) => `${API.projects}/${encodeURIComponent(id)}`;
const option = detailsResponseSchema(optionSchema);

export async function listOptions(id: string, signal: AbortSignal) {
  return (await apiFetch(`${project(id)}/options`, listResponseSchema(optionSchema), signal)).items;
}
export async function keepOption(id: string, optionId: string) {
  await request(`${project(id)}/options/${encodeURIComponent(optionId)}/keep`, undefined, {
    method: "PUT",
  });
}
export async function listMarks(
  id: string,
  optionId: string,
  { room, side }: Camera,
  signal: AbortSignal
) {
  return (
    await apiFetch(
      `${project(id)}/options/${encodeURIComponent(optionId)}/marks/${room}/${side}`,
      listResponseSchema(markSchema),
      signal
    )
  ).items;
}
export async function importLayout(id: string, layout: LayoutDto) {
  return (
    await apiFetch(`${project(id)}/layout`, option, undefined, { method: "POST", body: layout })
  ).data;
}
export async function readPlan(id: string, photo: string) {
  return (
    await apiFetch(`${project(id)}/read-plan/${encodeURIComponent(photo)}`, option, undefined, {
      method: "POST",
    })
  ).data;
}

export async function editOption(id: string, parent: string, body: EditRequest) {
  return (
    await apiFetch(`${project(id)}/options/${encodeURIComponent(parent)}/edit`, option, undefined, {
      method: "POST",
      body,
    })
  ).data;
}

export async function renderRoom(
  id: string,
  optionId: string,
  { room, side }: Camera,
  signal: AbortSignal
) {
  return (
    await request(
      `${project(id)}/options/${encodeURIComponent(optionId)}/preview/${room}/${side}`,
      signal
    )
  ).blob();
}
export async function proposals(id: string, signal: AbortSignal) {
  return (await apiFetch(`${project(id)}/proposals`, listResponseSchema(optionSchema), signal))
    .items;
}
export async function decide(id: string, proposal: string, action: "accept" | "reject") {
  return (
    await apiFetch(
      `${project(id)}/proposals/${encodeURIComponent(proposal)}/${action}`,
      option,
      undefined,
      { method: "POST" }
    )
  ).data;
}

export async function roomPhoto(
  id: string,
  optionId: string,
  { room, side }: Camera,
  signal: AbortSignal,
  generate: boolean
) {
  const response = await request(
    `${project(id)}/options/${encodeURIComponent(optionId)}/photograph/${room}/${side}`,
    signal,
    generate ? { method: "POST" } : {}
  );
  return response.status === 204 ? undefined : response.blob();
}
