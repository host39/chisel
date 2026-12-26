import { errorResponseSchema, REQUEST_ID_HEADER } from "@chisel/contracts";
import { API_ADDRESS } from "@web/config";
import { log } from "@web/logging";
import { z } from "zod";

type ResponseSchema<T> = {
  parse: (body: unknown) => T;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly requestId?: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function readError(response: Response): Promise<ApiError> {
  const requestId = response.headers.get(REQUEST_ID_HEADER) ?? undefined;
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => undefined));
  const message = parsed.success
    ? parsed.data.error
    : `Request failed with status ${response.status}`;
  return new ApiError(message, response.status, parsed.data?.code, requestId);
}

const apiBase = API_ADDRESS.replace(/\/$/, "");
// Only this tab and server. An ordinary HTTP deployment must stay memory-only.
const signIn = z.strictObject({
  token: z.string().regex(/^[!-~]+$/),
  id: z.uuid(),
  username: z.string().min(1),
});
const sessionKey = `chisel.session.${API_ADDRESS}`;
function tab() {
  const api = new URL(API_ADDRESS);
  if (
    !window.isSecureContext ||
    (api.protocol !== "https:" &&
      !(api.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(api.hostname)))
  )
    return;
  return window.sessionStorage;
}

export function savedBearer() {
  try {
    const stored = tab()?.getItem(sessionKey);
    return stored ? signIn.parse(JSON.parse(stored)) : undefined;
  } catch {
    return undefined;
  }
}

let bearer: string | undefined;
export function setBearer(value?: z.infer<typeof signIn>) {
  bearer = value?.token;
  try {
    const storage = tab();
    storage?.removeItem(sessionKey);
    if (value) {
      // Keep exactly the information needed for /auth/me and the original vault history.
      const { token, id, username } = value;
      storage?.setItem(sessionKey, JSON.stringify({ token, id, username }));
    }
  } catch {
    // Site data may be blocked or the quota exhausted. Sign-in still works in memory.
    return false;
  }
  return true;
}
export function currentBearer() {
  return bearer;
}

type Options = {
  method?: "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string | null;
};
export async function apiFetch<T>(
  path: string,
  schema: ResponseSchema<T>,
  signal?: AbortSignal,
  options: Options = {}
): Promise<T> {
  const response = await request(path, signal, options);
  return schema.parse(response.status === 204 ? undefined : await response.json());
}
export async function request(path: string, signal?: AbortSignal, options: Options = {}) {
  const token = options.token === undefined ? bearer : options.token;
  const response = await fetch(`${apiBase}${path}`, {
    signal,
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    method: options.method,
    body: options.body instanceof Blob ? options.body : JSON.stringify(options.body),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body === undefined || options.body instanceof Blob
        ? {}
        : { "Content-Type": "application/json" }),
    },
  });

  if (!response.ok) {
    const error = await readError(response);
    if (response.status === 401 && token && token === bearer) {
      if (error.code === "REAUTH_REQUIRED") window.dispatchEvent(new Event("chisel:reauth"));
      else {
        setBearer();
        window.dispatchEvent(new Event("chisel:expired"));
      }
    }
    // On first sign-in the device looks for an existing vault before creating one.
    if (error.code !== "VAULT_MISSING")
      log("warn", "web.api.request.failed", {
        path: path.split("?")[0],
        status: error.status,
        code: error.code,
        requestId: error.requestId,
      });
    if (error.code === "ENCRYPTION_KEY_REPLACED")
      window.dispatchEvent(new Event("chisel:encryption"));
    throw error;
  }

  return response;
}
