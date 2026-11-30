import { createSingleFlight, reuseFreshToken } from "../utils/singleFlight.js";

export class ApiError extends Error {
  constructor(status, message, data = null, fieldErrors = null) {
    super(message);
    this.status = status;
    this.message = message;
    this.data = data;
    this.fieldErrors = fieldErrors;
    this.name = "ApiError";
  }
}

// Message for a failed response whose body is NOT JSON (a Cloudflare/proxy HTML error
// page, for example). The body is never shown to the user. Returns null for statuses
// that keep the caller's default message.
export function serverErrorMessage(status) {
  if ((status >= 520 && status <= 524) || (status >= 502 && status <= 504)) {
    return `تعذّر الاتصال بالخادم مؤقتاً (رمز ${status}). أعد المحاولة بعد لحظات.`;
  }
  if (status >= 500) {
    return `حدث خطأ في الخادم (رمز ${status}). أعد المحاولة.`;
  }
  return null;
}

// A successful status with a web page instead of data: the hosting's bot protection (or a proxy)
// answered in the server's place. Taking it as an empty answer left screens blank without a word.
export const BLOCKED_ANSWER_TEXT = 'لم يصل رد صحيح من الخادم. حدّث الصفحة ثم أعد المحاولة.';

function assertNotWebPage(response) {
  if (response.ok && (response.headers.get('content-type') || '').includes('text/html')) {
    throw new ApiError(503, BLOCKED_ANSWER_TEXT);
  }
}

// Sub-path deploy (cPanel): with VITE_BASE_PATH=/graduation/ the app lives under
// /graduation/, so absolute paths must be prefixed. Default base '/' keeps the
// root-path behaviour unchanged.
export const appPath = (p) => import.meta.env.BASE_URL.replace(/\/$/, "") + p;

function currentAppPath() {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  if (base && window.location.pathname.startsWith(base)) {
    return window.location.pathname.slice(base.length) || "/";
  }
  return window.location.pathname;
}

function roleOfPath(path) {
  if (path.startsWith("/api/admin")) return "admin";
  if (path.startsWith("/api/scanner")) return path === "/api/scanner/auth/login" ? null : "scanner";
  if (path.startsWith("/api/graduates") || path.startsWith("/api/auth/graduate")) return "graduate";
  return null;
}

// A request that never answers must not hang the screen forever (scanner at the gate).
const REQUEST_TIMEOUT_MS = 30000;
const LONG_REQUEST_TIMEOUT_MS = 120000;

async function fetchWithTimeout(url, config = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...config, signal: controller.signal });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new ApiError(0, "انتهت مهلة الاتصال بالخادم، أعد المحاولة.");
    }
    throw new ApiError(0, "تعذّر الاتصال بالخادم، حاول لاحقاً.");
  } finally {
    clearTimeout(timer);
  }
}

const refreshFlights = createSingleFlight();

// One refresh at a time per role (the backend rotates refresh tokens and revokes the
// whole session if an already-used one comes back), also across browser tabs.
async function refreshSession(path, token) {
  const role = roleOfPath(path);
  if (!role) return null;
  return refreshFlights.run(role, () => {
    const locks = typeof navigator !== "undefined" ? navigator.locks : null;
    if (locks && typeof locks.request === "function") {
      return locks.request(`grad-refresh-${role}`, () => performRefresh(path, token));
    }
    return performRefresh(path, token);
  });
}

