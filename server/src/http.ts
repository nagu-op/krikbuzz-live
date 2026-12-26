/** An error that becomes an HTTP response: { error, code }. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** Request bodies arrive as unknown JSON. This gives safe access to their fields. */
export function fields(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'Send a JSON object in the request body');
  }
  return body as Record<string, unknown>;
}

export function text(value: unknown, name: string, min: number, max: number): string {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length < min || result.length > max) {
    throw new HttpError(400, `${name} must be between ${min} and ${max} characters`);
  }
  return result;
}
