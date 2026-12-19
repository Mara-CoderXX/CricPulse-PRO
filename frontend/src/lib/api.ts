const API_BASE = "/api";

export class ApiError extends Error {
  status: number;
  detailObj?: any;
  constructor(message: string, status: number, detailObj?: any) {
    super(message);
    this.status = status;
    this.detailObj = detailObj;
  }
}

export function getAuthToken(): string | null {
  try {
    return window.localStorage?.getItem("cricpulse_token") ?? null;
  } catch {
    return null;
  }
}

export function getRememberToken(): string | null {
  try {
    return window.localStorage?.getItem("cricpulse_sub_remember") ?? null;
  } catch {
    return null;
  }
}

export function getCookieValue(name: string): string | null {
  try {
    const cookies = document.cookie ? document.cookie.split(";") : [];
    for (const part of cookies) {
      const [k, ...rest] = part.trim().split("=");
      if (k === name) return decodeURIComponent(rest.join("="));
    }
  } catch {
    // ignore
  }
  return null;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {},
  _retried = false
): Promise<T> {
  const token = getAuthToken();
  const rememberToken = getRememberToken();
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (rememberToken) {
    headers.set("X-Remember-Token", rememberToken);
  }
  const method = (options.method || "GET").toUpperCase();
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const csrf = getCookieValue("cricpulse_csrf");
    if (csrf && !headers.has("X-CSRF-Token")) {
      headers.set("X-CSRF-Token", csrf);
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

  if (res.status === 401 && !_retried && !path.startsWith("/auth/login") && !path.startsWith("/auth/refresh")) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      return apiFetch<T>(path, options, true);
    }
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    let detailObj: any = undefined;
    try {
      const data = await res.json();
      detailObj = data;
      if (typeof data.detail === "string") {
        detail = data.detail;
      } else if (data.detail && typeof data.detail === "object") {
        detail = data.detail.message || JSON.stringify(data.detail);
      } else if (data.message) {
        detail = data.message;
      }
    } catch {
      // ignore non-json error
    }
    throw new ApiError(detail, res.status, detailObj);
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return res.json();
  }
  return (await res.text()) as unknown as T;
}

let refreshInFlight: Promise<boolean> | null = null;

async function tryRefreshToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const refreshTok = window.localStorage?.getItem("cricpulse_refresh_token");
      const csrf = getCookieValue("cricpulse_csrf");
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (csrf) headers["X-CSRF-Token"] = csrf;
      if (!refreshTok && !csrf) return false;
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(refreshTok ? { refresh_token: refreshTok } : {}),
      });
      if (!res.ok) return false;
      const data = await res.json();
      if (data.access_token) {
        window.localStorage?.setItem("cricpulse_token", data.access_token);
      }
      if (data.refresh_token) {
        window.localStorage?.setItem("cricpulse_refresh_token", data.refresh_token);
      }
      if (data.user) {
        window.localStorage?.setItem("cricpulse_user", JSON.stringify(data.user));
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("cricpulse:auth-refreshed", { detail: data }));
      }
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}
