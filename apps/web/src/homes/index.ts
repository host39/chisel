// The workflow is available only while the account's encrypted store is open.
import type { projectCoverSchema } from "@chisel/contracts";
import type { Store } from "@web/encryption/store";
import type { z } from "zod";

export type Cover = z.infer<typeof projectCoverSchema>;
export type Purpose = "plan" | "reference";

let active: Store | undefined;

export function homeApi() {
  if (!active) throw new Error("web.homes.closed");
  return active;
}
export function openHomes(next?: Store) {
  active = next;
}
