import type { ProjectResponse } from "@chisel/contracts";
import type { Cover } from "@web/api/routes/covers";
import { Connections } from "@web/components/Recipients";
import { homeApi } from "@web/homes";
import { useAccent } from "@web/routes/home/accent";
import { type Editor, HomeEditor } from "@web/routes/home/HomeEditor";
import path from "@web/routes/path";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

type Account = { name: string; logout: () => Promise<void>; busy: boolean };
type LibraryState = {
  account: Account;
  homes: ProjectResponse[];
  load: "loading" | "ready" | "failed";
  retry: () => void;
  covers?: Map<string, Cover>;
  edit: (editor: Editor) => void;
  opened: (home: ProjectResponse, notice?: string) => void;
  notice: string;
  accent: string;
  setAccent: (color: string) => void;
};

const context = createContext<LibraryState | undefined>(undefined);

export function useLibrary() {
  const library = useContext(context);
  if (!library) throw new Error("web.library.missing");
  return library;
}

export function Library({ account, children }: { account: Account; children: ReactNode }) {
  const [homes, setHomes] = useState<ProjectResponse[]>([]);
  const [load, setLoad] = useState<LibraryState["load"]>("loading");
  const [covers, setCovers] = useState<Map<string, Cover>>();
  const [editor, edit] = useState<Editor>();
  const [message, announce] = useState({ page: "", text: "" });
  const [accent, setAccent] = useAccent();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const gallery = pathname === path.homes || pathname === path.archived;

  useEffect(() => {
    if (load !== "loading") return;
    const controller = new AbortController();
    homeApi()
      .listProjects(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setHomes(result.items);
        setLoad("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad("failed");
      });
    return () => controller.abort();
  }, [load]);

  // Rooms, options and notes change inside a home. Read them again in the gallery.
  useEffect(() => {
    if (!gallery) return;
    const controller = new AbortController();
    homeApi()
      .listCovers(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted)
          setCovers(new Map(result.map((cover) => [cover.id, cover])));
      })
      .catch(() => {
        if (!controller.signal.aborted) setCovers(undefined);
      });
    return () => controller.abort();
  }, [gallery]);

  function show(page: string, text = "") {
    edit(undefined);
    announce({ page, text });
    navigate(page);
    window.scrollTo(0, 0);
  }
  function put(home: ProjectResponse) {
    setHomes((previous) => [home, ...previous.filter((item) => item.id !== home.id)]);
  }
  function opened(home: ProjectResponse, text?: string) {
    put(home);
    show(path.home(home.id), text);
  }
  return (
    <Connections>
      <context.Provider
        value={{
          account,
          homes,
          load,
          retry: () => setLoad("loading"),
          covers,
          edit,
          opened,
          notice: message.page === pathname ? message.text : "",
          accent,
          setAccent,
        }}
      >
        {children}
        {editor && (
          <HomeEditor
            editor={editor}
            close={() => edit(undefined)}
            opened={opened}
            changed={(home) => {
              put(home);
              edit(undefined);
            }}
            moved={(home) => {
              put(home);
              show(
                home.archived ? path.archived : path.homes,
                home.archived
                  ? "Home moved to Archived. Your photos and options are saved."
                  : "Home restored to Your Homes."
              );
            }}
            removed={(home) => {
              setHomes((previous) => previous.filter((item) => item.id !== home.id));
              show(home.archived ? path.archived : path.homes);
            }}
            remove={(home) => edit({ kind: "delete", home })}
          />
        )}
      </context.Provider>
    </Connections>
  );
}
