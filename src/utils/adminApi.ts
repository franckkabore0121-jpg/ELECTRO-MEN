/**
 * Shared Admin API client & persisted tombstones for ELECTRO-MEN.
 * Keeps Bearer session tokens strictly in memory (never in localStorage/sessionStorage).
 */

export type TombstoneEntityType =
  | 'products'
  | 'projects'
  | 'courses'
  | 'investors'
  | 'subscriptions'
  | 'fundRequests'
  | 'profitDistributions'
  | 'messages'
  | 'auditLogs'
  | 'activities'
  | 'documents'
  | 'boutiques'
  | 'customOrders'
  | 'courseEnrollments'
  | 'adminUsers';

export const ADMIN_TOMBSTONES_KEY = 'electromen_admin_tombstones_v1';

let inMemoryAdminToken: string | null = null;

export function setAdminSessionToken(token: string | null | undefined): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  inMemoryAdminToken = clean.length > 0 ? clean : null;
}

export function getAdminSessionToken(): string | null {
  return inMemoryAdminToken;
}

type AdminUnauthorizedListener = (info: { status: number; message: string; url: string }) => void;

const unauthorizedListeners = new Set<AdminUnauthorizedListener>();
let lastUnauthorizedNotifyAt = 0;

export function onAdminUnauthorized(listener: AdminUnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export function notifyAdminUnauthorized(info: { status: number; message: string; url: string }): void {
  const now = Date.now();
  if (now - lastUnauthorizedNotifyAt < 800) return;
  lastUnauthorizedNotifyAt = now;
  for (const listener of unauthorizedListeners) {
    try {
      listener(info);
    } catch {
      // Never break caller error handling
    }
  }
}

let isAdminFetchInterceptorInstalled = false;

function isSameOriginAdminApiUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  if (rawUrl.startsWith('/api/admin/') || rawUrl === '/api/admin') return true;
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return (
      parsed.origin === window.location.origin &&
      (parsed.pathname.startsWith('/api/admin/') || parsed.pathname === '/api/admin')
    );
  } catch {
    return false;
  }
}

export function installAdminFetchInterceptor(): void {
  if (isAdminFetchInterceptorInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  const nativeFetch = window.fetch.bind(window);
  const wrappedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    if (!isSameOriginAdminApiUrl(rawUrl)) {
      return nativeFetch(input, init);
    }

    const mergedHeaders = new Headers(
      init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
    );
    if (!mergedHeaders.has('Cache-Control')) {
      mergedHeaders.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    if (!mergedHeaders.has('Pragma')) {
      mergedHeaders.set('Pragma', 'no-cache');
    }
    if (inMemoryAdminToken && !mergedHeaders.has('Authorization')) {
      mergedHeaders.set('Authorization', `Bearer ${inMemoryAdminToken}`);
    }

    const nextInit: RequestInit = {
      ...init,
      credentials: init?.credentials ?? 'same-origin',
      cache: init?.cache ?? 'no-store',
      headers: mergedHeaders
    };

    const response = await nativeFetch(input, nextInit);
    if (response.status === 401) {
      let msg = 'Authentification administrateur requise. Reconnectez-vous sans fermer votre brouillon.';
      let errCode = '';
      try {
        const clone = response.clone();
        const data = await clone.json().catch(() => null);
        if (data && typeof data === 'object') {
          const rec = data as { error?: unknown; code?: unknown };
          if (typeof rec.error === 'string') msg = rec.error;
          if (typeof rec.code === 'string') errCode = rec.code;
        }
      } catch {
        // Keep fallback message
      }
      if (errCode !== 'SITE_API_UNAUTHORIZED' && errCode !== 'SITE_TOKEN_MISSING') {
        notifyAdminUnauthorized({ status: 401, message: msg, url: rawUrl });
      }
    }
    return response;
  };

  const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
  const isWritableOrHasSetter = Boolean(
    ownDesc && (ownDesc.writable === true || typeof ownDesc.set === 'function')
  );

  let installed = false;
  if (isWritableOrHasSetter || !ownDesc) {
    try {
      window.fetch = wrappedFetch;
      installed = true;
    } catch {
      // Fallback to Object.defineProperty below when window.fetch is getter-only
    }
  }

  if (!installed && (!ownDesc || ownDesc.configurable !== false)) {
    try {
      Object.defineProperty(window, 'fetch', {
        value: wrappedFetch,
        writable: true,
        configurable: true,
        enumerable: ownDesc?.enumerable ?? true
      });
      installed = true;
    } catch {
      // Ignore if environment forbids redefining window.fetch
    }
  }

  if (!installed) {
    console.warn('[ELECTRO-MEN] Intercepteur window.fetch non installé (propriété en lecture seule).');
  }
  isAdminFetchInterceptorInstalled = true;
}

export function clearAdminSessionToken(): void {
  inMemoryAdminToken = null;
}

export function resolveAdminApiUrl(path: string): string {
  return path.startsWith('/') ? path : `/${path}`;
}

function appendNoCacheQuery(url: string): string {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}_t=${Date.now()}`;
}

export function createIdempotencyKey(prefix = 'adm'): string {
  const safePrefix = String(prefix || 'adm')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 16) || 'adm';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${safePrefix}-${crypto.randomUUID()}`.slice(0, 120);
  }
  return `${safePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`.slice(0, 120);
}

