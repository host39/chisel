import { type ReactNode, useEffect, useRef } from "react";

const paths = {
  search: "M16 16l5 5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0",
  menu: "M4 12h1m6.5 0h1m6.5 0h1",
  plus: "M12 4v16M4 12h16",
  close: "m6 6 12 12M6 18 18 6",
  back: "m14 5-7 7 7 7",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4.5 2.6C12 12.5 12 13 12 14m0 3v.1",
  settings:
    "M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M10 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0m8 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0m-6 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  logout: "M10 4H4v16h6M9 12h12m-5-5 5 5-5 5",
  send: "M4 12h16m-7-7 7 7-7 7",
  image: "M4 3h16v18H4zM4 16l4-4 4 4 4-6 4 6M10 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0",
  camera: "M3 6h5l2-3h4l2 3h5v14H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  fit: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  upload: "M12 16V4M7 9l5-5 5 5M3 14v6h18v-6",
  archive: "M3 4h18v4H3zM5 8v12h14V8m-9 4h4",
  home: "M3 11l9-8 9 8M5 10v11h14V10m-9 11v-7h4v7",
  turnLeft: "M4 4v6h6M4.6 10a8 8 0 1 1-.6 5",
  turnRight: "M20 4v6h-6M19.4 10a8 8 0 1 0 .6 5",
  photo: "M20 11V4H4v16h9M4 16l4-4 4 4 3-4M18 15v6m-3-3h6M10 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0",
  compare: "M3 4h18v16H3zM12 4v16",
  star: "m12 3 2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z",
  spark: "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z",
  download: "M12 4v12m-5-5 5 5 5-5M4 20h16",
  check: "m5 12 5 5 9-10",
  file: "M6 3h8l4 4v14H6zM14 3v5h4",
  lock: "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3",
  chat: "M3 4h18v13H9l-6 4zM7 9h10m-10 4h6",
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className="shrink-0"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "menu" ? 3 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function Panel({
  title,
  children,
  close,
  wide = false,
  plain = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  /** The content brings its own heading and field. */
  plain?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector("input")?.focus();
    return () => dialog?.close();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc closes a dialog on its own.
    <dialog
      className={`panel ${wide ? "wide" : ""} ${plain ? "plain" : ""}`}
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        // A file chooser or a dialog inside this one also sends its cancel event here.
        if (event.target === ref.current) close();
      }}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      {!plain && (
        <header className="row mb-6">
          <h2 className="home-title">{title}</h2>
          <button type="button" className="round" onClick={close} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
      )}
      {children}
    </dialog>
  );
}
