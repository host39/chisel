// Device-side bindings for design rules, room renders and photo cleaning.
import type { DesignDto, LayoutDto, MarkResponse } from "@chisel/contracts";
import init, * as wasm from "#pkg/chisel_wasm.js";

/** An error from the device-side rules or image processing. */
export class RuleError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
    this.name = "RuleError";
  }
}

let loading: Promise<unknown> | null = null;

/** Loads the module once. A failed load can be tried again. */
export async function loadRules(): Promise<void> {
  loading ??= init();
  try {
    await loading;
  } catch (error) {
    loading = null;
    throw error;
  }
}

function run<T>(call: () => T): T {
  try {
    return call();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("{")) {
      const failure: { message: string; code: string } = JSON.parse(error.message);
      throw new RuleError(failure.message, failure.code);
    }
    throw error;
  }
}

/** The name and notes as they are stored. */
export function checkDetails(name: string, context: string): { name: string; context: string } {
  return run(() => JSON.parse(wasm.details(name, context)));
}

/** Refuses a design the server would not store. */
export function checkDesign(design: DesignDto): void {
  run(() => wasm.check(JSON.stringify(design)));
}

/** Plan assumptions nobody has checked yet. */
export function openNotes(design: DesignDto): number {
  return run(() => wasm.openNotes(JSON.stringify(design)));
}

/** The layout accepted for the original plan `option`, with what to call it. */
export function confirmPlan(
  option: { id: string; parent: string | null; design: DesignDto },
  decision: { layout: LayoutDto | null; answers: string[] }
): { design: DesignDto; summary: string } {
  return run(() =>
    JSON.parse(
      wasm.confirm(
        option.id,
        option.parent ?? undefined,
        JSON.stringify(option.design),
        JSON.stringify(decision)
      )
    )
  );
}

/** The same room heights used by the picture renderer, in millimetres. */
export function roomHeights(): { ceiling: number; door: number; sill: number } {
  return run(() => JSON.parse(wasm.roomHeights()));
}

/** The plain picture of a room as PNG. */
export function renderRoom(design: DesignDto, room: number, side: string): Uint8Array<ArrayBuffer> {
  return run(() => new Uint8Array(wasm.render(JSON.stringify(design), room, side)));
}

export function roomMarks(design: DesignDto, room: number, side: string): MarkResponse[] {
  return run(() => JSON.parse(wasm.marks(JSON.stringify(design), room, side)));
}

/** Prepare an upright, opaque JPEG with no metadata before encrypting the upload. */
export function cleanPhoto(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return run(() => new Uint8Array(wasm.cleanPhoto(bytes)));
}
