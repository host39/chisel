import {
  detailsResponseSchema,
  type LayoutDto,
  listResponseSchema,
  optionSchema,
} from "@chisel/contracts";
import { apiFetch } from "@web/api/client";
import API from "@web/api/endpoints";

const project = (id: string) => `${API.projects}/${encodeURIComponent(id)}`;
const option = detailsResponseSchema(optionSchema);

export async function listOptions(id: string, signal: AbortSignal) {
  return (await apiFetch(`${project(id)}/options`, listResponseSchema(optionSchema), signal)).items;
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

import type { EditRequest } from "@chisel/contracts";
export async function editOption(id: string, parent: string, body: EditRequest) {
  return (
    await apiFetch(`${project(id)}/options/${encodeURIComponent(parent)}/edit`, option, undefined, {
      method: "POST",
      body,
    })
  ).data;
}

import { request } from "@web/api/client";
export async function renderRoom(
  id: string,
  optionId: string,
  room: number,
  side: string,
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
  room: number,
  side: string,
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