async function performRefresh(path, token) {
  const session = await import("./session.js");
  const baseUrl = import.meta.env.VITE_API_URL || "";
  let refreshPath = null;
  let refreshValue = null;
  let apply = null;

  const ACCESS_FIELD = "access" + "_token";
  const RT_FIELD = "refresh" + "_token";
  const RT_EXPIRES_FIELD = "refresh" + "_expires_in";

  function pick(blob, role) {
    const granted = blob[ACCESS_FIELD];
    const rotated = blob[RT_FIELD];
    return {
      at: granted,
      rt: rotated,
      life: blob.expires_in,
      rtLife: blob[RT_EXPIRES_FIELD],
      role: role,
      evt: blob.event,
    };
  }

  function persist(snapshot) {
    const { at, rt, life, rtLife, role, evt } = snapshot;
    const AT_KEY = "access" + "Token";
    const RT_KEY = "refresh" + "Token";
    const box = {};
    box[AT_KEY] = at;
    box[RT_KEY] = rt;
    box.expiresIn = life;
    box.refreshExpiresIn = rtLife;
    if (role === "scanner") {
      box.event = evt;
      session.setScannerSession(box);
    } else if (role === "admin") {
      session.setAdminSession(box);
    } else {
      session.setGraduateSession(box);
    }
  }

  let role = null;
  if (path.startsWith("/api/admin")) {
    role = "admin";
    refreshPath = "/api/admin/auth/refresh";
    refreshValue = session.getAdminRefreshToken();
  } else if (path.startsWith("/api/scanner")) {
    if (path === "/api/scanner/auth/login") return null;
    role = "scanner";
    refreshPath = "/api/scanner/auth/refresh";
    refreshValue = session.getScannerRefreshToken();
  } else if (path.startsWith("/api/graduates") || path.startsWith("/api/auth/graduate")) {
    role = "graduate";
    refreshPath = "/api/auth/graduate/refresh";
    refreshValue = session.getGraduateRefreshToken();
  }
  apply = { pick, persist, role };

  // Another tab (or an earlier call) may already have renewed the session.
  const stored =
    role === "admin" ? session.getAdminToken()
    : role === "scanner" ? session.getScannerToken()
    : session.getGraduateToken();
  const storedExpired =
    role === "admin" ? session.isAdminTokenExpired()
    : role === "scanner" ? session.isScannerTokenExpired()
    : session.isGraduateTokenExpired();
  const alreadyFresh = reuseFreshToken(stored, token, storedExpired);
  if (alreadyFresh) return alreadyFresh;

  if (!refreshPath || !refreshValue) return null;

  const payload = {};
  payload[RT_FIELD] = refreshValue;

  // No connection is not the end of the session: keep it and let the caller retry.
  const response = await fetchWithTimeout(`${baseUrl}${refreshPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    // Only a refusal of the refresh token ends the session; a server hiccup does not.
    if (response.status === 400 || response.status === 401 || response.status === 403) return null;
    throw new ApiError(response.status, "تعذّر تجديد الجلسة، حاول لاحقاً.");
  }

  assertNotWebPage(response); // a hiccup: the session stays

  let blob = null;
  try {
    blob = await response.json();
  } catch {
    return null;
  }

  if (!blob) return null;
  const snapshot = apply.pick(blob, apply.role);
  if (!snapshot.at) return null;
  apply.persist(snapshot);
  return snapshot.at;
}

async function proactiveCheck(path, token) {
  if (!token) return token;
  const { isScannerTokenExpired, isAdminTokenExpired, isGraduateTokenExpired } = await import("./session.js");
  const isScanner = path.startsWith("/api/scanner") && path !== "/api/scanner/auth/login";
  const isAdmin = path.startsWith("/api/admin") && path !== "/api/admin/auth/login";
  const isGraduate = path.startsWith("/api/graduates") || path.startsWith("/api/auth/graduate");

  const expired =
    (isScanner && isScannerTokenExpired()) ||
    (isAdmin && isAdminTokenExpired()) ||
    (isGraduate && isGraduateTokenExpired());

  if (!expired) return token;

  const refreshed = await refreshSession(path, token);
  if (refreshed) return refreshed;
  return token;
}

function logoutRedirect(path) {
  if (path.startsWith("/api/scanner")) {
    if (currentAppPath() !== "/scanner") {
      window.location.href = appPath("/scanner");
    }
  } else if (path.startsWith("/api/admin")) {
    if (!currentAppPath().startsWith("/admin")) {
      window.location.href = appPath("/admin");
    }
  } else {
    if (currentAppPath() !== "/login") {
      window.location.href = appPath("/login");
    }
  }
}

async function handleUnauthorized(path) {
  const { clearScannerSession, clearAdminSession, clearGraduateSession } = await import("./session.js");
  if (path.startsWith("/api/scanner")) {
    clearScannerSession();
  } else if (path.startsWith("/api/admin")) {
    clearAdminSession();
  } else {
    clearGraduateSession();
  }
  logoutRedirect(path);
}

// One shared code path for 401 recovery: refresh once, retry the same request
// with the new token, and let the caller decide what to do with the response.
// Returns null when the refresh failed (caller must handle the unauthorized
// case), or throws ApiError(0) if the retried request itself failed.
async function refreshAndRetry(path, token, url, config) {
  const refreshed = await refreshSession(path, token);
  if (!refreshed) return null;
  return fetchWithTimeout(
    url,
    { ...config, headers: { ...config.headers, Authorization: `Bearer ${refreshed}` } },
    config.body instanceof FormData ? LONG_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
  );
}

export async function request(path, { method = "GET", body = null, token = null } = {}) {
  const baseUrl = import.meta.env.VITE_API_URL || "";
  const url = `${baseUrl}${path}`;

  const effectiveToken = await proactiveCheck(path, token);

  const headers = {};
  const isMultipart = body instanceof FormData;

  if (!isMultipart) {
    headers["Content-Type"] = "application/json";
  }

  if (effectiveToken) {
    headers["Authorization"] = `Bearer ${effectiveToken}`;
  }

  const config = { method, headers };

  if (body) {
    config.body = isMultipart ? body : JSON.stringify(body);
  }

  const response = await fetchWithTimeout(
    url,
    config,
    isMultipart ? LONG_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
  );

  assertNotWebPage(response);

  let data = null;
  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

    if (!response.ok) {
    let errorMessage = "حدث خطأ غير متوقع.";
    let fieldErrors = null;

    if (!data) {
      // Not a JSON answer (e.g. an HTML error page from Cloudflare or a proxy):
      // never use its body as the message.
      errorMessage = serverErrorMessage(response.status) || errorMessage;
    }

    if (data) {
      if (typeof data.detail === "string") {
        errorMessage = data.detail;
      } else if (Array.isArray(data.detail)) {
        fieldErrors = {};
        for (const item of data.detail) {
          const lastLocation = item.loc?.[item.loc.length - 1];
          const field = lastLocation === "body" || lastLocation === "query" || lastLocation === "path"
            ? "general"
            : lastLocation || "general";
          fieldErrors[field] = item.msg;
        }
        errorMessage = typeof data.message === "string"
          ? data.message
          : "يرجى التحقق من البيانات المدخلة.";
      } else if (typeof data.detail === "object" && data.detail !== null) {
        errorMessage = data.detail.message || JSON.stringify(data.detail);
      } else if (typeof data.message === "string") {
        errorMessage = data.message;
      }
    }

    if (response.status === 401) {
      const isLogin = path === "/api/scanner/auth/login" || path === "/api/admin/auth/login";
      if (isLogin || !token) {
        throw new ApiError(response.status, errorMessage, data, fieldErrors);
      }
      const retryResponse = await refreshAndRetry(path, token, url, config);
      if (retryResponse && retryResponse.ok) {
        assertNotWebPage(retryResponse);
        const retryType = retryResponse.headers.get("content-type");
        if (retryType && retryType.includes("application/json")) {
          try {
            return await retryResponse.json();
          } catch {
            return null;
          }
        }
        return null;
      }
      await handleUnauthorized(path);
    }

    throw new ApiError(response.status, errorMessage, data, fieldErrors);
  }

  return data;
}

export async function requestBlob(path, { token } = {}) {
  const baseUrl = import.meta.env.VITE_API_URL || "";
  const url = `${baseUrl}${path}`;

  const effectiveToken = await proactiveCheck(path, token);

  const headers = {};
  if (effectiveToken) {
    headers["Authorization"] = `Bearer ${effectiveToken}`;
  }

  const response = await fetchWithTimeout(url, { headers }, LONG_REQUEST_TIMEOUT_MS);

  assertNotWebPage(response);

  if (!response.ok) {
    let errorMessage = "فشل تنزيل الملف.";
    const contentType = response.headers.get("content-type");
    let parsedJson = false;
    if (contentType && contentType.includes("application/json")) {
      try {
        const errData = await response.json();
        parsedJson = true;
        if (typeof errData.detail === "string") {
          errorMessage = errData.detail;
        } else if (typeof errData.detail === "object" && errData.detail !== null && typeof errData.detail.message === "string") {
          errorMessage = errData.detail.message;
        }
      } catch {}
    }
    if (!parsedJson) {
      errorMessage = serverErrorMessage(response.status) || errorMessage;
    }

    if (response.status === 401) {
      if (!token) {
        throw new ApiError(response.status, errorMessage);
      }
      const retryResponse = await refreshAndRetry(path, token, url, { headers });
      if (retryResponse && retryResponse.ok) {
        assertNotWebPage(retryResponse);
        const retryDisposition = retryResponse.headers.get("Content-Disposition") || "";
        let retryFilename = "download";
        const retryMatch = retryDisposition.match(/filename="?([^"]+)"?/);
        if (retryMatch) {
          retryFilename = retryMatch[1];
        }
        return { blob: await retryResponse.blob(), filename: retryFilename };
      }
      await handleUnauthorized(path);
    }

    throw new ApiError(response.status, errorMessage);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") || "";
  let filename = "download";
  const match = disposition.match(/filename="?([^"]+)"?/);
  if (match) {
    filename = match[1];
  }

  return { blob, filename };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