export function buildAdminAuthHeaders(
  extraHeaders?: Record<string, string>,
  idempotencyKey?: string
): Record<string, string> {
  const headers: Record<string, string> = {
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    Accept: 'application/json',
    ...(extraHeaders || {})
  };
  if (inMemoryAdminToken) {
    headers.Authorization = `Bearer ${inMemoryAdminToken}`;
  }
  if (idempotencyKey) {
    headers['X-Idempotency-Key'] = idempotencyKey;
  }
  return headers;
}

export class AdminApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = code;
  }
}

export interface AdminApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  noCacheParam?: boolean;
}

export async function adminApiFetch<T = { success?: boolean; error?: string; message?: string }>(
  path: string,
  options: AdminApiRequestOptions = {}
): Promise<T> {
  const method = options.method || 'GET';
  const isMutation = method !== 'GET';
  const idempotencyKey =
    options.idempotencyKey || (isMutation ? createIdempotencyKey(method.toLowerCase()) : undefined);

  const rawUrl = resolveAdminApiUrl(path);
  const url = options.noCacheParam === false ? rawUrl : appendNoCacheQuery(rawUrl);

  const baseHeaders: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {})
  };

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      cache: 'no-store',
      credentials: 'same-origin',
      signal: options.signal,
      headers: buildAdminAuthHeaders(baseHeaders, idempotencyKey),
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new AdminApiError(
      'Impossible de joindre le serveur administrateur. Vérifiez votre connexion réseau.',
      0,
      'NETWORK_ERROR'
    );
  }

  const rawText = await response.text().catch(() => '');
  let parsed: Record<string, unknown> = {};
  if (rawText) {
    try {
      const json = JSON.parse(rawText);
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        parsed = json as Record<string, unknown>;
      }
    } catch {
      parsed = {};
    }
  }

  if (!response.ok || parsed.success === false) {
    const serverMessage =
      typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error.trim()
        : typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message.trim()
          : '';
    const fallbackByStatus =
      response.status === 401
        ? 'Session administrateur expirée ou non authentifiée (HTTP 401).'
        : response.status === 403
          ? 'Accès refusé par le serveur pour cette opération (HTTP 403).'
          : response.status === 404
            ? 'Élément ou route introuvable sur le serveur (HTTP 404).'
            : response.status >= 500
              ? `Erreur interne du serveur (HTTP ${response.status}).`
              : `Opération refusée par le serveur (HTTP ${response.status}).`;

    const errorCode = typeof parsed.code === 'string' ? parsed.code : undefined;
    const resolvedMessage = serverMessage ? `${serverMessage}` : fallbackByStatus;
    if (
      response.status === 401 &&
      errorCode !== 'SITE_API_UNAUTHORIZED' &&
      errorCode !== 'SITE_TOKEN_MISSING'
    ) {
      notifyAdminUnauthorized({ status: 401, message: resolvedMessage, url: rawUrl });
    }
    throw new AdminApiError(resolvedMessage, response.status, errorCode);
  }

  return parsed as T;
}

export async function adminApiDelete<
  T = { success?: boolean; deletedId?: string; message?: string; error?: string }
>(
  path: string,
  options: Omit<AdminApiRequestOptions, 'method'> = {}
): Promise<T> {
  return adminApiFetch<T>(path, {
    ...options,
    method: 'DELETE',
    idempotencyKey: options.idempotencyKey || createIdempotencyKey('del'),
    noCacheParam: true
  });
}

type TombstoneMap = Partial<Record<TombstoneEntityType, string[]>>;

let memoryTombstones: TombstoneMap | null = null;

