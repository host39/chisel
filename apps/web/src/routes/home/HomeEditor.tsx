import type { LayoutDto, ProjectResponse } from "@chisel/contracts";
import { ApiError } from "@web/api/client";
import { recipientName, useRecipients } from "@web/components/Recipients";
import { Icon } from "@web/components/Studio";
import { homeApi } from "@web/homes";
import { Picker, prepare } from "@web/routes/home/Upload";
import { isSvg, readSvg } from "@web/routes/home/vector";
import { type SubmitEvent, useEffect, useRef, useState } from "react";

export type Editor = { kind: "new" } | { kind: "edit" | "delete"; home: ProjectResponse };

type EditorProps = {
  editor: Editor;
  close: () => void;
  opened: (home: ProjectResponse, notice?: string) => void;
  changed: (home: ProjectResponse) => void;
  moved: (home: ProjectResponse) => void;
  removed: (home: ProjectResponse) => void;
  remove: (home: ProjectResponse) => void;
};
export function HomeEditor({
  editor,
  close,
  opened,
  changed,
  moved,
  removed,
  remove,
}: EditorProps) {
  const vision = useRecipients()?.vision;
  const ref = useRef<HTMLDialogElement>(null);
  const createId = useRef<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState("Saving…");
  const [file, attach] = useState<File>();
  const home = editor.kind === "new" ? undefined : editor.home;
  const deleting = editor.kind === "delete";
  const reads = !!file && (!!vision || isSvg(file));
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
      moved((await homeApi().setArchived(home.id, !home.archived)).data);
    } catch {
      setError("Couldn’t move this home. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }
  async function store(name: string, context: string) {
    if (!name) {
      setError("Enter a name for your home.");
      return;
    }
    if (home) {
      changed(
        (
          await homeApi().updateProject(home.id, {
            name,
            context: context === home.context.replace(/\r\n?/g, "\n") ? home.context : context,
            original: { name: home.name, context: home.context },
          })
        ).data
      );
      return;
    }
    const plan = file && (isSvg(file) ? await readSvg(file) : await prepare(file, "plan"));
    createId.current ??= crypto.randomUUID();
    const created = (await homeApi().createProject({ id: createId.current, name, context })).data;
    setStep(reads ? "Reading Your Plan…" : "Uploading…");
    const planNotice = await addPlan(created.id, plan, !!vision);
    const detailsNotice =
      created.name !== name || created.context !== context
        ? "This home was already created. Open Home Details to change its name or notes."
        : undefined;
    opened(created, [detailsNotice, planNotice].filter(Boolean).join(" "));
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");
    setStep("Saving…");
    setSaving(true);
    try {
      if (editor.kind === "delete") {
        await homeApi().deleteProject(editor.home.id);
        removed(editor.home);
      } else {
        await store(String(data.get("name")).trim(), String(data.get("context")).trim());
      }
    } catch (reason) {
      setError(saveError(reason, file));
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
        // Closing the file chooser also sends a cancel event here.
        if (event.target !== ref.current) return;
        event.preventDefault();
        if (!saving) close();
      }}
    >
      <form className="grid gap-6" onSubmit={submit}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="home-title" id="editor-heading">
            {editorTitle[editor.kind]}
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
            {!home && <PlanField file={file} attach={attach} busy={saving} />}
            <label>
              <span className="eyebrow">Notes (Optional)</span>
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
        {home && !deleting && <ArchiveField home={home} busy={saving} move={move} />}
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
          <button type="button" className="secondary" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary accent" disabled={saving}>
            {saving ? step : reads ? "Read My Plan" : actionTitle[editor.kind]}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function ArchiveField({
  home,
  busy,
  move,
}: {
  home: ProjectResponse;
  busy: boolean;
  move: (home: ProjectResponse, form: HTMLFormElement | null) => Promise<void>;
}) {
  return (
    <div className="setting flex flex-wrap items-center justify-between gap-3">
      <p className="max-w-xs text-sm">
        {home.archived
          ? "Show this home in Your Homes and search again."
          : "Hide this home from Your Homes and search. Keep all photos and options."}
      </p>
      <button
        type="button"
        className="small-btn"
        disabled={busy}
        onClick={(event) => move(home, event.currentTarget.form)}
      >
        <Icon name={home.archived ? "home" : "archive"} />
        {home.archived ? "Restore Home" : "Archive Home"}
      </button>
    </div>
  );
}

function PlanField({
  file,
  attach,
  busy,
}: {
  file?: File;
  attach: (file?: File) => void;
  busy: boolean;
}) {
  const vision = useRecipients()?.vision;
  if (!file) return <Picker purpose="plan" busy={busy} upload={attach} />;
  return (
    <div className="setting">
      <div className="row">
        <span className="truncate">
          {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB
        </span>
        <button type="button" className="pill" disabled={busy} onClick={() => attach(undefined)}>
          Remove
        </button>
      </div>
      <p className="caption mt-2 flex items-center gap-2">
        <Icon name="lock" size={14} />
        {isSvg(file)
          ? "Read in this browser. No AI receives it."
          : vision
            ? `Read by ${recipientName(vision)}. Your plan goes only to that AI connection.`
            : "Saved on your Chisel server. No AI receives it."}
      </p>
    </div>
  );
}

function saveError(reason: unknown, file?: File) {
  if (reason instanceof ApiError && reason.code === "PROJECT_CHANGED") return reason.message;
  if (!file) return "Couldn’t save your changes. Check your connection and try again.";
  if (isSvg(file) && reason instanceof Error && !(reason instanceof ApiError))
    return reason.message;
  return "Couldn’t open this plan. Use an image, a simple SVG or an unlocked single-page PDF. Check your connection and try again.";
}

const editorTitle = { new: "Start A New Home", edit: "Home Details", delete: "Delete Home?" };
const actionTitle = { new: "Create Home", edit: "Save Changes", delete: "Delete Home" };

/** The home exists by now, so a problem with its plan becomes a notice on its page. */
async function addPlan(id: string, plan: Blob | LayoutDto | undefined, read: boolean) {
  if (!plan) return;
  try {
    if (!(plan instanceof Blob)) {
      await homeApi().importLayout(id, plan);
      return;
    }
    const photo = await homeApi().addPhoto(id, "plan", plan);
    if (read) await homeApi().readPlan(id, photo.id);
  } catch (reason) {
    return `Home created, but the plan needs another try. ${
      reason instanceof ApiError ? reason.message : "Check your connection."
    }`;
  }
}
