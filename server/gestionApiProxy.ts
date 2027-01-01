import {
  ALL_GESTION_PERMISSIONS,
  DEFAULT_OFFICIAL_SITE_URL,
  GESTION_ROLE,
  GESTION_WEB_SOURCE,
  buildGestionUrl,
  sanitizeExtraRoles,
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
  sqlCode?: string;
  sqlDetails?: string;
  sqlHint?: string;
  vercelError?: string;
  vercelId?: string;
  endpoint?: string;

  constructor(
    message: string,
    status = 502,
    code = 'SITE_API_ERROR',
    meta: {
      upstreamStatus?: number;
      sqlCode?: string;
      sqlDetails?: string;
      sqlHint?: string;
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
    this.sqlCode = meta.sqlCode;
    this.sqlDetails = meta.sqlDetails;
    this.sqlHint = meta.sqlHint;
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
  actor?: string;
}

function extractSqlDiagnostics(
  parsed: Record<string, unknown>,
  rawText: string,
  contentType: string,
  secret: string
): {
  message: string;
  sqlCode?: string;
  sqlDetails?: string;
  sqlHint?: string;
  isSqlError: boolean;
} {
  const nestedError =
    parsed.error && typeof parsed.error === 'object' && !Array.isArray(parsed.error)
      ? (parsed.error as Record<string, unknown>)
      : null;

  const pickStr = (...values: unknown[]): string => {
    for (const v of values) {
      if (typeof v === 'string' && v.trim()) {
        return redactSecret(v.trim(), secret).slice(0, 400);
      }
    }
    return '';
  };

  const sqlCodeRaw = pickStr(
    parsed.sqlCode,
    parsed.sql_code,
    parsed.code,
    nestedError?.code
  );
  const sqlDetails = pickStr(
    parsed.details,
    parsed.detail,
    nestedError?.details,
    nestedError?.detail
  );
  const sqlHint = pickStr(parsed.hint, nestedError?.hint);
  const rawJsonMsg = pickStr(
    parsed.error,
    nestedError?.message,
    parsed.message,
    parsed.detail
  );
  const looksLikePlainText =
    !rawJsonMsg && rawText.trim().length > 0 && !contentType.includes('text/html');
  const rawPlainMsg = looksLikePlainText
    ? redactSecret(rawText.replace(/\s+/g, ' ').trim(), secret).slice(0, 400)
    : '';
  const message = rawJsonMsg || rawPlainMsg;

  const looksLikePgCode = /^(?:[0-9]{2}[0-9A-Z]{3}|PGRST\d{3})$/.test(sqlCodeRaw);
  const looksLikeSqlText =
    /\b(SQL|PostgreSQL|Postgres|column\s+"[^"]+"\s+does not exist|relation\s+"[^"]+"\s+does not exist|invalid input syntax|duplicate key value|violates\s+(?:not-null|foreign key|check|unique)\s+constraint|malformed array literal|permission denied for table|extra_roles)\b/i.test(
      `${message} ${sqlDetails}`
    );

  return {
    message,
    sqlCode: looksLikePgCode ? sqlCodeRaw : undefined,
    sqlDetails: sqlDetails || undefined,
    sqlHint: sqlHint || undefined,
    isSqlError: looksLikePgCode || looksLikeSqlText
  };
}

function resolveSqlHttpStatus(sqlCode: string | undefined, upstreamStatus: number): number {
  if (sqlCode === '23505') return 409;
  if (
    sqlCode === '22P02' ||
    sqlCode === '23502' ||
    sqlCode === '23503' ||
    sqlCode === '23514' ||
    sqlCode === '22001'
  ) {
    return 400;
  }
  if (
    sqlCode === '42703' ||
    sqlCode === '42P01' ||
    sqlCode === '42883' ||
    sqlCode === '42804' ||
    sqlCode === 'PGRST204' ||
    sqlCode === 'PGRST205' ||
    sqlCode === 'PGRST202'
  ) {
    return 500;
  }
  if (upstreamStatus >= 400 && upstreamStatus < 500) return upstreamStatus;
  return 500;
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
  const cleanActor =
    typeof options.actor === 'string' && options.actor.trim()
      ? options.actor.replace(/[\r\n]+/g, ' ').trim().slice(0, 120)
      : '';

  let response: Response;
  try {
    response = await fetchFn(targetUrl, {
      method: options.method || 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Electromen-Source': 'admin_mobile',
        ...(cleanActor ? { 'X-Admin-Actor': cleanActor } : {}),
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
    const sqlDiag = extractSqlDiagnostics(parsed, rawText, contentType, token);
    const safeUpstreamMsg = sqlDiag.message;
    const diagSuffixParts: string[] = [];
    if (sqlDiag.sqlCode) diagSuffixParts.push(`SQL ${sqlDiag.sqlCode}`);
    if (vercelError) diagSuffixParts.push(vercelError);
    if (vercelId) diagSuffixParts.push(`id: ${vercelId}`);
    const diagSuffix = diagSuffixParts.length > 0 ? ` · ${diagSuffixParts.join(' · ')}` : '';
    const meta = {
      upstreamStatus: response.status,
      sqlCode: sqlDiag.sqlCode,
      sqlDetails: sqlDiag.sqlDetails,
      sqlHint: sqlDiag.sqlHint,
      vercelError,
      vercelId,
      endpoint: cleanPath
    };

    const sqlDetailParts: string[] = [];
    if (sqlDiag.sqlDetails) sqlDetailParts.push(`Détail : ${sqlDiag.sqlDetails}`);
    if (sqlDiag.sqlHint) sqlDetailParts.push(`Indice : ${sqlDiag.sqlHint}`);
    const sqlExtraText = sqlDetailParts.length > 0 ? ` — ${sqlDetailParts.join(' | ')}` : '';

    if (sqlDiag.isSqlError) {
      const mappedStatus = resolveSqlHttpStatus(sqlDiag.sqlCode, response.status);
      const baseMsg = safeUpstreamMsg || 'Erreur SQL sur gestion_managers.';
      throw new SiteGestionProxyError(
        `Erreur SQL (${sqlDiag.sqlCode || `HTTP ${response.status}`}) : ${baseMsg}${sqlExtraText}`,
        mappedStatus,
        sqlDiag.sqlCode === '23505' ? 'SITE_API_CONFLICT' : 'SITE_API_SQL_ERROR',
        meta
      );
    }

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
        ? `${safeUpstreamMsg}${sqlExtraText} (HTTP ${response.status}${diagSuffix})`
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
  const extra_roles = sanitizeExtraRoles(obj.extra_roles ?? obj.extraRoles);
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
    extra_roles,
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
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; actor?: string } = {}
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
    role?: unknown;
    extra_roles?: unknown;
    extraRoles?: unknown;
    permissions?: unknown;
  },
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; actor?: string } = {}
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
  const extra_roles = sanitizeExtraRoles(input.extra_roles ?? input.extraRoles);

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
      extra_roles,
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
    extra_roles,
    permissions,
    active: true,
    createdAt: new Date().toISOString()
  };
}

export async function updateSiteGestionManagerPermissions(
  managerId: unknown,
  permissionsInput: unknown,
  options: {
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
    actor?: string;
    extra_roles?: unknown;
    extraRoles?: unknown;
  } = {}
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
  const extra_roles = sanitizeExtraRoles(options.extra_roles ?? options.extraRoles);

  const payload = await callSiteGestionApi<{
    manager?: unknown;
    user?: unknown;
    data?: unknown;
  }>(`/api/gestion/managers/${encodeURIComponent(cleanId)}/permissions`, {
    method: 'PATCH',
    body: {
      role: GESTION_ROLE,
      extra_roles,
      permissions
    },
    env: options.env,
    fetchImpl: options.fetchImpl,
    actor: options.actor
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
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; actor?: string } = {}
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
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; actor?: string } = {}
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
