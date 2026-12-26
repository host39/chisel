import type { Camera, HomeOption, MarkResponse, Side } from "@chisel/contracts";
import { sideSchema } from "@chisel/contracts";
import { homeApi } from "@web/homes";
import type { PhotoMaker } from "@web/homes/maker";
import { useHome } from "@web/routes/home/home";
import { sequence } from "@web/routes/home/options";
import { useEffect, useMemo, useState } from "react";

export const sides: Side[] = sideSchema.options;

export function readCamera(room?: string, side?: string): Camera {
  const facing = sideSchema.safeParse(side);
  return { room: Math.max(0, Number(room) || 0), side: facing.success ? facing.data : "north" };
}

export function hasPhoto(option: HomeOption, { room, side }: Camera) {
  return option.views.some((view) => view.room === room && view.side === side);
}

export type View = { url: string; marks: MarkResponse[]; maker?: PhotoMaker };
export type Views = { kind: "photo" | "render"; items: View[]; failed: boolean };

/**
 * The same spot in one or more options. Shows saved AI photos only when every option has one, so
 * a photo is never compared with a plain render.
 */
export function useViews(shown: HomeOption[], { room, side }: Camera, plain: boolean): Views {
  const { home } = useHome();
  const camera = useMemo(() => ({ room, side }), [room, side]);
  const kind = !plain && shown.every((option) => hasPhoto(option, camera)) ? "photo" : "render";
  const ids = shown.map(({ id }) => id).join();
  const [state, setState] = useState<{ key: string; items: View[]; failed: boolean }>();
  const key = [ids, room, side, kind].join();
  useEffect(() => {
    const controller = new AbortController();
    const urls: string[] = [];
    async function load(id: string): Promise<View> {
      const { signal } = controller;
      const picture =
        kind === "photo"
          ? homeApi().roomPhoto(home.id, id, camera, signal, false)
          : homeApi()
              .renderRoom(home.id, id, camera, signal)
              .then((blob) => ({ blob, maker: undefined }));
      const [result, marks] = await Promise.all([
        picture,
        homeApi().listMarks(home.id, id, camera, signal),
      ]);
      if (!result) throw new Error("web.photo.missing");
      signal.throwIfAborted();
      const url = URL.createObjectURL(result.blob);
      urls.push(url);
      return { url, marks, maker: result.maker };
    }
    Promise.all(ids.split(",").map(load))
      .then((items) => {
        if (!controller.signal.aborted) setState({ key, items, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key, items: [], failed: true });
      });
    return () => {
      controller.abort();
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [home.id, ids, camera, kind, key]);
  const current = state?.key === key ? state : undefined;
  return { kind, items: current?.items ?? [], failed: current?.failed ?? false };
}

/** Options that need a photo before these can have one, from root to leaf. */
export function photoSteps(shown: HomeOption[], options: HomeOption[]) {
  const steps = shown.flatMap((option) => sequence(option, options).map(({ id }) => id));
  return [...new Set(steps)];
}
