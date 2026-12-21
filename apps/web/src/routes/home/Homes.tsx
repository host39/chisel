import type { ProjectResponse } from "@chisel/contracts";
import { type Cover, listCovers } from "@web/api/routes/covers";
import { addPhoto } from "@web/api/routes/photos";
import {
  createProject,
  deleteProject,
  listProjects,
  updateProject,
} from "@web/api/routes/projects";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Connections } from "@web/components/Recipients";
import { Icon } from "@web/components/Studio";
import { HomeCard } from "@web/routes/home/HomeCard";
import { Navigation } from "@web/routes/home/Navigation";
import { Picker, prepare } from "@web/routes/home/Upload";
import { Workspace } from "@web/routes/home/Workspace";
import { type SubmitEvent, useEffect, useRef, useState } from "react";

type Account = { name: string; logout: () => Promise<void>; busy: boolean };
type Editor = { kind: "new" } | { kind: "edit" | "delete"; home: ProjectResponse };

export function Homes({ name, logout, busy }: Account) {
  const [homes, setHomes] = useState<ProjectResponse[]>([]);
  const [selected, setSelected] = useState<string>();
  const [editor, setEditor] = useState<Editor>();
  const [photos, setPhotos] = useState(false);
  const [designs, setDesigns] = useState(false);
  const [warning, warn] = useState("");
  const [covers, setCovers] = useState<Map<string, Cover>>();
  useEffect(() => {
    if (selected) return;
    const controller = new AbortController();
    listCovers(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted)
          setCovers(new Map(result.map((cover) => [cover.id, cover])));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPhotos(false);
          setDesigns(false);
          setCovers(undefined);
        }
      });
    return () => controller.abort();
  }, [selected]);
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
  function saved(home: ProjectResponse, removed: boolean, warning = "") {
    setHomes((previous) => [
      ...(removed ? [] : [home]),
      ...previous.filter((item) => item.id !== home.id),
    ]);
    setSelected(removed ? undefined : home.id);
    setEditor(undefined);
    warn(warning);
  }
  function open(id?: string) {
    setSelected(id);
    setPhotos(false);
    setDesigns(false);
    warn("");
    window.scrollTo(0, 0);
  }
  const active = homes.find((home) => home.id === selected);
  const results = homes.filter((home) => {
    const cover = covers?.get(home.id);
    return (!photos || cover?.savedView || cover?.coverPhoto) && (!designs || cover?.optionCount);
  });
  return (
    <Connections>
      <PageTitle page={active?.name ?? "Your Homes"} />
      <Navigation
        name={name}
        busy={busy}
        logout={logout}
        homes={homes}
        active={active}
        open={open}
      />
      {warning && (
        <p role="alert" className="setting">
          {warning}
        </p>
      )}
      {active ? (
        <Workspace
          key={active.id}
          home={active}
          edit={() => setEditor({ kind: "edit", home: active })}
        />
      ) : (
        <>
          <section className="gallery-heading">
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
            {covers && homes.length > 0 && (
              <div className="flex gap-2">
                <button
                  type="button"
                  className="pill"
                  aria-pressed={photos}
                  onClick={() => setPhotos(!photos)}
                >
                  Has Photos
                </button>
                <button
                  type="button"
                  className="pill"
                  aria-pressed={designs}
                  onClick={() => setDesigns(!designs)}
                >
                  Has Options
                </button>
              </div>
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
            <>
              {(photos || designs) && !results.length && (
                <p role="status" className="mb-5">
                  No homes match these filters.
                </p>
              )}
              {results.some((home) => covers?.get(home.id)?.savedView) && (
                <p className="mb-4 text-sm text-muted">
                  A visual approximation, not a guarantee of size, fit, color or code compliance.
                </p>
              )}
              <div className="home-grid">
                {results.map((home) => (
                  <HomeCard
                    key={home.id}
                    home={home}
                    cover={covers?.get(home.id)}
                    open={() => open(home.id)}
                  />
                ))}
                <button
                  type="button"
                  className={homes.length ? "home-card new-home floating" : "home-card new-home"}
                  onClick={() => setEditor({ kind: "new" })}
                >
                  <span className="round">
                    <Icon name="plus" size={22} />
                  </span>
                  <span className="home-title">Start a New Home</span>
                  <span className="text-sm">From a floor plan</span>
                </button>
              </div>
            </>
          )}
        </>
      )}
      {editor && (
        <HomeEditor
          editor={editor}
          close={() => setEditor(undefined)}
          saved={saved}
          remove={(home) => setEditor({ kind: "delete", home })}
        />
      )}
    </Connections>
  );
}

type EditorProps = {
  editor: Editor;
  close: () => void;
  saved: (home: ProjectResponse, removed: boolean, warning?: string) => void;
  remove: (home: ProjectResponse) => void;
};
function HomeEditor({ editor, close, saved, remove }: EditorProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [file, attach] = useState<File>();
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
      const plan = file ? await prepare(file, "plan") : undefined;
      const result = home ? await updateProject(home.id, input) : await createProject(input);
      saved(result.data, false, await uploadPlan(result.data.id, plan));
    } catch {
      setError(
        file
          ? "Couldn’t save your changes. Use an image or an unlocked single-page PDF. Check your connection and try again."
          : "Couldn’t save your changes. Check your connection and try again."
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby="editor-heading"
      className="panel"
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
                className="field project-name"
                name="name"
                required
                maxLength={100}
                defaultValue={home?.name}
                placeholder="Lakeview Apartment"
              />
            </label>
            {!home &&
              (file ? (
                <div className="row setting">
                  <span className="truncate">{file.name}</span>
                  <button
                    type="button"
                    className="pill"
                    disabled={saving}
                    onClick={() => attach(undefined)}
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <Picker purpose="plan" staged busy={saving} upload={(file) => attach(file)} />
              ))}
            <label>
              <span className="eyebrow">Project notes (optional)</span>
              <textarea
                rows={home ? 3 : 1}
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

async function uploadPlan(id: string, body?: Blob) {
  if (!body) return;
  try {
    await addPhoto(id, "plan", body);
  } catch {
    return "Home created. The plan didn’t upload. Check your connection and add the plan again.";
  }
}
