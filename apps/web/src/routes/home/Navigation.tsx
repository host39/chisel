import { useHotkeys } from "@web/components/hotkeys";
import { Icon, Panel } from "@web/components/Studio";
import { useLibrary } from "@web/routes/home/Library";
import { Search } from "@web/routes/home/Search";
import path from "@web/routes/path";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

const shortcuts = [
  ["General", ["Search", "Ctrl", "K"], ["Keyboard Shortcuts", "Shift", "?"], ["Close", "Esc"]],
  ["Conversation", ["Type A Change", "/"], ["Add A Photo", "Ctrl", "U"]],
  [
    "The Home",
    ["Turn", "Drag"],
    ["Zoom", "Scroll"],
    ["Fit Whole Home", "F"],
    ["Take A Photo Here", "P"],
  ],
  ["Options", ["Previous Option", "["], ["Next Option", "]"], ["Compare Options", "C"]],
] as const;

type NavigationProps = {
  /** Where the arrow goes on phones: a page name and its address. The gallery by default. */
  back?: string;
  to?: string;
};

export function Navigation({ back, to = path.homes }: NavigationProps) {
  const { name, logout, busy } = useLibrary().account;
  const [sheet, show] = useState<"search" | "shortcuts">();
  const menu = useRef<HTMLDetailsElement>(null);
  const navigate = useNavigate();
  useHotkeys({ "Ctrl+k": () => open("search"), "?": () => open("shortcuts") });
  useEffect(() => {
    const outside = (event: Event) => {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menu.current?.open) return;
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", dismiss);
    };
  }, []);
  function open(next: typeof sheet) {
    if (menu.current) menu.current.open = false;
    show(next);
  }
  function go(destination: string) {
    open(undefined);
    navigate(destination);
  }
  return (
    <>
      <header className="row topbar">
        {back && (
          <Link className="icon-btn back sm:hidden" to={to} aria-label={back}>
            <Icon name="back" />
          </Link>
        )}
        <Link
          className={back ? "hidden sm:block" : undefined}
          to={path.homes}
          aria-label="Your Homes"
        >
          <img src="/chisel-lockup.svg" alt="Chisel" width="91" height="30" />
        </Link>
        <nav className="ml-auto flex items-center gap-2 sm:gap-3" aria-label="Account and tools">
          <button
            type="button"
            className="search-trigger"
            onClick={() => open("search")}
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
          <details ref={menu} className="relative">
            <summary className="icon-btn" aria-label="More Options" title="More Options">
              <Icon name="menu" />
            </summary>
            <div className="tool-menu">
              <button type="button" onClick={() => go(path.settings)}>
                <Icon name="settings" /> Settings
              </button>
              <button type="button" onClick={() => open("shortcuts")}>
                <Icon name="help" /> Help
              </button>
              <button type="button" onClick={() => go(path.homes)}>
                <Icon name="home" /> Your Homes
              </button>
              <button type="button" onClick={() => go(path.archived)}>
                <Icon name="archive" /> Archived
              </button>
              {name && (
                <button type="button" disabled={busy} onClick={logout}>
                  <Icon name="logout" /> Sign Out
                </button>
              )}
            </div>
          </details>
        </nav>
      </header>
      {sheet === "search" && <Search close={() => show(undefined)} />}
      {sheet === "shortcuts" && (
        <Panel title="Keyboard Shortcuts" close={() => show(undefined)}>
          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
            {shortcuts.map(([group, ...rows]) => (
              <section key={group}>
                <h3 className="eyebrow text-muted mb-2">{group}</h3>
                {rows.map(([label, ...keys]) => (
                  <div key={label} className="row setting">
                    <span>{label}</span>
                    <span className="flex gap-1">
                      {keys.map((key) => (
                        <kbd key={key}>{key}</kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}

export function Notice() {
  const { notice } = useLibrary();
  return notice ? (
    <p role="status" className="notice">
      {notice}
    </p>
  ) : null;
}

export function Disclaimer() {
  return (
    <p className="disclaimer">
      A visual approximation, not a guarantee of size, fit, color or code compliance.
    </p>
  );
}
