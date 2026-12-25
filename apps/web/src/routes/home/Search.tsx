import { Photo } from "@web/components/Photo";
import { useRecipients } from "@web/components/Recipients";
import { Icon, Panel } from "@web/components/Studio";
import { homeStatus, MiniPlan } from "@web/routes/home/HomeCard";
import { HomeContext } from "@web/routes/home/home";
import { useLibrary } from "@web/routes/home/Library";
import { swatch } from "@web/routes/home/MoodBoard";
import { changeName, optionLetter, optionName, wallName } from "@web/routes/home/options";
import path from "@web/routes/path";
import { type ReactNode, useContext, useState } from "react";
import { useNavigate } from "react-router-dom";

type Result = { id: string; name: string; detail: string; picture: ReactNode; open: () => void };

export function Search({ close }: { close: () => void }) {
  const [query, setQuery] = useState("");
  const [selected, setTab] = useState<"Search" | "Ask AI">("Search");
  const chat = useRecipients()?.chat;
  const tab = chat ? selected : "Search";
  const groups = useResults(query.trim().toLocaleLowerCase());
  const found = groups.flatMap(({ results }) => results);
  function open(result?: Result) {
    if (!result) return;
    close();
    result.open();
  }
  return (
    <Panel title="Search" plain close={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (tab === "Search") open(found[0]);
        }}
      >
        <label className="search-field">
          <Icon name="search" />
          <input
            placeholder={tab === "Search" ? "Search homes, photos and colors" : "Describe a change"}
            value={query}
            maxLength={2000}
            aria-label={tab}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="button" aria-label="Close" onClick={close}>
            <kbd>Esc</kbd>
          </button>
        </label>
        {chat && (
          <div role="tablist" className="tabs">
            {(["Search", "Ask AI"] as const).map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={tab === name}
                onClick={() => setTab(name)}
              >
                {name === "Ask AI" && <Icon name="spark" size={14} />}
                {name}
              </button>
            ))}
          </div>
        )}
      </form>
      {tab === "Ask AI" ? (
        <Ask text={query.trim()} close={close} />
      ) : (
        <div className="results">
          {groups.map(({ name, results }) => (
            <section key={name}>
              <h3 className="eyebrow text-muted">{name}</h3>
              {results.map((result) => (
                <button
                  key={result.id}
                  type="button"
                  className="result"
                  onClick={() => open(result)}
                >
                  <span className="thumbnail">{result.picture}</span>
                  <span className="min-w-0">
                    <strong className="block truncate">{result.name}</strong>
                    <span className="caption block truncate">{result.detail}</span>
                  </span>
                </button>
              ))}
            </section>
          ))}
          {!found.length && <p className="caption p-5">Nothing found.</p>}
        </div>
      )}
    </Panel>
  );
}

function Ask({ text, close }: { text: string; close: () => void }) {
  const open = useContext(HomeContext);
  const navigate = useNavigate();
  if (!open?.current)
    return <p className="caption p-5">Open a home first. Then describe a change to it here.</p>;
  return (
    <div className="grid justify-items-start gap-3 p-5">
      <p className="caption">
        Your text moves to the conversation of {open.home.name}. Check it there before you send it.
      </p>
      <button
        type="button"
        className="primary accent"
        disabled={!text}
        onClick={() => {
          open.write(text);
          close();
          navigate(path.home(open.home.id), { state: { compose: true } });
        }}
      >
        Draft This Change
      </button>
    </div>
  );
}

/** Photos, colors and options of the open home, and every home that is not archived. */
function useResults(query: string) {
  const { homes, covers } = useLibrary();
  const open = useContext(HomeContext);
  const navigate = useNavigate();
  const matches = (...texts: string[]) =>
    texts.some((text) => text.toLocaleLowerCase().includes(query));
  const groups: { name: string; results: Result[] }[] = [];
  if (open?.current && query) {
    const { home, options, current, choose, select } = open;
    const visit = (option: string) => {
      choose(option);
      navigate(path.home(home.id));
    };
    const { rooms } = current.layout;
    groups.push(
      {
        name: "Photos",
        results: options.flatMap((option) =>
          option.views.flatMap((view): Result[] => {
            const room = option.layout.rooms[view.room]?.name ?? "Room";
            const detail = `Option ${optionLetter(option, options)} · ${optionName(option, options)}`;
            if (!matches(room, detail)) return [];
            return [
              {
                id: `${option.id}-${view.room}-${view.side}`,
                name: `${room}, facing ${view.side}`,
                detail,
                picture: <Photo project={home.id} id={option.id} camera={view} label="" />,
                open: () => navigate(path.photo(home.id, option.id, view)),
              },
            ];
          })
        ),
      },
      {
        name: "Mood Board",
        results: current.changes.flatMap((change, index): Result[] => {
          const name = changeName(change);
          const detail = `${wallName(change)} · ${rooms[change.room].name}`;
          if (!matches(name, detail, change.kind)) return [];
          return [
            {
              id: `change-${index}`,
              name,
              detail,
              picture: <span style={{ background: swatch(change) }} />,
              open: () => {
                select(change.room);
                visit(current.id);
              },
            },
          ];
        }),
      },
      {
        name: "Options",
        results: options.flatMap((option): Result[] => {
          const name = optionName(option, options);
          const letter = `Option ${optionLetter(option, options)}`;
          if (!matches(name, letter, option.request ?? "")) return [];
          return [
            {
              id: option.id,
              name,
              detail: letter,
              picture: <MiniPlan rooms={option.layout.rooms} changes={option.changes} />,
              open: () => visit(option.id),
            },
          ];
        }),
      }
    );
  }
  groups.push({
    name: "Homes",
    results: homes
      .filter((home) => !home.archived && matches(home.name, home.context))
      .map((home) => {
        const cover = covers?.get(home.id);
        return {
          id: home.id,
          name: home.name,
          detail: homeStatus(cover),
          picture: cover?.rooms.length ? <MiniPlan rooms={cover.rooms} /> : <Icon name="home" />,
          open: () => navigate(path.home(home.id)),
        };
      }),
  });
  return groups
    .map(({ name, results }) => ({ name, results: results.slice(0, 6) }))
    .filter(({ results }) => results.length);
}
