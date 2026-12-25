import {
  detailsResponseSchema,
  listResponseSchema,
  type ProjectCreate,
  type ProjectUpdate,
  projectSchema,
} from "@chisel/contracts";
import { apiFetch } from "@web/api/client";
import API from "@web/api/endpoints";

const details = detailsResponseSchema(projectSchema);
const path = (id: string) => `${API.projects}/${encodeURIComponent(id)}`;

export function listProjects(signal?: AbortSignal) {
  return apiFetch(API.projects, listResponseSchema(projectSchema), signal);
}
export function getProject(id: string, signal?: AbortSignal) {
  return apiFetch(path(id), details, signal);
}
export function createProject(body: ProjectCreate) {
  return apiFetch(API.projects, details, undefined, { method: "POST", body });
}
export function updateProject(id: string, body: ProjectUpdate) {
  return apiFetch(path(id), details, undefined, { method: "PUT", body });
}
export function deleteProject(id: string) {
  return apiFetch(path(id), { parse: () => undefined }, undefined, { method: "DELETE" });
}

export function setArchived(id: string, archived: boolean) {
  return apiFetch(`${path(id)}/${archived ? "archive" : "restore"}`, details, undefined, {
    method: "PUT",
  });
}

export async function createSample() {
  const result = await apiFetch(`${API.projects}/sample`, details, undefined, { method: "POST" });
  return result.data;
}
