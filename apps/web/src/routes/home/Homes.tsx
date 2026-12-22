import type { Cover } from "@web/api/routes/covers";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Icon } from "@web/components/Studio";
import { DefaultLoading } from "@web/components/Suspense/DefaultLoading";
import { Damaged } from "@web/encryption/Damaged";
import { homeApi } from "@web/homes";
import { HomeCard } from "@web/routes/home/HomeCard";
import { useLibrary } from "@web/routes/home/Library";
import { Disclaimer, Navigation, Notice } from "@web/routes/home/Navigation";
import { useState } from "react";

const statuses = ["Any", "Notes To Answer", "Ready", "Getting Started"] as const;
type Status = (typeof statuses)[number];

function matches(status: Status, cover?: Cover) {
  if (status === "Any") return true;
  if (!cover?.optionCount) return status === "Getting Started";
  return status === (cover.openNotes ? "Notes To Answer" : "Ready");
}

export function Homes({ archived }: { archived: boolean }) {
  const { homes, load, retry, covers, edit } = useLibrary();
  const [photos, setPhotos] = useState(false);
  const [status, setStatus] = useState<Status>("Any");
  const gallery = homes.filter((home) => home.archived === archived);
  const results = gallery.filter((home) => {
    const cover = covers?.get(home.id);
    return (!photos || cover?.savedView || cover?.coverPhoto) && matches(status, cover);
  });
  const title = archived ? "Archived Homes" : "Your Homes";
  return (
    <>
      <PageTitle page={title} />
      <Navigation back={archived ? "Your Homes" : undefined} />
      <Notice />
      <Damaged />
      <section className="gallery-heading">
        <div>
          <p className="eyebrow text-muted mb-2 hidden sm:block">
            {new Intl.DateTimeFormat("en", {
              weekday: "long",
              month: "long",
              day: "numeric",
            }).format(new Date())}
          </p>
          <h1 className="display">{title}</h1>
        </div>
        {covers && gallery.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <label className="pill">
              Status:
              <select
                aria-label="Status"
                value={status}
                onChange={(event) => setStatus(event.target.value as Status)}
              >
                {statuses.map((name) => (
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
          </div>
        )}
      </section>
      {load === "failed" && (
        <p role="alert">
          Couldn’t load your homes.{" "}
          <button className="link" type="button" onClick={retry}>
            Try Again
          </button>
        </p>
      )}
      {load === "loading" && <DefaultLoading label="Loading Your Homes" />}
      {load === "ready" && (
        <>
          {archived && !gallery.length && (
            <p role="status" className="setting">
              No archived homes yet. Open Home Details to archive a home.
            </p>
          )}
          {gallery.length > 0 && !results.length && (
            <p role="status" className="mb-5">
              No homes match these filters.
            </p>
          )}
          <div className="home-grid">
            {results.map((home) => (
              <HomeCard key={home.id} home={home} cover={covers?.get(home.id)} />
            ))}
            {!archived && (
              <button
                type="button"
                className={gallery.length ? "home-card new-home floating" : "home-card new-home"}
                onClick={() => edit({ kind: "new" })}
              >
                <span className="round">
                  <Icon name="plus" size={22} />
                </span>
                <span className="home-title">Start A New Home</span>
                <span className="caption">From a floor plan</span>
              </button>
            )}
            {!archived && !homes.some((home) => home.name === sampleName) && <SampleHome />}
          </div>
          <Disclaimer />
        </>
      )}
    </>
  );
}

const sampleName = "Bengaluru 4 BHK";

function SampleHome() {
  const { opened } = useLibrary();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function start() {
    setBusy(true);
    setError(false);
    try {
      opened(await homeApi().createSample());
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
        aria-label={`Try ${sampleName}`}
        disabled={busy}
        onClick={start}
      >
        <span className="home-cover">
          <img
            className="cover-image"
            loading="lazy"
            alt=""
            src={new URL("../../../../../examples/bengaluru/living-b.png", import.meta.url).href}
          />
        </span>
        <span className="home-caption">
          <span className="eyebrow">Sample Home · AI Preview</span>
          <span className="home-title">Try {sampleName}</span>
          <span role="status">
            {busy ? "Creating your copy…" : "Create your own copy · 2 options"}
          </span>
        </span>
      </button>
      {error && <p role="alert">Couldn’t open the sample. Check Your Homes before trying again.</p>}
    </div>
  );
}