function readTombstones(): TombstoneMap {
  if (memoryTombstones) return memoryTombstones;
  try {
    if (typeof localStorage === 'undefined') {
      memoryTombstones = {};
      return memoryTombstones;
    }
    const raw = localStorage.getItem(ADMIN_TOMBSTONES_KEY);
    if (!raw) {
      memoryTombstones = {};
      return memoryTombstones;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      memoryTombstones = {};
      return memoryTombstones;
    }
    const normalized: TombstoneMap = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value)) {
        const cleanIds = Array.from(
          new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))
        );
        if (cleanIds.length > 0) {
          normalized[key as TombstoneEntityType] = cleanIds;
        }
      }
    }
    memoryTombstones = normalized;
    return memoryTombstones;
  } catch {
    memoryTombstones = {};
    return memoryTombstones;
  }
}

function persistTombstones(map: TombstoneMap): void {
  memoryTombstones = map;
  try {
    if (typeof localStorage === 'undefined') return;
    const hasEntries = Object.values(map).some((ids) => Array.isArray(ids) && ids.length > 0);
    if (!hasEntries) {
      localStorage.removeItem(ADMIN_TOMBSTONES_KEY);
    } else {
      localStorage.setItem(ADMIN_TOMBSTONES_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function getDeletedEntityIds(type: TombstoneEntityType): Set<string> {
  const map = readTombstones();
  return new Set(map[type] || []);
}

export function markEntityDeleted(type: TombstoneEntityType, id: string): void {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) return;
  const map = { ...readTombstones() };
  const current = new Set(map[type] || []);
  current.add(cleanId);
  map[type] = Array.from(current);
  persistTombstones(map);
}

export function unmarkEntityDeleted(type: TombstoneEntityType, id: string): void {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) return;
  const map = { ...readTombstones() };
  const current = map[type];
  if (!current || !current.includes(cleanId)) return;
  const next = current.filter((item) => item !== cleanId);
  if (next.length > 0) {
    map[type] = next;
  } else {
    delete map[type];
  }
  persistTombstones(map);
}

export function filterTombstonedEntities<T extends { id: string }>(
  type: TombstoneEntityType,
  list: T[]
): T[] {
  if (!Array.isArray(list) || list.length === 0) return list;
  const deleted = getDeletedEntityIds(type);
  if (deleted.size === 0) return list;
  return list.filter((item) => !item || !deleted.has(String(item.id)));
}

export function syncDeletedEntityIds(type: TombstoneEntityType, ids: unknown): void {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const cleanIds = ids
    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    .map((id) => id.trim());
  if (cleanIds.length === 0) return;
  const map = { ...readTombstones() };
  const current = new Set(map[type] || []);
  let changed = false;
  for (const id of cleanIds) {
    if (!current.has(id)) {
      current.add(id);
      changed = true;
    }
  }
  if (changed) {
    map[type] = Array.from(current);
    persistTombstones(map);
  }
}

/**
 * Prevents catalog-bootstrap, polling or SSE from reinjecting deleted entities.
 * For products/projects/courses/boutiques/activities/documents, tombstones stay sticky
 * until explicitly removed via unmarkEntityDeleted (e.g. admin recreate) so deleted
 * default/mock/local items never reappear after reload or offline hydration.
 */
export function reconcileTombstones<T extends { id: string }>(
  type: TombstoneEntityType,
  serverList: T[]
): T[] {
  if (!Array.isArray(serverList)) return [];
  const map = readTombstones();
  const current = map[type];
  if (!current || current.length === 0) {
    return serverList;
  }

  const keepSticky =
    type === 'products' ||
    type === 'projects' ||
    type === 'courses' ||
    type === 'boutiques' ||
    type === 'activities' ||
    type === 'documents';

  if (keepSticky) {
    const activeTombstones = new Set(current);
    return serverList.filter((item) => !item || !activeTombstones.has(item.id));
  }

  const serverIds = new Set(
    serverList
      .filter((item): item is T => Boolean(item && typeof item.id === 'string'))
      .map((item) => item.id)
  );

  const remaining = current.filter((id) => serverIds.has(id));
  if (remaining.length !== current.length) {
    const nextMap: TombstoneMap = { ...map };
    if (remaining.length > 0) {
      nextMap[type] = remaining;
    } else {
      delete nextMap[type];
    }
    persistTombstones(nextMap);
  }

  if (remaining.length === 0) {
    return serverList;
  }
  const activeTombstones = new Set(remaining);
  return serverList.filter((item) => !item || !activeTombstones.has(item.id));
}

export function clearAllTombstones(): void {
  memoryTombstones = {};
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ADMIN_TOMBSTONES_KEY);
    }
  } catch {
    // Ignore
  }
}

export function resetTombstonesMemoryCache(): void {
  memoryTombstones = null;
}
