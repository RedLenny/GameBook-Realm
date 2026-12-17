import { API_URL } from '../config.js';

// One place for every call from the frontend to the backend. All requests go through
// the API gateway (/api/...), send the session cookie and turn failures into ApiError.

export const UNAVAILABLE_MESSAGE = 'Backend není dostupný';

// Error with the gateway's error contract: { error, code, details?, requestId? }.
// status 0 = the backend could not be reached at all.
export class ApiError extends Error {
  constructor({ status, code, message, details, requestId }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export const isApiError = (error) => error instanceof ApiError;

// A write may have reached the service even if we did not receive a usable reply.
export function isUncertainWrite(error) {
  return isApiError(error) && (error.status === 0 || error.status >= 500 || error.code === 'INVALID_RESPONSE');
}

const unauthorizedListeners = new Set();

// Called with the ApiError whenever a request returns 401 (session missing or expired),
// e.g. to clear the cached user and redirect to /login. Returns an unsubscribe function.
export function onUnauthorized(listener) {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

export function notifyUnauthorized(error) {
  for (const listener of unauthorizedListeners) {
    try {
      listener(error);
    } catch (listenerError) {
      console.error(listenerError);
    }
  }
}

// Builds "?a=1&b=2", skipping undefined, null and empty values.
export function toQueryString(query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.append(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

/**
 * @param {string} path      path under /api, e.g. '/stories/story/get'
 * @param {object} options   method, query (object), body (object, sent as JSON), signal (AbortSignal),
 *                           notifyOn401 (false = do not call onUnauthorized listeners)
 * @returns parsed JSON body, or null for 204
 */
export async function apiRequest(path, { method = 'GET', query, body, signal, expectedUser, notifyOn401 = true } = {}) {
  const url = `${API_URL}/api${path}${toQueryString(query)}`;
  let res;
  try {
    res = await globalThis.fetch(url, {
      method,
      credentials: 'include',
      headers: {
        accept: 'application/json',
        ...(expectedUser && { 'x-session-user': expectedUser }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal,
    });
  } catch (error) {
    // A cancelled request (e.g. TanStack Query unmount) is not a backend failure.
    if (signal?.aborted) throw error;
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: UNAVAILABLE_MESSAGE });
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const known = typeof data?.error === 'string';
    const error = new ApiError({
      status: res.status,
      code: typeof data?.code === 'string' ? data.code : res.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'HTTP_ERROR',
      message: known ? data.error : res.status >= 500 ? UNAVAILABLE_MESSAGE : `Chyba ${res.status}`,
      details: data?.details,
      requestId: data?.requestId,
    });
    if (res.status === 401 && (notifyOn401 || error.code === 'SESSION_CHANGED')) notifyUnauthorized(error);
    throw error;
  }
  if (data === null) {
    throw new ApiError({ status: res.status, code: 'INVALID_RESPONSE', message: 'Neplatná odpověď serveru' });
  }
  return data;
}
