import { errorResponseSchema, REQUEST_ID_HEADER } from "@chisel/contracts";
import { API_URL } from "@web/config";
import { log } from "@web/logging";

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

let bearer: string | undefined;
export function setBearer(value?: string) {
  bearer = value;
}

type Options = { method?: "POST" | "PUT" | "DELETE"; body?: unknown };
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
  const token = bearer;
  const response = await fetch(`${API_URL}${path}`, {
    signal,
    method: options.method,
    body: options.body instanceof Blob ? options.body : JSON.stringify(options.body),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      [REQUEST_ID_HEADER]: crypto.randomUUID(),
      ...(options.body === undefined || options.body instanceof Blob
        ? {}
        : { "Content-Type": "application/json" }),
    },
  });

  if (!response.ok) {
    if (response.status === 401 && token && token === bearer) {
      setBearer();
      window.dispatchEvent(new Event("chisel:expired"));
    }
    const error = await readError(response);
    log("warn", "web.api.request.failed", {
      path,
      status: error.status,
      code: error.code,
      requestId: error.requestId,
    });
    throw error;
  }

  return response;
}
