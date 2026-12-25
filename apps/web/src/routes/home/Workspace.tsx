import type { Camera, HomeOption, PhotoResponse, ProjectResponse } from "@chisel/contracts";
import { ApiError } from "@web/api/client";
import type { Purpose } from "@web/api/routes/photos";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { DefaultLoading } from "@web/components/Suspense/DefaultLoading";
import { homeApi } from "@web/homes";
import { HomeContext } from "@web/routes/home/home";
import { useLibrary } from "@web/routes/home/Library";
import { Navigation } from "@web/routes/home/Navigation";
import { prepare } from "@web/routes/home/Upload";
import path from "@web/routes/path";
import { useCallback, useEffect, useState } from "react";
import { Link, Outlet, useParams } from "react-router-dom";

export function Workspace() {
  const { home: id } = useParams();
  const { homes, load, retry } = useLibrary();
  const home = homes.find((item) => item.id === id);
  if (home) return <Opened key={home.id} home={home} />;
  return (
    <>
      <PageTitle page="Home" />
      <Navigation back="Your Homes" />
      {load === "loading" && <DefaultLoading label="Opening Your Home" />}
      {load === "failed" && (
        <p role="alert">
          Couldn’t load your homes.{" "}
          <button className="link" type="button" onClick={retry}>
            Try Again
          </button>
        </p>
      )}
      {load === "ready" && (
        <p role="alert" className="my-8">
          This home doesn’t exist or was deleted.{" "}
          <Link className="link" to={path.homes}>
            Back To Your Homes
          </Link>
        </p>
      )}
    </>
  );
}

function sameView(view: Camera, other: Camera) {
  return view.room === other.room && view.side === other.side;
}

function Opened({ home }: { home: ProjectResponse }) {
  const [load, setLoad] = useState<"loading" | "failed" | "ready">("loading");
  const [options, setOptions] = useState<HomeOption[]>([]);
  const [files, setFiles] = useState<PhotoResponse[]>([]);
  const [active, setActive] = useState<string>();
  const [room, select] = useState(-1);
  const [draft, write] = useState("");
  const [reference, attach] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (load !== "loading") return;
    const controller = new AbortController();
    Promise.all([
      homeApi().listPhotos(home.id, controller.signal),
      homeApi().listOptions(home.id, controller.signal),
    ])
      .then(([photos, saved]) => {
        if (controller.signal.aborted) return;
        setFiles(photos);
        setOptions(saved);
        setLoad("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad("failed");
      });
    return () => controller.abort();
  }, [home.id, load]);

  const choose = useCallback((id: string) => setActive(id), []);
  function save(option: HomeOption) {
    // A new option becomes the current one on the server too, so nothing else is kept.
    setOptions((previous) => [
      option,
      ...previous.filter(({ id }) => id !== option.id).map((other) => ({ ...other, kept: false })),
    ]);
    setActive(option.id);
  }
  async function keep(option: HomeOption) {
    await homeApi().keepOption(home.id, option.id);
    setOptions((previous) => previous.map((other) => ({ ...other, kept: other.id === option.id })));
    setActive(option.id);
  }
  function photographed(id: string, camera: Camera) {
    setOptions((previous) =>
      previous.map((option) =>
        option.id === id && !option.views.some((view) => sameView(view, camera))
          ? { ...option, views: [camera, ...option.views] }
          : option
      )
    );
  }
  async function upload(file: File, purpose: Purpose, replaced?: PhotoResponse) {
    setError("");
    setBusy(true);
    try {
      // Read the new file first, so that a broken one never costs the old photo.
      const content = await prepare(file, purpose);
      if (replaced && !window.confirm("Replace this floor plan?")) return;
      const photo = await homeApi().addPhoto(home.id, purpose, content, replaced?.id);
      setFiles((previous) => [photo, ...previous.filter(({ id }) => id !== replaced?.id)]);
      return photo;
    } catch (reason) {
      setError(uploadError(reason, purpose));
    } finally {
      setBusy(false);
    }
  }
  async function remove(file: PhotoResponse) {
    const plan = file.purpose === "plan";
    if (!window.confirm(plan ? "Remove this floor plan?" : "Remove this photo?")) return false;
    setBusy(true);
    setError("");
    try {
      await homeApi().removePhoto(home.id, file.id);
      setFiles((previous) => previous.filter((other) => other.id !== file.id));
      if (reference === file.id) attach(undefined);
      return true;
    } catch {
      setError("Couldn’t remove the image. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const current =
    options.find(({ id }) => id === active) ?? options.find(({ kept }) => kept) ?? options[0];
  return (
    <HomeContext.Provider
      value={{
        home,
        options,
        current,
        choose,
        save,
        keep,
        photographed,
        plan: files.find((file) => file.purpose === "plan"),
        references: files.filter((file) => file.purpose === "reference"),
        upload,
        remove,
        busy,
        room: current?.layout.rooms[room] ? room : -1,
        select,
        draft,
        write,
        reference,
        attach,
      }}
    >
      {load === "ready" ? (
        <Outlet />
      ) : (
        <>
          <PageTitle page={home.name} />
          <Navigation back="Your Homes" />
          {load === "loading" ? (
            <DefaultLoading label="Opening Your Home" />
          ) : (
            <p role="alert">
              Couldn’t open this home.{" "}
              <button className="link" type="button" onClick={() => setLoad("loading")}>
                Try Again
              </button>
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="notice toast">
          {error}
        </p>
      )}
    </HomeContext.Provider>
  );
}

function uploadError(reason: unknown, purpose: Purpose) {
  if (reason instanceof ApiError) return reason.message;
  return purpose === "plan"
    ? "Choose a JPEG, PNG, WebP or unlocked single-page PDF and check your connection."
    : "Choose a JPEG, PNG or WebP and check your connection.";
}
