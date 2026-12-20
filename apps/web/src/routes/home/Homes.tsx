import type { ProjectResponse } from "@chisel/contracts";
import {
  createProject,
  deleteProject,
  listProjects,
  updateProject,
} from "@web/api/routes/projects";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Recipients } from "@web/components/Recipients";
import { Workspace } from "@web/routes/home/Workspace";
import { type SubmitEvent, useEffect, useRef, useState } from "react";

type Account = { name: string; logout: () => Promise<void>; busy: boolean };
type Editor = { kind: "new" } | { kind: "edit" | "delete"; home: ProjectResponse };

export function Homes({ name, logout, busy }: Account) {
  const [homes, setHomes] = useState<ProjectResponse[]>([]);
  const [selected, setSelected] = useState<string>();
  const [editor, setEditor] = useState<Editor>();
  const [filter, setFilter] = useState("");
  const [load, setLoad] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    if (load !== "loading") return;
    const controller = new AbortController();
    listProjects(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setHomes(result.items);
          setLoad("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad("failed");
      });
    return () => controller.abort();
  }, [load]);
  function saved(home: ProjectResponse, removed: boolean) {
    setHomes((previous) => [
      ...(removed ? [] : [home]),
      ...previous.filter((item) => item.id !== home.id),
    ]);
    setSelected(removed ? undefined : home.id);
    setEditor(undefined);
    setFilter("");
  }
  const active = homes.find((home) => home.id === selected);
  const results = homes.filter((home) =>
    home.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())
  );
  return (
    <>
      <PageTitle page="Your Homes" />
      <header className="flex items-center justify-between gap-4">
        <img src="/chisel-lockup.svg" alt="Chisel" width="100" height="32" />
        <div className="flex items-center gap-4 text-sm">
          <span className="hidden max-w-48 truncate sm:block">{name || "Local workspace"}</span>
          {name && (
            <button type="button" className="pill" onClick={logout} disabled={busy}>
              Sign Out
            </button>
          )}
        </div>
      </header>
      {active ? (
        <Workspace
          key={active.id}
          home={active}
          back={() => setSelected(undefined)}
          edit={() => setEditor({ kind: "edit", home: active })}
        />
      ) : (
        <>
          <section className="mt-10 mb-9 flex flex-wrap items-end justify-between gap-5 sm:mt-16 sm:mb-14">
            <div>
              <p className="eyebrow mb-2 hidden sm:block">
                {new Intl.DateTimeFormat("en", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                }).format(new Date())}
              </p>
              <h1 className="display">Your Homes</h1>
            </div>
            {homes.length > 0 && (
              <input
                className="pill w-full sm:w-56"
                type="search"
                aria-label="Search homes"
                placeholder="Search homes"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            )}
          </section>
          {load === "failed" && (
            <p role="alert">
              Couldn’t load your homes.{" "}
              <button className="underline" type="button" onClick={() => setLoad("loading")}>
                Try Again
              </button>
            </p>
          )}
          {load === "loading" && <p role="status">Loading homes…</p>}
          {load === "ready" && (
            <div className="home-grid">
              {results.map((home) => (
                <button
                  type="button"
                  key={home.id}
                  className="home-card text-left"
                  onClick={() => setSelected(home.id)}
                >
                  <span aria-hidden="true" className="home-cover grid place-items-center">
                    <svg
                      aria-hidden="true"
                      width="100"
                      height="100"
                      viewBox="0 0 100 100"
                      fill="none"
                      stroke="#766a59"
                      strokeWidth="1.25"
                    >
                      <path d="M12 47 50 26 88 47 50 69Z M12 47v9l38 21 38-21v-9M50 69v8M29 56V37l21-12 21 12v19M50 25v18l21 13M50 43 29 55M48 23V12M88 42V31M12 43V32" />
                    </svg>
                  </span>
                  <span className="block grow bg-ink px-5 py-4 text-paper">
                    <span className="eyebrow">Open home</span>
                    <span className="home-title line-clamp-2 wrap-anywhere">{home.name}</span>
                  </span>
                </button>
              ))}
              {filter && !results.length && <p>No homes match your search.</p>}
              <button
                type="button"
                className="home-card new-home"
                onClick={() => setEditor({ kind: "new" })}
              >
                <span className="round" aria-hidden="true">
                  +
                </span>
                <span className="home-title">Start a New Home</span>
                <span className="text-sm">From a floor plan</span>
              </button>
            </div>
          )}
        </>
      )}
      <Recipients />
      {editor && (
        <HomeEditor
          editor={editor}
          close={() => setEditor(undefined)}
          saved={saved}
          remove={(home) => setEditor({ kind: "delete", home })}
        />
      )}
    </>
  );
}

type EditorProps = {
  editor: Editor;
  close: () => void;
  saved: (home: ProjectResponse, removed: boolean) => void;
  remove: (home: ProjectResponse) => void;
};
function HomeEditor({ editor, close, saved, remove }: EditorProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const home = editor.kind === "new" ? undefined : editor.home;
  const deleting = editor.kind === "delete";
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");
    setSaving(true);
    try {
      if (deleting) {
        await deleteProject(editor.home.id);
        saved(editor.home, true);
        return;
      }
      const input = {
        name: String(data.get("name")).trim(),
        context: String(data.get("context")).trim(),
      };
      if (!input.name) {
        setError("Enter a name for your home.");
        return;
      }
      const result = home ? await updateProject(home.id, input) : await createProject(input);
      saved(result.data, false);
    } catch {
      setError("Couldn’t save your changes. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby="editor-heading"
      className="m-auto w-[min(34rem,94vw)] bg-paper p-6 text-ink backdrop:bg-black/45 sm:p-8"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) close();
      }}
    >
      <form className="grid gap-6" onSubmit={submit}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="home-title" id="editor-heading">
            {editorTitle(editor)}
          </h2>
          <button
            type="button"
            className="round"
            aria-label="Close"
            disabled={saving}
            onClick={close}
          >
            ×
          </button>
        </div>
        {deleting ? (
          <p className="wrap-anywhere">
            Delete “{editor.home.name}” and everything saved with it? This cannot be undone.
          </p>
        ) : (
          <>
            <label>
              <span className="eyebrow">Name</span>
              <input
                className="field"
                name="name"
                required
                maxLength={100}
                defaultValue={home?.name}
                placeholder="Lakeview Apartment"
              />
            </label>
            <label>
              <span className="eyebrow">Project notes (optional)</span>
              <textarea
                rows={3}
                className="field"
                name="context"
                maxLength={4000}
                defaultValue={home?.context}
                placeholder="What should we keep in mind about this home?"
              />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {editor.kind === "edit" && (
            <button
              type="button"
              className="mr-auto text-accent-pressed"
              disabled={saving}
              onClick={() => {
                setError("");
                remove(editor.home);
              }}
            >
              Delete
            </button>
          )}
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary bg-accent!" disabled={saving}>
            {saving ? "Saving…" : actionTitle(editor)}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function editorTitle(editor: Editor) {
  return { new: "Start a New Home", edit: "Home Details", delete: "Delete Home?" }[editor.kind];
}
function actionTitle(editor: Editor) {
  return { new: "Create Home", edit: "Save Changes", delete: "Delete Home" }[editor.kind];
}
