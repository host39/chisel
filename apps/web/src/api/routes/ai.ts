import { type AiCapabilities, aiCapabilitiesSchema } from "@chisel/contracts";
import { apiFetch } from "@web/api/client";
import API from "@web/api/endpoints";

export async function fetchCapabilities(signal: AbortSignal): Promise<AiCapabilities> {
  const result = await apiFetch(API.capabilities, aiCapabilitiesSchema, signal);
  return result.data;
}
