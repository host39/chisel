import type { ChangeDto, HomeOption, RoomDto, Side } from "@chisel/contracts";

const colors = {
  White: "#fafafa",
  Ivory: "#eee9df",
  Cream: "#f4e8cf",
  Beige: "#d9c7a7",
  Sand: "#c9b18a",
  Mustard: "#c99a2e",
  Yellow: "#ead15a",
  Ochre: "#b9772f",
  Orange: "#db7f35",
  Terracotta: "#b9623f",
  Rust: "#c4582a",
  Red: "#b53232",
  Burgundy: "#6b2734",
  Blush: "#e3bfb5",
  Pink: "#d98a9f",
  Plum: "#6d4163",
  Lavender: "#b3a4cc",
  Navy: "#23344f",
  Blue: "#4470a8",
  Sky: "#a4c4dc",
  Teal: "#2f6f73",
  "Dark Green": "#2f4f3e",
  Green: "#4f8654",
  Sage: "#93a389",
  Olive: "#77763c",
  Oak: "#b98d5b",
  Walnut: "#6b4a34",
  Chestnut: "#a9784c",
  Black: "#1f1d1b",
  Charcoal: "#403f3e",
  Grey: "#8a8683",
  "Light Grey": "#c8c5c0",
};

function channels(color: string) {
  return [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
}

/** The closest everyday name. The swatch beside it shows the exact color. */
export function colorName(color: string) {
  const [red, green, blue] = channels(color);
  let closest = "Custom";
  let distance = Number.POSITIVE_INFINITY;
  for (const [name, value] of Object.entries(colors)) {
    const [r, g, b] = channels(value);
    const next = 2 * (red - r) ** 2 + 4 * (green - g) ** 2 + 3 * (blue - b) ** 2;
    if (next < distance) [closest, distance] = [name, next];
  }
  return closest;
}

function title(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function changeName({ kind, side, color, accent, pattern }: ChangeDto) {
  if (kind === "art") return "Art Print";
  if (kind !== "finish") return `${colorName(color)} ${title(kind)}`;
  const base = colorName(color);
  const second = accent ? colorName(accent) : base;
  const tones = second === base ? base : `${base} And ${second}`;
  if (pattern) return `${tones} ${title(pattern)}`;
  return side === "floor" ? `${base} Floor` : `${base} Paint`;
}

export function wallName({ kind, side }: Pick<ChangeDto, "kind" | "side">) {
  if (side === "floor") return "Floor";
  return kind === "finish" ? `${title(side)} wall` : `By the ${side} wall`;
}

export function letter(position: number): string {
  const end = String.fromCharCode(65 + (position % 26));
  return position < 26 ? end : letter(Math.floor(position / 26) - 1) + end;
}

/** Options arrive newest first. Option A is the oldest. */
export function optionLetter(option: HomeOption, options: HomeOption[]) {
  return letter(options.length - 1 - options.findIndex((other) => other.id === option.id));
}

/** Changes in `option` that `other` does not have, as indexes. */
export function difference(option: HomeOption, other?: HomeOption) {
  const known = new Set(other?.changes.map((change) => JSON.stringify(change)));
  return option.changes.flatMap((change, index) =>
    known.has(JSON.stringify(change)) ? [] : [index]
  );
}

export function parentOf(option: HomeOption, options: HomeOption[]) {
  return options.find((other) => other.id === option.parent);
}

/** What this option added to the one it came from. */
export function latestChange(option: HomeOption, options: HomeOption[]) {
  const [index] = difference(option, parentOf(option, options));
  return option.changes[index ?? option.changes.length - 1];
}

export function optionName(option: HomeOption, options: HomeOption[]) {
  const change = latestChange(option, options);
  if (change) return changeName(change);
  return option.review?.original ? "Plan Answers" : "From Your Plan";
}

export function authorName({ author, review }: HomeOption) {
  if (author === "plan") return review?.original ? "You, checking the plan" : "Plan reader";
  return {
    conversation: "You, in conversation",
    assistant: "Outside assistant",
    sample: "Sample home",
  }[author];
}

/** The option and its ancestors, oldest first. Empty when an ancestor is missing. */
export function sequence(option: HomeOption, options: HomeOption[]) {
  const steps: HomeOption[] = [];
  let next: HomeOption | undefined = option;
  while (next && steps.length < options.length) {
    steps.push(next);
    if (!next.parent) return steps.reverse();
    next = parentOf(next, options);
  }
  return [];
}

/** Other options with the same rooms and cameras. A corrected plan starts a new set. */
export function comparable(option: HomeOption, options: HomeOption[]) {
  const [root] = sequence(option, options);
  if (!root) return [];
  const related = new Set([root.id]);
  // Oldest first, so a parent always comes before the options made from it.
  for (const { id, parent } of [...options].reverse())
    if (parent && related.has(parent)) related.add(id);
  return options.filter(({ id }) => id !== option.id && related.has(id));
}

/** Options from the same parent that try something else in the same spot. */
export function alternatives(option: HomeOption, options: HomeOption[]) {
  const change = latestChange(option, options);
  if (!change || !option.parent) return [];
  return options
    .filter((other) => {
      const next = latestChange(other, options);
      return (
        other.parent === option.parent &&
        next?.room === change.room &&
        next.side === change.side &&
        next.kind === change.kind
      );
    })
    .reverse();
}

/** The best partner for a comparison: another try in the same spot, else the previous option. */
export function counterpart(option: HomeOption, options: HomeOption[]) {
  const others = comparable(option, options);
  const tries = new Set(alternatives(option, options).map((other) => other.id));
  return (
    others.find((other) => tries.has(other.id)) ??
    others.find((other) => other.id === option.parent) ??
    others[0]
  );
}

/** The older option first, as on the timeline. */
export function inOrder(one: HomeOption, two: HomeOption, options: HomeOption[]) {
  return options.indexOf(one) > options.indexOf(two) ? [one, two] : [two, one];
}

export function compareLabel(one: HomeOption, two: HomeOption, options: HomeOption[]) {
  const [before, after] = inOrder(one, two, options);
  return `Compare ${optionLetter(before, options)} And ${optionLetter(after, options)}`;
}

/** The wall view that shows a change best. */
export function viewOf(change?: Pick<ChangeDto, "room" | "side">): { room: number; side: Side } {
  const side = change?.side;
  return {
    room: change?.room ?? 0,
    side: side === "east" || side === "south" || side === "west" ? side : "north",
  };
}

/** The view where two options differ first. */
export function differingView(before: HomeOption, after: HomeOption) {
  return viewOf(
    after.changes[difference(after, before)[0]] ?? before.changes[difference(before, after)[0]]
  );
}

/** The room a request names. The longest name wins, so "Bed 12" is never read as "Bed 1". */
export function namedRoom(text: string, rooms: RoomDto[]) {
  const words = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  let found = -1;
  for (const [index, room] of rooms.entries()) {
    const name = room.name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    if (!name || !words.includes(` ${name} `)) continue;
    if (found < 0 || name.length > rooms[found].name.length) found = index;
  }
  return found;
}

export function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function ago(time: string, now = Date.now()) {
  const minutes = Math.round((now - Date.parse(time)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  if (minutes < 48 * 60) return "yesterday";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(time));
}
