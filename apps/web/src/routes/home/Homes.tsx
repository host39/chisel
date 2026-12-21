import type { ProjectResponse } from "@chisel/contracts";
import { type Cover, listCovers } from "@web/api/routes/covers";
import { addPhoto } from "@web/api/routes/photos";
import {
  createProject,
  createSample,
  deleteProject,
  listProjects,
  setArchived,
  updateProject,
} from "@web/api/routes/projects";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Connections } from "@web/components/Recipients";
import { Icon } from "@web/components/Studio";
import { Composer } from "@web/routes/home/EditDraft";
import { HomeCard } from "@web/routes/home/HomeCard";
import { Navigation } from "@web/routes/home/Navigation";
import { Picker, prepare } from "@web/routes/home/Upload";
import { Workspace } from "@web/routes/home/Workspace";
import { type SubmitEvent, useEffect, useRef, useState } from "react";

type Account = { name: string; logout: () => Promise<void>; busy: boolean };
type Editor = { kind: "new" } | { kind: "edit" | "delete"; home: ProjectResponse };

export function Homes(account: Account) {
  const composer = useRef<HTMLInputElement>(null);
  return (
    <Composer.Provider value={composer}>
      <Library {...account} />
    </Composer.Provider>
  );
}

function Library({ name, logout, busy }: Account) {
  const [homes, setHomes] = useState<ProjectResponse[]>([]);
  const [archived, showArchive] = useState(false);
  const [notice, announce] = useState("");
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
    setEditor(undefined);
    if (editor?.kind === "edit" && editor.home.archived !== home.archived) {
      open();
      announce(
        home.archived
          ? "Home moved to Archived. Your photos and options are saved."
          : "Home restored to Your Homes."
      );
      return;
    }
    open(removed ? undefined : home.id, home.archived);
    warn(warning);
  }
  function open(id?: string, archived = false) {
    announce("");
    showArchive(archived);
    setSelected(id);
    setPhotos(false);
    setDesigns(false);
    warn("");
    window.scrollTo(0, 0);
  }
  const active = homes.find((home) => home.id === selected);
  const gallery = homes.filter((home) => home.archived === archived);
  const title = archived ? "Archived Homes" : "Your Homes";
  const results = gallery.filter((home) => {
    const cover = covers?.get(home.id);
    return (!photos || cover?.savedView || cover?.coverPhoto) && (!designs || cover?.optionCount);
  });
  return (
    <Connections>
      <PageTitle page={active?.name ?? title} />
      <Navigation
        name={name}
        busy={busy}
        logout={logout}
        archived={archived}
        homes={homes.filter((home) => !home.archived)}
        active={active}
        open={open}
      />
      <GalleryNotice notice={notice} warning={warning} archived={active?.archived} />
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
              <h1 className="display">{title}</h1>
            </div>
            {covers && gallery.length > 0 && (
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
              {archived && !gallery.length && (
                <p role="status" className="setting">
                  No archived homes yet. Open Home Details to archive a home.
                </p>
              )}
              {(photos || designs) && !results.length && (
                <p role="status" className="mb-5">
                  No homes match these filters.
                </p>
              )}
              <p className="mb-4 text-sm text-muted">
                A visual approximation, not a guarantee of size, fit, color or code compliance.
              </p>
              <div className="home-grid">
                {results.map((home) => (
                  <HomeCard
                    key={home.id}
                    home={home}
                    cover={covers?.get(home.id)}
                    open={() => open(home.id, home.archived)}
                  />
                ))}
                {!archived && (
                  <button
                    type="button"
                    className={
                      gallery.length ? "home-card new-home floating" : "home-card new-home"
                    }
                    onClick={() => setEditor({ kind: "new" })}
                  >
                    <span className="round">
                      <Icon name="plus" size={22} />
                    </span>
                    <span className="home-title">Start a New Home</span>
                    <span className="text-sm">From a floor plan</span>
                  </button>
                )}
                {!archived && <SampleHome onCreated={(home) => saved(home, false)} />}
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

function GalleryNotice({
  notice,
  warning,
  archived,
}: {
  notice: string;
  warning: string;
  archived?: boolean;
}) {
  return (
    <>
      {notice && (
        <p role="status" className="setting text-sm">
          {notice}
        </p>
      )}
      {archived && (
        <p className="setting text-sm">
          Archived home · Restore in Home Details to show this home in search and Your Homes.
        </p>
      )}
      {warning && (
        <p role="alert" className="setting">
          {warning}
        </p>
      )}
    </>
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
  async function move(home: ProjectResponse, form: HTMLFormElement | null) {
    if (!form) return;
    const fields = new FormData(form);
    if (
      fields.get("name") !== home.name ||
      fields.get("context") !== home.context.replace(/\r\n?/g, "\n")
    ) {
      setError("Save your changes first or reopen Home Details to discard them.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await setArchived(home.id, !home.archived);
      saved(result.data, false);
    } catch {
      setError("Couldn’t move this home. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }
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
                readOnly={saving}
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
                readOnly={saving}
                maxLength={4000}
                defaultValue={home?.context}
                placeholder="What should we keep in mind about this home?"
              />
            </label>
          </>
        )}
        {editor.kind === "edit" && (
          <div className="setting flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xs text-sm">
              {editor.home.archived
                ? "Show this home in Your Homes and search again."
                : "Hide this home from Your Homes and search. Keep all photos and options."}
            </p>
            <button
              type="button"
              className="small-btn"
              disabled={saving}
              onClick={(event) => move(editor.home, event.currentTarget.form)}
            >
              <Icon name={editor.home.archived ? "home" : "archive"} />
              {editor.home.archived ? "Restore Home" : "Archive Home"}
            </button>
          </div>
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

function SampleHome({ onCreated }: { onCreated: (home: ProjectResponse) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function start() {
    setBusy(true);
    setError(false);
    try {
      onCreated(await createSample());
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  return (
    <div className="grid">
      <button
        type="button"
        className="home-card text-left"
        aria-label="Try Bengaluru 4 BHK"
        disabled={busy}
        onClick={start}
      >
        <span className="home-cover">
          <img
            loading="lazy"
            alt=""
            src={new URL("../../../../../examples/bengaluru/living-b.png", import.meta.url).href}
          />
        </span>
        <span className="home-caption">
          <span className="eyebrow">Sample home · AI preview</span>
          <span className="home-title">Try Bengaluru 4 BHK</span>
          <span role="status">
            {busy ? "Creating your copy…" : "Create your own copy · 2 options"}
          </span>
        </span>
      </button>
      {error && <p role="alert">Couldn’t open the sample. Check Your Homes before trying again.</p>}
    </div>
  );
}
