import {
  type Camera,
  designSchema,
  type EditRequest,
  type HomeOption,
  type HomePart,
  type LayoutDto,
  layoutSchema,
  type PlanCorrection,
  type PlanDecision,
  type ProjectCreate,
  type ProjectUpdate,
  type RecordInput,
  type RecordKind,
} from "@chisel/contracts";
import {
  checkDesign,
  checkDetails,
  cleanPhoto,
  confirmPlan,
  openNotes,
  RuleError,
  renderRoom,
  roomMarks,
} from "@chisel/wasm";
import { type Envelope, type Keys, keyId } from "@rsauth/vault";
import { ApiError } from "@web/api/client";
import {
  askCorrection,
  askEdit,
  askPhotograph,
  askPlan,
  bundledSample,
  deleteRecord,
  encryptedState,
  putRecord,
  readRecords,
  recordFile,
} from "@web/api/routes/encrypted";
import { fromBase64, pause, toBase64, toBytes } from "@web/encryption/bytes";
import { type Head, openPart, openPicture, sealPart, sealPicture } from "@web/encryption/records";
import type { Cover, Purpose } from "@web/homes";
import { photoMaker } from "@web/homes/maker";
import { log } from "@web/logging";

const MAX_PROPOSALS = 20;
const READ = 50;

type Value<K extends RecordKind> = Extract<HomePart, { kind: K }>["value"];
type Design = Value<"option">["design"];
export type Entry<K extends RecordKind = RecordKind> = Head & { kind: K; value: Value<K> };
type DamagedRecord = Head & { kid: string };

/** In the format of the server, so times sort as text. */
function time(offset = 0) {
  return new Date(Date.now() + offset).toISOString().replace("Z", "000Z");
}

function newest(one: { id: string; value: { created: string } }, two: typeof one) {
  return two.value.created.localeCompare(one.value.created) || one.id.localeCompare(two.id);
}

/** The refusals of the server's own rules, as the pages expect them. */
function rule<T>(check: () => T) {
  try {
    return check();
  } catch (error) {
    throw error instanceof RuleError ? new ApiError(error.message, 422, error.code) : error;
  }
}

/**
 * The design after an edit. The server chooses the change, but not which photo goes with it: the
 * next room picture sends that photo, so a server could ask for one that nobody meant to send.
 */
function editedDesign(design: Design, answer: Design, room: number, reference: string | null) {
  const known = new Set(design.changes.map((change) => JSON.stringify(change)));
  const added = answer.changes.at(-1);
  const kept = answer.changes.slice(0, -1);
  if (
    added?.room !== room ||
    added.reference !== reference ||
    !kept.every((change) => known.has(JSON.stringify(change)))
  )
    throw new ApiError("The server answered with another change. Try again.", 422, "EDIT_REFUSED");
  const edited = { ...design, changes: answer.changes };
  rule(() => checkDesign(edited));
  return edited;
}

/** Another device changed the record first. */
function outrun(error: unknown) {
  return error instanceof ApiError && error.code === "RECORD_CHANGED";
}

function reconcileField(current: string, submitted: string, original: string) {
  if (submitted === original) return current;
  if (current === original || current === submitted) return submitted;
  throw new ApiError(
    "These details changed in another window. Copy your edits, then reload to see the saved details.",
    422,
    "PROJECT_CHANGED"
  );
}

function gone(what: string) {
  return new ApiError(`${what} not found.`, 404, "NOT_FOUND");
}

/**
 * The homes of an encrypted account, opened in this page's memory. Pictures are opened when they
 * are shown. Every reading asks the server first what other devices changed.
 */
