import { z } from 'zod';

export class ApiClientError extends Error {
  public readonly status: number | null;
  public readonly endpoint: string;
  public readonly details?: unknown;
  public readonly isNetworkError: boolean;

  constructor(
    message: string,
    options: {
      status?: number | null;
      endpoint: string;
      details?: unknown;
      isNetworkError?: boolean;
    }
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = options.status ?? null;
    this.endpoint = options.endpoint;
    this.details = options.details;
    this.isNetworkError = options.isNetworkError ?? false;
  }
}

const DEFAULT_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  (typeof window !== 'undefined' && window.location.port !== '3000' ? window.location.origin : 'http://localhost:8000');

let configuredBaseUrl = DEFAULT_BASE_URL;

export function getApiBaseUrl(): string {
  try {
    const saved = window.localStorage.getItem('feeder24_api_base_url');
    if (saved && saved.trim().length > 0) {
      return saved.trim().replace(/\/+$/, '');
    }
  } catch {
    // Ignore storage access errors
  }
  return configuredBaseUrl;
}

export function setApiBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '');
  configuredBaseUrl = cleaned || DEFAULT_BASE_URL;
  try {
    window.localStorage.setItem('feeder24_api_base_url', configuredBaseUrl);
  } catch {
    // Ignore storage errors
  }
}

export async function apiFetchJson<T>(
  endpoint: string,
  options: RequestInit & { schema?: z.ZodSchema<T>; timeoutMs?: number } = {}
): Promise<T> {
  const { schema, timeoutMs = 15000, ...fetchInit } = options;
  const baseUrl = getApiBaseUrl();
  const fullUrl = `${baseUrl}${endpoint}`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(fullUrl, {
      ...fetchInit,
      signal: fetchInit.signal ?? controller.signal,
      headers: {
        Accept: 'application/json',
        ...(fetchInit.body && !(fetchInit.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...fetchInit.headers,
      },
    });

    if (!response.ok) {
      let errorDetail: unknown = undefined;
      try {
        errorDetail = await response.json();
      } catch {
        errorDetail = await response.text().catch(() => undefined);
      }
      throw new ApiClientError(
        `Backend responded with HTTP ${response.status} on ${endpoint}`,
        {
          status: response.status,
          endpoint,
          details: errorDetail,
        }
      );
    }

    const raw = (await response.json()) as unknown;
    if (schema) {
      const parsed = schema.safeParse(raw);
      if (!parsed.success) {
        throw new ApiClientError(
          `Backend response failed schema validation on ${endpoint}`,
          {
            status: response.status,
            endpoint,
            details: parsed.error.flatten(),
          }
        );
      }
      return parsed.data;
    }

    return raw as T;
  } catch (err) {
    if (err instanceof ApiClientError) {
      throw err;
    }
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new ApiClientError(
      isAbort
        ? `Request timed out connecting to ${baseUrl}${endpoint}`
        : `Unable to reach FEEDER-24 backend at ${baseUrl}`,
      {
        status: null,
        endpoint,
        details: err instanceof Error ? err.message : String(err),
        isNetworkError: true,
      }
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export async function apiFetchBlob(endpoint: string, timeoutMs = 30000): Promise<Blob> {
  const baseUrl = getApiBaseUrl();
  const fullUrl = `${baseUrl}${endpoint}`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(fullUrl, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new ApiClientError(`Download failed with HTTP ${response.status}`, {
        status: response.status,
        endpoint,
      });
    }
    return await response.blob();
  } catch (err) {
    if (err instanceof ApiClientError) throw err;
    throw new ApiClientError(`File download failed from ${baseUrl}${endpoint}`, {
      status: null,
      endpoint,
      isNetworkError: true,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

export function apiUploadWithProgress<T>(
  endpoint: string,
  formData: FormData,
  onProgress: (percent: number) => void
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const fullUrl = `${baseUrl}${endpoint}`;

  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', fullUrl, true);
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as T);
        } catch {
          reject(
            new ApiClientError('Invalid JSON response after dataset upload', {
              status: xhr.status,
              endpoint,
            })
          );
        }
      } else {
        reject(
          new ApiClientError(`Dataset upload rejected (HTTP ${xhr.status})`, {
            status: xhr.status,
            endpoint,
            details: xhr.responseText,
          })
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiClientError(`Upload failed: unable to connect to ${baseUrl}`, {
          status: null,
          endpoint,
          isNetworkError: true,
        })
      );
    };

    xhr.send(formData);
  });
}
