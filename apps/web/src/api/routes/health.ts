import { type HealthResponse, healthResponseSchema } from "@chisel/contracts";
import { apiFetch } from "@web/api/client";
import API from "@web/api/endpoints";

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiFetch(API.health, healthResponseSchema, signal);
}
