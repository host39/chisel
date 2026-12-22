/** Lets the page draw before work that blocks it. */
export function pause() {
  return new Promise<void>((resolve) => setTimeout(resolve, 30));
}

export async function toBytes(blob: Blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

export async function toBase64(blob: Blob) {
  const bytes = await toBytes(blob);
  let text = "";
  for (let start = 0; start < bytes.length; start += 0x8000)
    text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(text);
}

export function fromBase64(text: string, type: string) {
  return new Blob([Uint8Array.from(atob(text), (char) => char.charCodeAt(0))], { type });
}
