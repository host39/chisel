const androidOrigin = "https://appassets.androidplatform.net";
export const isAndroidClient = window.location.origin === androidOrigin;

// Only the bundled Android client can choose a server. A link to the public
// web app must never redirect sign-in or uploads to a different API.
export function serverOrigin(value: string) {
  const address = /^https:\/\/([a-z\d.-]+)(?::\d+)?\/?$/i.exec(value);
  if (!address) return "";
  try {
    const url = new URL(value);
    if (
      url.hostname.split(".").some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    )
      return "";
    if (url.hostname !== address[1].toLowerCase() || url.port === "0") return "";
    if (url.hostname === new URL(androidOrigin).hostname) return "";
    return url.origin;
  } catch {
    return "";
  }
}

export const API_URL = isAndroidClient
  ? serverOrigin(new URLSearchParams(window.location.search).get("server") ?? "")
  : (import.meta.env.PUBLIC_API_URL ?? "http://localhost:3000");
