import type { Camera } from "@chisel/contracts";

const home = (id: string) => `/homes/${encodeURIComponent(id)}`;

const path = {
  homes: "/",
  archived: "/archived",
  settings: "/settings",
  home,
  plan: (id: string) => `${home(id)}/plan`,
  options: (id: string) => `${home(id)}/options`,
  photo: (id: string, option: string, { room, side }: Camera) =>
    `${home(id)}/photo/${option}/${room}/${side}`,
  compare: (id: string, [before, after]: { id: string }[], { room, side }: Camera) =>
    `${home(id)}/compare/${before.id}/${after.id}/${room}/${side}`,
};

export default path;