export class Store {
  private entries = new Map<string, Entry>();
  private broken = new Map<string, DamagedRecord>();
  /** Reading and writing records take turns, so a list never undoes a change made meanwhile. */
  private turn: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly keys: Keys,
    /** Tells the person what an AI request sends, the first time. False sends nothing. */
    private readonly agree: () => Promise<boolean>,
    /** Records known to have a key that is gone. */
    private readonly stuck: ReadonlySet<string> = new Set()
  ) {}

  /** Records that do not open: changed on the server, or damaged. */
  get damaged() {
    return [...this.broken.values()];
  }

  all<K extends RecordKind>(kind: K, home?: string) {
    return [...this.entries.values()].filter(
      (entry): entry is Entry<K> => entry.kind === kind && (!home || entry.home === home)
    );
  }

  private take<T>(work: () => Promise<T>): Promise<T> {
    const next = this.turn.then(work, work);
    this.turn = next.catch(() => undefined);
    return next;
  }

  refresh(signal?: AbortSignal) {
    return this.take(() => this.load(signal));
  }

  private async load(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const { records } = await encryptedState(signal);
    const current = keyId(this.keys);
    const replaced = records.some(({ id, kid }) => kid !== current && !this.stuck.has(id));
    if (replaced) window.dispatchEvent(new Event("chisel:encryption"));
    if (replaced) throw new Error("web.encryption.key.replaced");
    const known = new Set(records.map(({ id }) => id));
    for (const map of [this.entries, this.broken])
      for (const id of map.keys()) if (!known.has(id)) map.delete(id);
    const changed = records.filter(
      ({ id, version }) => (this.entries.get(id) ?? this.broken.get(id))?.version !== version
    );
    for (let start = 0; start < changed.length; start += READ) {
      const heads = new Map(changed.slice(start, start + READ).map((head) => [head.id, head]));
      for (const { id, version, envelope } of await readRecords([...heads.keys()], signal)) {
        const head = heads.get(id);
        if (head) this.open({ id, home: head.home, kind: head.kind, version }, envelope, head.kid);
      }
    }
  }

  private open(head: Head, envelope: Envelope, kid: string) {
    try {
      // An older version than this page has seen is not a change of another device.
      if (head.version < (this.entries.get(head.id)?.version ?? 0))
        throw new Error("web.encryption.record.older");
      this.put(head, openPart(this.keys, head, envelope));
    } catch {
      log("warn", "web.encryption.record.damaged", { id: head.id, kind: head.kind });
      this.entries.delete(head.id);
      this.broken.set(head.id, { ...head, kid });
    }
  }

  private put(head: Head, part: HomePart) {
    this.broken.delete(head.id);
    this.entries.set(head.id, { ...head, ...part } as Entry);
  }

  /** Stores a record in place of the version this page knows. */
  private async save(
    id: string,
    home: string,
    part: HomePart,
    picture?: Blob,
    replaces?: RecordInput["replaces"]
  ) {
    const version = this.entries.get(id)?.version ?? 0;
    const head = { id, home, kind: part.kind, version: version + 1 };
    await putRecord(id, {
      home,
      kind: part.kind,
      version,
      envelope: sealPart(this.keys, head, part),
      file: picture ? await sealPicture(this.keys, id, picture) : null,
      replaces,
    });
    if (replaces) this.entries.delete(replaces.id);
    this.put(head, part);
  }

  private add(home: string, part: HomePart, picture?: Blob, id: string = crypto.randomUUID()) {
    return this.take(async () => {
      await this.save(id, home, part, picture);
      return id;
    });
  }

  /** Applies a change to the newest version, again when another device was faster. */
  private change<K extends "home" | "option">(
    kind: K,
    id: string,
    edit: (value: Value<K>) => Value<K>
  ) {
    return this.take(async () => {
      for (let attempt = 0; ; attempt += 1) {
        const entry = this.entries.get(id) as Entry<K> | undefined;
        if (entry?.kind !== kind) throw gone("Home or option");
        try {
          await this.save(id, entry.home, { kind, value: edit(entry.value) } as HomePart);
          return this.entries.get(id) as Entry<K>;
        } catch (error) {
          if (attempt > 2 || !outrun(error)) throw error;
          await this.load();
        }
      }
    });
  }

  drop(id: string, expected?: { version: number; kid: string }) {
    return this.take(async () => {
      await deleteRecord(id, expected);
      this.broken.delete(id);
      // The server deletes everything in a home with it.
      for (const entry of [...this.entries.values()])
        if (entry.id === id || entry.home === id) this.entries.delete(entry.id);
    });
  }

  deleteDamaged() {
    const removable = this.damaged.filter(({ kind }) => kind !== "home");
    return this.take(async () => {
      for (const record of removable) {
        await deleteRecord(record.id, record);
        this.broken.delete(record.id);
      }
    });
  }

  private touch(home: string) {
    return this.change("home", home, (value) => ({ ...value, updated: time() }));
  }

  private project({ id, value: { name, context, archived } }: Entry<"home">) {
    return { id, name, context, archived };
  }

  private homesByUpdate() {
    return this.all("home").sort(
      (one, two) =>
        two.value.updated.localeCompare(one.value.updated) || one.id.localeCompare(two.id)
    );
  }

  private options(home: string, pending: boolean) {
    return this.all("option", home)
      .filter((option) => option.value.pending === pending)
      .sort(newest);
  }

  private option(home: string, id: string) {
    const entry = this.options(home, false).find((option) => option.id === id);
    if (!entry) throw gone("Option");
    return entry;
  }

  private views(option: string) {
    return this.all("view")
      .filter((view) => view.value.option === option)
      .sort(
        (one, two) =>
          two.value.created.localeCompare(one.value.created) ||
          one.value.room - two.value.room ||
          one.value.side.localeCompare(two.value.side)
      );
  }

  private kept(home: string) {
    return this.options(home, false).find((option) => option.value.kept)?.id;
  }

  private shown({ id, home, value }: Entry<"option">): HomeOption {
    const { design, parent, author, summary, request, created } = value;
    const views = this.views(id).map(({ value: { room, side } }) => ({ room, side }));
    const kept = this.kept(home) === id;
    return { ...design, id, parent, author, summary, request, created, kept, views };
  }

  /** The picture of a photo or a view. */
  async picture(id: string, signal?: AbortSignal) {
    const entry = this.entries.get(id);
    if (!entry) throw gone("Picture");
    return openPicture(this.keys, id, entry.kind, await recordFile(id, signal));
  }

  private photo(home: string, id: string, purpose: Purpose) {
    const entry = this.all("photo", home).find((photo) => photo.id === id);
    if (entry?.value.purpose !== purpose) throw gone("Photo");
    return this.picture(id);
  }

  private async consent() {
    if (!(await this.agree()))
      throw new ApiError("Nothing was sent to the AI.", 403, "AI_NOT_AGREED");
  }

  listProjects = async (signal?: AbortSignal) => {
    await this.refresh(signal);
    const items = this.homesByUpdate().map(this.project);
    return { items, total: items.length };
  };

  createProject = async (input: ProjectCreate) => {
    const details = rule(() => checkDetails(input.name, input.context));
    const id = input.id ?? crypto.randomUUID();
    const value = { ...details, archived: false, updated: time() };
    return this.take(async () => {
      if (!this.entries.has(id) && !this.broken.has(id)) {
        try {
          await this.save(id, id, { kind: "home", value });
        } catch (error) {
          if (!outrun(error)) throw error;
          await this.load();
        }
      }
      const saved = this.entries.get(id);
      if (saved?.kind !== "home") throw gone("Home");
      return { data: this.project(saved as Entry<"home">) };
    });
  };

  updateProject = async (id: string, input: ProjectUpdate) => {
    const details = rule(() => checkDetails(input.name, input.context));
    const original = input.original;
    const changed = await this.change("home", id, (value) => ({
      ...value,
      name: original ? reconcileField(value.name, details.name, original.name) : details.name,
      context: original
        ? reconcileField(value.context, details.context, original.context)
        : details.context,
      updated: time(),
    }));
    return { data: this.project(changed) };
  };

  setArchived = async (id: string, archived: boolean) => {
    const changed = await this.change("home", id, (value) => ({
      ...value,
      archived,
      updated: value.archived === archived ? value.updated : time(),
    }));
    return { data: this.project(changed) };
  };

  deleteProject = async (id: string) => {
    await this.drop(id);
    return undefined;
  };

  createSample = async () => {
    const sample = await bundledSample();
    const { data } = await this.createProject(sample);
    try {
      let parent: string | null = null;
      let step = 0;
      for (const { summary, design, views } of sample.options) {
        const option: string = await this.add(data.id, {
          kind: "option",
          value: {
            parent,
            author: "sample",
            summary,
            request: null,
            created: time(step++),
            pending: false,
            kept: false,
            design,
          },
        });
        parent = option;
        for (const { image, ...view } of views) {
          const value = { ...view, option, created: time(step++) };
          await this.add(data.id, { kind: "view", value }, fromBase64(image, "image/png"));
        }
      }
      await this.add(
        data.id,
        { kind: "photo", value: { purpose: "reference", created: time() } },
        fromBase64(sample.reference, "image/jpeg")
      );
    } catch (error) {
      await this.deleteProject(data.id).catch(() => undefined);
      throw error;
    }
    return data;
  };

  listCovers = async (signal?: AbortSignal) => {
    await this.refresh(signal);
    return this.homesByUpdate().map(({ id, value }): Cover => {
      const options = this.options(id, false);
      const photos = this.all("photo", id).sort(newest);
      const current = options.find((option) => option.value.kept) ?? options[0];
      const design = current?.value.design;
      const view = current && this.views(current.id)[0]?.value;
      return {
        id,
        coverPhoto: photos.find((photo) => photo.value.purpose === "reference")?.id ?? null,
        savedView: view ? { option: view.option, room: view.room, side: view.side } : null,
        roomCount: design?.layout.rooms.length ?? 0,
        optionCount: options.length,
        hasPlan: options.length > 0 || photos.some((photo) => photo.value.purpose === "plan"),
        openNotes: design ? openNotes(design) : 0,
        updatedAt: value.updated,
        rooms: design?.layout.rooms ?? [],
      };
    });
  };

  listPhotos = async (home: string, signal?: AbortSignal) => {
    await this.refresh(signal);
    return this.all("photo", home)
      .sort(newest)
      .map(({ id, value }) => ({ id, purpose: value.purpose }));
  };

  addPhoto = async (home: string, purpose: Purpose, body: Blob, previous?: string) => {
    const upload = await toBytes(body);
    await pause();
    const photo = new Blob([rule(() => cleanPhoto(upload))], { type: "image/jpeg" });
    return this.take(async () => {
      await this.load();
      const plan = this.all("photo", home).find(({ value }) => value.purpose === "plan");
      if (previous && (purpose !== "plan" || plan?.id !== previous))
        throw new ApiError("The floor plan changed. Reload and try again.", 409, "RECORD_CHANGED");
      if (purpose === "plan" && plan && !previous)
        throw new ApiError("Remove the current floor plan first.", 422, "PLAN_EXISTS");
      const id = crypto.randomUUID();
      await this.save(
        id,
        home,
        { kind: "photo", value: { purpose, created: time() } },
        photo,
        previous && plan ? { id: plan.id, version: plan.version } : undefined
      );
      return { id, purpose };
    });
  };

  fetchPhoto = (_home: string, id: string, signal: AbortSignal) => this.picture(id, signal);

  removePhoto = (_home: string, id: string) => this.drop(id);

  listOptions = async (home: string, signal?: AbortSignal) => {
    await this.refresh(signal);
    return this.options(home, false).map((option) => this.shown(option));
  };

  private async unkeep(home: string, except?: string) {
    for (const { id, value } of this.all("option", home))
      if (value.kept && id !== except)
        await this.change("option", id, (value) => ({ ...value, kept: false }));
  }

  keepOption = async (home: string, id: string) => {
    this.option(home, id);
    // Between the two steps no option is kept, and the newest one stands in.
    await this.unkeep(home, id);
    await this.change("option", id, (value) => ({ ...value, kept: true }));
    await this.touch(home);
  };

  /** A new option becomes the current one. */
  private async saveOption(home: string, summary: string, design: Design): Promise<HomeOption> {
    rule(() => checkDesign(design));
    const id = await this.add(home, {
      kind: "option",
      value: {
        parent: null,
        author: "plan",
        summary,
        request: null,
        created: time(),
        pending: false,
        kept: false,
        design,
      },
    });
    await this.unkeep(home);
    await this.touch(home);
    return this.shown(this.option(home, id));
  }

  importLayout = (home: string, layout: LayoutDto) =>
    this.saveOption(home, "Imported floor plan", {
      changes: [],
      layout: layoutSchema.parse(layout),
      source: "vector",
    });

  readPlan = async (home: string, photo: string) => {
    await this.consent();
    const layout = await askPlan(await toBase64(await this.photo(home, photo, "plan")));
    const review = { photo, original: null, answers: [] };
    return this.saveOption(home, "Read floor plan", {
      review,
      changes: [],
      layout,
      source: "vision",
    });
  };

  correctPlan = async (home: string, id: string, { role, answers }: PlanCorrection) => {
    await this.consent();
    const { layout, review } = this.option(home, id).value.design;
    const plan = role === "vision" && review?.photo;
    const photo = plan ? await toBase64(await this.photo(home, plan, "plan")) : null;
    return askCorrection({ role, layout, answers, photo });
  };

  confirmPlan = async (home: string, id: string, decision: PlanDecision) => {
    const { parent, design } = this.option(home, id).value;
    const next = rule(() => confirmPlan({ id, parent, design }, decision));
    return this.saveOption(home, next.summary, designSchema.parse(next.design));
  };

  editOption = async (home: string, parent: string, input: EditRequest) => {
    await this.refresh();
    if (this.options(home, true).length >= MAX_PROPOSALS)
      throw new ApiError(
        "Check the parent option and review pending edits.",
        422,
        "PROPOSAL_UNAVAILABLE"
      );
    await this.consent();
    const { reference } = input;
    const { design } = this.option(home, parent).value;
    const answer = await askEdit({
      context: this.all("home", home)[0]?.value.context ?? "",
      design,
      room: input.room,
      instruction: input.instruction,
      reference:
        reference === null
          ? null
          : {
              id: reference,
              photo: await toBase64(await this.photo(home, reference, "reference")),
            },
    });
    const edited = editedDesign(design, answer.design, input.room, reference);
    const id = await this.add(home, {
      kind: "option",
      value: {
        parent,
        author: "conversation",
        summary: answer.summary,
        request: input.instruction.trim(),
        created: time(),
        pending: true,
        kept: false,
        design: edited,
      },
    });
    return this.shown(this.entries.get(id) as Entry<"option">);
  };

  proposals = async (home: string, signal?: AbortSignal) => {
    await this.refresh(signal);
    return this.options(home, true).map((option) => this.shown(option));
  };

  decide = async (home: string, id: string, action: "accept" | "reject") => {
    await this.refresh();
    const entry = this.options(home, true).find((option) => option.id === id);
    if (!entry) throw gone("Pending change");
    if (action === "reject") {
      await this.drop(id, { version: entry.version, kid: keyId(this.keys) });
      return this.shown(entry);
    }
    await this.unkeep(home);
    await this.change("option", id, (value) => {
      if (!value.pending) throw gone("Pending change");
      return { ...value, pending: false, created: time() };
    });
    await this.touch(home);
    return this.shown(this.option(home, id));
  };

  listMarks = async (home: string, id: string, { room, side }: Camera, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    return rule(() => roomMarks(this.option(home, id).value.design, room, side));
  };

  renderRoom = async (home: string, id: string, { room, side }: Camera, signal?: AbortSignal) => {
    const { design } = this.option(home, id).value;
    await pause();
    signal?.throwIfAborted();
    return new Blob([rule(() => renderRoom(design, room, side))], { type: "image/png" });
  };

  private view(option: string, { room, side }: Camera) {
    return this.views(option).find(({ value }) => value.room === room && value.side === side);
  }

  private async savedPhoto(view: Entry<"view">, signal: AbortSignal) {
    return { blob: await this.picture(view.id, signal), maker: photoMaker(view.value) };
  }

  roomPhoto = async (
    home: string,
    id: string,
    camera: Camera,
    signal: AbortSignal,
    generate: boolean
  ) => {
    const { design, parent } = this.option(home, id).value;
    const saved = this.view(id, camera);
    if (saved) return this.savedPhoto(saved, signal);
    if (!generate) return undefined;
    await this.consent();
    const prior = parent ? this.view(parent, camera) : undefined;
    if (parent && !prior)
      throw new ApiError("Make the previous option's photo first.", 422, "PHOTO_PARENT_REQUIRED");
    // Only the last change can bring a reference. Earlier ones are in the previous photo.
    const last = design.changes.at(-1);
    const reference = last?.room === camera.room ? last.reference : null;
    const made = await askPhotograph(
      {
        design,
        ...camera,
        previous:
          parent && prior
            ? {
                ...photoMaker(prior.value),
                design: this.option(home, parent).value.design,
                image: await toBase64(await this.picture(prior.id, signal)),
              }
            : null,
        reference: reference
          ? await toBase64(await this.photo(home, reference, "reference"))
          : null,
      },
      signal
    );
    await this.refresh();
    // Another device may have made the same photo by now.
    const other = this.view(id, camera);
    if (other) return this.savedPhoto(other, signal);
    const { image, ...rest } = made;
    const picture = fromBase64(image, "image/png");
    await this.add(
      home,
      { kind: "view", value: { ...rest, option: id, created: time() } },
      picture
    );
    return { blob: picture, maker: photoMaker(made) };
  };
}
