import {
  detailsResponseSchema,
  layoutSchema,
  optionSchema,
  type PlanCorrection,
  type PlanDecision,
} from "@chisel/contracts";
import { apiFetch } from "@web/api/client";
import API from "@web/api/endpoints";

const option = (project: string, id: string) =>
  `${API.projects}/${encodeURIComponent(project)}/options/${encodeURIComponent(id)}`;

export async function correctPlan(project: string, id: string, body: PlanCorrection) {
  return (
    await apiFetch(
      `${option(project, id)}/correct-plan`,
      detailsResponseSchema(layoutSchema),
      undefined,
      { method: "POST", body }
    )
  ).data;
}

export async function confirmPlan(project: string, id: string, body: PlanDecision) {
  return (
    await apiFetch(
      `${option(project, id)}/confirm-plan`,
      detailsResponseSchema(optionSchema),
      undefined,
      { method: "POST", body }
    )
  ).data;
}
