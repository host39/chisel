import type { HomeOption } from "@chisel/contracts";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Photo } from "@web/components/Photo";
import { Icon } from "@web/components/Studio";
import { MiniPlan } from "@web/routes/home/HomeCard";
import { useHome } from "@web/routes/home/home";
import { Disclaimer, Navigation } from "@web/routes/home/Navigation";
import {
  authorName,
  counterpart,
  differingView,
  inOrder,
  optionLetter,
  optionName,
  parentOf,
  plural,
} from "@web/routes/home/options";
import path from "@web/routes/path";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

const authors = {
  Anyone: undefined,
  You: "conversation",
  "Outside Assistant": "assistant",
  "Plan Reader": "plan",
} as const;
type Author = keyof typeof authors;

export function OptionsPage() {
  const { home, options, current, choose } = useHome();
  const [author, setAuthor] = useState<Author>("Anyone");
  const [photos, setPhotos] = useState(false);
  const navigate = useNavigate();
  const shown = options
    .filter(
      (option) =>
        (!authors[author] || option.author === authors[author]) &&
        (!photos || option.views.length > 0)
    )
    .reverse();
  const other = current && counterpart(current, options);
  const pair = current && other && inOrder(current, other, options);
  function open(option: HomeOption) {
    choose(option.id);
    navigate(path.home(home.id));
  }
  return (
    <>
      <PageTitle page={`Options For ${home.name}`} />
      <Navigation back={home.name} to={path.home(home.id)} />
      <div className="studio-title">
        <h1 className="display">Every Option For The Home</h1>
        <p className="caption">
          {home.name} · {plural(options.length, "option")} · Each one stays as it was
        </p>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <label className="pill">
          Made By:
          <select
            aria-label="Made By"
            value={author}
            onChange={(event) => setAuthor(event.target.value as Author)}
          >
            {Object.keys(authors).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="pill"
          aria-pressed={photos}
          onClick={() => setPhotos(!photos)}
        >
          Has Photos
        </button>
        <span className="caption ml-auto hidden sm:block">
          Click an option to open the home with it
        </span>
      </div>
      <div className="option-sheet">
        {shown.map((option) => {
          const parent = parentOf(option, options);
          return (
            <button
              key={option.id}
              type="button"
              className="option-card"
              aria-pressed={option.id === current?.id}
              onClick={() => open(option)}
            >
              <span className="option-picture">
                {option.views[0] ? (
                  <Photo project={home.id} id={option.id} camera={option.views[0]} label="" />
                ) : (
                  <MiniPlan rooms={option.layout.rooms} changes={option.changes} />
                )}
              </span>
              <span className="row">
                <strong>Option {optionLetter(option, options)}</strong>
                <span className="caption">
                  {option.id === current?.id
                    ? "Current"
                    : option.kept
                      ? "Kept"
                      : parent && `From Option ${optionLetter(parent, options)}`}
                </span>
              </span>
              <span className="home-title">{optionName(option, options)}</span>
              <span className="caption">{authorName(option)}</span>
            </button>
          );
        })}
        <div className="option-card empty">
          <h2 className="home-title">Start From Any Option</h2>
          <p className="caption">
            Change any option and Chisel keeps the change as a new option. Nothing is lost.
          </p>
          {pair && (
            <Link
              className="small-btn"
              to={path.compare(home.id, pair, differingView(pair[0], pair[1]))}
            >
              <Icon name="compare" size={14} /> Compare Any Two
            </Link>
          )}
          {current && (
            <Link className="small-btn" to={path.plan(home.id)}>
              Correct The Plan
            </Link>
          )}
        </div>
      </div>
      {!shown.length && <p role="status">No options match these filters.</p>}
      <Disclaimer />
    </>
  );
}
