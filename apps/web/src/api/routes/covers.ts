import { type ProjectCoverResponse, projectCoverSchema } from "@chisel/contracts";
import { apiFetch } from "@web/api/client";
import API from "@web/api/endpoints";
import { z } from "zod";

export type Cover = ProjectCoverResponse;

export async function listCovers(signal: AbortSignal) {
  return (
    await apiFetch(
      `${API.projects}/covers`,
      z.object({ items: z.array(projectCoverSchema) }),
      signal
    )
  ).items;
}
