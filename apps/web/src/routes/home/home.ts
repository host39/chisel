import type { Camera, HomeOption, PhotoResponse, ProjectResponse } from "@chisel/contracts";
import type { Purpose } from "@web/api/routes/photos";
import { createContext, useContext } from "react";

/** One open home. Every page of the home shares it, so moving between them loads nothing twice. */
export type OpenHome = {
  home: ProjectResponse;
  options: HomeOption[];
  current?: HomeOption;
  choose: (id: string) => void;
  /** Add an option that was just made and continue from it. */
  save: (option: HomeOption) => void;
  keep: (option: HomeOption) => Promise<void>;
  photographed: (options: string[], camera: Camera) => void;
  plan?: PhotoResponse;
  references: PhotoResponse[];
  upload: (file: File, purpose: Purpose) => Promise<PhotoResponse | undefined>;
  /** Asks first. False when the photo is still there. */
  remove: (file: PhotoResponse) => Promise<boolean>;
  busy: boolean;
  /** Selected room, or -1 for the whole home. */
  room: number;
  select: (room: number) => void;
  /** The unsent request and its reference photo. */
  draft: string;
  write: (text: string) => void;
  reference?: string;
  attach: (photo?: string) => void;
};

export const HomeContext = createContext<OpenHome | undefined>(undefined);

export function useHome() {
  const home = useContext(HomeContext);
  if (!home) throw new Error("web.home.missing");
  return home;
}
