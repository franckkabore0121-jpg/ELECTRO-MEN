import {
  ALL_GESTION_PERMISSIONS,
  DEFAULT_OFFICIAL_SITE_URL,
  GESTION_ROLE,
  GESTION_WEB_SOURCE,
  buildGestionUrl,
  sanitizeGestionPermissions,
  type GestionPermission,
  type SiteGestionDecision,
  type SiteGestionManager,
  type SiteGestionStatus,
  type SiteGestionSyncPayload
} from '../src/utils/gestionSync.ts';
import { sanitizePlainText, validateEmailInput, validateSafeId } from './security.ts';
import { validateStrongPassword } from '../src/utils/validation.ts';

const UPSTREAM_TIMEOUT_MS = 10_000;

export class SiteGestionProxyError extends Error {
  status: number;
  code: string;
  upstreamStatus?: number;
  vercelError?: string;
  vercelId?: string;
  endpoint?: string;

  constructor(
    message: string,
    status = 502,
    code = 'SITE_API_ERROR',
    meta: {
      upstreamStatus?: number;
      vercelError?: string;
      vercelId?: string;
      endpoint?: string;
    } = {}
  ) {
    super(message);
    this.name = 'SiteGestionProxyError';
    this.status = status;
    this.code = code;
    this.upstreamStatus = meta.upstreamStatus;
    this.vercelError = meta.vercelError;
    this.vercelId = meta.vercelId;
    this.endpoint = meta.endpoint;
  }
}

function isPrivateOrMetadataHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (lower === '169.254.169.254' || lower === 'metadata.google.internal') return true;
  if (lower.startsWith('10.') || lower.startsWith('192.168.') || lower.startsWith('169.254.')) return true;
  const match172 = /^172\.(\d+)\./.exec(lower);
  if (match172) {
    const octet = Number(match172[1]);
    if (octet >= 16 && octet <= 31) return true;
  }
  if (lower === '0.0.0.0') return true;
  const isLoopback = lower === 'localhost' || lower === '127.0.0.1' || lower === '::1';
  if (isLoopback && process.env.NODE_ENV === 'production') {
    return true;
  }
  return false;
}

export function resolveOfficialSiteBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw =
    env.OFFICIAL_SITE_URL?.trim() ||
    env.SITE_URL?.trim() ||
    DEFAULT_OFFICIAL_SITE_URL;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new SiteGestionProxyError(
      'URL du site officiel invalide (vérifiez la variable serveur OFFICIAL_SITE_URL).',
      500,
      'SITE_URL_INVALID'
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new SiteGestionProxyError(
      'Protocole non autorisé pour OFFICIAL_SITE_URL (https:// requis).',
      500,
      'SITE_URL_PROTOCOL_INVALID'
    );
  }
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
    throw new SiteGestionProxyError(
      'OFFICIAL_SITE_URL doit utiliser HTTPS en production.',
      500,
      'SITE_HTTPS_REQUIRED'
    );
  }
  if (isPrivateOrMetadataHost(parsed.hostname)) {
    throw new SiteGestionProxyError(
      'Hôte non autorisé pour OFFICIAL_SITE_URL.',
      500,
      'SITE_HOST_FORBIDDEN'
    );
  }
  return parsed.origin.replace(/\/+$/, '');
}

function resolveSiteApiToken(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env.SITE_GESTION_API_TOKEN?.trim() ||
    env.SITE_API_TOKEN?.trim() ||
    ''
  );
}

export function getSiteGestionStatus(env: NodeJS.ProcessEnv = process.env): SiteGestionStatus {
  let siteUrl = DEFAULT_OFFICIAL_SITE_URL;
  const missingEnv: string[] = [];
  let urlError = '';
  try {
    siteUrl = resolveOfficialSiteBaseUrl(env);
  } catch (err) {
    urlError = err instanceof Error ? err.message : 'OFFICIAL_SITE_URL invalide.';
  }

  const token = resolveSiteApiToken(env);
  if (!token) {
    missingEnv.push('SITE_GESTION_API_TOKEN');
  }

  const configured = !urlError && missingEnv.length === 0;
  let message: string | undefined;
  if (urlError) {
    message = urlError;
  } else if (!configured) {
    message =
      'Connexion API du site web non configurée : ajoutez la variable serveur SITE_GESTION_API_TOKEN (et OFFICIAL_SITE_URL si différente) dans Vercel / votre environnement serveur.';
  }
  return {
    configured,
    siteUrl,
    gestionUrl: buildGestionUrl(siteUrl),
    missingEnv,
    message
  };
}

