// Where the pages read and save homes. An ordinary account uses the API, an encrypted one its
// store of opened records. Nothing is reachable while the app does not know which one applies.
import { listCovers } from "@web/api/routes/covers";
import {
  decide,
  editOption,
  importLayout,
  keepOption,
  listMarks,
  listOptions,
  proposals,
  readPlan,
  renderRoom,
  roomPhoto,
} from "@web/api/routes/design";
import { addPhoto, fetchPhoto, listPhotos, removePhoto } from "@web/api/routes/photos";
import { confirmPlan, correctPlan } from "@web/api/routes/planReview";
import {
  createProject,
  createSample,
  deleteProject,
  listProjects,
  setArchived,
  updateProject,
} from "@web/api/routes/projects";

export const plainHomes = {
  listProjects,
  createProject,
  createSample,
  updateProject,
  setArchived,
  deleteProject,
  listCovers,
  listPhotos,
  addPhoto,
  fetchPhoto,
  removePhoto,
  listOptions,
  keepOption,
  importLayout,
  readPlan,
  correctPlan,
  confirmPlan,
  editOption,
  proposals,
  decide,
  listMarks,
  renderRoom,
  roomPhoto,
};
export type HomesApi = typeof plainHomes;

let active: HomesApi | undefined;

export function homeApi(): HomesApi {
  if (!active) throw new Error("web.homes.closed");
  return active;
}
export function openHomes(next?: HomesApi) {
  active = next;
}
