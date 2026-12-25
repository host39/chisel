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

const configuredApi = import.meta.env.PUBLIC_API_URL || undefined;
const localApi = "http://localhost:3000";

export const API_URL = isAndroidClient
  ? serverOrigin(new URLSearchParams(window.location.search).get("server") ?? "")
  : (configuredApi ?? (import.meta.env.DEV ? localApi : "/api"));

/** The origin of the server that requests go to. Every sign-in is made for it. */
export const API_ORIGIN = new URL(API_URL, window.location.origin).origin;

// Keep the default namespace so this upgrade retains remembered encryption state.
export const API_STORAGE_SCOPE = isAndroidClient ? API_URL : (configuredApi ?? localApi);