function redactSecret(text: string, secret: string): string {
  if (!secret || !text) return text;
  return text.split(secret).join('[REDACTED]');
}

interface UpstreamFetchOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

async function callSiteGestionApi<T>(
  apiPath: string,
  options: UpstreamFetchOptions = {}
): Promise<T> {
  const env = options.env || process.env;
  const fetchFn = options.fetchImpl || fetch;
  const siteUrl = resolveOfficialSiteBaseUrl(env);
  const token = resolveSiteApiToken(env);
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (!token) {
    throw new SiteGestionProxyError(
      'Connexion API du site web non configurée : la variable serveur SITE_GESTION_API_TOKEN est manquante.',
      503,
      'SITE_TOKEN_MISSING',
      { endpoint: cleanPath }
    );
  }

  const targetUrl = `${siteUrl}${cleanPath}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetchFn(targetUrl, {
      method: options.method || 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Electromen-Source': 'admin_mobile',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });
  } catch (err) {
    clearTimeout(timeout);
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    throw new SiteGestionProxyError(
      isTimeout
        ? `Le serveur du site web (${siteUrl}) n’a pas répondu.`
        : `Impossible de joindre l’API du site web (${siteUrl}). Vérifiez votre connexion et le déploiement Vercel.`,
      isTimeout ? 504 : 502,
      isTimeout ? 'SITE_API_TIMEOUT' : 'SITE_API_UNREACHABLE',
      { endpoint: cleanPath }
    );
  } finally {
    clearTimeout(timeout);
  }

  const vercelError = response.headers.get('x-vercel-error')?.trim() || undefined;
  const vercelId = response.headers.get('x-vercel-id')?.trim() || undefined;
  const contentType = response.headers.get('content-type')?.toLowerCase() || '';
  const rawText = await response.text().catch(() => '');
  let parsed: Record<string, unknown> = {};
  let parsedArray: unknown[] | null = null;
  if (rawText) {
    try {
      const json = JSON.parse(rawText);
      if (Array.isArray(json)) {
        parsedArray = json;
      } else if (json && typeof json === 'object') {
        parsed = json as Record<string, unknown>;
      }
    } catch {
      parsed = {};
    }
  }

  const meta = {
    upstreamStatus: response.status,
    vercelError,
    vercelId,
    endpoint: cleanPath
  };

  if (!response.ok || parsed.success === false) {
    const rawJsonMsg =
      (typeof parsed.error === 'string' && parsed.error.trim()) ||
      (typeof parsed.message === 'string' && parsed.message.trim()) ||
      '';
    const looksLikePlainText = !rawJsonMsg && rawText.trim() && !contentType.includes('text/html');
    const rawPlainMsg = looksLikePlainText ? rawText.replace(/\s+/g, ' ').trim() : '';
    const safeUpstreamMsg = redactSecret(rawJsonMsg || rawPlainMsg, token).slice(0, 300);
    const diagSuffixParts: string[] = [];
    if (vercelError) diagSuffixParts.push(vercelError);
    if (vercelId) diagSuffixParts.push(`id: ${vercelId}`);
    const diagSuffix = diagSuffixParts.length > 0 ? ` · ${diagSuffixParts.join(' · ')}` : '';

    if (response.status === 401 || response.status === 403) {
      throw new SiteGestionProxyError(
        safeUpstreamMsg ||
          `Clé API du site officiel refusée ou expirée (HTTP ${response.status}${diagSuffix}). Vérifiez la variable serveur SITE_GESTION_API_TOKEN.`,
        502,
        'SITE_API_UNAUTHORIZED',
        meta
      );
    }
    if (response.status === 404) {
      throw new SiteGestionProxyError(
        vercelError === 'NOT_FOUND'
          ? `Route API absente sur le site officiel (HTTP 404 · ${cleanPath}${diagSuffix}). Déployez cette route sur ${siteUrl}.`
          : safeUpstreamMsg ||
              `Route API introuvable sur le site web (HTTP 404 : ${cleanPath}${diagSuffix}). Vérifiez que l’API /gestion est bien déployée sur Vercel.`,
        404,
        'SITE_API_NOT_FOUND',
        meta
      );
    }
    if (response.status === 409) {
      throw new SiteGestionProxyError(
        safeUpstreamMsg || 'Un compte gestionnaire existe déjà avec cette adresse e-mail.',
        409,
        'SITE_API_CONFLICT',
        meta
      );
    }
    if (response.status === 400 || response.status === 422) {
      throw new SiteGestionProxyError(
        safeUpstreamMsg || `Données refusées par l’API du site web (HTTP ${response.status}).`,
        response.status,
        'SITE_API_BAD_REQUEST',
        meta
      );
    }
    if (response.status >= 500 && vercelError === 'FUNCTION_INVOCATION_FAILED') {
      throw new SiteGestionProxyError(
        `La fonction API du site officiel (${cleanPath}) plante au démarrage sur Vercel (HTTP ${response.status}${diagSuffix}). Vérifiez les logs Vercel et les variables d’environnement de ${siteUrl}.`,
        502,
        'SITE_API_FUNCTION_CRASHED',
        meta
      );
    }
    throw new SiteGestionProxyError(
      safeUpstreamMsg
        ? `${safeUpstreamMsg} (HTTP ${response.status}${diagSuffix})`
        : `Erreur serveur de l’API du site web (HTTP ${response.status} sur ${cleanPath}${diagSuffix}).`,
      response.status >= 500 ? 502 : response.status || 502,
      'SITE_API_UPSTREAM_ERROR',
      meta
    );
  }

  if (parsedArray !== null) {
    return { data: parsedArray } as T;
  }
  return parsed as T;
}

function normalizeManagerRecord(raw: unknown): SiteGestionManager | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  const email = typeof obj.email === 'string' && obj.email.trim() ? obj.email.trim().toLowerCase() : '';
  if (!id || !email) return null;
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : undefined;
  const role = typeof obj.role === 'string' && obj.role.trim() ? obj.role.trim() : GESTION_ROLE;
  const permissions = sanitizeGestionPermissions(obj.permissions);
  const createdAt =
    typeof obj.createdAt === 'string'
      ? obj.createdAt
      : typeof obj.created_at === 'string'
        ? obj.created_at
        : undefined;
  const updatedAt =
    typeof obj.updatedAt === 'string'
      ? obj.updatedAt
      : typeof obj.updated_at === 'string'
        ? obj.updated_at
        : undefined;
  return {
    id,
    email,
    name,
    role,
    permissions,
    active: typeof obj.active === 'boolean' ? obj.active : true,
    createdAt,
    updatedAt
  };
}

function normalizeDecisionRecord(raw: unknown): SiteGestionDecision | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id =
    (typeof obj.id === 'string' && obj.id.trim()) ||
    (typeof obj.entityId === 'string' && obj.entityId.trim()) ||
    (typeof obj.entity_id === 'string' && obj.entity_id.trim()) ||
    '';
  const reference =
    (typeof obj.reference === 'string' && obj.reference.trim()) ||
    (typeof obj.ref === 'string' && obj.ref.trim()) ||
    undefined;
  const status = typeof obj.status === 'string' ? obj.status.trim() : '';
  if ((!id && !reference) || !status) return null;

  const rawType = String(obj.entityType || obj.entity_type || obj.type || 'investment').toLowerCase();
  let entityType: SiteGestionDecision['entityType'] = 'investment';
  if (rawType.includes('course') || rawType.includes('formation') || rawType.includes('enroll') || rawType.includes('inscription')) {
    entityType = 'course_enrollment';
  } else if (rawType.includes('dividend') || rawType.includes('dividende') || rawType.includes('profit') || rawType.includes('partage')) {
    entityType = 'dividend';
  } else if (rawType.includes('order') || rawType.includes('commande')) {
    entityType = 'order';
  } else if (rawType.includes('fund') || rawType.includes('depot') || rawType.includes('retrait') || rawType.includes('payment') || rawType.includes('paiement')) {
    entityType = 'fund_request';
  } else if (rawType.includes('sub') || rawType.includes('part') || rawType.includes('souscription')) {
    entityType = 'subscription';
  }

  const source =
    (typeof obj.source === 'string' && obj.source.trim()) ||
    (typeof obj.decisionSource === 'string' && obj.decisionSource.trim()) ||
    (typeof obj.decision_source === 'string' && obj.decision_source.trim()) ||
    GESTION_WEB_SOURCE;

  const decidedBy =
    (typeof obj.decidedBy === 'string' && obj.decidedBy.trim()) ||
    (typeof obj.decided_by === 'string' && obj.decided_by.trim()) ||
    (typeof obj.validatedBy === 'string' && obj.validatedBy.trim()) ||
    (typeof obj.validated_by === 'string' && obj.validated_by.trim()) ||
    (typeof obj.managerEmail === 'string' && obj.managerEmail.trim()) ||
    (typeof obj.managerName === 'string' && obj.managerName.trim()) ||
    'Gestionnaire Web';

  const decidedAt =
    (typeof obj.decidedAt === 'string' && obj.decidedAt.trim()) ||
    (typeof obj.decided_at === 'string' && obj.decided_at.trim()) ||
    (typeof obj.validatedAt === 'string' && obj.validatedAt.trim()) ||
    (typeof obj.validated_at === 'string' && obj.validated_at.trim()) ||
    (typeof obj.updatedAt === 'string' && obj.updatedAt.trim()) ||
    (typeof obj.updated_at === 'string' && obj.updated_at.trim()) ||
    '';

  return {
    id: id || reference || '',
    entityType,
    reference,
    status,
    source,
    decidedBy,
    decidedAt,
    rejectionReason:
      typeof obj.rejectionReason === 'string'
        ? obj.rejectionReason.trim()
        : typeof obj.rejection_reason === 'string'
          ? obj.rejection_reason.trim()
          : undefined,
    note: typeof obj.note === 'string' ? obj.note.trim() : undefined
  };
}

export async function listSiteGestionManagers(
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}
): Promise<SiteGestionManager[]> {
  const payload = await callSiteGestionApi<{
    managers?: unknown[];
    users?: unknown[];
    data?: unknown[];
  }>('/api/gestion/managers', { method: 'GET', ...options });

  const list = Array.isArray(payload.managers)
    ? payload.managers
    : Array.isArray(payload.users)
      ? payload.users
      : Array.isArray(payload.data)
        ? payload.data
        : [];
  return list
    .map(normalizeManagerRecord)
    .filter((item): item is SiteGestionManager => Boolean(item));
}

export async function createSiteGestionManager(
  input: {
    email: unknown;
    password: unknown;
    name?: unknown;
    permissions?: unknown;
  },
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}
): Promise<SiteGestionManager> {
  const email = validateEmailInput(input.email);
  if (!email) {
    throw new SiteGestionProxyError('Veuillez saisir une adresse e-mail valide.', 400, 'INVALID_EMAIL');
  }
  const password = typeof input.password === 'string' ? input.password : '';
  const cleanName = sanitizePlainText(input.name, { maxLength: 100, required: false }) || undefined;
  const passwordCheck = validateStrongPassword(password, {
    email,
    firstName: cleanName
  });
  if (!passwordCheck.isValid) {
    throw new SiteGestionProxyError(
      passwordCheck.error ||
        'Mot de passe trop faible : utilisez au moins 8 caractères avec majuscule, minuscule, chiffre et caractère spécial.',
      400,
      'INVALID_PASSWORD'
    );
  }
  const permissions: GestionPermission[] =
    input.permissions === undefined
      ? []
      : sanitizeGestionPermissions(input.permissions);

  const payload = await callSiteGestionApi<{
    manager?: unknown;
    user?: unknown;
    data?: unknown;
  }>('/api/gestion/managers', {
    method: 'POST',
    body: {
      email,
      password,
      ...(cleanName ? { name: cleanName } : {}),
      role: GESTION_ROLE,
      permissions
    },
    ...options
  });

  const normalized = normalizeManagerRecord(payload.manager || payload.user || payload.data);
  if (normalized) return normalized;
  return {
    id: `mgr-${Date.now()}`,
    email,
    name: cleanName,
    role: GESTION_ROLE,
    permissions,
    active: true,
    createdAt: new Date().toISOString()
  };
}

export async function updateSiteGestionManagerPermissions(
  managerId: unknown,
  permissionsInput: unknown,
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}
): Promise<SiteGestionManager> {
  const cleanId = validateSafeId(managerId, 120);
  if (!cleanId) {
    throw new SiteGestionProxyError('Identifiant gestionnaire invalide.', 400, 'INVALID_MANAGER_ID');
  }
  if (!Array.isArray(permissionsInput)) {
    throw new SiteGestionProxyError(
      'La liste des permissions doit être un tableau.',
      400,
      'INVALID_PERMISSIONS'
    );
  }
  const permissions = sanitizeGestionPermissions(permissionsInput);

  const payload = await callSiteGestionApi<{
    manager?: unknown;
    user?: unknown;
    data?: unknown;
  }>(`/api/gestion/managers/${encodeURIComponent(cleanId)}/permissions`, {
    method: 'PATCH',
    body: {
      role: GESTION_ROLE,
      permissions
    },
    ...options
  });

  const normalized = normalizeManagerRecord(payload.manager || payload.user || payload.data);
  if (!normalized) {
    throw new SiteGestionProxyError(
      'Réponse inattendue de l’API du site lors de la mise à jour des permissions.',
      502,
      'SITE_API_INVALID_RESPONSE'
    );
  }
  return normalized;
}

export async function deleteSiteGestionManager(
  managerId: unknown,
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}
): Promise<{ deletedId: string }> {
  const cleanId = validateSafeId(managerId, 120);
  if (!cleanId) {
    throw new SiteGestionProxyError('Identifiant gestionnaire invalide.', 400, 'INVALID_MANAGER_ID');
  }
  await callSiteGestionApi(`/api/gestion/managers/${encodeURIComponent(cleanId)}`, {
    method: 'DELETE',
    ...options
  });
  return { deletedId: cleanId };
}

export async function fetchSiteGestionDecisions(
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}
): Promise<SiteGestionSyncPayload> {
  const env = options.env || process.env;
  const siteUrl = resolveOfficialSiteBaseUrl(env);
  const payload = await callSiteGestionApi<{
    data?: unknown[];
    decisions?: unknown[];
    investments?: unknown[];
    orders?: unknown[];
    fundRequests?: unknown[];
    subscriptions?: unknown[];
    payments?: unknown[];
    courseEnrollments?: unknown[];
    enrollments?: unknown[];
    formations?: unknown[];
    dividends?: unknown[];
    syncedAt?: string;
  }>('/api/gestion/decisions', { method: 'GET', ...options });

  const combinedRaw: unknown[] = [];
  if (Array.isArray(payload.data)) combinedRaw.push(...payload.data);
  if (Array.isArray(payload.decisions)) combinedRaw.push(...payload.decisions);
  if (Array.isArray(payload.investments)) {
    combinedRaw.push(
      ...payload.investments.map((item) =>
        item && typeof item === 'object' ? { entityType: 'investment', ...(item as object) } : item
      )
    );
  }
  if (Array.isArray(payload.fundRequests)) {
    combinedRaw.push(
      ...payload.fundRequests.map((item) =>
        item && typeof item === 'object' ? { entityType: 'fund_request', ...(item as object) } : item
      )
    );
  }
  if (Array.isArray(payload.payments)) {
    combinedRaw.push(
      ...payload.payments.map((item) =>
        item && typeof item === 'object' ? { entityType: 'fund_request', ...(item as object) } : item
      )
    );
  }
  if (Array.isArray(payload.subscriptions)) {
    combinedRaw.push(
      ...payload.subscriptions.map((item) =>
        item && typeof item === 'object' ? { entityType: 'subscription', ...(item as object) } : item
      )
    );
  }
  if (Array.isArray(payload.orders)) {
    combinedRaw.push(
      ...payload.orders.map((item) =>
        item && typeof item === 'object' ? { entityType: 'order', ...(item as object) } : item
      )
    );
  }
  const enrollmentLists = [payload.courseEnrollments, payload.enrollments, payload.formations];
  for (const list of enrollmentLists) {
    if (Array.isArray(list)) {
      combinedRaw.push(
        ...list.map((item) =>
          item && typeof item === 'object' ? { entityType: 'course_enrollment', ...(item as object) } : item
        )
      );
    }
  }
  if (Array.isArray(payload.dividends)) {
    combinedRaw.push(
      ...payload.dividends.map((item) =>
        item && typeof item === 'object' ? { entityType: 'dividend', ...(item as object) } : item
      )
    );
  }

  const decisions = combinedRaw
    .map(normalizeDecisionRecord)
    .filter((item): item is SiteGestionDecision => Boolean(item));

  return {
    decisions,
    syncedAt: typeof payload.syncedAt === 'string' && payload.syncedAt ? payload.syncedAt : new Date().toISOString(),
    gestionUrl: buildGestionUrl(siteUrl)
  };
}

export { ALL_GESTION_PERMISSIONS };
