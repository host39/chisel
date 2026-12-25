const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const [home, option, child, photo, view, other] = [1, 2, 3, 4, 5, 6].map(uuid);
const created = "2026-01-02T03:04:05.000000Z";

const room = { name: "Hall", x: 0, y: 0, width: 4000, depth: 3000, confidence: 90, openings: [] };
const layout = { rooms: [room], estimated: false, questions: [] };
const design = (parent, summary) => ({
  parent,
  author: "conversation",
  summary,
  request: null,
  created,
  pending: false,
  kept: false,
  design: { layout, changes: [], source: "plan" },
});
const shot = {
  option,
  room: 0,
  side: "north",
  provider: "Example AI",
  requestedModel: "painter",
  servedModel: null,
  created,
};

/** One home with everything a home can hold. */
export const parts = () =>
  new Map([
    [
      home,
      { kind: "home", value: { name: "Home", context: "", archived: false, updated: created } },
    ],
    [option, { kind: "option", value: design(null, "Plan") }],
    [child, { kind: "option", value: design(option, "Paint") }],
    [photo, { kind: "photo", value: { purpose: "plan", created } }],
    [view, { kind: "view", value: shot }],
  ]);
export const pictures = { [photo]: "a photo", [view]: "a view" };

const refuse = (status, code) => Response.json({ error: code, code }, { status });
const done = () => new Response(null, { status: 204 });
const list = (items) => Response.json({ items, total: items.length });

/** The vault routes of RSAuth. `vault` is what the server claims to have. */
function vaultAnswer({ vault, retired }, path) {
  if (path.endsWith("/retired")) return list(retired);
  return vault ? Response.json({ data: vault }) : refuse(404, "VAULT_MISSING");
}

/** The routes that sealing and restoring homes use. */
const routes = {
  "GET /encrypted": ({ plain, sealed, ending }) =>
    Response.json({
      data: {
        homes: plain.size && !ending ? [home] : [],
        records: [...sealed].map(([id, { home, kind, version, envelope }]) => ({
          id,
          home,
          kind,
          version,
          kid: envelope.kid,
        })),
        ending,
      },
    }),
  "POST /encrypted/ai": ({ edit }) => Response.json({ data: edit }),
  "POST /encrypted/read": ({ sealed }, _, { ids }) =>
    list(
      ids.map((id) => ({
        id,
        version: sealed.get(id).version,
        envelope: sealed.get(id).envelope,
      }))
    ),
  "GET /encrypted/records": ({ sealed }, id) => new Response(sealed.get(id).file),
  "PUT /encrypted/records": ({ sealed }, id, body) => {
    if ((sealed.get(id)?.version ?? 0) !== body.version) return refuse(409, "RECORD_CHANGED");
    const file = body.file && Buffer.from(body.file, "base64");
    sealed.set(id, { ...body, version: body.version + 1, file });
    return done();
  },
  "GET /encrypted/plain": ({ plain }) =>
    plain.size ? list([...plain].map(([id, copy]) => ({ id, copy }))) : refuse(404, "NOT_FOUND"),
  "DELETE /encrypted/plain": ({ plain, sealed }) => {
    if ([...plain.keys()].some((id) => !sealed.has(id)))
      return refuse(409, "ENCRYPTION_INCOMPLETE");
    plain.clear();
    return done();
  },
  "PUT /encrypted/plain": ({ plain, files }, id, { copy, file }) => {
    plain.set(id, copy);
    if (file) files.set(id, Buffer.from(file, "base64"));
    return done();
  },
  "GET /encrypted/disable": ({ refuses }) =>
    refuses === "early" ? refuse(409, "ENCRYPTION_INCOMPLETE") : done(),
  // Says so and keeps the vault and the signed end. A test that means it empties `vault`.
  "POST /encrypted/disable": (state, _, body) => {
    state.end = body;
    return state.refuses ? refuse(409, "ENCRYPTION_INCOMPLETE") : done();
  },
  "PUT /encrypted/ending": (state, _, { copied }) => {
    state.ending = copied ? "copied" : "copying";
    return done();
  },
  "DELETE /encrypted/ending": (state) => {
    state.ending = null;
    state.plain.clear();
    return done();
  },
};

function answer(state, method, path, body) {
  const [, root, area, first, second] = path.split("/");
  if (path.includes("/auth/vault")) return vaultAnswer(state, path);
  if (root === "encrypted")
    return routes[[`${method} /encrypted`, area].filter(Boolean).join("/")](
      state,
      area === "plain" ? second : first,
      body
    );
  // Pictures of plaintext homes. A room picture has no photo in its address.
  return new Response(state.files.get(path.includes(photo) ? photo : view));
}

/**
 * A server in memory that `fetch` reaches from now on. Request number `cut` is lost, before the
 * server handled it or `late`, after it.
 */
export function server(cut, late) {
  const state = {
    plain: new Map(),
    files: new Map(),
    sealed: new Map(),
    ending: null,
    vault: null,
    retired: [],
    end: null,
    refuses: null,
    count: 0,
    writes: 0,
  };
  globalThis.fetch = async (url, { method = "GET", body } = {}) => {
    state.count += 1;
    if (method !== "GET") state.writes += 1;
    const lost = state.count === cut;
    if (lost && !late) throw new TypeError("lost");
    const response = answer(state, method, new URL(url).pathname, body && JSON.parse(body));
    if (lost) throw new TypeError("lost");
    return response;
  };
  return state;
}
