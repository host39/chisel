import type { ViewCopy } from "@chisel/contracts";

export type PhotoMaker = Pick<ViewCopy, "provider" | "requestedModel" | "servedModel">;

/** Send only the maker with a prior photo, never the saved record's private identifiers. */
export function photoMaker({ provider, requestedModel, servedModel }: PhotoMaker): PhotoMaker {
  return { provider, requestedModel, servedModel };
}

export function photoCredit(maker: PhotoMaker) {
  const provider = maker.provider.trim();
  if (provider === "Built-in example" && maker.requestedModel === "Pre-rendered") return provider;
  const model = maker.servedModel?.trim() || maker.requestedModel.trim();
  if (provider && model) return `AI photo from ${model} on ${provider}`;
  if (provider || model) return `AI photo from ${provider || model}`;
  return "Saved photo with no recorded maker";
}
