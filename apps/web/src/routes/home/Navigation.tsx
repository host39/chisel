import type { ProjectResponse } from "@chisel/contracts";
import { Recipients } from "@web/components/Recipients";
import { Icon, Panel } from "@web/components/Studio";
import { EditDraft } from "@web/routes/home/EditDraft";
import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  homes: ProjectResponse[];
  active?: ProjectResponse;
  archived: boolean;
  open: (id?: string, archived?: boolean) => void;
  name: string;
  logout: () => Promise<void>;
  busy: boolean;
};
type Sheet = "Search" | "Settings" | "Keyboard Shortcuts";
const colors = [
  ["Terracotta", "#a9512b"],
  ["Forest", "#3c6149"],
  ["Petrol", "#215062"],
  ["Plum", "#6d4163"],
  ["Slate", "#374552"],
];
const shortcuts = [
  ["Search homes", "Ctrl K"],
  ["Keyboard shortcuts", "Shift ?"],
  ["Close dialog", "Esc"],
  ["Previous option", "["],
  ["Next option", "]"],
  ["Fit whole home", "F"],
];
export function Navigation({ homes, open, active, archived, name, logout, busy }: Props) {
  const [sheet, setSheet] = useState<Sheet>();
  const [accent, setAccent] = useState(colors[0][1]);
  const menu = useRef<HTMLDetailsElement>(null);
  function gallery(showArchive: boolean) {
    if (menu.current) menu.current.open = false;
    open(undefined, showArchive);
  }
  function close() {
    setSheet(undefined);
  }
  const show = useCallback((next: Sheet) => {
    if (menu.current) menu.current.open = false;
    setSheet(next);
  }, []);
  useEffect(() => {
    const outside = (event: Event) => {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    const shortcuts = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      }
      if (document.querySelector("dialog[open]")) return;
      if (searchShortcut(event)) {
        event.preventDefault();
        show("Search");
      } else if (event.key === "?" && !isEditing(event)) show("Keyboard Shortcuts");
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", shortcuts);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", shortcuts);
    };
  }, [show]);
  useEffect(() => {
    const style = document.documentElement.style;
    style.setProperty("--color-accent", accent);
    style.setProperty("--color-accent-pressed", `color-mix(in srgb,${accent} 80%,black)`);
    return () => {
      style.removeProperty("--color-accent");
      style.removeProperty("--color-accent-pressed");
    };
  }, [accent]);
  return (
    <>
      <header className="row topbar">
        {active || archived ? (
          <button
            type="button"
            className="brand"
            aria-label={active?.archived ? "Archived" : "Your Homes"}
            onClick={() => gallery(!!active?.archived)}
          >
            <Icon name="back" />
            <img src="/chisel-lockup.svg" alt="Chisel" width="91" height="30" />
          </button>
        ) : (
          <img src="/chisel-lockup.svg" alt="Chisel" width="91" height="30" />
        )}
        <nav className="flex items-center gap-2 sm:gap-4" aria-label="Account and tools">
          <button
            type="button"
            className="search-trigger"
            onClick={() => show("Search")}
            aria-label="Search"
          >
            <Icon name="search" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden sm:inline">Ctrl K</kbd>
          </button>
          {name && (
            <span className="hidden items-center gap-2 sm:flex">
              <span className="avatar">{name.slice(0, 2).toLocaleUpperCase()}</span>
              <span className="max-w-40 truncate">{name}</span>
            </span>
          )}
          {name && (
            <button
              type="button"
              className="icon-btn"
              title="Sign Out"
              aria-label="Sign Out"
              disabled={busy}
              onClick={logout}
            >
              <Icon name="logout" />
            </button>
          )}
          <details ref={menu} className="relative">
            <summary className="icon-btn" aria-label="Menu">
              <Icon name="menu" />
            </summary>
            <div className="tool-menu">
              <button type="button" onClick={() => show("Settings")}>
                <Icon name="settings" /> Settings
              </button>
              <button type="button" onClick={() => show("Keyboard Shortcuts")}>
                <Icon name="help" /> Help
              </button>
              <button type="button" onClick={() => gallery(true)}>
                <Icon name="archive" /> Archived
              </button>
              {(active || archived) && (
                <button type="button" onClick={() => gallery(false)}>
                  <Icon name="home" /> Your Homes
                </button>
              )}
            </div>
          </details>
        </nav>
      </header>
      {sheet && (
        <Panel title={sheet} close={close}>
          {sheet === "Search" && (
            <Search
              close={close}
              homes={homes}
              select={(id) => {
                open(id);
                close();
              }}
            />
          )}
          {sheet === "Keyboard Shortcuts" && (
            <>
              {shortcuts.map(([label, keys]) => (
                <div key={label} className="row setting">
                  <span>{label}</span>
                  <kbd>{keys}</kbd>
                </div>
              ))}
              <p className="mt-4 text-sm">
                Drag the home to orbit. Scroll or pinch to zoom. Select a room to inspect it.
              </p>
            </>
          )}
          {sheet === "Settings" && (
            <>
              <h3 className="eyebrow mb-2">Your Home Data</h3>
              <p className="setting">Deleting a home also deletes its uploads and saved options.</p>
              <Recipients />
              <h3 className="eyebrow mt-8 mb-2">Appearance</h3>
              <div className="row setting">
                <span>Accent color</span>
                <div className="flex flex-wrap gap-1">
                  {colors.map(([label, value]) => (
                    <button
                      type="button"
                      key={label}
                      title={label}
                      aria-label={label}
                      aria-pressed={accent === value}
                      className="color-choice"
                      onClick={() => setAccent(value)}
                    >
                      <span style={{ backgroundColor: value }} />
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-sm text-muted">Applies while this workspace is open.</p>
            </>
          )}
        </Panel>
      )}
    </>
  );
}

function Search({
  homes,
  select,
  close,
}: {
  homes: ProjectResponse[];
  select: (id: string) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const results = homes.filter((home) =>
    [home.name, home.context].some((value) =>
      value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
    )
  );
  return (
    <>
      <input
        type="text"
        className="field mb-5"
        placeholder="Search homes and project notes"
        value={query}
        aria-label="Search homes"
        onChange={(event) => setQuery(event.target.value)}
      />
      <EditDraft query={query} close={close} />
      {results.map((home) => (
        <button
          key={home.id}
          type="button"
          className="row setting w-full text-left"
          onClick={() => select(home.id)}
        >
          <span className="truncate">{home.name}</span>
          <Icon name="send" />
        </button>
      ))}
      {!results.length && <p>No homes found.</p>}
    </>
  );
}

export function isEditing(event: KeyboardEvent) {
  return (
    event.target instanceof Element &&
    Boolean(event.target.closest("input,textarea,select,[contenteditable=true]"))
  );
}

function searchShortcut(event: KeyboardEvent) {
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
}
