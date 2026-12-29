import "dotenv/config";
import express, { Request, Response, type ErrorRequestHandler, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { getServerPort } from './server/runtimeConfig.ts';
import {
  adjustInvestorWalletBalance,
  InsufficientBalanceError,
  closeInvestorStore,
  checkUserStoreConnection,
  clearUserOtps,
  consumeInvestorPasswordResetAndUpdatePassword,
  createArchiveRecord,
  createUser,
  createUserWithOtp,
  createInvestor,
  createInvestorSession,
  createUserSession,
  deleteInvestor,
  deleteInvestorPasswordReset,
  deleteInvestorSessions,
  deleteUser,
  deleteOtherInvestorSessions,
  deleteInvestorSession,
  clearArchiveRecords,
  deleteArchiveRecord,
  deleteArchiveRecordsByEntityId,
  deleteArchiveRecordsByEntityTypes,
  deleteArchiveRecordsByParentId,
  deleteOperationInventory,
  purgeUserAuthArtifacts,
  findAdminByRole,
  findArchiveRecord,
  findInvestorByEmail,
  findInvestorByIdentifier,
  findInvestorBySession,
  findInvestorPasswordReset,
  findUserByEmail,
  findUserById,
  findUserBySession,
  incrementInvestorPasswordResetAttempts,
  initializeUserStore,
  isMemoryStoreActive,
  issueInvestorPasswordResetToken,
  logPostgresError,
  redactPostgresCredentials,
  initializeAdminSecurity,
  initializeOperationInventory,
  getAdminSecuritySettings,
  listArchiveRecords,
  listArchiveRecordsWithPayloads,
  listOperationInventories,
  deleteUserOtp,
  findUserOtp,
  incrementUserOtpAttempts,
  listUsersByRole,
  listAdmins,
  listInvestors,
  normalizeInvestorEmail,
  replaceInvestors,
  replaceUsersByRole,
  reserveOperationShares,
  releaseOperationShares,
  resetAllCommittedOperationShares,
  resetAllInvestorWallets,
  resetAllOperationInventories,
  saveInvestorPasswordResetOtp,
  saveUserOtp,
  updateUser,
  updateInvestor,
  updateAdminSecuritySettings,
  updateOperationInventory
} from './server/investorStore.ts';
import type { AdminSecuritySettings, ArchivedRecord, OperationInventory, StoredUser, UserRole } from './server/investorStore.ts';
import {
  dispatchBatchEmailsInBackground,
  dispatchTransactionalEmailInBackground,
  EmailDeliveryError,
  EmailDeliveryNotConfiguredError,
  getEmailConfigurationStatus,
  getLastEmailDeliveryDiagnostic,
  registerBackgroundWork,
  sendAccountProfileUpdatedEmail,
  sendAccountWelcomeEmail,
  sendAdminDiagnosticTestEmail,
  sendClientVerificationOtpEmail,
  sendCourseEnrollmentEmail,
  sendCourseStatusUpdateEmail,
  sendFundOperationStatusEmail,
  sendInvestorAnnouncementOrTermsEmail,
  sendInvestorOfferNotificationEmail,
  sendInvestorPasswordResetOtpEmail,
  sendInvestorProfitDistributionEmail,
  sendInvestorStatusUpdateEmail,
  sendInvestorWalletAdjustmentEmail,
  sendOrderConfirmationEmail,
  sendOrderStatusUpdateEmail,
  sendPasswordChangedNotificationEmail,
  sendSubscriptionStatusUpdateEmail,
  trySendTransactionalEmail
} from './server/emailService.ts';
import {
  appendApplicationRecord,
  type AtomicCourseEnrollmentRecord,
  createCourseEnrollmentAtomic,
  createFundRequestAtomic,
  deleteApplicationRecord,
  FundRequestRuleError,
  initializeApplicationStore,
  invalidateApplicationDataCache,
  isApplicationStoreDegraded,
  readApplicationData,
  readInvestorSubscriptions,
  sanitizeCourseForPublic,
  saveApplicationBackup,
  toPublicCourseEnrollment,
  updateApplicationRecord,
  writeApplicationData,
  type ApplicationDataKey
} from './server/applicationStore.ts';
import {
  INVESTOR_PASSWORD_ALGORITHM,
  type InvestorPasswordEscrow,
  decryptInvestorEscrowPassword,
  encryptInvestorEscrowPassword,
  hashInvestorPassword,
  verifyInvestorPassword,
  withInvestorPassword
} from './server/investorAuth.ts';
import {
  collectSupabaseObjectKeysFromValue,
  createMediaObjectKey,
  deleteAllSupabaseAuthUsersByEmails,
  deleteSupabaseAuthUserByIdOrEmail,
  deleteSupabaseMirrorRows,
  getSupabaseStorage,
  InvalidMediaUploadError,
  MAX_MEDIA_SIZE_BYTES,
  MediaStorageConfigurationError,
  parseBase64MediaUpload,
  removeMediaFromSupabaseBucket,
  resolveAllowedMediaUpload,
  type SupabaseStorage,
  SupabaseStorageUploadError,
  uploadMediaToSupabaseBucket,
  validateMediaBuffer
} from './server/supabaseStorage.ts';
import {
  type AdminPermission,
  ALL_ADMIN_PERMISSIONS,
  hasAdminPermissionFromList,
  resolveAdminPermissions,
  sanitizeAdminPermissions
} from './src/data/adminPermissions.ts';
import {
  SiteGestionProxyError,
  createSiteGestionManager,
  deleteSiteGestionManager,
  fetchSiteGestionDecisions,
  getSiteGestionStatus,
  listSiteGestionManagers,
  updateSiteGestionManagerPermissions
} from './server/gestionApiProxy.ts';
import { formatInvestorShortCode } from './src/utils/investorCode.ts';
import {
  ALLOWED_BOUTIQUE_DOMAINS,
  ALLOWED_BOUTIQUE_SECTORS,
  BOUTIQUE_DOMAIN_TO_SECTOR,
  DEFAULT_INVESTOR_SHARE_MAX_PERCENT,
  DEFAULT_INVESTOR_SHARE_MIN_PERCENT,
  FinancialRuleError,
  INVESTMENT_INSTRUMENT_META,
  type CoefficientSnapshot,
  type FinancialLedgerEntry,
  type FinancialLedgerEntryType,
  type ManualPaymentValidationRecord,
  type ProcurementLotRecord,
  calculateLossAllocationToCapital,
  calculateOperationNetResult,
  calculateProcurementLot,
  computeInvestorCumulativeSummaries,
  computeOperationFinancialSummaries,
  formatNumeric,
  parseNumeric,
  resolveStrictBoutiqueDomain,
  resolveStrictBoutiqueSector,
  validateInvestorShareRate
} from './src/utils/financialRules.ts';
import {
  bodyParserErrorHandler,
  createRateLimitMiddleware,
  generateSecureOtpCode,
  getClientIp,
  hashOtpCode,
  isActiveAdminRoutePath,
  isRetiredAdminRoutePath,
  isSameOriginMutationAllowed,
  normalizeAdminRoutePath,
  rejectMaliciousPayloadMiddleware,
  sanitizePlainText,
  securityHeadersMiddleware,
  SlidingWindowRateLimiter,
  validateEmailInput,
  validateNewAdminRoutePath,
  validatePhoneInput,
  validateSafeId,
  validateSafeNonNegativeInt,
  validateSafePositiveInt,
  validateSafeUrlOrPath,
  verifyOtpCodeConstantTime
} from './server/security.ts';
import {
  OPERATION_FIELD_LIMITS,
  normalizePasswordInput,
  validateStrictEmail,
  validateStrongPassword
} from './src/utils/validation.ts';
import {
  generateAuditLogPdfBytes,
  parseJpegMetadata,
  type PdfAuditEntry
} from './src/utils/brandPdf.ts';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeadersMiddleware);

app.use((_req: Request, _res: Response, next: NextFunction) => {
  void ensureServerInitialized().then(() => next()).catch(next);
});

function asyncRoute(handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

const PORT = getServerPort(process.argv, process.env);

type LiveResource =
  | 'config'
  | 'operations'
  | 'products'
  | 'courses'
  | 'academy'
  | 'course-categories'
  | 'course-enrollments'
  | 'activities'
  | 'documents'
  | 'subscriptions'
  | 'fund-requests'
  | 'audit-logs'
  | 'groups'
  | 'archives'
  | 'investors'
  | 'admins'
  | 'messages'
  | 'profits'
  | 'custom-orders'
  | 'clause-acceptances'
  | 'finance';

const dataEventClients = new Set<Response>();
let dataRevision = 0;

function broadcastDataChanged(resource: LiveResource): void {
  const event = {
    resource,
    revision: ++dataRevision,
    changedAt: new Date().toISOString()
  };
  const message = `event: DATA_CHANGED\ndata: ${JSON.stringify(event)}\n\n`;
  for (const client of dataEventClients) {
    try {
      client.write(message);
    } catch (error) {
      console.error('Unable to deliver live data event:', error);
      dataEventClients.delete(client);
    }
  }
}

app.set('etag', false);

function applyNoCacheHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.removeHeader('ETag');
}

function buildAllowedCorsOrigins(): Set<string> {
  const origins = new Set<string>([
    'https://electromen-site-officiel.vercel.app',
    'https://electro-men.vercel.app',
    'https://electro-men-six.vercel.app'
  ]);
  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:3000');
    origins.add('http://127.0.0.1:5173');
  }
  const envSources = [
    process.env.PUBLIC_APP_URL,
    process.env.APP_URL,
    process.env.OFFICIAL_SITE_URL,
    process.env.SITE_URL,
    ...(process.env.ALLOWED_CORS_ORIGINS || '').split(',')
  ];
  for (const raw of envSources) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin.toLowerCase());
      }
    } catch {
      // ignore invalid origin entry
    }
  }
  return origins;
}

function resolveAllowedCorsOrigin(req: Request): string | null {
  const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!rawOrigin) return null;
  let normalized: string;
  try {
    normalized = new URL(rawOrigin).origin.toLowerCase();
  } catch {
    return null;
  }
  const allowlist = buildAllowedCorsOrigins();
  if (allowlist.has(normalized)) {
    return rawOrigin;
  }
  if (/^https:\/\/electromen-site-officiel(-[a-z0-9-]+)?\.vercel\.app$/i.test(normalized)) {
    return rawOrigin;
  }
  return null;
}

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const matchedOrigin = resolveAllowedCorsOrigin(req);
  if (matchedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', matchedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Idempotency-Key, X-Requested-With');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') {
    if (matchedOrigin || !req.headers.origin) {
      res.status(204).end();
      return;
    }
    res.status(403).json({ success: false, error: 'Origine CORS non autorisée.' });
    return;
  }
  if (
    req.method === 'GET' ||
    req.method === 'HEAD' ||
    req.method === 'DELETE' ||
    req.path.startsWith('/products') ||
    req.path.startsWith('/admin') ||
    req.path.startsWith('/investor')
  ) {
    applyNoCacheHeaders(res);
  }
  next();
});

app.get('/api/events/stream', (req: Request, res: Response, next: NextFunction) => {
  sseStreamRateLimiter(req, res, () => {
    applyNoCacheHeaders(res);
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'CDN-Cache-Control': 'no-store',
      'Vercel-CDN-Cache-Control': 'no-store',
      Connection: process.env.VERCEL ? 'close' : 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();
    if (process.env.VERCEL) {
      res.write(': vercel-serverless-no-sse\n\n');
      res.end();
      return;
    }
    dataEventClients.add(res);
    res.write('event: SYNC_REQUIRED\ndata: {}\n\n');

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': heartbeat\n\n');
    }, 25000);

    const cleanup = () => {
      clearInterval(heartbeat);
      dataEventClients.delete(res);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  });
});

const largeJsonParser = express.json({ limit: '20mb' });
app.use(
  ['/api/upload', '/api/admin/products/bulk-csv', '/api/admin/products/optimize-images', '/api/admin/products'],
  largeJsonParser
);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(bodyParserErrorHandler);
app.use(rejectMaliciousPayloadMiddleware);
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  // Requests authenticated strictly with an explicit Bearer token are not vulnerable to cookie CSRF
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const hasBearer = authHeader.toLowerCase().startsWith('bearer ') && authHeader.length > 7;
  const hasCookie = Boolean(req.headers.cookie && (
    req.headers.cookie.includes('electromen_admin_session=') ||
    req.headers.cookie.includes('electromen_investor_session=') ||
    req.headers.cookie.includes('electromen_client_session=')
  ));
  if (!hasCookie || hasBearer) return next();
  if (isSameOriginMutationAllowed(req) || Boolean(resolveAllowedCorsOrigin(req))) return next();
  return res.status(403).json({ success: false, error: 'Origine de requête non autorisée.' });
});

const securityAlertCooldowns = new Map<string, number>();
const withdrawalAbuseCounters = new Map<string, { count: number; windowStart: number }>();

function recordSecurityAlert(source: string, description: string, targetId?: string): void {
  const now = Date.now();
  const dedupeKey = `${source}:${targetId || ''}`;
  const lastLogged = securityAlertCooldowns.get(dedupeKey) ?? 0;
  if (now - lastLogged < 45_000) return;
  securityAlertCooldowns.set(dedupeKey, now);
  if (securityAlertCooldowns.size > 500) {
    for (const [k, ts] of securityAlertCooldowns.entries()) {
      if (now - ts > 120_000) securityAlertCooldowns.delete(k);
    }
  }
  void addServerAuditLog('Système Sécurité', 'security_alert', description, 'security', targetId).catch((err) => {
    console.error('Unable to persist security alert:', err);
  });
}

function trackAbnormalWithdrawalAttempt(investorId: string, ip: string, detail: string): void {
  const key = `${investorId}:${ip}`;
  const now = Date.now();
  const prev = withdrawalAbuseCounters.get(key);
  const current = !prev || now - prev.windowStart > 5 * 60 * 1000
    ? { count: 1, windowStart: now }
    : { count: prev.count + 1, windowStart: prev.windowStart };
  withdrawalAbuseCounters.set(key, current);
  if (current.count >= 3) {
    recordSecurityAlert(
      'overdraft_loop',
      `Tentatives répétées de retrait invalide/hors-solde (${current.count}x) depuis IP ${ip} : ${detail}`,
      investorId
    );
  }
}

const authRateLimiter = createRateLimitMiddleware({
  maxRequests: 12,
  windowMs: 5 * 60 * 1000,
  blockDurationMs: 5 * 60 * 1000,
  keyFn: (req) => `auth:${getClientIp(req)}`,
  limitMessage: 'Trop de tentatives de connexion depuis votre adresse.',
  onBlocked: ({ req, key, retryAfterSeconds }) => {
    recordSecurityAlert(
      'auth_rate_limit',
      `Blocage anti-brute-force sur ${req.path} (IP ${getClientIp(req)}, blocage ${retryAfterSeconds}s).`,
      key
    );
  }
});

const otpRegisterRateLimiter = createRateLimitMiddleware({
  maxRequests: 8,
  windowMs: 10 * 60 * 1000,
  minIntervalMs: 2500,
  blockDurationMs: 10 * 60 * 1000,
  keyFn: (req) => `otp-reg:${getClientIp(req)}`,
  limitMessage: 'Trop de demandes d’inscription ou de code de vérification.',
  cooldownMessage: 'Veuillez patienter quelques secondes entre deux demandes.',
  onBlocked: ({ req, key, reason }) => {
    if (reason === 'limit') {
      recordSecurityAlert(
        'otp_rate_limit',
        `Activité OTP/inscription excessive sur ${req.path} depuis IP ${getClientIp(req)}.`,
        key
      );
    }
  }
});

const otpVerifyRateLimiter = createRateLimitMiddleware({
  maxRequests: 30,
  windowMs: 10 * 60 * 1000,
  blockDurationMs: 10 * 60 * 1000,
  keyFn: (req) => `otp-verify:${getClientIp(req)}`,
  limitMessage: 'Trop de tentatives de vérification de code OTP.'
});

const passwordResetRequestRateLimiter = createRateLimitMiddleware({
  maxRequests: 6,
  windowMs: 15 * 60 * 1000,
  minIntervalMs: 5000,
  blockDurationMs: 15 * 60 * 1000,
  keyFn: (req) => `pwreset-req:${getClientIp(req)}`,
  limitMessage: 'Trop de demandes de réinitialisation effectuées.',
  cooldownMessage: 'Veuillez patienter quelques secondes avant de redemander un code.',
  onBlocked: ({ req, key, reason }) => {
    if (reason === 'limit') {
      recordSecurityAlert(
        'password_reset_rate_limit',
        `Demandes excessives de réinitialisation mot de passe depuis IP ${getClientIp(req)}.`,
        key
      );
    }
  }
});

const passwordResetEmailCooldownLimiter = new SlidingWindowRateLimiter({
  maxRequests: 5,
  windowMs: 30 * 60 * 1000,
  minIntervalMs: 45 * 1000,
  blockDurationMs: 15 * 60 * 1000
});

const passwordResetVerifyRateLimiter = createRateLimitMiddleware({
  maxRequests: 30,
  windowMs: 10 * 60 * 1000,
  blockDurationMs: 10 * 60 * 1000,
  keyFn: (req) => `pwreset-ver:${getClientIp(req)}`,
  limitMessage: 'Trop de tentatives de vérification de code OTP.'
});

const passwordResetConfirmRateLimiter = createRateLimitMiddleware({
  maxRequests: 8,
  windowMs: 10 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
  keyFn: (req) => `pwreset-cfm:${getClientIp(req)}`,
  limitMessage: 'Trop de tentatives de confirmation du mot de passe.'
});

const fundRequestRateLimiter = createRateLimitMiddleware({
  maxRequests: 10,
  windowMs: 5 * 60 * 1000,
  minIntervalMs: 8000,
  blockDurationMs: 5 * 60 * 1000,
  keyFn: (req) => {
    const token = getInvestorSessionToken(req);
    const sessionHash = token ? crypto.createHash('sha256').update(token).digest('hex').slice(0, 16) : 'anon';
    return `fund:${getClientIp(req)}:${sessionHash}`;
  },
  limitMessage: 'Trop de demandes de dépôt ou de retrait soumises en peu de temps.',
  cooldownMessage: 'Soumission répétée bloquée par sécurité : veuillez patienter avant de renvoyer une demande.',
  onBlocked: ({ req, key, reason, retryAfterSeconds }) => {
    recordSecurityAlert(
      'fund_rate_limit',
      `Soumission financière bloquée (${reason === 'cooldown' ? 'clics/boucle rapide' : 'plafond dépassé'}) depuis IP ${getClientIp(req)} sur ${req.path} (${retryAfterSeconds}s).`,
      key
    );
  }
});

const sensitiveActionRateLimiter = createRateLimitMiddleware({
  maxRequests: 15,
  windowMs: 5 * 60 * 1000,
  minIntervalMs: 2000,
  blockDurationMs: 5 * 60 * 1000,
  keyFn: (req) => `action:${getClientIp(req)}:${req.path}`,
  limitMessage: 'Trop d’actions sensibles effectuées. Patientez quelques instants.',
  cooldownMessage: 'Action trop rapide détectée. Veuillez patienter avant de réessayer.',
  onBlocked: ({ req, key, reason }) => {
    if (reason === 'limit') {
      recordSecurityAlert(
        'action_rate_limit',
        `Rafale d'actions sensibles bloquée sur ${req.path} depuis IP ${getClientIp(req)}.`,
        key
      );
    }
  }
});

const heartbeatRateLimiter = createRateLimitMiddleware({
  maxRequests: 30,
  windowMs: 60 * 1000,
  keyFn: (req) => `hb:${getClientIp(req)}`,
  limitMessage: 'Fréquence de ping trop élevée.'
});

const publicCatalogRateLimiter = createRateLimitMiddleware({
  maxRequests: 120,
  windowMs: 60 * 1000,
  blockDurationMs: 2 * 60 * 1000,
  keyFn: (req) => `pub:${getClientIp(req)}`,
  limitMessage: 'Trop de requêtes automatisées détectées sur le catalogue.',
  onBlocked: ({ req, key, retryAfterSeconds }) => {
    recordSecurityAlert(
      'scraping_rate_limit',
      `Limitation anti-scraping activée sur ${req.path} (IP ${getClientIp(req)}, blocage ${retryAfterSeconds}s).`,
      key
    );
  }
});

const sseStreamRateLimiter = createRateLimitMiddleware({
  maxRequests: 25,
  windowMs: 60 * 1000,
  blockDurationMs: 2 * 60 * 1000,
  keyFn: (req) => `sse:${getClientIp(req)}`,
  limitMessage: 'Trop de connexions de synchronisation en direct.'
});

const uploadAndImportRateLimiter = createRateLimitMiddleware({
  maxRequests: 30,
  windowMs: 5 * 60 * 1000,
  blockDurationMs: 5 * 60 * 1000,
  keyFn: (req) => `upload:${getClientIp(req)}`,
  limitMessage: 'Trop d’envois de fichiers ou d’imports effectués. Patientez quelques minutes.',
  onBlocked: ({ req, key, retryAfterSeconds }) => {
    recordSecurityAlert(
      'upload_rate_limit',
      `Rafale d'upload/import bloquée sur ${req.path} (IP ${getClientIp(req)}, ${retryAfterSeconds}s).`,
      key
    );
  }
});

app.use('/api/admin', (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET' && (req.path === '/config' || req.path === '/route-status')) return next();
  void hasAdminSession(req)
    .then((authenticated) => {
      if (!authenticated) {
        res.status(401).json({ success: false, error: 'Authentification administrateur requise.' });
        return;
      }
      next();
    })
    .catch(next);
});

// Legacy JSON import sources and local media fallback
const DATA_DIR = path.resolve('data');
const CONFIG_FILE = path.join(DATA_DIR, 'admin-config.json');
const CLIENTS_FILE = path.join(DATA_DIR, 'clients.json');
const INVESTORS_FILE = path.join(DATA_DIR, 'investors.json');
const OPERATIONS_FILE = path.join(DATA_DIR, 'operations.json');
const SUBSCRIPTIONS_FILE = path.join(DATA_DIR, 'subscriptions.json');
const CLAUSE_ACCEPTANCES_FILE = path.join(DATA_DIR, 'clause-acceptances.json');
const ACTIVITIES_FILE = path.join(DATA_DIR, 'activities.json');
const DOCUMENTS_FILE = path.join(DATA_DIR, 'documents.json');
const GROUPS_FILE = path.join(DATA_DIR, 'groups.json');
const COURSES_FILE = path.join(DATA_DIR, 'courses.json');
const COURSE_CATEGORIES_FILE = path.join(DATA_DIR, 'course-categories.json');
const COURSE_ENROLLMENTS_FILE = path.join(DATA_DIR, 'course-enrollments.json');
const AUDIT_LOGS_FILE = path.join(DATA_DIR, 'audit-logs.json');
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const UPLOADS_DIR = path.resolve('public/uploads');
const MESSAGES_FILE = path.join(DATA_DIR, 'investor-messages.json');
const PROFIT_DISTRIBUTIONS_FILE = path.join(DATA_DIR, 'profit-distributions.json');
const CUSTOM_ORDERS_FILE = path.join(DATA_DIR, 'custom-orders.json');
const dataKeyByFile = new Map<string, ApplicationDataKey>([
  [CONFIG_FILE, 'admin-config'],
  [OPERATIONS_FILE, 'operations'],
  [SUBSCRIPTIONS_FILE, 'subscriptions'],
  [CLAUSE_ACCEPTANCES_FILE, 'clause-acceptances'],
  [ACTIVITIES_FILE, 'activities'],
  [DOCUMENTS_FILE, 'documents'],
  [GROUPS_FILE, 'groups'],
  [COURSES_FILE, 'courses'],
  [COURSE_CATEGORIES_FILE, 'course-categories'],
  [COURSE_ENROLLMENTS_FILE, 'course-enrollments'],
  [AUDIT_LOGS_FILE, 'audit-logs'],
  [PRODUCTS_FILE, 'products'],
  [MESSAGES_FILE, 'investor-messages'],
  [PROFIT_DISTRIBUTIONS_FILE, 'profit-distributions'],
  [CUSTOM_ORDERS_FILE, 'custom-orders']
]);
const liveResourceByFile = new Map<string, LiveResource>([
  [CONFIG_FILE, 'config'],
  [OPERATIONS_FILE, 'operations'],
  [PRODUCTS_FILE, 'products'],
  [COURSES_FILE, 'courses'],
  [COURSE_CATEGORIES_FILE, 'course-categories'],
  [COURSE_ENROLLMENTS_FILE, 'course-enrollments'],
  [ACTIVITIES_FILE, 'activities'],
  [DOCUMENTS_FILE, 'documents'],
  [SUBSCRIPTIONS_FILE, 'subscriptions'],
  [CLAUSE_ACCEPTANCES_FILE, 'clause-acceptances'],
  [GROUPS_FILE, 'groups'],
  [MESSAGES_FILE, 'messages'],
  [PROFIT_DISTRIBUTIONS_FILE, 'profits'],
  [CUSTOM_ORDERS_FILE, 'custom-orders']
]);

app.get('/uploads/:filename', asyncRoute(async (req: Request, res: Response, next: NextFunction) => {
  const safeFilename = path.basename(req.params.filename || '');
  const localPath = path.resolve(UPLOADS_DIR, safeFilename);
  if (safeFilename && localPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(localPath)) {
    return next();
  }

  let storage;
  try {
    storage = getSupabaseStorage();
  } catch (error) {
    if (error instanceof MediaStorageConfigurationError) {
      return res.status(503).json({ error: error.message });
    }
    throw error;
  }
  if (!storage) return next();

  let objectKey: string;
  try {
    objectKey = createMediaObjectKey('uploads', req.params.filename);
  } catch (error) {
    if (error instanceof InvalidMediaUploadError) {
      return res.status(400).json({ error: error.message });
    }
    throw error;
  }
  const { data } = storage.client.storage.from(storage.bucket).getPublicUrl(objectKey);
  res.redirect(302, data.publicUrl);
}));
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '30d', etag: true }));

const PRODUCT_IMAGE_MAX_LEN = 120000;

async function offloadDataImageIfCloudConfigured(
  rawUrl: string | undefined,
  folder: 'uploads' = 'uploads'
): Promise<string | undefined> {
  if (!rawUrl || !rawUrl.startsWith('data:image/') || /^data:image\/svg\+xml/i.test(rawUrl)) {
    return rawUrl;
  }
  let parsed;
  try {
    parsed = parseBase64MediaUpload(rawUrl, undefined);
  } catch {
    return rawUrl;
  }

  let supabaseStorage;
  try {
    supabaseStorage = getSupabaseStorage();
  } catch {
    supabaseStorage = undefined;
  }

  const filename = `media-${Date.now()}-${crypto.randomBytes(8).toString('hex')}${parsed.extension}`;
  if (supabaseStorage) {
    try {
      const objectKey = createMediaObjectKey(folder, filename);
      const { publicUrl } = await uploadMediaToSupabaseBucket(
        supabaseStorage,
        objectKey,
        parsed.buffer,
        parsed.contentType,
        '2592000'
      );
      return publicUrl;
    } catch (storageErr) {
      console.warn(
        '[storage] Échec de l’envoi vers Supabase Storage, repli base64 conservé :',
        storageErr instanceof Error ? storageErr.message : String(storageErr)
      );
    }
  }

  return rawUrl;
}

// =========================================================================
// DATA UTILITIES & STORAGE HELPERS
// =========================================================================

function dataKeyForFile(filePath: string): ApplicationDataKey {
  const key = dataKeyByFile.get(path.resolve(filePath));
  if (!key) throw new Error(`Ressource de données non configurée : ${filePath}`);
  return key;
}

async function readJson<T>(filePath: string, defaultValue: T): Promise<T> {
  return readApplicationData(dataKeyForFile(filePath), defaultValue);
}

async function writeJson<T>(filePath: string, data: T): Promise<void> {
  await writeApplicationData(dataKeyForFile(filePath), data);
  const resource = liveResourceByFile.get(path.resolve(filePath));
  if (resource) broadcastDataChanged(resource);
}

async function archiveItem(
  entityType: string,
  entityId: string,
  label: string,
  payload: unknown,
  parentId?: string
): Promise<string> {
  const id = crypto.randomUUID();
  await createArchiveRecord({
    id,
    entityType,
    entityId,
    label,
    parentId,
    archivedAt: new Date().toISOString(),
    payload
  });
  broadcastDataChanged('archives');
  return id;
}

function isRecordWithId(value: unknown): value is { id: string } {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string';
}

async function restoreJsonItem<T extends { id: string }>(filePath: string, value: T, defaultItems: T[] = []): Promise<boolean> {
  const items = await readJson<T[]>(filePath, defaultItems);
  if (items.some((item) => item.id === value.id)) return false;
  await writeJson(filePath, [value, ...items]);
  return true;
}

function verifyEnvSecretMatch(submitted: string, envValue: string | undefined): boolean {
  const expected = envValue?.trim();
  const actual = submitted.trim();
  if (!expected || !actual || expected.length < 4 || expected.length > 128 || actual.length > 128) {
    return false;
  }
  const actualDigest = crypto.createHash('sha256').update(actual).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(actualDigest, expectedDigest);
}

function verifyMasterCode(code: string, settings: AdminSecuritySettings): boolean {
  if (!settings.masterPasswordHash || !settings.masterPasswordSalt) return false;
  const storedHash = Buffer.from(settings.masterPasswordHash, 'hex');
  for (const candidate of [code.trim(), code]) {
    if (!candidate) continue;
    try {
      const submittedHash = crypto.pbkdf2Sync(candidate, settings.masterPasswordSalt, MASTER_CODE_PBKDF2_ITERATIONS, 64, 'sha512');
      if (storedHash.length === submittedHash.length && crypto.timingSafeEqual(storedHash, submittedHash)) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

const STRONG_PASSWORD_PBKDF2_ITERATIONS = 310000;
const LEGACY_PASSWORD_PBKDF2_ITERATIONS = 100000;

// OWASP standard Salted PBKDF2 Password Hashing (310 000 itérations SHA-512)
function hashPasswordSecure(password: string, salt?: string): { hash: string; salt: string } {
  const userSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password.trim(), userSalt, STRONG_PASSWORD_PBKDF2_ITERATIONS, 64, 'sha512').toString('hex');
  return { hash, salt: userSalt };
}

function verifyPasswordSecure(
  password: string,
  hash: string,
  salt: string,
  algorithm?: string
): boolean {
  if (!password || !hash || !salt) return false;
  const iterationsList =
    algorithm === 'pbkdf2-sha512-310k'
      ? [STRONG_PASSWORD_PBKDF2_ITERATIONS]
      : [LEGACY_PASSWORD_PBKDF2_ITERATIONS, STRONG_PASSWORD_PBKDF2_ITERATIONS];
  const storedBuf = Buffer.from(hash, 'hex');
  for (const iterations of iterationsList) {
    try {
      const testBuf = crypto.pbkdf2Sync(password.trim(), salt, iterations, 64, 'sha512');
      if (testBuf.length === storedBuf.length && crypto.timingSafeEqual(testBuf, storedBuf)) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function legacyHash(password: string): string {
  return crypto.createHash('sha256').update(password.trim()).digest('hex');
}

function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

const INVESTOR_SESSION_COOKIE = 'electromen_investor_session';
const CLIENT_SESSION_COOKIE = 'electromen_client_session';
const ADMIN_SESSION_COOKIE = 'electromen_admin_session';
const INVESTOR_SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const MASTER_CODE_PBKDF2_ITERATIONS = 310000;

function getRequestCookie(req: Request, name: string): string | null {
  const cookie = req.headers.cookie;
  if (!cookie) return null;
  const entry = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return entry ? entry.slice(name.length + 1) : null;
}

function getAdminSessionToken(req: Request): string | null {
  const authorization = req.headers.authorization;
  if (typeof authorization === 'string' && authorization.toLowerCase().startsWith('bearer ')) {
    const bearer = authorization.slice(7).trim();
    if (bearer) return bearer;
  }
  return getRequestCookie(req, ADMIN_SESSION_COOKIE);
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = typeof req.headers['x-forwarded-proto'] === 'string'
    ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
    : '';
  return req.secure || forwardedProto === 'https' || process.env.NODE_ENV === 'production';
}

function setHttpOnlySessionCookie(req: Request, res: Response, name: string, token: string, maxAgeSeconds: number): void {
  const attrs = isHttpsRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
    : 'HttpOnly; SameSite=Lax; Path=/';
  res.setHeader('Set-Cookie', `${name}=${token}; ${attrs}; Max-Age=${maxAgeSeconds}`);
}

function clearHttpOnlySessionCookie(req: Request, res: Response, name: string): void {
  const attrs = isHttpsRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
    : 'HttpOnly; SameSite=Lax; Path=/';
  res.setHeader('Set-Cookie', `${name}=; ${attrs}; Max-Age=0`);
}

function publicInvestor(investor: ServerInvestorUser) {
  const {
    passwordHash,
    passwordSalt,
    passwordEscrow: _passwordEscrow,
    assignedPassword,
    assignedPasswordPlainText: _assignedPasswordPlainText,
    ...safeInvestor
  } = investor;
  return {
    ...safeInvestor,
    shortCode: formatInvestorShortCode(investor.id, investor.shortCode),
    hasPasswordConfigured: Boolean((passwordHash && passwordSalt) || assignedPassword || investor.assignedPasswordPlainText),
    passwordAlgorithm: investor.passwordAlgorithm || (passwordHash ? INVESTOR_PASSWORD_ALGORITHM : undefined),
    passwordUpdatedAt: investor.passwordUpdatedAt,
    shareAllocations: Array.isArray(investor.shareAllocations) ? investor.shareAllocations : [],
    walletBalance: Number.isSafeInteger(investor.walletBalance) && (investor.walletBalance ?? 0) >= 0
      ? investor.walletBalance
      : 0
  };
}

function getInvestorSessionToken(req: Request): string | null {
  const authorization = req.headers.authorization;
  if (typeof authorization === 'string' && authorization.toLowerCase().startsWith('bearer ')) {
    const bearerToken = authorization.slice(7).trim();
    if (bearerToken) return bearerToken;
  }
  return getRequestCookie(req, INVESTOR_SESSION_COOKIE);
}

async function getAuthenticatedAdmin(req: Request): Promise<ServerAdminUser | undefined> {
  const candidates: string[] = [];
  const authorization = req.headers.authorization;
  if (typeof authorization === 'string' && authorization.toLowerCase().startsWith('bearer ')) {
    const bearer = authorization.slice(7).trim();
    if (bearer) candidates.push(bearer);
  }
  const cookie = getRequestCookie(req, ADMIN_SESSION_COOKIE);
  if (cookie && !candidates.includes(cookie)) {
    candidates.push(cookie);
  }
  for (const token of candidates) {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const user = await findUserBySession<ServerAdminUser>(tokenHash);
    if (user && (user.role === 'admin_principal' || user.role === 'admin_secondaire')) {
      return user;
    }
  }
  return undefined;
}

function getAdminEffectivePermissions(admin: ServerAdminUser): AdminPermission[] {
  return resolveAdminPermissions(admin.role, admin.permissions);
}

function hasAdminPermission(admin: ServerAdminUser | undefined, permission: AdminPermission): boolean {
  if (!admin) return false;
  return hasAdminPermissionFromList(admin.role, admin.permissions, permission);
}

async function requireAdminPermission(
  req: Request,
  res: Response,
  permission: AdminPermission
): Promise<ServerAdminUser | undefined> {
  const admin = await getAuthenticatedAdmin(req);
  if (!admin) {
    res.status(401).json({ success: false, error: 'Authentification administrateur requise.' });
    return undefined;
  }
  if (!hasAdminPermission(admin, permission)) {
    res.status(403).json({
      success: false,
      error: 'Vous ne disposez pas des droits requis pour effectuer cette action.'
    });
    return undefined;
  }
  return admin;
}

async function requireAdminAnyPermission(
  req: Request,
  res: Response,
  permissions: AdminPermission[]
): Promise<ServerAdminUser | undefined> {
  const admin = await getAuthenticatedAdmin(req);
  if (!admin) {
    res.status(401).json({ success: false, error: 'Authentification administrateur requise.' });
    return undefined;
  }
  if (permissions.some((permission) => hasAdminPermission(admin, permission))) {
    return admin;
  }
  res.status(403).json({
    success: false,
    error: 'Vous ne disposez pas des droits requis pour accéder à cette ressource.'
  });
  return undefined;
}

async function hasAdminSession(req: Request): Promise<boolean> {
  return Boolean(await getAuthenticatedAdmin(req));
}

async function hasPrincipalAdminSession(req: Request): Promise<boolean> {
  return (await getAuthenticatedAdmin(req))?.role === 'admin_principal';
}

async function getAuthenticatedInvestor(req: Request): Promise<ServerInvestorUser | undefined> {
  const token = getInvestorSessionToken(req);
  if (!token) return undefined;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  return findInvestorBySession<ServerInvestorUser>(tokenHash);
}

async function getAuthenticatedClient(req: Request): Promise<ServerClientUser | undefined> {
  const token = getRequestCookie(req, CLIENT_SESSION_COOKIE);
  if (!token) return undefined;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const user = await findUserBySession<ServerClientUser>(tokenHash);
  return user && user.role === 'client' ? user : undefined;
}

async function clearStaleSessionCookies(req: Request, res: Response): Promise<{
  admin?: StoredUser;
  investor?: ServerInvestorUser;
  client?: ServerClientUser;
}> {
  const [admin, investor, client] = await Promise.all([
    getAuthenticatedAdmin(req),
    getAuthenticatedInvestor(req),
    getAuthenticatedClient(req)
  ]);

  const rawInvestorToken = getInvestorSessionToken(req);
  if (rawInvestorToken && !investor) {
    const tokenHash = crypto.createHash('sha256').update(rawInvestorToken).digest('hex');
    await deleteInvestorSession(tokenHash).catch(() => {});
    clearHttpOnlySessionCookie(req, res, INVESTOR_SESSION_COOKIE);
  }
  const rawClientToken = getRequestCookie(req, CLIENT_SESSION_COOKIE);
  if (rawClientToken && !client) {
    const tokenHash = crypto.createHash('sha256').update(rawClientToken).digest('hex');
    await deleteInvestorSession(tokenHash).catch(() => {});
    clearHttpOnlySessionCookie(req, res, CLIENT_SESSION_COOKIE);
  }
  const rawAdminToken = getRequestCookie(req, ADMIN_SESSION_COOKIE);
  if (rawAdminToken && !admin) {
    clearHttpOnlySessionCookie(req, res, ADMIN_SESSION_COOKIE);
  }
  return { admin, investor, client };
}

async function hasAnyActiveSession(req: Request, res?: Response): Promise<boolean> {
  if (res) {
    const active = await clearStaleSessionCookies(req, res);
    return Boolean(active.admin || active.investor || active.client);
  }
  const [admin, investor, client] = await Promise.all([
    getAuthenticatedAdmin(req),
    getAuthenticatedInvestor(req),
    getAuthenticatedClient(req)
  ]);
  return Boolean(admin || investor || client);
}

async function hasActiveClientSession(req: Request, res: Response): Promise<boolean> {
  const active = await clearStaleSessionCookies(req, res);
  return Boolean(active.client);
}

async function hasActiveInvestorSession(req: Request, res: Response): Promise<boolean> {
  const active = await clearStaleSessionCookies(req, res);
  return Boolean(active.investor);
}

async function establishInvestorSession(investor: ServerInvestorUser, req: Request, res: Response): Promise<string> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + INVESTOR_SESSION_DURATION_MS);
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await createInvestorSession(tokenHash, investor.id, expiresAt);
  setHttpOnlySessionCookie(req, res, INVESTOR_SESSION_COOKIE, token, Math.floor(INVESTOR_SESSION_DURATION_MS / 1000));
  return token;
}

async function establishUserSession(user: StoredUser, req: Request, res: Response, cookieName: string, durationMs: number): Promise<string> {
  const token = generateToken();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expiresAt = new Date(Date.now() + durationMs);
  await createUserSession(tokenHash, user.id, expiresAt);
  setHttpOnlySessionCookie(req, res, cookieName, token, Math.floor(durationMs / 1000));
  return token;
}

function clearInvestorSessionCookie(req: Request, res: Response): void {
  clearHttpOnlySessionCookie(req, res, INVESTOR_SESSION_COOKIE);
}

// Rate Limiting & Brute-Force Tracker
const loginAttempts: Record<string, { count: number; lockedUntil?: number }> = {};

function checkRateLimit(key: string): { allowed: boolean; remainingSeconds?: number } {
  const record = loginAttempts[key];
  if (!record) return { allowed: true };
  if (record.lockedUntil && record.lockedUntil > Date.now()) {
    const remaining = Math.ceil((record.lockedUntil - Date.now()) / 1000);
    return { allowed: false, remainingSeconds: remaining };
  }
  return { allowed: true };
}

function recordFailedAttempt(key: string): number {
  const record = loginAttempts[key] || { count: 0 };
  record.count += 1;
  if (record.count >= 5) {
    record.lockedUntil = Date.now() + 15 * 60 * 1000; // 15 min lock
  }
  loginAttempts[key] = record;
  return record.count;
}

function recordSuccessfulAttempt(key: string): void {
  delete loginAttempts[key];
}

// Real Identity Validation
function validateRealIdentity(
  lastName: string,
  firstName: string,
  email: string,
  phone: string,
  options?: { allowEmptyPhone?: boolean }
) {
  const dummyStrings = ['test', 'fake', 'admin', 'user', 'demo', 'aaa', 'bbb', 'ccc', 'abc', 'xyz', 'client', 'investisseur'];
  const cleanLast = (lastName || '').trim();
  const cleanFirst = (firstName || '').trim();
  const rawPhone = (phone || '').trim();
  const phoneDigits = rawPhone.replace(/\D/g, '');

  if (
    cleanLast.length < 2 ||
    cleanLast.length > 60 ||
    !/^[\p{L}\s'-]+$/u.test(cleanLast) ||
    dummyStrings.includes(cleanLast.toLowerCase())
  ) {
    return { valid: false, error: 'Nom de famille invalide ou générique.' };
  }
  if (
    cleanFirst.length < 2 ||
    cleanFirst.length > 60 ||
    !/^[\p{L}\s'-]+$/u.test(cleanFirst) ||
    dummyStrings.includes(cleanFirst.toLowerCase())
  ) {
    return { valid: false, error: 'Prénom invalide ou générique.' };
  }
  const emailCheck = validateStrictEmail(email);
  if (!emailCheck.isValid) {
    return { valid: false, error: emailCheck.error || 'Adresse e-mail invalide ou de test.' };
  }
  if (options?.allowEmptyPhone && !rawPhone) {
    return { valid: true };
  }
  if (phoneDigits.length < 8 || phoneDigits.length > 15) {
    return { valid: false, error: 'Numéro de téléphone incomplet (au moins 8 chiffres requis).' };
  }
  const dummyPhones = [
    '00000000', '11111111', '22222222', '33333333', '44444444',
    '55555555', '66666666', '77777777', '88888888', '99999999',
    '12345678', '87654321', '01234567', '0000000000', '1234567890'
  ];
  if (dummyPhones.some((dummy) => phoneDigits.includes(dummy))) {
    return { valid: false, error: 'Le numéro de téléphone saisi semble fictif. Veuillez renseigner un numéro joignable.' };
  }
  return { valid: true };
}

// =========================================================================
// DATA MODELS & INTERFACES
// =========================================================================

export type InvestorStatus = 'demande_non_soumise' | 'en_attente' | 'approuve' | 'refuse' | 'suspendu' | 'bloque';

export interface ServerClientUser extends StoredUser {
  lastName: string;
  firstName: string;
  name: string;
  email: string;
  phone: string;
  city?: string;
  accountType?: string;
  passwordHash: string;
  passwordSalt: string;
  passwordAlgorithm?: 'pbkdf2-sha512' | 'pbkdf2-sha512-310k';
  isVerified: boolean;
  registeredDate: string;
  role: 'client';
}

export type BoutiqueSector = 'Électronique' | 'Électrotechnique' | 'Informatique';

export interface InvestorShareAllocation {
  id: string;
  sector: BoutiqueSector;
  operationId?: string;
  operationTitle?: string;
  shares: number;
  amount: number;
  updatedAt?: string;
}

export interface ServerInvestorUser extends StoredUser {
  lastName: string;
  firstName: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  passwordSalt: string;
  passwordAlgorithm?: typeof INVESTOR_PASSWORD_ALGORITHM;
  passwordUpdatedAt?: string;
  passwordEscrow?: InvestorPasswordEscrow;
  assignedPassword?: string;
  assignedPasswordPlainText?: string;
  status: InvestorStatus;
  statusReason?: string;
  statusUpdatedAt: string;
  isVerified: boolean;
  createdAt: string;
  totalInvested: number;
  sharesCount: number;
  dividendsEarned: number;
  walletBalance?: number;
  shareAllocations?: InvestorShareAllocation[];
  shortCode?: string;
  avatarUrl?: string;
  whatsapp?: string;
  city?: string;
  country?: string;
  exitReference?: {
    provider: string;
    accountNumber: string;
    accountHolder: string;
    sharesCount: number;
    reason: string;
    referenceCode: string;
    updatedAt: string;
  };
  role: 'investor';
}

export interface ServerFundOperationRequest {
  id: string;
  reference: string;
  idempotencyKey?: string;
  type: 'depot' | 'retrait';
  amount: number;
  investorId: string;
  investorName: string;
  investorEmail: string;
  investorPhone: string;
  adminWhatsApp: string;
  sector?: 'Électronique' | 'Électrotechnique' | 'Informatique';
  paymentMethod?: string;
  notes?: string;
  status: 'En attente' | 'En cours de traitement' | 'Confirmé' | 'Refusé';
  requestedAt: string;
  requestedDateKey?: string;
  validatedBy?: string;
  validatedAt?: string;
  rejectionReason?: string;
}

export interface ServerWalletTransaction {
  id: string;
  investorId?: string;
  investorEmail?: string;
  type: 'depot' | 'retrait' | 'achat_parts' | 'dividende';
  amount: number;
  date: string;
  method: string;
  phone?: string;
  status: 'completed' | 'pending';
  reference: string;
  note?: string;
  distributionId?: string;
}

const MIN_FUND_AMOUNT = 500;
const MAX_DEPOSIT_PER_TX = 50_000_000;
const MAX_WITHDRAWAL_PER_TX = 5_000_000;
const MAX_DAILY_WITHDRAWAL = 10_000_000;
const MAX_PENDING_WITHDRAWALS_PER_INVESTOR = 5;

const SECTOR_WHATSAPP_MAP: Record<'Électronique' | 'Électrotechnique' | 'Informatique', string> = {
  Électronique: '+22665484738',
  Électrotechnique: '+22607315734',
  Informatique: '+22656283526'
};

export interface InvestmentOffer {
  id: string;
  ref: string;
  title: string;
  category: string;
  sharePrice: number;
  yield: string;
  yieldType: string;
  duration: string;
  risk: string;
  description: string;
  isOpen: boolean;
  isPublished: boolean;
  minShares?: number;
  maxShares?: number;
  contractClauseText?: string;
  contractClausePdfUrl?: string;
  contractClausePdfName?: string;
  contractClauseUpdatedAt?: string;
}

export interface InvestmentOperation {
  id: string;
  ref: string;
  title: string;
  category: string;
  sector?: 'Électronique' | 'Électrotechnique' | 'Informatique';
  objective?: string;
  conditions?: string;
  yield: string;
  yieldType: string;
  description: string;
  duration: string;
  risk: string;
  riskColor: string;
  targetAmount: number;
  collectedAmount: number;
  percent: number;
  distribution: string;
  investorsCount: number;
  cycleNumber?: number;
  status: 'draft' | 'published' | 'completed';
  offerStatus: 'Brouillon' | 'Ouvert' | 'Suspendu' | 'Fermé';
  isPublished: boolean;
  publishedOnMobile?: boolean;
  publishedOnWebsite?: boolean;
  openDate?: string;
  closeDate?: string;
  offers: InvestmentOffer[];
  sharePrice?: number;
  availableShares?: number;
  subscribedShares?: number;
  contractClauseText?: string;
  contractClausePdfUrl?: string;
  contractClausePdfName?: string;
  contractClauseUpdatedAt?: string;
  clauseDigest?: string;
}

export interface InvestorClauseAcceptance {
  id: string;
  investorId: string;
  investorEmail: string;
  operationId: string;
  offerId?: string;
  clauseDigest: string;
  acceptedAt: string;
  clauseTitle?: string;
}

export function hasValidOperationClause(
  op?: Pick<InvestmentOperation, 'contractClauseText' | 'contractClausePdfUrl'> | null,
  offer?: Pick<InvestmentOffer, 'contractClauseText' | 'contractClausePdfUrl'> | null
): boolean {
  const text = (offer?.contractClauseText ?? op?.contractClauseText ?? '').trim();
  const pdfUrl = (offer?.contractClausePdfUrl ?? op?.contractClausePdfUrl ?? '').trim();
  return text.length > 0 || pdfUrl.length > 0;
}

export function computeOperationClauseDigest(
  op?: Pick<InvestmentOperation, 'id' | 'contractClauseText' | 'contractClausePdfUrl'> | null,
  offer?: Pick<InvestmentOffer, 'contractClauseText' | 'contractClausePdfUrl'> | null
): string {
  const normalizedText = (offer?.contractClauseText ?? op?.contractClauseText ?? '')
    .replace(/\r\n/g, '\n')
    .trim();
  const normalizedPdf = (offer?.contractClausePdfUrl ?? op?.contractClausePdfUrl ?? '').trim();
  return crypto
    .createHash('sha256')
    .update(`${op?.id ?? ''}\n::TEXT::\n${normalizedText}\n::PDF::\n${normalizedPdf}`)
    .digest('hex');
}

function getInvestorClauseMatchSet(investor: ServerInvestorUser) {
  const legacy = investor as ServerInvestorUser & {
    investorId?: unknown;
    investor_id?: unknown;
    userId?: unknown;
    user_id?: unknown;
  };
  const ids = new Set<string>(
    [investor.id, legacy.investorId, legacy.investor_id, legacy.userId, legacy.user_id]
      .filter((val): val is string => typeof val === 'string' && val.trim().length > 0)
      .map((val) => val.trim())
  );
  const normalizedEmail = (investor.email || '').trim().toLowerCase();
  return { ids, normalizedEmail };
}

function matchesInvestorClauseAcceptance(
  investor: ServerInvestorUser,
  entry: InvestorClauseAcceptance
): boolean {
  const { ids, normalizedEmail } = getInvestorClauseMatchSet(investor);
  const entryId = typeof entry.investorId === 'string' ? entry.investorId.trim() : '';
  const entryEmail = typeof entry.investorEmail === 'string' ? entry.investorEmail.trim().toLowerCase() : '';
  return (entryId !== '' && ids.has(entryId)) || (entryEmail !== '' && entryEmail === normalizedEmail);
}

export interface ShareSubscription {
  id: string;
  idempotencyKey?: string;
  investorId: string;
  investorName: string;
  investorEmail: string;
  investorPhone: string;
  operationId: string;
  operationTitle: string;
  offerId: string;
  offerTitle: string;
  shares: number;
  sharePrice: number;
  totalAmount: number;
  status: 'pending_admin' | 'approved_pending_payment' | 'paid_and_issued' | 'rejected';
  sharesCredited?: boolean;
  adminPasswordCode?: string;
  requestedAt: string;
  approvedAt?: string;
  paidAt?: string;
  paymentMethod?: string;
}

export interface ServerAdminUser extends StoredUser {
  name: string;
  email: string;
  phone: string;
  role: 'admin_principal' | 'admin_secondaire';
  permissions?: AdminPermission[];
  passwordHash: string;
  passwordSalt?: string;
  passwordAlgorithm?: 'pbkdf2-sha512' | 'pbkdf2-sha512-310k';
  assignedPasswordPlainText?: string;
  isProtected?: boolean;
  addedDate: string;
}

export interface AdminConfig {
  customAdminUrl: string;
  heroVideoUrl?: string;
  formationsVideoUrl?: string;
  academyConfig?: Record<string, unknown>;
  businessProfile?: {
    youtubeUrl: string;
    facebookUrl: string;
    tiktokUrl: string;
    whatsappNumber: string;
    zone: string;
    openingHours: string;
    about: string;
    howToOrder: string;
    warrantyReturns: string;
    faq: string;
    legalNotice: string;
    updatedAt?: string;
  };
  isMaintenanceMode?: boolean;
  isInvestorChatOpen?: boolean;
  isInvestmentsOpen?: boolean;
  boutiques?: Array<Record<string, unknown>>;
  deletedProductIds?: string[];
  deletedCourseIds?: string[];
  masterPasswordHash: string;
  masterPasswordHint: string;
  admins: ServerAdminUser[];
  activeTokens: Record<string, { email: string; role: string; expiresAt: number }>;
}

export interface ServerInvestorMessage {
  id: string;
  senderId?: string;
  senderName: string;
  senderEmail?: string;
  senderRole: 'investor' | 'admin';
  messageType: 'text';
  text: string;
  time: string;
  createdAt: string;
}

export interface ServerCustomOrder {
  id: string;
  reference: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  domain: 'electronique' | 'electrotechnique' | 'informatique' | 'autre';
  articleTitle: string;
  description: string;
  quantity: number;
  budgetFcfa?: number;
  status: 'nouvelle' | 'en_cours' | 'traitee' | 'annulee';
  adminNote?: string;
  source: 'boutique' | 'messagerie' | 'panier';
  createdAt: string;
  updatedAt?: string;
}

export type ProfitDistributionMode = 'prorata_parts' | 'egalitaire_manuel';

export interface ServerProfitDistributionPayout {
  investorId: string;
  investorName: string;
  shares: number;
  amount: number;
}

export interface ServerProfitDistribution {
  id: string;
  idempotencyKey?: string;
  projectName: string;
  sector: BoutiqueSector;
  operationId: string;
  operationTitle: string;
  totalProfit?: number;
  investorsAmount: number;
  companyAmount: number;
  promoBonusAmount?: number;
  investorsPercent?: number;
  companyPercent?: number;
  promoBonusPercent?: number;
  distributionMode?: ProfitDistributionMode;
  totalShares?: number;
  individualAmount: number;
  eligibleCount: number;
  recipientIds: string[];
  payouts?: ServerProfitDistributionPayout[];
  period: string;
  notes: string;
  distributedAt: string;
  distributedBy: string;
}

export interface AuditAction {
  id: string;
  author: string;
  authorRole?: string;
  date: string;
  actionType: string;
  description: string;
  entityType: string;
  targetId?: string;
  ipAddress?: string;
  isReverted?: boolean;
}

let cachedServerBrandLogoBytes: Uint8Array | null | undefined;
function loadServerBrandLogoBytes(): Uint8Array | null {
  if (cachedServerBrandLogoBytes !== undefined) return cachedServerBrandLogoBytes;
  try {
    const logoPath = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', 'Image_1_397aca35.jpeg');
    if (fs.existsSync(logoPath)) {
      const buf = new Uint8Array(fs.readFileSync(logoPath));
      cachedServerBrandLogoBytes = parseJpegMetadata(buf) ? buf : null;
      return cachedServerBrandLogoBytes;
    }
  } catch (err) {
    console.warn('Impossible de charger le logo officiel ELECTRO-MEN pour le PDF serveur :', err);
  }
  cachedServerBrandLogoBytes = null;
  return null;
}

export interface InvestorActivity {
  id: string;
  title: string;
  description?: string;
  desc?: string;
  badge?: string;
  sector?: string;
  photoUrl?: string;
  imageUrl?: string;
  date?: string;
  isPublished?: boolean;
}

export interface InvestorDocument {
  id: string;
  title: string;
  description?: string;
  desc?: string;
  fileUrl?: string;
  format?: string;
  size?: string;
  date?: string;
  isPublished?: boolean;
}

export interface CategoryGroup {
  id: string;
  label: string;
  icon?: string;
  domain?: 'electronique' | 'electrotechnique' | 'informatique';
}

const DEFAULT_CONFIG: AdminConfig = {
  customAdminUrl: '/electromen-gestion',
  heroVideoUrl: '',
  formationsVideoUrl: '',
  isMaintenanceMode: false,
  isInvestorChatOpen: true,
  isInvestmentsOpen: true,
  deletedProductIds: [],
  deletedCourseIds: [],
  masterPasswordHash: '',
  masterPasswordHint: '',
  admins: [],
  activeTokens: {}
};

const processingFundRequests = new Set<string>();
const processingSubscriptions = new Set<string>();
const processingProfitDistributions = new Set<string>();
const processingShareSubscribes = new Set<string>();
const VALID_BOUTIQUE_SECTORS = new Set<BoutiqueSector>(['Électronique', 'Électrotechnique', 'Informatique']);

function sanitizeShareAllocations(
  raw: unknown,
  operations: InvestmentOperation[]
): InvestorShareAllocation[] | null {
  if (!Array.isArray(raw)) return null;
  const opById = new Map(operations.map((op) => [op.id, op]));
  const result: InvestorShareAllocation[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    const sector = record.sector;
    if (typeof sector !== 'string' || !VALID_BOUTIQUE_SECTORS.has(sector as BoutiqueSector)) {
      return null;
    }
    const shares = validateSafeNonNegativeInt(record.shares, { max: 10_000_000 });
    if (shares === null) return null;

    let cleanOperationId: string | undefined;
    let cleanOperationTitle: string | undefined;
    if (record.operationId !== undefined && record.operationId !== null && record.operationId !== '') {
      const validOpId = validateSafeId(record.operationId);
      if (!validOpId) return null;
      cleanOperationId = validOpId;
      cleanOperationTitle = opById.get(validOpId)?.title;
    }
    if (!cleanOperationTitle && typeof record.operationTitle === 'string' && record.operationTitle.trim()) {
      const sanitizedTitle = sanitizePlainText(record.operationTitle, { maxLength: 160 });
      if (sanitizedTitle === null) return null;
      cleanOperationTitle = sanitizedTitle || undefined;
    }

    const op = cleanOperationId ? opById.get(cleanOperationId) : undefined;
    const opSharePrice = Number(op?.sharePrice) || Number(op?.offers?.[0]?.sharePrice) || 0;
    const computedAmount = record.amount === undefined || record.amount === null || record.amount === ''
      ? (opSharePrice > 0 ? shares * opSharePrice : 0)
      : validateSafeNonNegativeInt(record.amount, { max: 10_000_000_000 });
    if (computedAmount === null) return null;

    const cleanId = (typeof record.id === 'string' && validateSafeId(record.id)) || `alloc-${Date.now()}-${i}`;
    result.push({
      id: cleanId,
      sector: sector as BoutiqueSector,
      ...(cleanOperationId ? { operationId: cleanOperationId } : {}),
      ...(cleanOperationTitle ? { operationTitle: cleanOperationTitle } : {}),
      shares,
      amount: computedAmount,
      updatedAt: new Date().toISOString()
    });
  }
  return result;
}

function mergeInvestorShareAllocation(
  existing: InvestorShareAllocation[] | undefined,
  sector: BoutiqueSector,
  operationId: string | undefined,
  operationTitle: string | undefined,
  sharesDelta: number,
  amountDelta: number
): InvestorShareAllocation[] {
  const list = Array.isArray(existing) ? existing.map((item) => ({ ...item })) : [];
  const idx = list.findIndex(
    (item) => item.sector === sector && (item.operationId || '') === (operationId || '')
  );
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      operationTitle: operationTitle || list[idx].operationTitle,
      shares: Math.max(0, (list[idx].shares || 0) + sharesDelta),
      amount: Math.max(0, (list[idx].amount || 0) + amountDelta),
      updatedAt: new Date().toISOString()
    };
    return list;
  }
  list.push({
    id: `alloc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    sector,
    ...(operationId ? { operationId } : {}),
    ...(operationTitle ? { operationTitle } : {}),
    shares: Math.max(0, sharesDelta),
    amount: Math.max(0, amountDelta),
    updatedAt: new Date().toISOString()
  });
  return list;
}

async function loadConfig(): Promise<AdminConfig> {
  return readJson<AdminConfig>(CONFIG_FILE, DEFAULT_CONFIG);
}

async function saveConfig(config: AdminConfig): Promise<void> {
  await writeJson(CONFIG_FILE, {
    ...config,
    admins: [],
    activeTokens: {},
    masterPasswordHash: '',
    masterPasswordHint: ''
  });
}

function readLegacyAdminConfig(): AdminConfig {
  if (!fs.existsSync(CONFIG_FILE)) return DEFAULT_CONFIG;
  const parsed: unknown = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Le fichier historique admin-config.json ne contient pas un objet valide.');
  }
  const legacy = parsed as Partial<AdminConfig>;
  return {
    ...DEFAULT_CONFIG,
    ...legacy,
    admins: Array.isArray(legacy.admins) ? legacy.admins : []
  };
}

// Record audit log helper
async function addServerAuditLog(author: string, actionType: string, description: string, entityType: string, targetId?: string): Promise<void> {
  const newLog: AuditAction = {
    id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    author,
    date: `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`,
    actionType,
    description,
    entityType,
    targetId
  };
  await appendApplicationRecord('audit-logs', newLog);
  broadcastDataChanged('audit-logs');
}

function resolveInvestorSpaceUrl(req?: Request, tab: 'profil' | 'bourse' = 'profil'): string {
  const candidates = [
    process.env.PUBLIC_APP_URL,
    process.env.APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
    req?.get('origin'),
    (() => {
      const host = req?.get('x-forwarded-host') || req?.get('host');
      if (!host) return undefined;
      const cleanHost = host.split(',')[0].trim();
      if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(cleanHost)) return undefined;
      return `https://${cleanHost}`;
    })()
  ];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol === 'https:') {
        const hostLower = parsed.hostname.toLowerCase();
        if (hostLower !== 'localhost' && hostLower !== '127.0.0.1') {
          return `${parsed.origin}/?tab=${tab}`;
        }
      }
    } catch {
      // Ignore invalid origin candidate
    }
  }
  return `https://electromen.bf/?tab=${tab}`;
}

interface InvestorEmailRecipient {
  id: string;
  email: string;
  name: string;
  status: InvestorStatus;
}

async function listValidInvestorRecipients(scope: 'active' | 'registered'): Promise<InvestorEmailRecipient[]> {
  const investors = await listInvestors<ServerInvestorUser>();
  const byEmail = new Map<string, InvestorEmailRecipient>();
  for (const inv of investors) {
    if (!inv || inv.role !== 'investor') continue;
    const isEligible =
      scope === 'active'
        ? inv.status === 'approuve'
        : inv.status !== 'bloque' && inv.status !== 'refuse';
    if (!isEligible) continue;
    const cleanEmail = validateEmailInput(inv.email);
    if (!cleanEmail) continue;
    if (!byEmail.has(cleanEmail)) {
      const displayName =
        sanitizePlainText(inv.firstName || inv.name || `${inv.firstName || ''} ${inv.lastName || ''}`, { maxLength: 100 }) ||
        'Investisseur';
      byEmail.set(cleanEmail, {
        id: inv.id,
        email: cleanEmail,
        name: displayName,
        status: inv.status
      });
    }
  }
  return Array.from(byEmail.values());
}

// =========================================================================
// 1. OTP VERIFICATION ENDPOINTS (EMAIL / PHONE VALIDATION)
// =========================================================================

app.post('/api/auth/send-otp', otpRegisterRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (await hasActiveClientSession(req, res)) {
    return res.status(403).json({
      success: false,
      alreadyAuthenticated: true,
      error: 'Vous êtes déjà connecté(e). Déconnectez-vous avant de créer un nouveau compte.'
    });
  }
  const cleanEmail = validateEmailInput(req.body?.email);
  if (!cleanEmail) {
    return res.status(400).json({ success: false, error: 'Adresse e-mail valide requise.' });
  }

  const emailConfig = getEmailConfigurationStatus();
  if (!emailConfig.configured) {
    console.error(`[ELECTRO-MEN Email] /api/auth/send-otp [${emailConfig.code}] : ${emailConfig.errorMessage}`);
    return res.status(503).json({
      success: false,
      emailSent: false,
      code: emailConfig.code,
      error: emailConfig.errorMessage,
      emailWarning: emailConfig.errorMessage
    });
  }

  const code = generateSecureOtpCode();
  const hashedCode = hashOtpCode(cleanEmail, code);
  await saveUserOtp(cleanEmail, hashedCode, new Date(Date.now() + 10 * 60 * 1000));

  const existingClient = await findUserByEmail<ServerClientUser>(cleanEmail);
  const emailResult = await trySendTransactionalEmail('client-otp-resend', () =>
    sendClientVerificationOtpEmail({
      to: cleanEmail,
      recipientName: existingClient?.firstName || existingClient?.name,
      code,
      expiresMinutes: 10
    })
  );

  if (!emailResult.sent) {
    const errorDetail =
      emailResult.warning ||
      'L’envoi de l’e-mail de vérification via Gmail SMTP a échoué.';
    return res.status(502).json({
      success: false,
      emailSent: false,
      error: errorDetail,
      emailWarning: errorDetail
    });
  }

  const allowPreviewOtp = !process.env.VERCEL && process.env.NODE_ENV !== 'production';
  return res.json({
    success: true,
    emailSent: true,
    ...(emailResult.messageId ? { emailMessageId: emailResult.messageId } : {}),
    ...(emailResult.statusCode ? { emailStatusCode: emailResult.statusCode } : {}),
    message: emailResult.messageId
      ? `Code de vérification accepté par Gmail SMTP et envoyé à ${cleanEmail} (réf. ${emailResult.messageId}).`
      : `Code de vérification envoyé par e-mail à ${cleanEmail}.`,
    ...(allowPreviewOtp ? { devOtp: code } : {})
  });
}));

app.post('/api/investor/change-password', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const investor = await getAuthenticatedInvestor(req);
  if (!investor) {
    return res.status(401).json({ success: false, error: 'Session expirée. Veuillez vous reconnecter.' });
  }

  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ success: false, error: 'Veuillez renseigner les mots de passe requis.' });
  }
  if (currentPassword.length > 128) {
    return res.status(400).json({ success: false, error: 'Le mot de passe actuel est invalide.' });
  }
  const normalizedNewPassword = normalizePasswordInput(newPassword);
  const passwordStrengthCheck = validateStrongPassword(normalizedNewPassword, {
    email: investor.email,
    firstName: investor.firstName,
    lastName: investor.lastName
  });
  if (!passwordStrengthCheck.isValid) {
    return res.status(400).json({
      success: false,
      error: passwordStrengthCheck.error || 'Le nouveau mot de passe ne respecte pas les exigences de sécurité.'
    });
  }
  if (!verifyInvestorPassword(currentPassword, investor)) {
    return res.status(400).json({ success: false, error: 'Le mot de passe actuel est incorrect.' });
  }

  const { hash, salt } = hashInvestorPassword(normalizedNewPassword);
  const passwordEscrow = encryptInvestorEscrowPassword(normalizedNewPassword);
  const updatedInvestor = await updateInvestor<ServerInvestorUser>(investor.id, (current) => {
    const {
      assignedPassword: _assignedPassword,
      assignedPasswordPlainText: _assignedPasswordPlainText,
      ...withoutLegacyPassword
    } = current;
    return {
      ...withoutLegacyPassword,
      passwordHash: hash,
      passwordSalt: salt,
      passwordAlgorithm: INVESTOR_PASSWORD_ALGORITHM,
      passwordUpdatedAt: new Date().toISOString(),
      passwordEscrow
    };
  });
  if (!updatedInvestor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }

  const token = getInvestorSessionToken(req);
  if (token) {
    await deleteOtherInvestorSessions(
      investor.id,
      crypto.createHash('sha256').update(token).digest('hex')
    );
  }
  dispatchTransactionalEmailInBackground('investor-password-changed', () =>
    sendPasswordChangedNotificationEmail({
      to: investor.email,
      recipientName: investor.firstName || investor.name,
      methodLabel: 'Modification depuis votre espace investisseur'
    })
  );
  return res.json({ success: true, message: 'Votre mot de passe a été modifié.' });
}));

app.post('/api/auth/verify-otp', otpVerifyRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (await hasActiveClientSession(req, res)) {
    return res.status(403).json({
      success: false,
      alreadyAuthenticated: true,
      error: 'Vous êtes déjà connecté(e). Déconnectez-vous avant de créer un nouveau compte.'
    });
  }
  const cleanEmail = validateEmailInput(req.body?.email);
  const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!cleanEmail || !/^\d{6}$/.test(rawCode)) {
    return res.status(400).json({ success: false, error: 'Email et code OTP à 6 chiffres requis.' });
  }

  const entry = await findUserOtp(cleanEmail);

  if (!entry) {
    return res.status(400).json({ success: false, error: 'Aucun code généré pour cette adresse ou code expiré. Demandez un nouveau code.' });
  }

  if (Date.now() > new Date(entry.expiresAt).getTime()) {
    await deleteUserOtp(cleanEmail);
    return res.status(400).json({ success: false, error: 'Ce code a expiré. Veuillez en générer un nouveau.' });
  }

  const attempts = await incrementUserOtpAttempts(cleanEmail);
  if (attempts > 5) {
    await deleteUserOtp(cleanEmail);
    return res.status(429).json({ success: false, error: 'Nombre maximal de tentatives dépassé. Veuillez générer un nouveau code.' });
  }

  if (!verifyOtpCodeConstantTime(cleanEmail, rawCode, entry.code)) {
    return res.status(400).json({ success: false, error: 'Code de vérification incorrect. Veuillez vérifier.' });
  }

  await deleteUserOtp(cleanEmail);
  const client = await findUserByEmail<ServerClientUser>(cleanEmail);
  if (!client || client.role !== 'client') {
    return res.status(404).json({ success: false, error: 'Compte client introuvable.' });
  }
  await updateUser(client.id, { ...client, isVerified: true });
  await establishUserSession(client, req, res, CLIENT_SESSION_COOKIE, INVESTOR_SESSION_DURATION_MS);

  dispatchTransactionalEmailInBackground('client-welcome', () =>
    sendAccountWelcomeEmail({
      to: client.email,
      recipientName: client.firstName || client.name,
      accountKind: 'client',
      phone: client.phone,
      statusLabel: 'Compte client actif et vérifié'
    })
  );

  return res.json({ success: true, message: 'Adresse e-mail vérifiée avec succès.' });
}));

// =========================================================================
// 2. CLIENT ACCOUNT MANAGEMENT (STRICT VALIDATION & OWASP PASSWORDS)
// =========================================================================

app.post('/api/auth/register-client', otpRegisterRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (await hasActiveClientSession(req, res)) {
    return res.status(403).json({
      success: false,
      alreadyAuthenticated: true,
      error: 'Vous êtes déjà connecté(e). Déconnectez-vous avant de créer un nouveau compte.'
    });
  }

  const { lastName, firstName, email, phone, city, accountType, password, termsAccepted } = req.body || {};

  if (termsAccepted !== true) {
    return res.status(400).json({ success: false, error: 'Vous devez accepter les Conditions d’Utilisation et la Politique de Confidentialité.' });
  }

  if (
    typeof lastName !== 'string' ||
    typeof firstName !== 'string' ||
    typeof email !== 'string' ||
    typeof phone !== 'string' ||
    typeof password !== 'string'
  ) {
    return res.status(400).json({ success: false, error: 'Veuillez renseigner tous les champs obligatoires avec des textes valides.' });
  }

  const identityCheck = validateRealIdentity(lastName, firstName, email, phone);
  if (!identityCheck.valid) {
    return res.status(400).json({ success: false, error: identityCheck.error });
  }

  if (password.length < 6 || password.length > 128) {
    return res.status(400).json({ success: false, error: 'Le mot de passe doit comporter entre 6 et 128 caractères.' });
  }

  const cleanEmail = validateEmailInput(email);
  const cleanPhone = validatePhoneInput(phone);
  const cleanLastName = sanitizePlainText(lastName, { minLength: 2, maxLength: 60, required: true });
  const cleanFirstName = sanitizePlainText(firstName, { minLength: 2, maxLength: 60, required: true });
  const cleanCity = city !== undefined ? sanitizePlainText(city, { maxLength: 80 }) : 'Ouagadougou';
  const cleanAccountType = accountType !== undefined ? sanitizePlainText(accountType, { maxLength: 60 }) : 'Client Particulier';
  if (!cleanEmail || !cleanPhone || !cleanLastName || !cleanFirstName || cleanCity === null || cleanAccountType === null) {
    return res.status(400).json({ success: false, error: 'Certains champs contiennent des caractères invalides ou dépassent la taille autorisée.' });
  }

  if (await findUserByEmail<StoredUser>(cleanEmail)) {
    return res.status(409).json({
      success: false,
      duplicateEmail: true,
      error: 'Un compte existe déjà avec cette adresse e-mail. Veuillez vous connecter.'
    });
  }
  await deleteUserOtp(cleanEmail).catch(() => {});
  await deleteInvestorPasswordReset(cleanEmail).catch(() => {});

  const { hash, salt } = hashPasswordSecure(password);
  const fullName = `${cleanLastName.toUpperCase()} ${cleanFirstName}`;
  const otpCode = generateSecureOtpCode();
  const hashedOtpCode = hashOtpCode(cleanEmail, otpCode);
  const newClient: ServerClientUser = {
    id: crypto.randomUUID(),
    lastName: cleanLastName,
    firstName: cleanFirstName,
    name: fullName,
    email: cleanEmail,
    phone: cleanPhone,
    city: cleanCity || 'Ouagadougou',
    accountType: cleanAccountType || 'Client Particulier',
    passwordHash: hash,
    passwordSalt: salt,
    passwordAlgorithm: 'pbkdf2-sha512-310k',
    isVerified: false, // Must be verified by OTP
    registeredDate: new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
    role: 'client'
  };

  try {
    await createUserWithOtp(newClient, hashedOtpCode, new Date(Date.now() + 10 * 60 * 1000));
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      return res.status(409).json({
        success: false,
        duplicateEmail: true,
        error: 'Un compte utilisateur existe déjà avec cet e-mail ou ce numéro de téléphone. Veuillez vous connecter.'
      });
    }
    throw error;
  }

  registerBackgroundWork(
    addServerAuditLog(fullName, 'register_client', `Création du compte client ${fullName} (${cleanEmail})`, 'client', newClient.id)
  );
  const emailOutcome = await trySendTransactionalEmail('client-register-otp', () =>
    sendClientVerificationOtpEmail({
      to: cleanEmail,
      recipientName: cleanFirstName,
      code: otpCode,
      expiresMinutes: 10
    })
  );
  const allowPreviewOtp = !process.env.VERCEL && process.env.NODE_ENV !== 'production';

  return res.status(201).json({
    success: true,
    emailSent: emailOutcome.sent,
    ...(emailOutcome.sent && emailOutcome.messageId ? { emailMessageId: emailOutcome.messageId } : {}),
    ...(emailOutcome.sent && emailOutcome.statusCode ? { emailStatusCode: emailOutcome.statusCode } : {}),
    ...(emailOutcome.sent ? {} : { emailWarning: emailOutcome.warning }),
    message: emailOutcome.sent
      ? 'Compte client créé avec succès. Veuillez saisir le code OTP envoyé par e-mail pour vérifier votre adresse.'
      : `Compte créé, mais l’envoi de l’e-mail de vérification a échoué : ${emailOutcome.warning || 'veuillez réessayer le renvoi du code OTP.'}`,
    ...(allowPreviewOtp ? { devOtp: otpCode } : {}),
    client: {
      id: newClient.id,
      name: newClient.name,
      email: newClient.email,
      phone: newClient.phone,
      isVerified: false
    }
  });
}));

app.post('/api/auth/login-client', authRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const { email, password } = req.body || {};
  const cleanEmail = validateEmailInput(email);
  if (!cleanEmail || typeof password !== 'string' || !password || password.length > 128) {
    return res.status(400).json({ success: false, error: 'Adresse e-mail valide et mot de passe requis.' });
  }

  const rateLimit = checkRateLimit(cleanEmail);
  if (!rateLimit.allowed) {
    res.setHeader('Retry-After', String(rateLimit.remainingSeconds ?? 60));
    return res.status(429).json({
      success: false,
      error: `Trop de tentatives de connexion infructueuses. Compte temporairement verrouillé pour ${rateLimit.remainingSeconds} secondes.`
    });
  }

  const client = await findUserByEmail<ServerClientUser>(cleanEmail);

  if (!client || client.role !== 'client') {
    recordFailedAttempt(cleanEmail);
    return res.status(401).json({ success: false, error: 'Identifiants invalides.' });
  }

  const isMatch = verifyPasswordSecure(password, client.passwordHash, client.passwordSalt, client.passwordAlgorithm);
  if (!isMatch) {
    recordFailedAttempt(cleanEmail);
    return res.status(401).json({ success: false, error: 'Identifiants invalides.' });
  }

  if (client.passwordAlgorithm !== 'pbkdf2-sha512-310k') {
    const upgraded = hashPasswordSecure(password);
    await updateUser(client.id, {
      ...client,
      passwordHash: upgraded.hash,
      passwordSalt: upgraded.salt,
      passwordAlgorithm: 'pbkdf2-sha512-310k'
    });
  }

  recordSuccessfulAttempt(cleanEmail);
  const token = await establishUserSession(client, req, res, CLIENT_SESSION_COOKIE, INVESTOR_SESSION_DURATION_MS);

  return res.json({
    success: true,
    token,
    client: {
      id: client.id,
      name: client.name,
      email: client.email,
      phone: client.phone,
      city: client.city,
      isVerified: client.isVerified,
      registeredDate: client.registeredDate
    }
  });
}));

// =========================================================================
// 3. INVESTOR ACCOUNTS & ADMISSION WORKFLOW (SEPARATE & SECURE)
// =========================================================================

function investorConflictMessage(error: unknown): string | null {
  const databaseError = error as { code?: string; constraint?: string };
  if (databaseError.code !== '23505') return null;
  if (databaseError.constraint?.includes('email')) {
    return 'Un compte existe déjà avec cette adresse e-mail. Veuillez vous connecter.';
  }
  if (databaseError.constraint?.includes('phone')) {
    return 'Un compte existe déjà avec ce numéro de téléphone. Veuillez vous connecter.';
  }
  return 'Cet identifiant est déjà utilisé. Veuillez vous connecter.';
}

const recentInvestorRegisterKeys = new Map<string, { investorId: string; expiresAt: number }>();

app.post('/api/investor/register', otpRegisterRateLimiter, async (req: Request, res: Response) => {
  await loadConfig();

  const rawIdempotencyKey = req.get('X-Idempotency-Key') ?? req.body?.idempotencyKey;
  let idempotencyKey: string | undefined;
  if (rawIdempotencyKey !== undefined) {
    const validKey = validateSafeId(rawIdempotencyKey, 120);
    if (!validKey) {
      return res.status(400).json({ success: false, error: 'Clé d’idempotence invalide.' });
    }
    idempotencyKey = validKey;
    const now = Date.now();
    for (const [key, entry] of recentInvestorRegisterKeys.entries()) {
      if (entry.expiresAt <= now) recentInvestorRegisterKeys.delete(key);
    }
    const existingEntry = recentInvestorRegisterKeys.get(idempotencyKey);
    if (existingEntry) {
      const existingInvestor = await findInvestorByIdentifier<ServerInvestorUser>(existingEntry.investorId);
      if (existingInvestor) {
        return res.status(200).json({
          success: true,
          duplicate: true,
          message: 'Ce compte investisseur a déjà été créé.',
          investor: publicInvestor(existingInvestor)
        });
      }
    }
  }

  if (await hasActiveInvestorSession(req, res)) {
    return res.status(403).json({
      success: false,
      alreadyAuthenticated: true,
      error: 'Vous êtes déjà connecté(e). Déconnectez-vous avant de créer un nouveau compte.'
    });
  }

  const { lastName, firstName, email, phone, password, termsAccepted } = req.body || {};
  if (
    typeof lastName !== 'string' ||
    typeof firstName !== 'string' ||
    typeof email !== 'string' ||
    (phone !== undefined && typeof phone !== 'string') ||
    typeof password !== 'string'
  ) {
    return res.status(400).json({ success: false, error: 'Veuillez renseigner tous les champs obligatoires.' });
  }
  if (termsAccepted !== true) {
    return res.status(400).json({ success: false, error: 'Vous devez accepter les Conditions Générales d’utilisation et la Politique de confidentialité.' });
  }

  const normalizedEmailInput = email.trim().toLowerCase();
  const rawPhone = typeof phone === 'string' ? phone.trim() : '';
  const identityCheck = validateRealIdentity(lastName, firstName, normalizedEmailInput, rawPhone, { allowEmptyPhone: true });
  if (!identityCheck.valid) {
    return res.status(400).json({ success: false, error: identityCheck.error });
  }
  const cleanEmail = validateEmailInput(normalizedEmailInput);
  const cleanPhone = rawPhone ? validatePhoneInput(rawPhone) : '';
  const cleanLastName = sanitizePlainText(lastName, { minLength: 2, maxLength: 60, required: true });
  const cleanFirstName = sanitizePlainText(firstName, { minLength: 2, maxLength: 60, required: true });
  if (!cleanEmail || cleanPhone === null || !cleanLastName || !cleanFirstName) {
    return res.status(400).json({ success: false, error: 'Les informations saisies sont invalides.' });
  }

  const normalizedPassword = normalizePasswordInput(password);
  const passwordCheck = validateStrongPassword(normalizedPassword, {
    email: cleanEmail,
    firstName: cleanFirstName,
    lastName: cleanLastName
  });
  if (!passwordCheck.isValid) {
    return res.status(400).json({
      success: false,
      error: passwordCheck.error || 'Le mot de passe ne respecte pas les exigences de sécurité.'
    });
  }

  try {
    if (await findUserByEmail<StoredUser>(cleanEmail)) {
      return res.status(409).json({
        success: false,
        duplicateEmail: true,
        error: 'Un compte existe déjà avec cette adresse e-mail. Veuillez vous connecter.'
      });
    }
    await deleteUserOtp(cleanEmail).catch(() => {});
    await deleteInvestorPasswordReset(cleanEmail).catch(() => {});

    const { hash, salt } = hashInvestorPassword(normalizedPassword);
    const passwordEscrow = encryptInvestorEscrowPassword(normalizedPassword);
    const fullName = `${cleanFirstName} ${cleanLastName}`;
    const newInvestor: ServerInvestorUser = {
      id: crypto.randomUUID(),
      lastName: cleanLastName,
      firstName: cleanFirstName,
      name: fullName,
      email: cleanEmail,
      phone: cleanPhone,
      passwordHash: hash,
      passwordSalt: salt,
      passwordAlgorithm: INVESTOR_PASSWORD_ALGORITHM,
      passwordUpdatedAt: new Date().toISOString(),
      passwordEscrow,
      status: 'en_attente',
      statusReason: 'Demande soumise par l’utilisateur, en cours d’examen par l’administrateur.',
      statusUpdatedAt: new Date().toLocaleDateString('fr-FR'),
      isVerified: false,
      createdAt: new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
      totalInvested: 0,
      sharesCount: 0,
      dividendsEarned: 0,
      walletBalance: 0,
      role: 'investor'
    };

    await createInvestor(newInvestor);
    if (idempotencyKey) {
      recentInvestorRegisterKeys.set(idempotencyKey, {
        investorId: newInvestor.id,
        expiresAt: Date.now() + 15 * 60 * 1000
      });
    }
    const sessionToken = await establishInvestorSession(newInvestor, req, res);
    registerBackgroundWork(
      addServerAuditLog(fullName, 'investor_application', `Nouvelle candidature investisseur : ${fullName} (${cleanEmail})`, 'investor', newInvestor.id)
    );
    broadcastDataChanged('investors');
    try {
      broadcastPresenceUpdate();
    } catch {}
    dispatchTransactionalEmailInBackground('investor-welcome', () =>
      sendAccountWelcomeEmail({
        to: cleanEmail,
        recipientName: cleanFirstName,
        accountKind: 'investor',
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        statusLabel: 'En attente d’approbation administrative'
      })
    );

    return res.status(201).json({
      success: true,
      sessionToken,
      message: 'Votre compte investisseur a été créé. Votre dossier est en attente d’approbation administrative.',
      investor: publicInvestor(newInvestor)
    });
  } catch (error) {
    const conflictMessage = investorConflictMessage(error);
    if (conflictMessage) {
      const constraint = (error as { constraint?: string }).constraint || '';
      return res.status(409).json({
        success: false,
        ...(constraint.includes('email') ? { duplicateEmail: true } : {}),
        error: conflictMessage
      });
    }
    logPostgresError('Investor registration', error, process.env.DATABASE_URL);
    return res.status(500).json({ success: false, error: 'La création du compte a échoué. Veuillez réessayer.' });
  }
});

app.post('/api/investor/login', authRateLimiter, async (req: Request, res: Response) => {
  const { email, password } = req.body || {};
  const cleanEmail = validateEmailInput(email);
  if (!cleanEmail || typeof password !== 'string' || !password || password.length > 128) {
    return res.status(400).json({ success: false, error: 'Veuillez renseigner une adresse e-mail et un mot de passe valides.' });
  }

  const attemptKey = `investor:${cleanEmail}`;
  const rateLimit = checkRateLimit(attemptKey);
  if (!rateLimit.allowed) {
    res.setHeader('Retry-After', String(rateLimit.remainingSeconds ?? 60));
    return res.status(429).json({
      success: false,
      error: `Trop de tentatives. Réessayez dans ${rateLimit.remainingSeconds} secondes.`
    });
  }

  try {
    const investor = await findInvestorByEmail<ServerInvestorUser>(cleanEmail);
    const trimmedPassword = password.trim();
    const matchedExact = Boolean(investor && verifyInvestorPassword(password, investor));
    const matchedTrimmed = Boolean(
      !matchedExact &&
      investor &&
      trimmedPassword.length > 0 &&
      trimmedPassword !== password &&
      verifyInvestorPassword(trimmedPassword, investor)
    );
    if (!investor || (!matchedExact && !matchedTrimmed)) {
      const failedAttempts = recordFailedAttempt(attemptKey);
      return res.status(401).json({
        success: false,
        failedAttempts,
        error: 'Adresse e-mail ou mot de passe incorrect.'
      });
    }
    if (investor.status === 'bloque' || investor.status === 'suspendu') {
      return res.status(403).json({ success: false, error: 'Ce compte investisseur est temporairement suspendu. Contactez l’administrateur.' });
    }

    const effectivePassword = matchedExact ? password : trimmedPassword;
    recordSuccessfulAttempt(attemptKey);
    let authenticatedInvestor = investor;
    if (
      investor.passwordAlgorithm !== INVESTOR_PASSWORD_ALGORITHM ||
      investor.assignedPassword !== undefined ||
      investor.assignedPasswordPlainText !== undefined ||
      investor.email !== cleanEmail
    ) {
      const upgradedInvestor = await updateInvestor<ServerInvestorUser>(
        investor.id,
        (current) => ({
          ...withInvestorPassword(current, effectivePassword),
          email: cleanEmail,
          passwordEscrow: encryptInvestorEscrowPassword(effectivePassword)
        })
      );
      if (!upgradedInvestor) {
        return res.status(500).json({ success: false, error: 'La mise à jour sécurisée du compte a échoué.' });
      }
      authenticatedInvestor = upgradedInvestor;
    }

    const sessionToken = await establishInvestorSession(authenticatedInvestor, req, res);
    return res.json({ success: true, sessionToken, investor: publicInvestor(authenticatedInvestor) });
  } catch (error) {
    console.error('Investor login failed:', error);
    return res.status(500).json({ success: false, error: 'La connexion est momentanément indisponible.' });
  }
});

const INVESTOR_OTP_TTL_MS = 10 * 60 * 1000;
const INVESTOR_RESET_TOKEN_TTL_MS = 10 * 60 * 1000;
const INVESTOR_OTP_MAX_ATTEMPTS = 5;

app.post('/api/investor/password-reset/request', passwordResetRequestRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const cleanEmail = validateEmailInput(req.body?.email);
  if (!cleanEmail) {
    return res.status(400).json({
      success: false,
      error: 'Veuillez saisir une adresse e-mail valide.'
    });
  }

  const emailConfig = getEmailConfigurationStatus();
  if (!emailConfig.configured) {
    console.error(
      `[ELECTRO-MEN Email] /api/investor/password-reset/request [${emailConfig.code}] : ${emailConfig.errorMessage}`
    );
    return res.status(503).json({
      success: false,
      code: 'EMAIL_SERVICE_UNAVAILABLE',
      error:
        'Le service d’envoi d’e-mails est temporairement indisponible. Veuillez réessayer plus tard ou contacter l’administration ELECTRO-MEN.'
    });
  }

  const emailLimit = passwordResetEmailCooldownLimiter.checkAndRecord(`pwreset-email:${cleanEmail}`);
  if (!emailLimit.allowed) {
    res.setHeader('Retry-After', String(emailLimit.retryAfterSeconds));
    return res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      retryAfterSeconds: emailLimit.retryAfterSeconds,
      error: `Veuillez patienter ${emailLimit.retryAfterSeconds} secondes avant de demander un nouveau code.`
    });
  }

  const neutralMessage =
    'Si un compte investisseur est associé à cette adresse e-mail, un code de vérification à 6 chiffres vient d’être envoyé.';

  const investor = await findInvestorByEmail<ServerInvestorUser>(cleanEmail);
  if (!investor) {
    console.info('[ELECTRO-MEN Email] /api/investor/password-reset/request : aucun envoi (compte investisseur introuvable).');
    return res.json({
      success: true,
      message: neutralMessage,
      expiresInSeconds: INVESTOR_OTP_TTL_MS / 1000
    });
  }
  if (investor.status === 'bloque' || investor.status === 'suspendu') {
    console.info(
      `[ELECTRO-MEN Email] /api/investor/password-reset/request : aucun envoi (compte investisseur ${investor.status}).`
    );
    return res.json({
      success: true,
      message: neutralMessage,
      expiresInSeconds: INVESTOR_OTP_TTL_MS / 1000
    });
  }

  const otpCode = generateSecureOtpCode();
  const otpHash = hashOtpCode(cleanEmail, otpCode);
  const otpExpiresAt = new Date(Date.now() + INVESTOR_OTP_TTL_MS);

  await saveInvestorPasswordResetOtp(cleanEmail, otpHash, otpExpiresAt);

  try {
    await sendInvestorPasswordResetOtpEmail({
      to: cleanEmail,
      recipientName: investor.firstName || investor.name,
      code: otpCode,
      expiresMinutes: 10
    });
  } catch (error) {
    await deleteInvestorPasswordReset(cleanEmail).catch(() => {});
    if (error instanceof EmailDeliveryNotConfiguredError) {
      console.error(
        `[ELECTRO-MEN Email] /api/investor/password-reset/request [${error.code}] : ${error.message}`
      );
      registerBackgroundWork(
        addServerAuditLog(
          'Système E-mail',
          'email_delivery_not_configured',
          `Échec OTP mot de passe oublié [${error.code}] : ${error.message}`,
          'system',
          investor.id
        )
      );
      return res.status(503).json({
        success: false,
        code: 'EMAIL_SERVICE_UNAVAILABLE',
        error:
          'Le service d’envoi d’e-mails est temporairement indisponible. Veuillez réessayer plus tard ou contacter l’administration ELECTRO-MEN.'
      });
    }
    if (error instanceof EmailDeliveryError) {
      console.error(
        `[ELECTRO-MEN Email] /api/investor/password-reset/request [${error.code}] (HTTP ${error.statusCode ?? 'N/A'}) : ${error.message}`
      );
      registerBackgroundWork(
        addServerAuditLog(
          'Système E-mail',
          'email_delivery_failed',
          `Échec OTP mot de passe oublié [${error.code}] : ${error.message}`,
          'system',
          investor.id
        )
      );
      return res.status(502).json({
        success: false,
        code: 'EMAIL_DELIVERY_FAILED',
        error:
          'L’envoi du code par e-mail a échoué momentanément. Veuillez réessayer dans quelques instants ou contacter l’administration ELECTRO-MEN.'
      });
    }
    throw error;
  }

  registerBackgroundWork(
    addServerAuditLog(
      investor.name || cleanEmail,
      'investor_password_reset_requested',
      `Demande de code OTP de réinitialisation du mot de passe (${cleanEmail}).`,
      'investor',
      investor.id
    )
  );

  return res.json({
    success: true,
    message: neutralMessage,
    expiresInSeconds: INVESTOR_OTP_TTL_MS / 1000
  });
}));

app.post('/api/investor/password-reset/verify-otp', passwordResetVerifyRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const cleanEmail = validateEmailInput(req.body?.email);
  const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!cleanEmail || !/^\d{6}$/.test(rawCode)) {
    return res.status(400).json({
      success: false,
      error: 'Veuillez saisir votre adresse e-mail et le code à 6 chiffres.'
    });
  }

  const entry = await findInvestorPasswordReset(cleanEmail);
  if (!entry || !entry.otpHash) {
    return res.status(400).json({
      success: false,
      error: 'Aucun code actif trouvé pour cette adresse e-mail. Veuillez demander un nouveau code.'
    });
  }

  if (Date.now() > new Date(entry.otpExpiresAt).getTime()) {
    await deleteInvestorPasswordReset(cleanEmail);
    return res.status(400).json({
      success: false,
      error: 'Ce code a expiré. Veuillez demander un nouveau code.'
    });
  }

  const attempts = await incrementInvestorPasswordResetAttempts(cleanEmail);
  if (attempts > INVESTOR_OTP_MAX_ATTEMPTS) {
    await deleteInvestorPasswordReset(cleanEmail);
    return res.status(429).json({
      success: false,
      error: 'Nombre maximal de tentatives dépassé. Veuillez demander un nouveau code.'
    });
  }

  if (!verifyOtpCodeConstantTime(cleanEmail, rawCode, entry.otpHash)) {
    const remaining = Math.max(0, INVESTOR_OTP_MAX_ATTEMPTS - attempts);
    if (remaining === 0) {
      await deleteInvestorPasswordReset(cleanEmail);
      return res.status(429).json({
        success: false,
        error: 'Nombre maximal de tentatives dépassé. Veuillez demander un nouveau code.'
      });
    }
    return res.status(400).json({
      success: false,
      error: `Code OTP incorrect (${remaining} tentative${remaining > 1 ? 's' : ''} restante${remaining > 1 ? 's' : ''}).`
    });
  }

  const rawResetToken = crypto.randomBytes(32).toString('hex');
  const resetTokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
  const resetTokenExpiresAt = new Date(Date.now() + INVESTOR_RESET_TOKEN_TTL_MS);

  const issued = await issueInvestorPasswordResetToken(cleanEmail, resetTokenHash, resetTokenExpiresAt);
  if (!issued) {
    return res.status(400).json({
      success: false,
      error: 'Ce code a déjà été utilisé. Veuillez demander un nouveau code.'
    });
  }

  return res.json({
    success: true,
    resetToken: rawResetToken,
    expiresInSeconds: INVESTOR_RESET_TOKEN_TTL_MS / 1000,
    message: 'Code vérifié. Vous pouvez maintenant définir votre nouveau mot de passe.'
  });
}));

app.post('/api/investor/password-reset/confirm', passwordResetConfirmRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const { email, resetToken, newPassword, confirmPassword } = req.body || {};
  const cleanEmail = validateEmailInput(email);
  if (!cleanEmail) {
    return res.status(400).json({
      success: false,
      error: 'Adresse e-mail invalide.'
    });
  }

  if (typeof resetToken !== 'string' || !/^[a-f0-9]{64}$/i.test(resetToken.trim())) {
    return res.status(400).json({
      success: false,
      error: 'Jeton de réinitialisation invalide ou expiré. Veuillez recommencer la procédure.'
    });
  }

  if (typeof newPassword !== 'string') {
    return res.status(400).json({
      success: false,
      error: 'Veuillez saisir un nouveau mot de passe valide.'
    });
  }

  const normalizedNewPassword = normalizePasswordInput(newPassword);
  const normalizedConfirmPassword =
    typeof confirmPassword === 'string' ? normalizePasswordInput(confirmPassword) : confirmPassword;

  if (normalizedConfirmPassword !== undefined && normalizedNewPassword !== normalizedConfirmPassword) {
    return res.status(400).json({
      success: false,
      error: 'La confirmation du mot de passe ne correspond pas.'
    });
  }

  const strengthCheck = validateStrongPassword(normalizedNewPassword, { email: cleanEmail });
  if (!strengthCheck.isValid) {
    return res.status(400).json({
      success: false,
      error: strengthCheck.error || 'Le nouveau mot de passe ne respecte pas les exigences de sécurité.'
    });
  }

  const resetTokenHash = crypto.createHash('sha256').update(resetToken.trim().toLowerCase()).digest('hex');
  const passwordEscrow = encryptInvestorEscrowPassword(normalizedNewPassword);

  const outcome = await consumeInvestorPasswordResetAndUpdatePassword<ServerInvestorUser>({
    email: cleanEmail,
    resetTokenHash,
    buildUpdatedInvestor: (current) => ({
      ...withInvestorPassword(current, normalizedNewPassword),
      passwordEscrow
    })
  });

  if (!outcome.ok) {
    return res.status(400).json({
      success: false,
      error:
        outcome.reason === 'account_unavailable'
          ? 'Ce compte ne peut pas être réinitialisé actuellement. Contactez l’administrateur.'
          : 'Jeton de réinitialisation invalide, expiré ou déjà utilisé. Veuillez demander un nouveau code.'
    });
  }

  recordSuccessfulAttempt(`investor:${cleanEmail}`);
  await establishInvestorSession(outcome.investor, req, res);
  registerBackgroundWork(
    addServerAuditLog(
      outcome.investor.name || cleanEmail,
      'investor_password_reset_completed',
      `Mot de passe investisseur réinitialisé par code OTP (${cleanEmail}).`,
      'investor',
      outcome.investor.id
    )
  );
  dispatchTransactionalEmailInBackground('investor-password-reset-completed', () =>
    sendPasswordChangedNotificationEmail({
      to: cleanEmail,
      recipientName: outcome.investor.firstName || outcome.investor.name,
      methodLabel: 'Réinitialisation par code OTP'
    })
  );

  return res.json({
    success: true,
    authenticated: true,
    investor: publicInvestor(outcome.investor),
    message: 'Votre mot de passe a été réinitialisé et votre session est ouverte.'
  });
}));

app.get('/api/investor/me', async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  try {
    const investor = await getAuthenticatedInvestor(req);
    if (!investor) {
      await clearStaleSessionCookies(req, res);
      return res.status(401).json({ success: false, sessionInvalidated: true, error: 'Session expirée. Veuillez vous reconnecter.' });
    }
    return res.json({ success: true, investor: publicInvestor(investor) });
  } catch (error) {
    console.error('Investor session lookup failed:', error);
    return res.status(500).json({ success: false, error: 'La vérification de session a échoué.' });
  }
});

app.get('/api/investor/subscriptions', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const investor = await getAuthenticatedInvestor(req);
  if (!investor) {
    return res.status(401).json({ success: false, error: 'Session expirée. Veuillez vous reconnecter.' });
  }

  const legacyIdentity = investor as ServerInvestorUser & {
    investorId?: unknown;
    investor_id?: unknown;
    userId?: unknown;
    user_id?: unknown;
  };
  const legacyIds = [
    legacyIdentity.investorId,
    legacyIdentity.investor_id,
    legacyIdentity.userId,
    legacyIdentity.user_id
  ].filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  const subscriptions = await readInvestorSubscriptions<ShareSubscription>({
    id: investor.id,
    email: investor.email,
    legacyIds
  });
  return res.json({ success: true, subscriptions });
}));

app.post('/api/investor/logout', async (req: Request, res: Response) => {
  try {
    const token = getInvestorSessionToken(req);
    if (token) {
      await deleteInvestorSession(crypto.createHash('sha256').update(token).digest('hex'));
    }
    const clientToken = getRequestCookie(req, CLIENT_SESSION_COOKIE);
    if (clientToken) {
      await deleteInvestorSession(crypto.createHash('sha256').update(clientToken).digest('hex'));
    }
    clearInvestorSessionCookie(req, res);
    clearHttpOnlySessionCookie(req, res, CLIENT_SESSION_COOKIE);
    return res.json({ success: true });
  } catch (error) {
    console.error('Investor logout failed:', error);
    return res.status(500).json({ success: false, error: 'La déconnexion n’a pas pu être confirmée.' });
  }
});

app.patch('/api/investor/contact', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const sessionInvestor = await getAuthenticatedInvestor(req);
  if (!sessionInvestor) {
    return res.status(401).json({ success: false, error: 'Session expirée. Veuillez vous reconnecter.' });
  }
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(sessionInvestor.id);
  if (!investor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }

  const body = req.body || {};
  const hasNameUpdate =
    body.firstName !== undefined || body.lastName !== undefined || body.name !== undefined;
  const cleanFirstName = body.firstName !== undefined
    ? sanitizePlainText(body.firstName, { minLength: 1, maxLength: 80, required: true })
    : (investor.firstName || '');
  if (body.firstName !== undefined && !cleanFirstName) {
    return res.status(400).json({ success: false, error: 'Prénom invalide (80 caractères max).' });
  }
  const cleanLastName = body.lastName !== undefined
    ? sanitizePlainText(body.lastName, { minLength: 1, maxLength: 80, required: true })
    : (investor.lastName || '');
  if (body.lastName !== undefined && !cleanLastName) {
    return res.status(400).json({ success: false, error: 'Nom invalide (80 caractères max).' });
  }
  const cleanFullNameRaw = body.name !== undefined
    ? sanitizePlainText(body.name, { minLength: 2, maxLength: 160, required: true })
    : '';
  if (body.name !== undefined && !cleanFullNameRaw) {
    return res.status(400).json({ success: false, error: 'Nom complet invalide (160 caractères max).' });
  }
  const cleanEmail = validateEmailInput(body.email);
  if (!cleanEmail) {
    return res.status(400).json({ success: false, error: 'Adresse e-mail invalide.' });
  }
  const cleanPhone = sanitizePlainText(body.phone, { minLength: 4, maxLength: 40, required: true });
  if (!cleanPhone) {
    return res.status(400).json({ success: false, error: 'Numéro de téléphone requis (40 caractères max).' });
  }
  const rawWhatsapp = typeof body.whatsapp === 'string' && body.whatsapp.trim() ? body.whatsapp : cleanPhone;
  const cleanWhatsapp = sanitizePlainText(rawWhatsapp, { minLength: 0, maxLength: 40 });
  if (cleanWhatsapp === null) {
    return res.status(400).json({ success: false, error: 'Numéro WhatsApp invalide (40 caractères max).' });
  }
  const cleanCity = sanitizePlainText(body.city ?? '', { minLength: 0, maxLength: 80 });
  if (cleanCity === null) {
    return res.status(400).json({ success: false, error: 'Nom de ville invalide (80 caractères max).' });
  }
  const cleanCountry = sanitizePlainText(body.country ?? '', { minLength: 0, maxLength: 80 });
  if (cleanCountry === null) {
    return res.status(400).json({ success: false, error: 'Nom de pays invalide (80 caractères max).' });
  }

  let resolvedFirstName = cleanFirstName || investor.firstName || '';
  let resolvedLastName = cleanLastName || investor.lastName || '';
  let resolvedName = investor.name;
  if (hasNameUpdate) {
    if (body.firstName !== undefined || body.lastName !== undefined) {
      resolvedName = `${resolvedFirstName} ${resolvedLastName}`.trim() || investor.name;
    } else if (cleanFullNameRaw) {
      resolvedName = cleanFullNameRaw;
      const parts = cleanFullNameRaw.split(/\s+/).filter(Boolean);
      if (parts.length > 0) {
        resolvedFirstName = parts[0];
        resolvedLastName = parts.slice(1).join(' ');
      }
    }
  }

  try {
    // Allowlist stricte : aucun champ financier, statut ou rôle ne peut être modifié par l'investisseur.
    const updatedInvestor = await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
      ...current,
      firstName: resolvedFirstName,
      lastName: resolvedLastName,
      name: resolvedName,
      email: cleanEmail,
      phone: cleanPhone,
      whatsapp: cleanWhatsapp || cleanPhone,
      city: cleanCity,
      country: cleanCountry
    }));
    if (!updatedInvestor) {
      return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
    }
    broadcastDataChanged('investors');
    const previousEmail = investor.email.trim().toLowerCase();
    const nextEmail = updatedInvestor.email.trim().toLowerCase();
    const changedFields: string[] = [];
    if (previousEmail !== nextEmail) changedFields.push('Adresse e-mail');
    if ((investor.firstName || '') !== (updatedInvestor.firstName || '') || (investor.lastName || '') !== (updatedInvestor.lastName || '')) {
      changedFields.push('Nom / Prénom');
    }
    if ((investor.phone || '') !== (updatedInvestor.phone || '')) changedFields.push('Téléphone');
    if ((investor.whatsapp || '') !== (updatedInvestor.whatsapp || '')) changedFields.push('WhatsApp');
    if ((investor.city || '') !== (updatedInvestor.city || '')) changedFields.push('Ville');
    if ((investor.country || '') !== (updatedInvestor.country || '')) changedFields.push('Pays');

    if (changedFields.length > 0) {
      const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
      dispatchTransactionalEmailInBackground('account-profile-updated', () =>
        sendAccountProfileUpdatedEmail({
          to: nextEmail,
          recipientName: updatedInvestor.firstName || updatedInvestor.name,
          changedFields,
          updatedBy: 'self',
          ...(previousEmail !== nextEmail ? { oldEmail: previousEmail, newEmail: nextEmail } : {}),
          investorSpaceUrl: profileUrl
        })
      );
      if (previousEmail && previousEmail !== nextEmail) {
        dispatchTransactionalEmailInBackground('account-email-changed-alert', () =>
          sendAccountProfileUpdatedEmail({
            to: previousEmail,
            recipientName: investor.firstName || investor.name,
            changedFields: ['Adresse e-mail'],
            updatedBy: 'self',
            oldEmail: previousEmail,
            newEmail: nextEmail,
            isPreviousEmailAlert: true,
            investorSpaceUrl: profileUrl
          })
        );
      }
    }

    return res.json({
      success: true,
      investor: publicInvestor(updatedInvestor),
      message: 'Informations personnelles enregistrées.'
    });
  } catch (error) {
    const conflictMessage = investorConflictMessage(error);
    if (conflictMessage) {
      return res.status(409).json({ success: false, error: conflictMessage });
    }
    throw error;
  }
}));

const ALLOWED_EXIT_PROVIDERS = new Set([
  'Orange Money',
  'Moov Money',
  'Wave',
  'Virement bancaire'
]);

app.post('/api/investor/exit-reference', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const sessionInvestor = await getAuthenticatedInvestor(req);
  if (!sessionInvestor) {
    return res.status(401).json({ success: false, error: 'Session expirée. Veuillez vous reconnecter.' });
  }
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(sessionInvestor.id);
  if (!investor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }

  const body = req.body || {};
  const provider = typeof body.provider === 'string' ? body.provider.trim() : '';
  if (!ALLOWED_EXIT_PROVIDERS.has(provider)) {
    return res.status(400).json({ success: false, error: 'Canal de réception invalide.' });
  }
  const accountNumber = sanitizePlainText(body.accountNumber, { minLength: 4, maxLength: 80, required: true });
  if (!accountNumber) {
    return res.status(400).json({ success: false, error: 'Numéro ou compte de réception requis (80 caractères max).' });
  }
  const accountHolder = sanitizePlainText(body.accountHolder, { minLength: 2, maxLength: 120, required: true });
  if (!accountHolder) {
    return res.status(400).json({ success: false, error: 'Nom du titulaire requis (120 caractères max).' });
  }
  const maxShares = Math.max(0, Number.isSafeInteger(investor.sharesCount) ? Number(investor.sharesCount) : 0);
  const parsedShares = body.sharesCount === undefined ? maxShares : Number(body.sharesCount);
  if (!Number.isSafeInteger(parsedShares) || parsedShares < 0 || parsedShares > maxShares) {
    return res.status(400).json({
      success: false,
      error: `Le nombre de parts concernées ne peut pas dépasser vos parts détenues (${maxShares}).`
    });
  }
  const reason = sanitizePlainText(body.reason ?? '', { minLength: 0, maxLength: 300 });
  if (reason === null) {
    return res.status(400).json({ success: false, error: 'Motif invalide (300 caractères max).' });
  }

  const referenceCode =
    investor.exitReference?.referenceCode ||
    `SRT-${investor.id.slice(-4).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const exitReference = {
    provider,
    accountNumber,
    accountHolder,
    sharesCount: parsedShares,
    reason,
    referenceCode,
    updatedAt: new Date().toLocaleDateString('fr-FR')
  };

  const updatedInvestor = await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
    ...current,
    exitReference
  }));
  if (!updatedInvestor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }
  broadcastDataChanged('investors');
  return res.json({
    success: true,
    exitReference,
    referenceCode,
    investor: publicInvestor(updatedInvestor),
    message: `Référence ${referenceCode} enregistrée.`
  });
}));

const INVESTOR_AVATAR_DATA_URL_REGEX = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const INVESTOR_AVATAR_MAX_CHARS = 350_000;

app.post('/api/investor/avatar', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const sessionInvestor = await getAuthenticatedInvestor(req);
  if (!sessionInvestor) {
    return res.status(401).json({ success: false, error: 'Session expirée. Veuillez vous reconnecter.' });
  }
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(sessionInvestor.id);
  if (!investor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }

  const rawAvatar = req.body?.avatarUrl;
  let nextAvatarUrl: string | undefined;
  if (rawAvatar === null || rawAvatar === '') {
    nextAvatarUrl = undefined;
  } else if (typeof rawAvatar === 'string') {
    const trimmed = rawAvatar.trim();
    if (trimmed.length > INVESTOR_AVATAR_MAX_CHARS) {
      return res.status(400).json({ success: false, error: 'Photo trop volumineuse (250 Ko max après compression).' });
    }
    if (!INVESTOR_AVATAR_DATA_URL_REGEX.test(trimmed)) {
      return res.status(400).json({ success: false, error: 'Format d’image non supporté (JPG, PNG ou WebP).' });
    }
    try {
      const parsedAvatar = parseBase64MediaUpload(trimmed, undefined);
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(parsedAvatar.contentType)) {
        return res.status(400).json({ success: false, error: 'Format d’image non supporté (JPG, PNG ou WebP).' });
      }
    } catch {
      return res.status(400).json({ success: false, error: 'Contenu d’image invalide ou corrompu.' });
    }
    nextAvatarUrl = trimmed;
  } else {
    return res.status(400).json({ success: false, error: 'Photo invalide.' });
  }

  const updatedInvestor = await updateInvestor<ServerInvestorUser>(investor.id, (current) => {
    const next = { ...current };
    if (nextAvatarUrl) {
      next.avatarUrl = nextAvatarUrl;
    } else {
      delete next.avatarUrl;
    }
    return next;
  });
  if (!updatedInvestor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }
  broadcastDataChanged('investors');
  return res.json({
    success: true,
    avatarUrl: updatedInvestor.avatarUrl ?? null,
    investor: publicInvestor(updatedInvestor),
    message: nextAvatarUrl ? 'Photo d’identité enregistrée.' : 'Photo retirée.'
  });
}));

// =========================================================================
// 3B. STRICT SERVER-SIDE INVESTOR WALLET & WITHDRAWAL ENFORCEMENT
// =========================================================================

function getTodayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getRealInvestorBalance(investor: ServerInvestorUser): number {
  return Number.isSafeInteger(investor.walletBalance) && (investor.walletBalance ?? 0) >= 0
    ? (investor.walletBalance as number)
    : 0;
}

function belongsToInvestor(
  record: { investorId?: string; investorEmail?: string },
  investor: ServerInvestorUser
): boolean {
  const email = investor.email.trim().toLowerCase();
  if (typeof record.investorId === 'string' && record.investorId.trim() === investor.id) {
    return true;
  }
  return typeof record.investorEmail === 'string' && record.investorEmail.trim().toLowerCase() === email;
}

app.get('/api/investor/wallet', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const sessionInvestor = await getAuthenticatedInvestor(req);
  if (!sessionInvestor) {
    return res.status(401).json({ success: false, error: 'Session expirée. Veuillez vous reconnecter.' });
  }
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(sessionInvestor.id);
  if (!investor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }

  const allRequests = await readApplicationData<ServerFundOperationRequest[]>('fund-requests', []);
  const myRequests = allRequests.filter((r) => belongsToInvestor(r, investor));
  const pendingWithdrawalsTotal = myRequests
    .filter((r) => r.type === 'retrait' && (r.status === 'En attente' || r.status === 'En cours de traitement'))
    .reduce((sum, r) => sum + (Number.isSafeInteger(r.amount) && r.amount > 0 ? r.amount : 0), 0);

  const realBalance = getRealInvestorBalance(investor);
  const availableWithdrawalBalance = Math.max(0, realBalance - pendingWithdrawalsTotal);

  const allTx = await readApplicationData<ServerWalletTransaction[]>('wallet-transactions', []);
  const myTx = allTx.filter((tx) => belongsToInvestor(tx, investor));

  return res.json({
    success: true,
    wallet: {
      balance: realBalance,
      availableWithdrawalBalance,
      pendingWithdrawalsTotal,
      sharesCount: investor.sharesCount || 0,
      dividendsEarned: investor.dividendsEarned || 0,
      totalInvested: investor.totalInvested || 0
    },
    limits: {
      minAmount: MIN_FUND_AMOUNT,
      maxDepositPerTx: MAX_DEPOSIT_PER_TX,
      maxWithdrawalPerTx: MAX_WITHDRAWAL_PER_TX,
      maxDailyWithdrawal: MAX_DAILY_WITHDRAWAL,
      maxPendingWithdrawals: MAX_PENDING_WITHDRAWALS_PER_INVESTOR
    },
    fundRequests: myRequests,
    transactions: myTx
  });
}));

app.post('/api/investor/fund-requests', fundRequestRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const sessionInvestor = await getAuthenticatedInvestor(req);
  if (!sessionInvestor) {
    return res.status(401).json({ success: false, error: 'Authentification investisseur requise pour soumettre une opération financière.' });
  }

  const investor = await findInvestorByIdentifier<ServerInvestorUser>(sessionInvestor.id);
  if (!investor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }

  if (investor.status !== 'approuve') {
    return res.status(403).json({
      success: false,
      error: `Opération refusée : votre compte investisseur a le statut "${investor.status}". Seuls les comptes approuvés peuvent effectuer des dépôts ou des retraits.`
    });
  }

  const body = req.body || {};
  const type = body.type;
  if (type !== 'depot' && type !== 'retrait') {
    return res.status(400).json({ success: false, error: 'Type d’opération invalide (depot ou retrait attendu).' });
  }

  const rawAmount = typeof body.amount === 'string' || typeof body.amount === 'number'
    ? Number(typeof body.amount === 'string' ? body.amount.trim() : body.amount)
    : Number.NaN;
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    return res.status(400).json({ success: false, error: 'Le montant doit être strictement positif (supérieur à 0 FCFA).' });
  }

  const maxAllowed = type === 'depot' ? MAX_DEPOSIT_PER_TX : MAX_WITHDRAWAL_PER_TX;
  const amount = validateSafePositiveInt(body.amount, { min: MIN_FUND_AMOUNT, max: maxAllowed });
  if (amount === null) {
    if (Number.isSafeInteger(rawAmount) && rawAmount > maxAllowed) {
      return res.status(400).json({
        success: false,
        error: `Montant refusé : le plafond maximal autorisé par ${type === 'depot' ? 'dépôt' : 'retrait'} est de ${maxAllowed.toLocaleString('fr-FR')} FCFA.`
      });
    }
    return res.status(400).json({
      success: false,
      error: `Le montant doit être un entier valide compris entre ${MIN_FUND_AMOUNT.toLocaleString('fr-FR')} et ${maxAllowed.toLocaleString('fr-FR')} FCFA.`
    });
  }

  const sectorInputRaw = body.sector ?? 'Électronique';
  if (sectorInputRaw !== 'Électronique' && sectorInputRaw !== 'Électrotechnique' && sectorInputRaw !== 'Informatique') {
    return res.status(400).json({ success: false, error: 'Secteur d’investissement invalide.' });
  }
  const sectorInput: 'Électronique' | 'Électrotechnique' | 'Informatique' = sectorInputRaw;

  const paymentMethod = body.paymentMethod !== undefined
    ? sanitizePlainText(body.paymentMethod, { minLength: 2, maxLength: 100, required: true })
    : 'Orange Money';
  if (paymentMethod === null) {
    return res.status(400).json({ success: false, error: 'Moyen de paiement invalide ou trop long.' });
  }

  const phoneToUse = body.investorPhone !== undefined
    ? validatePhoneInput(body.investorPhone)
    : validatePhoneInput(investor.phone);
  if (!phoneToUse) {
    return res.status(400).json({ success: false, error: 'Numéro de téléphone Mobile Money invalide.' });
  }

  const notes = body.notes !== undefined
    ? sanitizePlainText(body.notes, { maxLength: 300 })
    : `Demande de ${type === 'depot' ? 'dépôt' : 'retrait'} initiée pour le secteur ${sectorInput}.`;
  if (notes === null) {
    return res.status(400).json({ success: false, error: 'Notes invalides ou dépassant 300 caractères.' });
  }

  const rawIdempotencyKey = req.get('X-Idempotency-Key') ?? body.idempotencyKey;
  let idempotencyKey: string | undefined;
  if (rawIdempotencyKey !== undefined) {
    const validKey = validateSafeId(rawIdempotencyKey, 120);
    if (!validKey) {
      return res.status(400).json({ success: false, error: 'Clé d’idempotence invalide.' });
    }
    idempotencyKey = validKey;
  }

  const refPrefix = type === 'depot' ? 'DEP' : 'RET';
  const requestedRef = typeof body.reference === 'string' && /^[A-Z0-9-]{4,30}$/.test(body.reference.trim())
    ? body.reference.trim()
    : `${refPrefix}-${Math.floor(10000 + Math.random() * 90000)}`;

  const now = new Date();
  const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  })}`;
  const todayDateKey = getTodayDateKey();

  const latestConfig = await loadConfig();
  const sectorNorm = sectorInput
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const dynamicBoutique = Array.isArray(latestConfig.boutiques)
    ? latestConfig.boutiques.find((b: Record<string, unknown>) => {
        const cat = typeof b?.category === 'string' ? b.category.toLowerCase() : '';
        const catLabel = typeof b?.categoryLabel === 'string'
          ? b.categoryLabel.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
          : '';
        return cat === sectorNorm || catLabel === sectorNorm;
      })
    : undefined;
  const dynamicAdminWhatsApp = dynamicBoutique && typeof (dynamicBoutique.whatsapp ?? dynamicBoutique.phone) === 'string'
    ? String(dynamicBoutique.whatsapp ?? dynamicBoutique.phone).trim()
    : '';
  const resolvedAdminWhatsApp = dynamicAdminWhatsApp || SECTOR_WHATSAPP_MAP[sectorInput];

  let outcome: { request: ServerFundOperationRequest; duplicate: boolean };
  try {
    outcome = await createFundRequestAtomic<ServerFundOperationRequest>({
      investorId: investor.id,
      investorEmail: investor.email,
      idempotencyKey,
      todayDateKey,
      maxDailyWithdrawal: MAX_DAILY_WITHDRAWAL,
      maxPendingWithdrawals: MAX_PENDING_WITHDRAWALS_PER_INVESTOR,
      buildRequest: () => ({
        id: `req-fund-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        reference: requestedRef,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        type,
        amount,
        investorId: investor.id,
        investorName: investor.name,
        investorEmail: investor.email,
        investorPhone: phoneToUse,
        adminWhatsApp: resolvedAdminWhatsApp,
        sector: sectorInput,
        paymentMethod,
        notes,
        status: 'En attente',
        requestedAt: formattedDate,
        requestedDateKey: todayDateKey
      })
    });
  } catch (error) {
    if (error instanceof FundRequestRuleError) {
      if (type === 'retrait') {
        trackAbnormalWithdrawalAttempt(investor.id, getClientIp(req), error.message);
      }
      return res.status(error.statusCode).json({
        success: false,
        error: error.message
      });
    }
    throw error;
  }

  if (outcome.duplicate) {
    return res.status(200).json({
      success: true,
      duplicate: true,
      request: outcome.request
    });
  }

  await addServerAuditLog(
    investor.name,
    'request_fund_operation',
    `Demande de ${type === 'depot' ? 'dépôt' : 'retrait'} de ${amount.toLocaleString('fr-FR')} FCFA (${outcome.request.reference})`,
    'wallet',
    outcome.request.id
  );
  broadcastDataChanged('fund-requests');

  return res.status(201).json({
    success: true,
    request: outcome.request
  });
}));

// Admin Fund Requests & Wallet Management (Protected by /api/admin auth middleware)
app.get('/api/admin/fund-requests', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_funds', 'manage_wallet_adjust']);
  if (!admin) return;
  const [fundRequests, transactions] = await Promise.all([
    readApplicationData<ServerFundOperationRequest[]>('fund-requests', []),
    readApplicationData<ServerWalletTransaction[]>('wallet-transactions', [])
  ]);
  return res.json({ success: true, fundRequests, transactions });
}));

app.patch('/api/admin/fund-requests/:id/processing', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_funds');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant de demande invalide.' });
  if (processingFundRequests.has(id)) {
    return res.status(409).json({ success: false, error: 'Cette demande est déjà en cours de traitement.' });
  }
  processingFundRequests.add(id);
  try {
    let notPendingStatus: string | undefined;
    const updated = await updateApplicationRecord<ServerFundOperationRequest>('fund-requests', id, (current) => {
      if (current.status !== 'En attente') {
        notPendingStatus = current.status;
        return current;
      }
      return {
        ...current,
        status: 'En cours de traitement'
      };
    });
    if (!updated) return res.status(404).json({ success: false, error: 'Demande de fonds introuvable.' });
    if (notPendingStatus) {
      return res.status(409).json({ success: false, error: `Seule une demande en attente peut passer en cours de traitement (statut actuel : "${notPendingStatus}").` });
    }
    broadcastDataChanged('fund-requests');
    const investor = await findInvestorByIdentifier<ServerInvestorUser>(updated.investorId || updated.investorEmail);
    const recipientEmail = validateEmailInput(investor?.email || updated.investorEmail);
    if (recipientEmail) {
      const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
      dispatchTransactionalEmailInBackground('fund-operation-processing', () =>
        sendFundOperationStatusEmail({
          to: recipientEmail,
          investorName: investor?.firstName || investor?.name || updated.investorName,
          reference: updated.reference,
          operationType: updated.type,
          amountFcfa: updated.amount,
          approved: false,
          statusLabel: 'En cours de traitement',
          investorSpaceUrl: profileUrl
        })
      );
    }
    return res.json({ success: true, request: updated });
  } finally {
    processingFundRequests.delete(id);
  }
}));

app.post('/api/admin/fund-requests/:id/confirm', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_funds');
  if (!admin) return;

  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant de demande invalide.' });
  if (processingFundRequests.has(id)) {
    return res.status(409).json({ success: false, error: 'Validation déjà en cours pour cette demande.' });
  }
  processingFundRequests.add(id);

  try {
    // Atomically claim the pending request before adjusting balance to prevent parallel double-confirmation
    let claimedTarget: ServerFundOperationRequest | undefined;
    let alreadyFinalStatus: string | undefined;
    let previousStatus: ServerFundOperationRequest['status'] = 'En attente';
    const claimResult = await updateApplicationRecord<ServerFundOperationRequest>('fund-requests', id, (current) => {
      if (current.status === 'Confirmé' || current.status === 'Refusé') {
        alreadyFinalStatus = current.status;
        return current;
      }
      previousStatus = current.status;
      claimedTarget = current;
      return {
        ...current,
        status: 'En cours de traitement'
      };
    });

    if (!claimResult) return res.status(404).json({ success: false, error: 'Demande introuvable.' });
    if (alreadyFinalStatus || !claimedTarget) {
      return res.status(409).json({ success: false, error: `Cette demande a déjà le statut "${alreadyFinalStatus || claimResult.status}".` });
    }
    const target = claimedTarget;

    const investor = await findInvestorByIdentifier<ServerInvestorUser>(target.investorId || target.investorEmail);
    if (!investor) {
      await updateApplicationRecord<ServerFundOperationRequest>('fund-requests', id, (current) =>
        current.status === 'En cours de traitement' ? { ...current, status: previousStatus } : current
      ).catch(() => {});
      return res.status(404).json({ success: false, error: 'Compte investisseur associé introuvable.' });
    }

    const delta = target.type === 'depot' ? target.amount : -target.amount;
    let balanceResult;
    try {
      balanceResult = await adjustInvestorWalletBalance<ServerInvestorUser>(investor.id, delta);
    } catch (error) {
      await updateApplicationRecord<ServerFundOperationRequest>('fund-requests', id, (current) =>
        current.status === 'En cours de traitement' ? { ...current, status: previousStatus } : current
      ).catch(() => {});
      if (error instanceof InsufficientBalanceError) {
        return res.status(400).json({
          success: false,
          error: `Confirmation impossible : ${error.message}`
        });
      }
      throw error;
    }
    if (!balanceResult) {
      await updateApplicationRecord<ServerFundOperationRequest>('fund-requests', id, (current) =>
        current.status === 'En cours de traitement' ? { ...current, status: previousStatus } : current
      ).catch(() => {});
      return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
    }

    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit'
    })}`;
    const adminLabel = `${admin.name} (${admin.role === 'admin_principal' ? 'Super-Admin' : 'Admin Secondaire'})`;

    const updatedReq = await updateApplicationRecord<ServerFundOperationRequest>('fund-requests', id, (current) => ({
      ...current,
      status: 'Confirmé',
      validatedBy: adminLabel,
      validatedAt: formattedDate
    }));

    const newTx: ServerWalletTransaction = {
      id: `tx-fund-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      investorId: investor.id,
      investorEmail: investor.email,
      type: target.type === 'depot' ? 'depot' : 'retrait',
      amount: target.amount,
      date: formattedDate,
      method: target.paymentMethod || 'Mobile Money (+226)',
      phone: target.investorPhone,
      status: 'completed',
      reference: target.reference,
      note: `${target.type === 'depot' ? 'Dépôt' : 'Retrait'} admis par ${admin.name}`
    };
    await appendApplicationRecord('wallet-transactions', newTx);

    await addServerAuditLog(
      admin.name,
      'confirm_fund_operation',
      `Confirmation effective ${target.type === 'depot' ? 'du dépôt' : 'du retrait'} de ${target.amount.toLocaleString('fr-FR')} FCFA pour ${target.investorName} (${target.reference})`,
      'wallet',
      id
    );
    broadcastDataChanged('fund-requests');
    broadcastDataChanged('investors');
    if (investor.email) {
      const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
      dispatchTransactionalEmailInBackground('fund-operation-confirmed', () =>
        sendFundOperationStatusEmail({
          to: investor.email,
          investorName: investor.firstName || investor.name || target.investorName,
          reference: target.reference,
          operationType: target.type,
          amountFcfa: target.amount,
          approved: true,
          statusLabel: 'Confirmé',
          newWalletBalance: balanceResult.newBalance,
          investorSpaceUrl: profileUrl
        })
      );
    }

    return res.json({
      success: true,
      request: updatedReq,
      walletBalance: balanceResult.newBalance,
      transaction: newTx
    });
  } finally {
    processingFundRequests.delete(id);
  }
}));

app.post('/api/admin/fund-requests/:id/reject', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_funds');
  if (!admin) return;

  const id = validateSafeId(req.params.id);
  const reason = sanitizePlainText(req.body?.reason, { minLength: 2, maxLength: 300, required: true });
  if (!id || !reason) {
    return res.status(400).json({ success: false, error: 'Identifiant et motif de refus valides requis.' });
  }
  if (processingFundRequests.has(id)) {
    return res.status(409).json({ success: false, error: 'Une action est déjà en cours sur cette demande.' });
  }
  processingFundRequests.add(id);

  try {
    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit'
    })}`;
    let alreadyFinalStatus: string | undefined;
    let rejectedTarget: ServerFundOperationRequest | undefined;
    const updatedReq = await updateApplicationRecord<ServerFundOperationRequest>('fund-requests', id, (current) => {
      if (current.status === 'Confirmé' || current.status === 'Refusé') {
        alreadyFinalStatus = current.status;
        return current;
      }
      rejectedTarget = {
        ...current,
        status: 'Refusé',
        rejectionReason: reason,
        validatedBy: admin.name,
        validatedAt: formattedDate
      };
      return rejectedTarget;
    });

    if (!updatedReq) return res.status(404).json({ success: false, error: 'Demande introuvable.' });
    if (alreadyFinalStatus || !rejectedTarget) {
      return res.status(409).json({ success: false, error: `Cette demande a déjà le statut "${alreadyFinalStatus || updatedReq.status}".` });
    }

    await addServerAuditLog(
      admin.name,
      'reject_fund_operation',
      `Rejet de la demande ${rejectedTarget.reference} (${rejectedTarget.amount.toLocaleString('fr-FR')} FCFA) pour ${rejectedTarget.investorName}. Motif : ${reason}`,
      'wallet',
      id
    );
    broadcastDataChanged('fund-requests');
    if (rejectedTarget.investorEmail) {
      const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
      dispatchTransactionalEmailInBackground('fund-operation-rejected', () =>
        sendFundOperationStatusEmail({
          to: rejectedTarget!.investorEmail,
          investorName: rejectedTarget!.investorName,
          reference: rejectedTarget!.reference,
          operationType: rejectedTarget!.type,
          amountFcfa: rejectedTarget!.amount,
          approved: false,
          statusLabel: 'Refusé',
          reason,
          investorSpaceUrl: profileUrl
        })
      );
    }

    return res.json({ success: true, request: updatedReq });
  } finally {
    processingFundRequests.delete(id);
  }
}));

app.delete('/api/admin/fund-requests/:id', asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut supprimer une demande de fonds.' });
  }
  const admin = await getAuthenticatedAdmin(req);
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });

  const all = await readApplicationData<ServerFundOperationRequest[]>('fund-requests', []);
  const target = all.find((r) => r.id === id);
  if (!target) return res.status(404).json({ success: false, error: 'Demande introuvable.' });

  const deleted = await deleteApplicationRecord('fund-requests', id);
  if (!deleted) {
    return res.status(404).json({ success: false, error: 'Demande introuvable.' });
  }
  await deleteArchiveRecordsByEntityId(target.id, ['fund-request']);
  await addServerAuditLog(admin?.name || 'Admin Principal', 'delete_fund_request', `Suppression définitive de la demande de fonds ${target.reference}`, 'wallet', id);
  broadcastDataChanged('fund-requests');
  broadcastDataChanged('archives');
  return res.json({ success: true, deletedId: target.id, message: 'Demande de fonds supprimée définitivement.' });
}));

app.delete('/api/admin/wallet-transactions/:id', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut supprimer un mouvement de portefeuille.' });
  }
  const admin = await getAuthenticatedAdmin(req);
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const reason = sanitizePlainText(req.body?.reason ?? req.query?.reason, { maxLength: 300 }) || 'Suppression par administrateur';

  const allTx = await readApplicationData<ServerWalletTransaction[]>('wallet-transactions', []);
  const targetTx = allTx.find((tx) => tx.id === id);
  if (!targetTx) {
    return res.status(404).json({ success: false, error: 'Mouvement introuvable.' });
  }

  let auditDetail = `Suppression définitive du mouvement ${id} (${targetTx.type}, ${targetTx.amount} FCFA). Motif : ${reason}`;
  if (targetTx.status === 'completed' && (targetTx.investorId || targetTx.investorEmail)) {
    const invIdentifier = targetTx.investorId || targetTx.investorEmail || '';
    const inv = await findInvestorByIdentifier<ServerInvestorUser>(invIdentifier);
    if (inv) {
      const oldBalance = getRealInvestorBalance(inv);
      const oldDivs = inv.dividendsEarned || 0;
      const amt = Number.isSafeInteger(targetTx.amount) && targetTx.amount > 0 ? targetTx.amount : 0;
      const deltaBalance = targetTx.type === 'retrait' ? amt : targetTx.type === 'depot' || targetTx.type === 'dividende' ? -amt : 0;
      const nextBalance = Math.max(0, oldBalance + deltaBalance);
      const nextDivs = targetTx.type === 'dividende' ? Math.max(0, oldDivs - amt) : oldDivs;

      await updateInvestor<ServerInvestorUser>(inv.id, (current) => ({
        ...current,
        walletBalance: nextBalance,
        dividendsEarned: nextDivs
      }));
      auditDetail = `Suppression mouvement ${id} (${targetTx.type}, ${amt} FCFA) pour ${inv.email} — Solde: ${oldBalance} -> ${nextBalance} FCFA | Dividendes: ${oldDivs} -> ${nextDivs} FCFA | Motif: ${reason}`;
    }
  }

  const deleted = await deleteApplicationRecord('wallet-transactions', id);
  if (!deleted) {
    return res.status(404).json({ success: false, error: 'Mouvement introuvable.' });
  }
  await deleteArchiveRecordsByEntityId(id, ['wallet-transaction']);
  await addServerAuditLog(admin?.name || 'Admin Principal', 'delete_wallet_transaction', auditDetail, 'wallet', targetTx.investorId || id);
  broadcastDataChanged('investors');
  broadcastDataChanged('profits');
  broadcastDataChanged('fund-requests');
  broadcastDataChanged('archives');
  return res.json({ success: true, deletedId: id, message: 'Mouvement de portefeuille supprimé et solde recalculé.' });
}));

app.post('/api/admin/wallet/adjust', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_wallet_adjust');
  if (!admin) return;
  const { email, investorId, deltaBalance, reason } = req.body || {};
  const identifier = typeof investorId === 'string' && investorId.trim()
    ? validateSafeId(investorId)
    : validateEmailInput(email);
  if (!identifier) {
    return res.status(400).json({ success: false, error: 'Investisseur ou adresse e-mail valide requis.' });
  }

  const parsedDelta = typeof deltaBalance === 'number' ? deltaBalance : Number(deltaBalance);
  if (
    !Number.isSafeInteger(parsedDelta) ||
    parsedDelta === 0 ||
    Math.abs(parsedDelta) > MAX_DEPOSIT_PER_TX
  ) {
    return res.status(400).json({
      success: false,
      error: `Le montant d’ajustement doit être un entier non nul compris entre -${MAX_DEPOSIT_PER_TX.toLocaleString('fr-FR')} et +${MAX_DEPOSIT_PER_TX.toLocaleString('fr-FR')} FCFA.`
    });
  }

  const cleanReason = sanitizePlainText(reason, { maxLength: 300 }) || 'Régularisation administrative';

  let result;
  try {
    result = await adjustInvestorWalletBalance<ServerInvestorUser>(identifier, parsedDelta);
  } catch (error) {
    if (error instanceof InsufficientBalanceError) {
      return res.status(400).json({
        success: false,
        error: `Débit refusé : ${error.message}`
      });
    }
    throw error;
  }
  if (!result) return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });

  const now = new Date();
  const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  })}`;
  const tx: ServerWalletTransaction = {
    id: `tx-adm-adj-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    investorId: result.investor.id,
    investorEmail: result.investor.email,
    type: parsedDelta >= 0 ? 'depot' : 'retrait',
    amount: Math.abs(parsedDelta),
    date: formattedDate,
    method: `Ajustement (${admin.name})`,
    status: 'completed',
    reference: `ADM-ADJ-${Math.floor(1000 + Math.random() * 9000)}`,
    note: cleanReason
  };
  await appendApplicationRecord('wallet-transactions', tx);
  await addServerAuditLog(
    admin.name,
    'adjust_wallet',
    `Ajustement de solde (${parsedDelta >= 0 ? '+' : ''}${parsedDelta.toLocaleString('fr-FR')} FCFA) pour ${result.investor.email}. Motif : ${cleanReason}`,
    'wallet',
    result.investor.id
  );
  broadcastDataChanged('investors');
  broadcastDataChanged('fund-requests');

  const validEmail = validateEmailInput(result.investor.email);
  if (validEmail) {
    const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
    dispatchTransactionalEmailInBackground('wallet-adjusted', () =>
      sendInvestorWalletAdjustmentEmail({
        to: validEmail,
        investorName: result.investor.firstName || result.investor.name,
        deltaFcfa: parsedDelta,
        newWalletBalance: result.newBalance,
        reason: cleanReason,
        adjustedAt: formattedDate,
        investorSpaceUrl: profileUrl
      })
    );
  }

  return res.json({
    success: true,
    investor: publicInvestor(result.investor),
    walletBalance: result.newBalance,
    transaction: tx
  });
}));

app.get('/api/profit-distributions', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const [admin, investor] = await Promise.all([getAuthenticatedAdmin(req), getAuthenticatedInvestor(req)]);
  if (!admin && !investor) {
    return res.status(401).json({ success: false, error: 'Session requise pour consulter les distributions de gains.' });
  }
  const distributions = await readApplicationData<ServerProfitDistribution[]>('profit-distributions', []);
  const scoped = admin
    ? distributions
    : distributions.map((item) => ({
        ...item,
        recipientIds:
          investor && Array.isArray(item.recipientIds) && item.recipientIds.includes(investor.id)
            ? [investor.id]
            : []
      }));
  return res.json({ success: true, distributions: scoped });
}));

function computeInvestorSharesForOperation(
  investor: ServerInvestorUser,
  subscriptions: ShareSubscription[],
  cleanSector: BoutiqueSector,
  operationId: string
): number {
  const allocationShares = Array.isArray(investor.shareAllocations)
    ? investor.shareAllocations
        .filter((alloc) => alloc.sector === cleanSector && alloc.operationId === operationId && (alloc.shares || 0) > 0)
        .reduce((sum, alloc) => sum + Math.max(0, Math.trunc(Number(alloc.shares) || 0)), 0)
    : 0;
  if (allocationShares > 0) return allocationShares;

  const investorEmail = (investor.email || '').trim().toLowerCase();
  return subscriptions
    .filter(
      (sub) =>
        sub.operationId === operationId &&
        (sub.status === 'paid_and_issued' || sub.status === 'approved_pending_payment') &&
        ((sub.investorId && sub.investorId === investor.id) ||
          (sub.investorEmail && sub.investorEmail.trim().toLowerCase() === investorEmail))
    )
    .reduce((sum, sub) => sum + Math.max(0, Math.trunc(Number(sub.shares) || 0)), 0);
}

app.post('/api/admin/profits/distribute', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_subscriptions');
  if (!admin) return;
  const {
    investorsAmount,
    companyAmount,
    promoBonusAmount,
    investorsPercent,
    companyPercent,
    promoBonusPercent,
    totalProfit,
    projectName,
    notes,
    sector,
    operationId,
    period,
    distributionMode: rawDistributionMode
  } = req.body || {};

  const distributionMode: ProfitDistributionMode =
    rawDistributionMode === 'egalitaire_manuel' ? 'egalitaire_manuel' : 'prorata_parts';

  const parseOptionalPercent = (raw: unknown): number | null | 'invalid' => {
    if (raw === undefined || raw === null || raw === '') return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 100) return 'invalid';
    return Math.round(n * 100) / 100;
  };

  const pInvestorsPct = parseOptionalPercent(investorsPercent);
  const pCompanyPct = parseOptionalPercent(companyPercent);
  const pPromoPct = parseOptionalPercent(promoBonusPercent);
  if (pInvestorsPct === 'invalid' || pCompanyPct === 'invalid' || pPromoPct === 'invalid') {
    return res.status(400).json({
      success: false,
      error: 'Les pourcentages saisis doivent être des nombres valides compris entre 0 et 100.'
    });
  }

  const hasPercentInputs = pInvestorsPct !== null || pCompanyPct !== null || pPromoPct !== null;
  if (hasPercentInputs) {
    const pctSum = (pInvestorsPct ?? 0) + (pCompanyPct ?? 0) + (pPromoPct ?? 0);
    if (pctSum > 100.0001) {
      return res.status(400).json({
        success: false,
        error: `La somme des pourcentages (${pctSum.toFixed(2)} %) ne peut pas dépasser 100 %.`
      });
    }
  }

  const parsedPromoBonusAmount =
    promoBonusAmount === undefined || promoBonusAmount === null || promoBonusAmount === ''
      ? null
      : validateSafeNonNegativeInt(promoBonusAmount, { max: 500_000_000 });
  if (promoBonusAmount !== undefined && promoBonusAmount !== null && promoBonusAmount !== '' && parsedPromoBonusAmount === null) {
    return res.status(400).json({
      success: false,
      error: 'Le montant de la prime promotion doit être un entier positif ou nul valide.'
    });
  }

  let parsedInvestorsAmount =
    investorsAmount === undefined || investorsAmount === null || investorsAmount === ''
      ? null
      : validateSafePositiveInt(investorsAmount, { min: 1, max: 500_000_000 });
  let parsedCompanyAmount =
    companyAmount === undefined || companyAmount === null || companyAmount === ''
      ? null
      : validateSafeNonNegativeInt(companyAmount, { max: 500_000_000 });
  let resolvedPromoBonusAmount = parsedPromoBonusAmount ?? 0;

  const explicitTotalProfit =
    totalProfit === undefined || totalProfit === null || totalProfit === ''
      ? null
      : validateSafePositiveInt(totalProfit, { min: 1, max: 1_000_000_000 });
  if (totalProfit !== undefined && totalProfit !== null && totalProfit !== '' && explicitTotalProfit === null) {
    return res.status(400).json({
      success: false,
      error: 'Le bénéfice net distribuable doit être un entier positif valide.'
    });
  }

  // Compute missing integer amounts from explicit percentages & totalProfit when supplied
  if (explicitTotalProfit !== null && hasPercentInputs) {
    if (parsedInvestorsAmount === null && pInvestorsPct !== null) {
      parsedInvestorsAmount = Math.floor((explicitTotalProfit * pInvestorsPct) / 100);
    }
    if (parsedCompanyAmount === null && pCompanyPct !== null) {
      parsedCompanyAmount = Math.floor((explicitTotalProfit * pCompanyPct) / 100);
    }
    if (parsedPromoBonusAmount === null && pPromoPct !== null) {
      resolvedPromoBonusAmount = Math.floor((explicitTotalProfit * pPromoPct) / 100);
    }
  }

  if (parsedCompanyAmount === null) parsedCompanyAmount = 0;

  const parsedTotalProfit =
    explicitTotalProfit !== null
      ? explicitTotalProfit
      : parsedInvestorsAmount !== null
        ? parsedInvestorsAmount + parsedCompanyAmount + resolvedPromoBonusAmount
        : null;

  if (parsedInvestorsAmount === null || parsedInvestorsAmount <= 0 || parsedCompanyAmount === null || parsedTotalProfit === null) {
    return res.status(400).json({
      success: false,
      error: 'Les montants de distribution doivent être des entiers positifs valides (part associés >= 1 FCFA).'
    });
  }

  if (parsedInvestorsAmount + parsedCompanyAmount + resolvedPromoBonusAmount > parsedTotalProfit) {
    return res.status(400).json({
      success: false,
      error: 'La somme des montants alloués (associés + gestion + prime promo) dépasse le bénéfice net distribuable.'
    });
  }

  const effectiveInvestorsPercent =
    pInvestorsPct ?? Math.round((parsedInvestorsAmount / parsedTotalProfit) * 10000) / 100;
  const effectiveCompanyPercent =
    pCompanyPct ?? Math.round((parsedCompanyAmount / parsedTotalProfit) * 10000) / 100;
  const effectivePromoPercent =
    pPromoPct ?? Math.round((resolvedPromoBonusAmount / parsedTotalProfit) * 10000) / 100;

  if (effectiveInvestorsPercent + effectiveCompanyPercent + effectivePromoPercent > 100.05) {
    return res.status(400).json({
      success: false,
      error: 'La somme des pourcentages calculés dépasse 100 %.'
    });
  }

  const overrideAuthorized = Boolean(req.body?.overrideAuthorized);
  const overrideReason = sanitizePlainText(req.body?.overrideReason, { maxLength: 300 }) || '';
  const rateValidation = validateInvestorShareRate({
    investorPercent: effectiveInvestorsPercent,
    netResult: parsedTotalProfit,
    overrideAuthorized,
    overrideReason
  });
  if (!rateValidation.ok) {
    return res.status(400).json({
      success: false,
      requiresOverrideAudit: rateValidation.requiresOverrideAudit,
      error: rateValidation.error
    });
  }

  if (typeof sector !== 'string' || !VALID_BOUTIQUE_SECTORS.has(sector as BoutiqueSector)) {
    return res.status(400).json({ success: false, error: 'Veuillez sélectionner une boutique valide (Électronique, Électrotechnique ou Informatique).' });
  }
  const cleanSector = sector as BoutiqueSector;

  const cleanOperationId = validateSafeId(operationId);
  if (!cleanOperationId) {
    return res.status(400).json({ success: false, error: 'Veuillez sélectionner une opération cible valide pour cette boutique.' });
  }

  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const operation = operations.find((op) => op.id === cleanOperationId);
  if (!operation) {
    return res.status(404).json({ success: false, error: 'Opération cible introuvable.' });
  }
  if (operation.sector && operation.sector !== cleanSector) {
    return res.status(400).json({
      success: false,
      error: `L’opération « ${operation.title} » appartient à la boutique ${operation.sector} et non à ${cleanSector}.`
    });
  }

  const rawIdempotencyKey = req.get('X-Idempotency-Key') ?? req.body?.idempotencyKey;
  let idempotencyKey: string | undefined;
  if (rawIdempotencyKey !== undefined) {
    const validKey = validateSafeId(rawIdempotencyKey, 120);
    if (!validKey) {
      return res.status(400).json({ success: false, error: 'Clé d’idempotence invalide.' });
    }
    idempotencyKey = validKey;
  }

  const lockKey = idempotencyKey || `${cleanSector}:${cleanOperationId}`;
  if (processingProfitDistributions.has(lockKey)) {
    return res.status(409).json({ success: false, error: 'Une distribution est déjà en cours de traitement pour cette opération.' });
  }
  processingProfitDistributions.add(lockKey);

  try {
    const existingDistributions = await readApplicationData<ServerProfitDistribution[]>('profit-distributions', []);
    if (idempotencyKey && existingDistributions.some((d) => d.idempotencyKey === idempotencyKey)) {
      return res.status(409).json({
        success: false,
        error: 'Cette distribution de gains a déjà été validée et créditée.'
      });
    }

    const [investors, subscriptions] = await Promise.all([
      listInvestors<ServerInvestorUser>(),
      readJson<ShareSubscription[]>(SUBSCRIPTIONS_FILE, [])
    ]);

    const confirmedSubInvestorIds = new Set<string>();
    const confirmedSubInvestorEmails = new Set<string>();
    for (const sub of subscriptions) {
      if (sub.operationId === operation.id && (sub.status === 'paid_and_issued' || sub.status === 'approved_pending_payment')) {
        if (sub.investorId) confirmedSubInvestorIds.add(sub.investorId);
        if (sub.investorEmail) confirmedSubInvestorEmails.add(sub.investorEmail.trim().toLowerCase());
      }
    }

    const eligible = investors.filter((inv) => {
      if (inv.status !== 'approuve') return false;
      const hasMatchingAllocation = Array.isArray(inv.shareAllocations) && inv.shareAllocations.some(
        (alloc) => alloc.sector === cleanSector && alloc.operationId === operation.id && (alloc.shares || 0) > 0
      );
      const hasMatchingSubscription =
        confirmedSubInvestorIds.has(inv.id) || confirmedSubInvestorEmails.has(inv.email.trim().toLowerCase());
      return hasMatchingAllocation || hasMatchingSubscription;
    });

    if (eligible.length === 0) {
      return res.status(400).json({
        success: false,
        error: `Aucun investisseur approuvé n’est associé à la boutique « ${cleanSector} » pour l’opération « ${operation.title} ».`
      });
    }

    const eligibleWithShares = eligible.map((inv) => ({
      investor: inv,
      shares: computeInvestorSharesForOperation(inv, subscriptions, cleanSector, operation.id)
    }));
    const totalShares = eligibleWithShares.reduce((sum, entry) => sum + entry.shares, 0);

    let payouts: Array<{ investor: ServerInvestorUser; shares: number; amount: number }> = [];
    if (distributionMode === 'prorata_parts') {
      if (totalShares <= 0) {
        return res.status(400).json({
          success: false,
          error: 'Aucune part comptabilisée pour cette opération : impossible de calculer un prorata. Sélectionnez explicitement le mode égalitaire manuel ou vérifiez les parts attribuées.'
        });
      }
      // Deterministic largest-remainder integer split so sum(payouts) === parsedInvestorsAmount
      const rawAllocations = eligibleWithShares.map((entry, idx) => {
        const exact = (parsedInvestorsAmount as number) * entry.shares / totalShares;
        const floored = Math.floor(exact);
        return {
          idx,
          investor: entry.investor,
          shares: entry.shares,
          floored,
          remainder: exact - floored
        };
      });
      const distributedSoFar = rawAllocations.reduce((sum, a) => sum + a.floored, 0);
      let left = (parsedInvestorsAmount as number) - distributedSoFar;
      const orderedByRemainder = [...rawAllocations].sort((a, b) => {
        if (b.remainder !== a.remainder) return b.remainder - a.remainder;
        if (b.shares !== a.shares) return b.shares - a.shares;
        return a.investor.id.localeCompare(b.investor.id);
      });
      for (let i = 0; i < orderedByRemainder.length && left > 0; i += 1) {
        orderedByRemainder[i].floored += 1;
        left -= 1;
      }
      payouts = rawAllocations.map((a) => ({
        investor: a.investor,
        shares: a.shares,
        amount: a.floored
      }));
    } else {
      const equalAmount = Math.floor(parsedInvestorsAmount / eligible.length);
      if (equalAmount <= 0) {
        return res.status(400).json({ success: false, error: 'Montant par investisseur trop faible pour être réparti.' });
      }
      payouts = eligibleWithShares.map((entry) => ({
        investor: entry.investor,
        shares: entry.shares,
        amount: equalAmount
      }));
    }

    const totalDistributed = payouts.reduce((sum, p) => sum + p.amount, 0);
    if (totalDistributed <= 0) {
      return res.status(400).json({ success: false, error: 'Montant par investisseur trop faible pour être réparti.' });
    }
    const averageIndividualAmount = Math.floor(totalDistributed / payouts.length);

    const cleanPeriod = sanitizePlainText(period, { maxLength: 80 }) || 'Cycle en cours';
    const cleanNotes = sanitizePlainText(notes, { maxLength: 300 }) || 'Distribution directe des dividendes';
    const cleanProjectName = sanitizePlainText(projectName, { maxLength: 160 }) || operation.title;

    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit'
    })}`;

    const creditedRecipients: Array<{
      email: string;
      name: string;
      amount: number;
      newWalletBalance: number;
      totalDividendsEarned: number;
    }> = [];

    const distributionId = `dist-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

    for (const payout of payouts) {
      if (payout.amount <= 0) continue;
      const inv = payout.investor;
      const updatedInv = await updateInvestor<ServerInvestorUser>(inv.id, (current) => ({
        ...current,
        walletBalance: getRealInvestorBalance(current) + payout.amount,
        dividendsEarned: (current.dividendsEarned || 0) + payout.amount
      }));
      const validEmail = validateEmailInput(updatedInv?.email || inv.email);
      if (validEmail) {
        creditedRecipients.push({
          email: validEmail,
          name: sanitizePlainText(inv.firstName || inv.name, { maxLength: 100 }) || 'Investisseur',
          amount: payout.amount,
          newWalletBalance: updatedInv ? getRealInvestorBalance(updatedInv) : getRealInvestorBalance(inv) + payout.amount,
          totalDividendsEarned: updatedInv?.dividendsEarned ?? ((inv.dividendsEarned || 0) + payout.amount)
        });
      }
      await appendApplicationRecord('wallet-transactions', {
        id: `tx-dist-${Date.now()}-${inv.id.slice(0, 6)}`,
        distributionId,
        investorId: inv.id,
        investorEmail: inv.email,
        type: 'dividende',
        amount: payout.amount,
        date: formattedDate,
        method: `Dividendes ${cleanSector} — ${operation.title} (${distributionMode === 'prorata_parts' ? 'Prorata parts' : 'Égalitaire manuel'})`,
        status: 'completed',
        reference: `DIST-${cleanSector.slice(0, 4).toUpperCase()}-${Date.now().toString().slice(-4)}`,
        note: `${cleanNotes} (${cleanPeriod} • ${payout.shares} part(s))`
      } satisfies ServerWalletTransaction);
    }

    const publicPayouts: ServerProfitDistributionPayout[] = payouts.map((p) => ({
      investorId: p.investor.id,
      investorName: p.investor.name,
      shares: p.shares,
      amount: p.amount
    }));

    const distributionRecord: ServerProfitDistribution = {
      id: distributionId,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      projectName: cleanProjectName,
      sector: cleanSector,
      operationId: operation.id,
      operationTitle: operation.title,
      totalProfit: parsedTotalProfit,
      investorsAmount: parsedInvestorsAmount,
      companyAmount: parsedCompanyAmount,
      promoBonusAmount: resolvedPromoBonusAmount,
      investorsPercent: effectiveInvestorsPercent,
      companyPercent: effectiveCompanyPercent,
      promoBonusPercent: effectivePromoPercent,
      distributionMode,
      totalShares,
      individualAmount: averageIndividualAmount,
      eligibleCount: payouts.length,
      recipientIds: payouts.filter((p) => p.amount > 0).map((p) => p.investor.id),
      payouts: publicPayouts,
      period: cleanPeriod,
      notes: cleanNotes,
      distributedAt: now.toLocaleDateString('fr-FR'),
      distributedBy: admin.name
    };
    await appendApplicationRecord('profit-distributions', distributionRecord);

    // Record exact append-only ledger entry for each payout (no premature rounding)
    const ledgerNow = new Date().toISOString();
    for (const payout of payouts) {
      if (payout.amount <= 0) continue;
      await appendApplicationRecord('financial-ledger', {
        id: `led-dist-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        entryType: 'part_benefice',
        sector: cleanSector,
        operationId: operation.id,
        operationTitle: operation.title,
        investorId: payout.investor.id,
        investorEmail: payout.investor.email,
        investorName: payout.investor.name,
        amount: formatNumeric(parseNumeric(payout.amount)),
        investorSharePercent: formatNumeric(parseNumeric(effectiveInvestorsPercent)),
        ...(overrideAuthorized ? { overrideAuthorized: true, overrideReason } : {}),
        ...(idempotencyKey ? { idempotencyKey: `${idempotencyKey}:${payout.investor.id}` } : {}),
        instrumentType: 'participation',
        guaranteedReturn: false,
        note: `${cleanNotes} (${cleanPeriod} • ${payout.shares} part(s))`,
        createdAt: ledgerNow,
        createdBy: admin.name
      } satisfies FinancialLedgerEntry);
    }

    const overrideAuditNote = overrideAuthorized
      ? ` | DÉROGATION TAUX AUTORISÉE (${effectiveInvestorsPercent}% : ${overrideReason})`
      : '';
    await addServerAuditLog(
      admin.name,
      'profit_distribution',
      `Distribution (${distributionMode}, ${cleanSector} / ${operation.title}) — Total: ${parsedTotalProfit.toLocaleString('fr-FR')} FCFA | Associés: ${parsedInvestorsAmount.toLocaleString('fr-FR')} FCFA (${effectiveInvestorsPercent}%) | Gestion: ${parsedCompanyAmount.toLocaleString('fr-FR')} FCFA (${effectiveCompanyPercent}%) | Prime promo: ${resolvedPromoBonusAmount.toLocaleString('fr-FR')} FCFA (${effectivePromoPercent}%) | ${payouts.length} éligibles / ${totalShares} parts${overrideAuditNote}`,
      'wallet',
      distributionRecord.id
    );
    broadcastDataChanged('investors');
    broadcastDataChanged('fund-requests');
    broadcastDataChanged('profits');
    broadcastDataChanged('finance');

    const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
    const emailBatch = dispatchBatchEmailsInBackground(
      'profit-distribution',
      creditedRecipients,
      (recipient) =>
        sendInvestorProfitDistributionEmail({
          to: recipient.email,
          investorName: recipient.name,
          amountFcfa: recipient.amount,
          operationTitle: operation.title,
          sector: cleanSector,
          period: cleanPeriod,
          distributedAt: formattedDate,
          newWalletBalance: recipient.newWalletBalance,
          totalDividendsEarned: recipient.totalDividendsEarned,
          notes: cleanNotes,
          investorSpaceUrl: profileUrl
        })
    );

    return res.json({
      success: true,
      distribution: distributionRecord,
      eligibleCount: payouts.length,
      individualAmount: averageIndividualAmount,
      distributionMode,
      totalShares,
      payouts: publicPayouts,
      investorsShareTotal: parsedInvestorsAmount,
      companyShare: parsedCompanyAmount,
      promoBonusAmount: resolvedPromoBonusAmount,
      investorsPercent: effectiveInvestorsPercent,
      companyPercent: effectiveCompanyPercent,
      promoBonusPercent: effectivePromoPercent,
      emailNotificationQueued: emailBatch.queued,
      emailRecipientCount: emailBatch.total,
      ...(emailBatch.warning ? { emailWarning: emailBatch.warning } : {})
    });
  } finally {
    processingProfitDistributions.delete(lockKey);
  }
}));

app.delete('/api/admin/profit-distributions/:id', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_subscriptions');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const reason = sanitizePlainText(req.body?.reason ?? req.query?.reason, { maxLength: 300 }) || 'Suppression par administrateur';

  const existing = await readApplicationData<ServerProfitDistribution[]>('profit-distributions', []);
  const target = existing.find((item) => item.id === id);
  if (!target) return res.status(404).json({ success: false, error: 'Distribution introuvable.' });

  const deleted = await deleteApplicationRecord('profit-distributions', id);
  if (!deleted) {
    return res.status(404).json({ success: false, error: 'Distribution introuvable.' });
  }

  // Remove linked wallet dividend transactions and recalculate affected investor totals from real DB values
  const allTx = await readApplicationData<ServerWalletTransaction[]>('wallet-transactions', []);
  const payoutByInvestor = new Map<string, number>();
  if (Array.isArray(target.payouts)) {
    for (const p of target.payouts) {
      if (p?.investorId && Number.isSafeInteger(p.amount) && p.amount > 0) {
        payoutByInvestor.set(p.investorId, (payoutByInvestor.get(p.investorId) || 0) + p.amount);
      }
    }
  }

  const removedTxIds = new Set<string>();
  for (const tx of allTx) {
    if (tx.distributionId && tx.distributionId === target.id) {
      removedTxIds.add(tx.id);
    } else if (
      tx.type === 'dividende' &&
      tx.investorId &&
      payoutByInvestor.has(tx.investorId) &&
      tx.amount === payoutByInvestor.get(tx.investorId) &&
      typeof tx.note === 'string' &&
      target.period &&
      tx.note.includes(target.period)
    ) {
      removedTxIds.add(tx.id);
    }
  }
  for (const txId of removedTxIds) {
    await deleteApplicationRecord('wallet-transactions', txId);
  }

  const affectedDiffs: string[] = [];
  for (const [investorId, amountToRevert] of payoutByInvestor.entries()) {
    const inv = await findInvestorByIdentifier<ServerInvestorUser>(investorId);
    if (!inv) continue;
    const oldBalance = getRealInvestorBalance(inv);
    const oldDivs = inv.dividendsEarned || 0;
    const nextBalance = Math.max(0, oldBalance - amountToRevert);
    const nextDivs = Math.max(0, oldDivs - amountToRevert);
    await updateInvestor<ServerInvestorUser>(inv.id, (current) => ({
      ...current,
      walletBalance: nextBalance,
      dividendsEarned: nextDivs
    }));
    affectedDiffs.push(`${inv.email}: solde ${oldBalance} -> ${nextBalance} FCFA, dividendes ${oldDivs} -> ${nextDivs} FCFA`);
  }

  await deleteArchiveRecordsByEntityId(target.id, ['profit-distribution']);
  await addServerAuditLog(
    admin.name,
    'delete_profit_distribution',
    `Suppression distribution "${target.projectName}" (${target.investorsAmount} FCFA) | Motif: ${reason}${affectedDiffs.length > 0 ? ` | Recalcul: ${affectedDiffs.join(' ; ')}` : ''}`,
    'wallet',
    id
  );
  broadcastDataChanged('investors');
  broadcastDataChanged('profits');
  broadcastDataChanged('fund-requests');
  broadcastDataChanged('archives');
  return res.json({
    success: true,
    deletedId: target.id,
    removedTransactionsCount: removedTxIds.size,
    message: 'Distribution supprimée et totaux investisseurs recalculés immédiatement.'
  });
}));

// =========================================================================
// 3B. EXACT NUMERIC FINANCIAL MANAGEMENT, LOTS & CORRECTIVE LEDGER
// =========================================================================

const processingManualPayments = new Set<string>();
const ALLOWED_LEDGER_ENTRY_TYPES = new Set<FinancialLedgerEntryType>([
  'investissement',
  'resultat_operation',
  'part_benefice',
  'perte_capital',
  'retrait_anticipe',
  'paiement_manuel'
]);

app.get('/api/admin/finance/lots', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_funds', 'view_audit']);
  if (!admin) return;
  const lots = await readApplicationData<ProcurementLotRecord[]>('procurement-lots', []);
  return res.json({ success: true, lots, allowedBoutiques: ALLOWED_BOUTIQUE_SECTORS });
}));

app.post('/api/admin/finance/lots', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_funds']);
  if (!admin) return;

  const {
    lotCode,
    label,
    sector,
    operationId,
    operationTitle,
    quantity,
    unitPurchasePrice,
    transportCost,
    customsCost,
    otherCosts,
    coefficient,
    reason
  } = req.body || {};

  const strictSector = resolveStrictBoutiqueSector(sector);
  if (!strictSector) {
    return res.status(400).json({
      success: false,
      error: 'Boutique invalide. Uniquement Électronique, Informatique ou Électrotechnique.'
    });
  }
  const cleanLabel = sanitizePlainText(label, { maxLength: 160 });
  if (!cleanLabel) {
    return res.status(400).json({ success: false, error: 'Libellé du lot requis.' });
  }
  const cleanOperationId = validateSafeId(operationId, 100);
  if (!cleanOperationId) {
    return res.status(400).json({ success: false, error: 'Identifiant d’opération requis.' });
  }

  let calc;
  try {
    calc = calculateProcurementLot({
      quantity,
      unitPurchasePrice,
      transportCost,
      customsCost,
      otherCosts,
      coefficient
    });
  } catch (err) {
    const code = err instanceof FinancialRuleError ? err.code : 'INVALID_LOT';
    return res.status(400).json({
      success: false,
      code,
      error: err instanceof Error ? err.message : 'Calcul de lot invalide.'
    });
  }

  const nowIso = new Date().toISOString();
  const id = `lot-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const cleanLotCode = sanitizePlainText(lotCode, { maxLength: 60 }) || `LOT-${Date.now().toString().slice(-6)}`;
  const cleanReason = sanitizePlainText(reason, { maxLength: 240 }) || 'Création initiale du lot';
  const cleanOpTitle = sanitizePlainText(operationTitle, { maxLength: 160 }) || cleanOperationId;

  const initialSnapshot: CoefficientSnapshot = {
    version: 1,
    coefficient: calc.coefficient,
    unitLandedCost: calc.unitLandedCost,
    recommendedUnitPrice: calc.recommendedUnitPrice,
    expectedRevenue: calc.expectedRevenue,
    expectedGrossMargin: calc.expectedGrossMargin,
    changedAt: nowIso,
    changedBy: admin.name,
    reason: cleanReason
  };

  const lotRecord: ProcurementLotRecord = {
    id,
    lotCode: cleanLotCode,
    label: cleanLabel,
    sector: strictSector,
    operationId: cleanOperationId,
    operationTitle: cleanOpTitle,
    ...calc,
    coefficientHistory: [initialSnapshot],
    status: 'actif',
    createdAt: nowIso,
    createdBy: admin.name,
    updatedAt: nowIso,
    updatedBy: admin.name
  };

  await appendApplicationRecord('procurement-lots', lotRecord);
  await addServerAuditLog(
    admin.name,
    'finance_lot_created',
    `Lot ${cleanLotCode} (${strictSector} / ${cleanOperationId}) — Coût total: ${calc.totalLandedCost} | Coeff v1: ${calc.coefficient} | Prix unit. rec.: ${calc.recommendedUnitPrice}`,
    'operation',
    id
  );
  broadcastDataChanged('finance');
  return res.status(201).json({ success: true, lot: lotRecord });
}));

app.patch('/api/admin/finance/lots/:id', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_funds']);
  if (!admin) return;
  const id = validateSafeId(req.params.id, 100);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant de lot invalide.' });

  const {
    label,
    quantity,
    unitPurchasePrice,
    transportCost,
    customsCost,
    otherCosts,
    coefficient,
    status,
    reason
  } = req.body || {};

  const cleanReason = sanitizePlainText(reason, { maxLength: 240 }) || '';
  if (cleanReason.length < 4) {
    return res.status(400).json({
      success: false,
      error: 'Motif de mise à jour requis (min. 4 caractères) pour conserver l’historique du snapshot.'
    });
  }

  let ruleError: string | null = null;
  let nextSnapshotVersion = 0;
  let prevCoeff = '';
  let nextCoeff = '';

  const updated = await updateApplicationRecord<ProcurementLotRecord>('procurement-lots', id, (current) => {
    prevCoeff = current.coefficient;
    const nextQty = quantity !== undefined ? quantity : current.quantity;
    const nextUnitPrice = unitPurchasePrice !== undefined ? unitPurchasePrice : current.unitPurchasePrice;
    const nextTransport = transportCost !== undefined ? transportCost : current.transportCost;
    const nextCustoms = customsCost !== undefined ? customsCost : current.customsCost;
    const nextOther = otherCosts !== undefined ? otherCosts : current.otherCosts;
    const nextCoefficient = coefficient !== undefined ? coefficient : current.coefficient;

    let calc;
    try {
      calc = calculateProcurementLot({
        quantity: nextQty,
        unitPurchasePrice: nextUnitPrice,
        transportCost: nextTransport,
        customsCost: nextCustoms,
        otherCosts: nextOther,
        coefficient: nextCoefficient
      });
    } catch (err) {
      ruleError = err instanceof Error ? err.message : 'Calcul invalide.';
      return current;
    }

    const nowIso = new Date().toISOString();
    const prevHistory = Array.isArray(current.coefficientHistory) ? current.coefficientHistory : [];
    nextSnapshotVersion = prevHistory.length + 1;
    nextCoeff = calc.coefficient;

    const newSnapshot: CoefficientSnapshot = {
      version: nextSnapshotVersion,
      coefficient: calc.coefficient,
      unitLandedCost: calc.unitLandedCost,
      recommendedUnitPrice: calc.recommendedUnitPrice,
      expectedRevenue: calc.expectedRevenue,
      expectedGrossMargin: calc.expectedGrossMargin,
      changedAt: nowIso,
      changedBy: admin.name,
      reason: cleanReason
    };

    const nextStatus: 'actif' | 'cloture' =
      status === 'cloture' || status === 'actif' ? status : current.status;

    return {
      ...current,
      label: label !== undefined ? (sanitizePlainText(label, { maxLength: 160 }) || current.label) : current.label,
      ...calc,
      status: nextStatus,
      coefficientHistory: [...prevHistory, newSnapshot],
      updatedAt: nowIso,
      updatedBy: admin.name
    };
  });

  if (ruleError) {
    return res.status(400).json({ success: false, error: ruleError });
  }
  if (!updated) {
    return res.status(404).json({ success: false, error: 'Lot d’approvisionnement introuvable.' });
  }

  await addServerAuditLog(
    admin.name,
    'finance_lot_updated',
    `Lot ${updated.lotCode} mis à jour (snapshot v${nextSnapshotVersion}) — Coeff: ${prevCoeff} → ${nextCoeff} | Coût total: ${updated.totalLandedCost} | Motif: ${cleanReason}`,
    'operation',
    id
  );
  broadcastDataChanged('finance');
  return res.json({ success: true, lot: updated });
}));

app.delete('/api/admin/finance/lots/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_funds']);
  if (!admin) return;
  const id = validateSafeId(req.params.id, 100);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  await addServerAuditLog(
    admin.name,
    'blocked_delete_finance_lot',
    `Tentative de suppression bloquée sur le lot ${id} (clôture ou écriture corrective uniquement).`,
    'operation',
    id
  );
  return res.status(409).json({
    success: false,
    code: 'APPEND_ONLY_LOT',
    error: 'Suppression interdite sur un lot d’approvisionnement. Clôturez-le via PATCH (status: "cloture") ou passez une écriture corrective.'
  });
}));

app.get('/api/admin/finance/ledger', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_funds', 'view_audit']);
  if (!admin) return;
  const [entries, paymentValidations] = await Promise.all([
    readApplicationData<FinancialLedgerEntry[]>('financial-ledger', []),
    readApplicationData<ManualPaymentValidationRecord[]>('payment-validations', [])
  ]);
  return res.json({ success: true, entries, paymentValidations });
}));

app.post('/api/admin/finance/ledger', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_funds']);
  if (!admin) return;

  const {
    entryType,
    sector,
    operationId,
    operationTitle,
    investorId,
    investorEmail,
    investorName,
    amount,
    revenue,
    cogs,
    expenses,
    investorSharePercent,
    overrideAuthorized,
    overrideReason,
    idempotencyKey,
    note
  } = req.body || {};

  if (typeof entryType !== 'string' || !ALLOWED_LEDGER_ENTRY_TYPES.has(entryType as FinancialLedgerEntryType)) {
    return res.status(400).json({
      success: false,
      error: 'Type d’écriture invalide. Utilisez investissement, resultat_operation, part_benefice, perte_capital, retrait_anticipe ou paiement_manuel.'
    });
  }
  const typedEntry = entryType as FinancialLedgerEntryType;

  const strictSector = resolveStrictBoutiqueSector(sector);
  if (!strictSector) {
    return res.status(400).json({
      success: false,
      error: 'Boutique invalide. Uniquement Électronique, Informatique ou Électrotechnique.'
    });
  }

  const cleanOperationId = validateSafeId(operationId, 100);
  if (!cleanOperationId) {
    return res.status(400).json({ success: false, error: 'Identifiant d’opération requis.' });
  }

  let cleanIdempotencyKey: string | undefined;
  if (idempotencyKey !== undefined && idempotencyKey !== '') {
    const validKey = validateSafeId(idempotencyKey, 120);
    if (!validKey) {
      return res.status(400).json({ success: false, error: 'Clé d’idempotence invalide.' });
    }
    cleanIdempotencyKey = validKey;
    const existing = await readApplicationData<FinancialLedgerEntry[]>('financial-ledger', []);
    if (existing.some((e) => e.idempotencyKey === cleanIdempotencyKey)) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_IDEMPOTENCY_KEY',
        error: 'Cette écriture financière a déjà été enregistrée (clé d’idempotence existante).'
      });
    }
  }

  let canonicalAmount = '0';
  let extraFields: Partial<FinancialLedgerEntry> = {};
  const cleanOverrideReason = sanitizePlainText(overrideReason, { maxLength: 300 }) || '';
  const isOverride = Boolean(overrideAuthorized);

  try {
    if (typedEntry === 'resultat_operation') {
      const result = calculateOperationNetResult({ revenue, cogs, expenses });
      canonicalAmount = result.netResult;
      extraFields = {
        revenue: result.revenue,
        cogs: result.cogs,
        expenses: result.expenses
      };
    } else {
      const parsedAmount = parseNumeric(amount);
      if (parsedAmount === 0n) {
        return res.status(400).json({ success: false, error: 'Le montant doit être différent de 0.' });
      }
      if (typedEntry === 'investissement' || typedEntry === 'part_benefice' || typedEntry === 'paiement_manuel') {
        if (parsedAmount < 0n) {
          return res.status(400).json({ success: false, error: 'Le montant doit être strictement positif pour ce type d’écriture.' });
        }
      }
      canonicalAmount = formatNumeric(parsedAmount < 0n && (typedEntry === 'perte_capital' || typedEntry === 'retrait_anticipe') ? -parsedAmount : parsedAmount);

      if (typedEntry === 'part_benefice') {
        const ledgerRows = await readApplicationData<FinancialLedgerEntry[]>('financial-ledger', []);
        const opSummary = computeOperationFinancialSummaries(ledgerRows, []).find(
          (s) => s.operationId === cleanOperationId
        );
        const netToCheck = opSummary ? opSummary.netResult : '0';
        const pctRaw = investorSharePercent !== undefined && investorSharePercent !== '' ? investorSharePercent : '15';
        const rateCheck = validateInvestorShareRate({
          investorPercent: pctRaw,
          netResult: netToCheck,
          overrideAuthorized: isOverride,
          overrideReason: cleanOverrideReason
        });
        if (!rateCheck.ok) {
          return res.status(400).json({
            success: false,
            requiresOverrideAudit: rateCheck.requiresOverrideAudit,
            error: rateCheck.error
          });
        }
        extraFields = {
          investorSharePercent: rateCheck.rateDecimal,
          ...(isOverride ? { overrideAuthorized: true, overrideReason: cleanOverrideReason } : {})
        };
      }

      if (typedEntry === 'perte_capital' && (investorId || investorEmail)) {
        const ledgerRows = await readApplicationData<FinancialLedgerEntry[]>('financial-ledger', []);
        const investorSummaries = computeInvestorCumulativeSummaries(ledgerRows);
        const key = String(investorId || investorEmail).toLowerCase();
        const inv = investorSummaries.find((s) => s.key === key);
        const lossCheck = calculateLossAllocationToCapital({
          capitalInvested: inv ? inv.capitalInvested : '0',
          cumulativeLosses: inv ? inv.cumulativeLosses : '0',
          newLoss: canonicalAmount
        });
        extraFields = {
          note: `${sanitizePlainText(note, { maxLength: 240 }) || 'Imputation perte au capital restant'} (Capital restant: ${lossCheck.remainingCapital})`
        };
      }
    }
  } catch (err) {
    return res.status(400).json({
      success: false,
      code: err instanceof FinancialRuleError ? err.code : 'INVALID_NUMERIC',
      error: err instanceof Error ? err.message : 'Montant invalide.'
    });
  }

  const nowIso = new Date().toISOString();
  const id = `led-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const cleanNote = extraFields.note || sanitizePlainText(note, { maxLength: 300 }) || typedEntry;
  const cleanEmail = investorEmail ? validateEmailInput(investorEmail) || undefined : undefined;
  const entry: FinancialLedgerEntry = {
    id,
    entryType: typedEntry,
    sector: strictSector,
    operationId: cleanOperationId,
    operationTitle: sanitizePlainText(operationTitle, { maxLength: 160 }) || cleanOperationId,
    ...(investorId ? { investorId: validateSafeId(investorId, 100) || undefined } : {}),
    ...(cleanEmail ? { investorEmail: cleanEmail } : {}),
    ...(investorName ? { investorName: sanitizePlainText(investorName, { maxLength: 120 }) || undefined } : {}),
    amount: canonicalAmount,
    ...extraFields,
    ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
    instrumentType: INVESTMENT_INSTRUMENT_META.instrumentType,
    guaranteedReturn: INVESTMENT_INSTRUMENT_META.guaranteedReturn,
    note: cleanNote,
    createdAt: nowIso,
    createdBy: admin.name
  };

  await appendApplicationRecord('financial-ledger', entry);
  await addServerAuditLog(
    admin.name,
    `finance_${typedEntry}`,
    `Écriture ${typedEntry} (${strictSector} / ${cleanOperationId}) — Montant exact: ${canonicalAmount}${isOverride ? ` | Dérogation: ${cleanOverrideReason}` : ''} | ${cleanNote}`,
    'wallet',
    id
  );
  broadcastDataChanged('finance');
  return res.status(201).json({ success: true, entry });
}));

app.post('/api/admin/finance/ledger/:id/corrective', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_funds']);
  if (!admin) return;
  const targetId = validateSafeId(req.params.id, 120);
  if (!targetId) return res.status(400).json({ success: false, error: 'Identifiant d’écriture cible invalide.' });

  const entries = await readApplicationData<FinancialLedgerEntry[]>('financial-ledger', []);
  const target = entries.find((e) => e.id === targetId);
  if (!target) {
    return res.status(404).json({ success: false, error: 'Écriture financière cible introuvable.' });
  }

  const cleanReason = sanitizePlainText(req.body?.reason, { maxLength: 300 }) || '';
  if (cleanReason.length < 5) {
    return res.status(400).json({
      success: false,
      error: 'Motif d’écriture corrective requis (min. 5 caractères).'
    });
  }

  let signedAmount: string;
  try {
    const parsed = parseNumeric(req.body?.amount);
    if (parsed === 0n) {
      return res.status(400).json({ success: false, error: 'Le montant correctif doit être différent de 0.' });
    }
    signedAmount = formatNumeric(parsed);
  } catch (err) {
    return res.status(400).json({
      success: false,
      error: err instanceof Error ? err.message : 'Montant correctif invalide.'
    });
  }

  const nowIso = new Date().toISOString();
  const id = `led-corr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const correctiveEntry: FinancialLedgerEntry = {
    id,
    entryType: 'correctif',
    sector: target.sector,
    operationId: target.operationId,
    operationTitle: target.operationTitle,
    ...(target.investorId ? { investorId: target.investorId } : {}),
    ...(target.investorEmail ? { investorEmail: target.investorEmail } : {}),
    ...(target.investorName ? { investorName: target.investorName } : {}),
    amount: signedAmount,
    correctsEntryId: target.id,
    instrumentType: 'participation',
    guaranteedReturn: false,
    note: `Correctif sur ${target.id} : ${cleanReason}`,
    createdAt: nowIso,
    createdBy: admin.name
  };

  await appendApplicationRecord('financial-ledger', correctiveEntry);
  await addServerAuditLog(
    admin.name,
    'finance_corrective_entry',
    `Écriture corrective ${id} sur ${target.id} (${target.sector} / ${target.operationId}) — Ajustement: ${signedAmount} | Motif: ${cleanReason}`,
    'wallet',
    id
  );
  broadcastDataChanged('finance');
  return res.status(201).json({ success: true, entry: correctiveEntry });
}));

app.post('/api/admin/finance/payments/validate', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_funds', 'manage_subscriptions', 'manage_operations']);
  if (!admin) return;

  const rawKey = req.get('X-Idempotency-Key') ?? req.body?.idempotencyKey;
  const idempotencyKey = validateSafeId(rawKey, 120);
  if (!idempotencyKey) {
    return res.status(400).json({
      success: false,
      error: 'Clé d’idempotence obligatoire pour toute validation manuelle de paiement.'
    });
  }

  if (processingManualPayments.has(idempotencyKey)) {
    return res.status(409).json({
      success: false,
      code: 'PAYMENT_VALIDATION_IN_PROGRESS',
      error: 'Validation déjà en cours pour cette clé d’idempotence.'
    });
  }

  processingManualPayments.add(idempotencyKey);
  try {
    const existingValidations = await readApplicationData<ManualPaymentValidationRecord[]>('payment-validations', []);
    const duplicate = existingValidations.find((v) => v.idempotencyKey === idempotencyKey);
    if (duplicate) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_PAYMENT_VALIDATION',
        error: 'Ce paiement a déjà été validé (idempotence garantie).',
        validation: duplicate
      });
    }

    const strictSector = resolveStrictBoutiqueSector(req.body?.sector);
    if (!strictSector) {
      return res.status(400).json({
        success: false,
        error: 'Boutique invalide. Uniquement Électronique, Informatique ou Électrotechnique.'
      });
    }
    const cleanOperationId = validateSafeId(req.body?.operationId, 100);
    if (!cleanOperationId) {
      return res.status(400).json({ success: false, error: 'Identifiant d’opération requis.' });
    }
    const cleanReference = sanitizePlainText(req.body?.reference, { maxLength: 100 });
    if (!cleanReference) {
      return res.status(400).json({ success: false, error: 'Référence de paiement requise.' });
    }

    let exactAmount: string;
    try {
      const parsed = parseNumeric(req.body?.amount);
      if (parsed <= 0n) {
        return res.status(400).json({ success: false, error: 'Le montant validé doit être strictement positif.' });
      }
      exactAmount = formatNumeric(parsed);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err instanceof Error ? err.message : 'Montant invalide.'
      });
    }

    const cleanMethod = sanitizePlainText(req.body?.method, { maxLength: 80 }) || 'Validation manuelle';
    const cleanNote = sanitizePlainText(req.body?.note, { maxLength: 260 }) || 'Paiement validé manuellement';
    const cleanEmail = req.body?.investorEmail ? validateEmailInput(req.body.investorEmail) || undefined : undefined;
    const cleanInvestorId = req.body?.investorId ? validateSafeId(req.body.investorId, 100) || undefined : undefined;
    const cleanInvestorName = req.body?.investorName ? sanitizePlainText(req.body.investorName, { maxLength: 120 }) || undefined : undefined;
    const nowIso = new Date().toISOString();

    const ledgerEntryId = `led-pay-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const ledgerEntry: FinancialLedgerEntry = {
      id: ledgerEntryId,
      entryType: 'paiement_manuel',
      sector: strictSector,
      operationId: cleanOperationId,
      ...(cleanInvestorId ? { investorId: cleanInvestorId } : {}),
      ...(cleanEmail ? { investorEmail: cleanEmail } : {}),
      ...(cleanInvestorName ? { investorName: cleanInvestorName } : {}),
      amount: exactAmount,
      idempotencyKey,
      instrumentType: 'participation',
      guaranteedReturn: false,
      note: `${cleanReference} · ${cleanMethod} — ${cleanNote}`,
      createdAt: nowIso,
      createdBy: admin.name
    };

    const validationRecord: ManualPaymentValidationRecord = {
      id: `payval-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      idempotencyKey,
      reference: cleanReference,
      sector: strictSector,
      operationId: cleanOperationId,
      ...(cleanInvestorId ? { investorId: cleanInvestorId } : {}),
      ...(cleanEmail ? { investorEmail: cleanEmail } : {}),
      ...(cleanInvestorName ? { investorName: cleanInvestorName } : {}),
      amount: exactAmount,
      method: cleanMethod,
      note: cleanNote,
      ledgerEntryId,
      validatedAt: nowIso,
      validatedBy: admin.name
    };

    await appendApplicationRecord('financial-ledger', ledgerEntry);
    await appendApplicationRecord('payment-validations', validationRecord);
    await addServerAuditLog(
      admin.name,
      'finance_manual_payment_validated',
      `Paiement manuel validé (${cleanReference}, clé=${idempotencyKey}) — ${strictSector} / ${cleanOperationId} — Montant exact: ${exactAmount}`,
      'wallet',
      validationRecord.id
    );
    broadcastDataChanged('finance');
    return res.status(201).json({ success: true, validation: validationRecord, entry: ledgerEntry });
  } finally {
    processingManualPayments.delete(idempotencyKey);
  }
}));

app.get('/api/admin/finance/summary', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_funds', 'view_audit']);
  if (!admin) return;
  const [lots, entries, paymentValidations] = await Promise.all([
    readApplicationData<ProcurementLotRecord[]>('procurement-lots', []),
    readApplicationData<FinancialLedgerEntry[]>('financial-ledger', []),
    readApplicationData<ManualPaymentValidationRecord[]>('payment-validations', [])
  ]);

  const operationSummaries = computeOperationFinancialSummaries(entries, lots);
  const investorSummaries = computeInvestorCumulativeSummaries(entries);

  return res.json({
    success: true,
    rules: {
      minInvestorSharePercent: DEFAULT_INVESTOR_SHARE_MIN_PERCENT,
      maxInvestorSharePercent: DEFAULT_INVESTOR_SHARE_MAX_PERCENT,
      allowedBoutiqueDomains: ALLOWED_BOUTIQUE_DOMAINS,
      allowedBoutiqueSectors: ALLOWED_BOUTIQUE_SECTORS,
      instrumentType: INVESTMENT_INSTRUMENT_META.instrumentType,
      guaranteedReturn: INVESTMENT_INSTRUMENT_META.guaranteedReturn
    },
    counts: {
      lotsCount: lots.length,
      ledgerCount: entries.length,
      validationsCount: paymentValidations.length
    },
    operationSummaries,
    investorSummaries
  });
}));

app.delete('/api/admin/clause-acceptances/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_investors']);
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const deleted = await deleteApplicationRecord('clause-acceptances', id);
  if (!deleted) {
    return res.status(404).json({ success: false, error: 'Acceptation de clause introuvable.' });
  }
  await deleteArchiveRecordsByEntityId(id, ['clause-acceptance']);
  await addServerAuditLog(admin.name, 'delete_clause_acceptance', `Suppression définitive de la clause acceptée ${id}`, 'operation', id);
  broadcastDataChanged('clause-acceptances');
  broadcastDataChanged('archives');
  return res.json({ success: true, deletedId: id, message: 'Acceptation de clause supprimée définitivement.' });
}));

// =========================================================================
// 4. STRICT SERVER-SIDE SHARE PURCHASE VALIDATION
// =========================================================================

app.get('/api/investor/clause-acceptances', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const sessionInvestor = await getAuthenticatedInvestor(req);
  if (!sessionInvestor) {
    return res.status(401).json({ success: false, error: 'Authentification investisseur requise.' });
  }
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(sessionInvestor.id);
  if (!investor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }
  const acceptances = await readJson<InvestorClauseAcceptance[]>(CLAUSE_ACCEPTANCES_FILE, []);
  return res.json({
    success: true,
    acceptances: acceptances.filter((entry) => matchesInvestorClauseAcceptance(investor, entry))
  });
}));

app.post('/api/investor/clause-acceptances', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const { operationId, offerId, accepted } = req.body || {};
  const sessionInvestor = await getAuthenticatedInvestor(req);
  if (!sessionInvestor) {
    return res.status(401).json({ success: false, error: 'Vous devez vous connecter pour valider la clause.' });
  }
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(sessionInvestor.id);
  if (!investor) {
    return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
  }
  if (investor.status !== 'approuve') {
    return res.status(403).json({
      success: false,
      error: 'Seuls les comptes investisseurs approuvés peuvent accepter la clause et souscrire des parts.'
    });
  }
  if (accepted !== true) {
    return res.status(400).json({
      success: false,
      error: 'Vous devez cocher la case d’acceptation de la clause d’investissement.'
    });
  }
  const cleanOperationId = validateSafeId(operationId);
  if (!cleanOperationId) {
    return res.status(400).json({ success: false, error: 'Identifiant d’opération invalide.' });
  }

  const config = await loadConfig();
  if (config.isInvestmentsOpen === false) {
    return res.status(403).json({
      success: false,
      investmentsClosed: true,
      error: 'Les investissements sont actuellement fermés par l’administrateur.'
    });
  }

  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const operation = operations.find((op) => op.id === cleanOperationId);
  if (!operation || operation.isPublished === false) {
    return res.status(404).json({
      success: false,
      error: 'Opération introuvable ou non publiée.'
    });
  }
  if (operation.offerStatus === 'Fermé' || operation.offerStatus === 'Suspendu') {
    return res.status(400).json({
      success: false,
      error: 'Cette opération de financement est clôturée ou suspendue.'
    });
  }

  const cleanOfferId = offerId ? validateSafeId(offerId) : undefined;
  const offer = cleanOfferId
    ? (operation.offers || []).find((o) => o.id === cleanOfferId)
    : (operation.offers || [])[0];

  if (!hasValidOperationClause(operation, offer)) {
    return res.status(400).json({
      success: false,
      error: 'Aucune clause contractuelle valide n’est définie pour cette opération.'
    });
  }

  const clauseDigest = computeOperationClauseDigest(operation, offer);
  const acceptances = await readJson<InvestorClauseAcceptance[]>(CLAUSE_ACCEPTANCES_FILE, []);
  const existing = acceptances.find(
    (entry) =>
      entry.operationId === operation.id &&
      entry.clauseDigest === clauseDigest &&
      matchesInvestorClauseAcceptance(investor, entry)
  );
  if (existing) {
    return res.json({ success: true, acceptance: existing });
  }

  const acceptance: InvestorClauseAcceptance = {
    id: `clause-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    investorId: investor.id,
    investorEmail: investor.email,
    operationId: operation.id,
    ...(offer?.id ? { offerId: offer.id } : {}),
    clauseDigest,
    acceptedAt: new Date().toISOString(),
    clauseTitle: operation.title
  };

  acceptances.unshift(acceptance);
  await writeJson(CLAUSE_ACCEPTANCES_FILE, acceptances);
  broadcastDataChanged('clause-acceptances');

  await addServerAuditLog(
    investor.name,
    'accept_investment_clause',
    `Acceptation horodatée de la clause d'investissement pour "${operation.title}"`,
    'operation',
    operation.id
  );

  return res.status(201).json({ success: true, acceptance });
}));

app.post('/api/investor/subscribe-shares', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const { operationId, offerId, sharesCount, useWalletBalance } = req.body || {};
  const sessionInvestor = await getAuthenticatedInvestor(req);
  if (!sessionInvestor) {
    return res.status(401).json({ success: false, error: 'Vous devez vous connecter pour souscrire des parts.' });
  }
  const cleanOperationId = validateSafeId(operationId);
  if (!cleanOperationId) {
    return res.status(400).json({ success: false, error: 'Identifiant d’opération invalide.' });
  }
  const rawIdempotencyKey = req.get('X-Idempotency-Key') ?? req.body?.idempotencyKey;
  let idempotencyKey: string | undefined;
  if (rawIdempotencyKey !== undefined) {
    const validKey = validateSafeId(rawIdempotencyKey, 120);
    if (!validKey) {
      return res.status(400).json({ success: false, error: 'Clé d’idempotence invalide.' });
    }
    idempotencyKey = validKey;
  }

  const subLockKey = `${sessionInvestor.id}:${cleanOperationId}:${idempotencyKey || 'active'}`;
  if (processingShareSubscribes.has(subLockKey)) {
    return res.status(409).json({ success: false, error: 'Votre souscription est déjà en cours d’enregistrement.' });
  }
  processingShareSubscribes.add(subLockKey);

  try {
    const investor = await findInvestorByIdentifier<ServerInvestorUser>(sessionInvestor.id);
    if (!investor) {
      return res.status(404).json({
        success: false,
        error: 'Accès refusé : Aucun compte investisseur trouvé. Vous devez obligatoirement posséder un compte pour acheter des parts.'
      });
    }

    if (investor.status !== 'approuve') {
      return res.status(403).json({
        success: false,
        error: `Accès refusé : Votre compte investisseur a le statut "${investor.status}". Seuls les comptes approuvés et validés par l’administrateur peuvent acheter des parts.`
      });
    }

    const config = await loadConfig();
    if (config.isInvestmentsOpen === false) {
      return res.status(403).json({
        success: false,
        investmentsClosed: true,
        error: 'Les investissements sont actuellement fermés par l’administrateur.'
      });
    }

    const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
    const operation = operations.find((op) => op.id === cleanOperationId);

    if (!operation || operation.isPublished === false) {
      return res.status(400).json({
        success: false,
        error: 'Opération invalide : L’opération de financement sélectionnée n’existe pas ou n’est pas publiée par l’administrateur.'
      });
    }

    if (operation.offerStatus === 'Fermé' || operation.offerStatus === 'Suspendu') {
      return res.status(400).json({
        success: false,
        error: 'Cette opération de financement est actuellement clôturée ou suspendue.'
      });
    }

    let offer: InvestmentOffer | undefined = (operation.offers || []).find((o) => o.id === offerId);
    if (!offer) {
      offer = (operation.offers || []).find((o) => o.isOpen !== false && o.isPublished !== false) || operation.offers?.[0];
    }
    if (!offer) {
      offer = {
        id: `off-${operation.id}-std`,
        ref: `OFF-${operation.id.slice(-4)}`,
        title: `Parts Ordinaires - ${operation.title}`,
        category: operation.category || operation.sector || 'Électronique',
        sharePrice: Number(operation.sharePrice) || Number((operation.offers || [])[0]?.sharePrice) || 0,
        yield: operation.yield || '15% à 18%',
        yieldType: 'Dividendes directs annuels',
        duration: operation.duration || '12 Mois',
        risk: 'Faible',
        description: `Souscription aux parts pour ${operation.title}`,
        isOpen: true,
        isPublished: true
      };
    }

    if (!hasValidOperationClause(operation, offer)) {
      return res.status(400).json({
        success: false,
        error: 'Cette opération ne dispose pas encore d’une clause d’investissement validée par l’administration.'
      });
    }

    const requiredDigest = computeOperationClauseDigest(operation, offer);
    const clauseAcceptances = await readJson<InvestorClauseAcceptance[]>(CLAUSE_ACCEPTANCES_FILE, []);
    const hasAcceptedClause = clauseAcceptances.some(
      (entry) =>
        entry.operationId === operation.id &&
        entry.clauseDigest === requiredDigest &&
        matchesInvestorClauseAcceptance(investor, entry)
    );
    if (!hasAcceptedClause) {
      return res.status(403).json({
        success: false,
        clauseRequired: true,
        error: 'Vous devez lire et accepter les termes de la clause d’investissement avant de souscrire des parts.'
      });
    }

    const count = validateSafePositiveInt(sharesCount, { min: 1, max: 100_000 });
    if (count === null) {
      return res.status(400).json({
        success: false,
        error: 'Le nombre de parts doit être un entier compris entre 1 et 100 000.'
      });
    }

    const sharePrice = Number(operation.sharePrice) || Number(offer.sharePrice);
    if (!Number.isSafeInteger(sharePrice) || sharePrice <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Le prix unitaire de cette opération n’est pas défini. Contactez l’administrateur.'
      });
    }
    const existingSubs = await readJson<ShareSubscription[]>(SUBSCRIPTIONS_FILE, []);
    if (idempotencyKey) {
      const duplicateSub = existingSubs.find(
        (sub) => sub.idempotencyKey === idempotencyKey && sub.investorId === investor.id
      );
      if (duplicateSub) {
        return res.status(200).json({
          success: true,
          duplicate: true,
          message: 'Cette souscription a déjà été enregistrée.',
          subscription: duplicateSub
        });
      }
    }

    if (!await reserveOperationShares(operation.id, count)) {
      return res.status(409).json({
        success: false,
        error: 'Le nombre de parts demandé dépasse le quota encore disponible pour cette opération.'
      });
    }
    const totalAmount = count * sharePrice;
    if (!Number.isSafeInteger(totalAmount)) {
      await releaseOperationShares(operation.id, count);
      return res.status(400).json({ success: false, error: 'Le montant total de la souscription est invalide.' });
    }

    let paidFromWallet = false;
    if (useWalletBalance === true) {
      try {
        const debitRes = await adjustInvestorWalletBalance<ServerInvestorUser>(investor.id, -totalAmount);
        if (!debitRes) {
          await releaseOperationShares(operation.id, count);
          return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
        }
        paidFromWallet = true;
      } catch (error) {
        await releaseOperationShares(operation.id, count);
        if (error instanceof InsufficientBalanceError) {
          return res.status(400).json({
            success: false,
            error: `Solde du portefeuille insuffisant pour cet achat : ${error.message}`
          });
        }
        throw error;
      }
    }

    const subId = `SUB-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const opSector: BoutiqueSector =
      operation.sector && VALID_BOUTIQUE_SECTORS.has(operation.sector)
        ? operation.sector
        : 'Électronique';

    const newSub: ShareSubscription = {
      id: subId,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      investorId: investor.id,
      investorName: investor.name,
      investorEmail: investor.email,
      investorPhone: investor.phone,
      operationId: operation.id,
      operationTitle: operation.title,
      offerId: offer.id,
      offerTitle: offer.title,
      shares: count,
      sharePrice,
      totalAmount,
      status: paidFromWallet ? 'paid_and_issued' : 'pending_admin',
      sharesCredited: paidFromWallet,
      requestedAt: `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`,
      ...(paidFromWallet ? { paidAt: new Date().toLocaleDateString('fr-FR'), paymentMethod: 'Portefeuille Investisseur' } : {})
    };

    if (paidFromWallet) {
      const updatedInvestor = await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
        ...current,
        sharesCount: (current.sharesCount || 0) + count,
        totalInvested: (current.totalInvested || 0) + totalAmount,
        shareAllocations: mergeInvestorShareAllocation(
          current.shareAllocations,
          opSector,
          operation.id,
          operation.title,
          count,
          totalAmount
        )
      }));
      if (!updatedInvestor) {
        await adjustInvestorWalletBalance<ServerInvestorUser>(investor.id, totalAmount).catch(() => {});
        await releaseOperationShares(operation.id, count);
        return res.status(404).json({ success: false, error: 'Compte investisseur introuvable.' });
      }
      await appendApplicationRecord('wallet-transactions', {
        id: `tx-sub-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        investorId: investor.id,
        investorEmail: investor.email,
        type: 'achat_parts',
        amount: totalAmount,
        date: newSub.requestedAt,
        method: `Portefeuille Investisseur (${opSector})`,
        status: 'completed',
        reference: subId,
        note: `Achat de ${count} part(s) sur ${operation.title}`
      } satisfies ServerWalletTransaction);
    }

    if (paidFromWallet) {
      operation.collectedAmount = (operation.collectedAmount || 0) + totalAmount;
      operation.investorsCount = (operation.investorsCount || 0) + 1;
    }
    operation.subscribedShares = (operation.subscribedShares || 0) + count;
    if (operation.targetAmount && operation.targetAmount > 0) {
      operation.percent = Math.min(100, Math.round((operation.collectedAmount / operation.targetAmount) * 100));
    }
    const subs = existingSubs;
    subs.unshift(newSub);
    try {
      await writeJson(SUBSCRIPTIONS_FILE, subs);
      await writeJson(OPERATIONS_FILE, operations);
    } catch (error) {
      console.error('Échec de persistance de la souscription :', error);
      await writeJson(SUBSCRIPTIONS_FILE, subs.filter((subscription) => subscription.id !== subId));
      if (paidFromWallet) {
        await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
          ...current,
          sharesCount: Math.max(0, (current.sharesCount || 0) - count),
          totalInvested: Math.max(0, (current.totalInvested || 0) - totalAmount),
          shareAllocations: mergeInvestorShareAllocation(
            current.shareAllocations,
            opSector,
            operation.id,
            operation.title,
            -count,
            -totalAmount
          )
        }));
        await adjustInvestorWalletBalance<ServerInvestorUser>(investor.id, totalAmount).catch(() => {});
      }
      await releaseOperationShares(operation.id, count);
      return res.status(500).json({ success: false, error: 'La souscription n’a pas pu être enregistrée.' });
    }
    broadcastDataChanged('investors');
    broadcastDataChanged('subscriptions');
    broadcastDataChanged('operations');

    await addServerAuditLog(
      investor.name,
      'subscribe_shares',
      `Souscription de ${count} parts (${totalAmount.toLocaleString('fr-FR')} FCFA) pour "${operation.title}" - ${offer.title}`,
      'subscription',
      subId
    );

    try {
      broadcastPresenceUpdate();
    } catch {}

    return res.status(201).json({
      success: true,
      message: paidFromWallet
        ? 'Souscription confirmée et débitée de votre portefeuille avec succès.'
        : 'Demande de souscription enregistrée avec succès. En attente de validation administrative.',
      subscription: newSub
    });
  } finally {
    processingShareSubscribes.delete(subLockKey);
  }
}));

// =========================================================================
// 5. PUBLIC APIS (OPERATIONS, ACTIVITIES, DOCUMENTS - STRICTLY PUBLISHED ONLY)
// =========================================================================

app.get('/api/operations', publicCatalogRateLimiter, asyncRoute(async (_req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const inventories = new Map((await listOperationInventories()).map((item) => [item.operationId, item]));
  // Filter strictly published operations and published offers
  const publishedOps = operations
    .filter((op) => op.isPublished)
    .map((op) => ({
      ...op,
      availableShares: inventories.get(op.id)?.totalShares ?? op.availableShares,
      subscribedShares: inventories.get(op.id)?.committedShares ?? op.subscribedShares ?? 0,
      clauseDigest: computeOperationClauseDigest(op),
      offers: (op.offers || []).filter((o) => o.isPublished)
    }));
  res.json({ operations: publishedOps });
}));

app.get('/api/activities', publicCatalogRateLimiter, asyncRoute(async (_req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const acts = await readJson<InvestorActivity[]>(ACTIVITIES_FILE, []);
  const published = acts.filter((a) => a.isPublished !== false);
  res.json({ activities: published });
}));

app.get('/api/documents', publicCatalogRateLimiter, asyncRoute(async (_req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const docs = await readJson<InvestorDocument[]>(DOCUMENTS_FILE, []);
  const published = docs.filter((d) => d.isPublished !== false);
  res.json({ documents: published });
}));

// =========================================================================
// 6. ADMIN APIS (FULL CRUD & CONTROL OVER ALL ENTITIES)
// =========================================================================

// Operations CRUD
function normalizeOperationLookupToken(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

function slugifyOperationLookupToken(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function findOperationIndexByIdentifier(
  operations: InvestmentOperation[],
  rawId: string,
  bodyRef?: unknown,
  bodyTitle?: unknown
): number {
  const idClean = rawId.trim();
  const exactIdx = operations.findIndex((op) => op.id === idClean);
  if (exactIdx >= 0) return exactIdx;

  const idNorm = normalizeOperationLookupToken(idClean);
  const refNorm = normalizeOperationLookupToken(bodyRef);
  if (idNorm || refNorm) {
    const refIdx = operations.findIndex((op) => {
      const opRef = normalizeOperationLookupToken((op as InvestmentOperation & { reference?: string }).ref || (op as InvestmentOperation & { reference?: string }).reference);
      return Boolean(opRef && ((idNorm && opRef === idNorm) || (refNorm && opRef === refNorm)));
    });
    if (refIdx >= 0) return refIdx;
  }

  const slugFromId = slugifyOperationLookupToken(idClean);
  const slugFromTitle = slugifyOperationLookupToken(bodyTitle);
  const candidateSlug = slugFromId || slugFromTitle;
  if (candidateSlug && candidateSlug.length >= 4) {
    const matches = operations
      .map((op, index) => ({ index, slug: slugifyOperationLookupToken(op.title) }))
      .filter((entry) => entry.slug && entry.slug === candidateSlug);
    if (matches.length === 1) return matches[0].index;
  }

  return -1;
}

function parseOperationFlexInt(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[\s\u00A0\u202F]/g, '').replace(/,/g, '.');
    if (!cleaned) return NaN;
    return Number(cleaned);
  }
  return Number(raw);
}

app.get('/api/admin/operations', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_operations', 'manage_subscriptions', 'manage_investors']);
  if (!admin) return;
  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const inventories = new Map((await listOperationInventories()).map((item) => [item.operationId, item]));
  res.json({
    operations: operations.map((operation) => ({
      ...operation,
      availableShares: inventories.get(operation.id)?.totalShares ?? operation.availableShares,
      subscribedShares: inventories.get(operation.id)?.committedShares ?? operation.subscribedShares ?? 0,
      clauseDigest: computeOperationClauseDigest(operation)
    }))
  });
}));

app.post('/api/admin/operations', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_operations');
  if (!admin) return;
  const body = req.body || {};
  const cleanTitle = sanitizePlainText(body.title, { minLength: 1, maxLength: OPERATION_FIELD_LIMITS.title, required: true });
  if (!cleanTitle) {
    return res.status(400).json({ success: false, error: `Titre de l’opération requis (max ${OPERATION_FIELD_LIMITS.title} caractères).` });
  }
  const cleanSector = body.sector !== undefined ? sanitizePlainText(body.sector, { maxLength: OPERATION_FIELD_LIMITS.sector }) : undefined;
  const cleanCategory = body.category !== undefined ? sanitizePlainText(body.category, { maxLength: OPERATION_FIELD_LIMITS.category }) : undefined;
  const cleanObjective = body.objective !== undefined ? sanitizePlainText(body.objective, { maxLength: OPERATION_FIELD_LIMITS.objective, allowNewlines: true }) : undefined;
  const cleanDescription = body.description !== undefined ? sanitizePlainText(body.description, { maxLength: OPERATION_FIELD_LIMITS.description, allowNewlines: true }) : undefined;
  const cleanYieldStr = body.yieldStr !== undefined ? sanitizePlainText(body.yieldStr, { maxLength: OPERATION_FIELD_LIMITS.yield }) : undefined;
  const cleanDuration = body.duration !== undefined ? sanitizePlainText(body.duration, { maxLength: OPERATION_FIELD_LIMITS.duration }) : undefined;
  const cleanDistribution = body.distribution !== undefined ? sanitizePlainText(body.distribution, { maxLength: OPERATION_FIELD_LIMITS.distribution }) : undefined;
  const cleanConditions = body.conditions !== undefined ? sanitizePlainText(body.conditions, { maxLength: OPERATION_FIELD_LIMITS.conditions, allowNewlines: true }) : undefined;
  const rawClauseText = typeof body.contractClauseText === 'string'
    ? body.contractClauseText
    : Array.isArray(body.offers) && typeof body.offers[0]?.contractClauseText === 'string'
      ? body.offers[0].contractClauseText
      : '';
  const rawClausePdfUrl = typeof body.contractClausePdfUrl === 'string'
    ? body.contractClausePdfUrl
    : Array.isArray(body.offers) && typeof body.offers[0]?.contractClausePdfUrl === 'string'
      ? body.offers[0].contractClausePdfUrl
      : '';
  const rawClausePdfName = typeof body.contractClausePdfName === 'string'
    ? body.contractClausePdfName
    : Array.isArray(body.offers) && typeof body.offers[0]?.contractClausePdfName === 'string'
      ? body.offers[0].contractClausePdfName
      : '';
  const cleanClauseText = rawClauseText
    ? sanitizePlainText(rawClauseText, { maxLength: OPERATION_FIELD_LIMITS.contractClauseText, allowNewlines: true })
    : '';
  const cleanClausePdfUrl = rawClausePdfUrl.trim() ? validateSafeUrlOrPath(rawClausePdfUrl) : '';
  const cleanClausePdfName = rawClausePdfName
    ? sanitizePlainText(rawClausePdfName, { maxLength: OPERATION_FIELD_LIMITS.contractClausePdfName })
    : '';

  if (
    cleanSector === null ||
    cleanCategory === null ||
    cleanObjective === null ||
    cleanDescription === null ||
    cleanYieldStr === null ||
    cleanDuration === null ||
    cleanDistribution === null ||
    cleanConditions === null ||
    cleanClauseText === null ||
    cleanClausePdfUrl === null ||
    cleanClausePdfName === null
  ) {
    const invalidOperationFields: string[] = [];
    if (cleanSector === null) invalidOperationFields.push('secteur');
    if (cleanCategory === null) invalidOperationFields.push('catégorie');
    if (cleanObjective === null) invalidOperationFields.push('objectif');
    if (cleanDescription === null) invalidOperationFields.push('description');
    if (cleanYieldStr === null) invalidOperationFields.push('rendement');
    if (cleanDuration === null) invalidOperationFields.push('durée');
    if (cleanDistribution === null) invalidOperationFields.push('distribution');
    if (cleanConditions === null) invalidOperationFields.push('conditions');
    if (cleanClauseText === null) invalidOperationFields.push('clause du contrat');
    if (cleanClausePdfUrl === null) invalidOperationFields.push('URL PDF du contrat');
    if (cleanClausePdfName === null) invalidOperationFields.push('nom du PDF du contrat');
    return res.status(400).json({
      success: false,
      error: `Champ(s) invalide(s) ou trop long(s) : ${invalidOperationFields.join(', ')}.`
    });
  }

  if (!hasValidOperationClause({ contractClauseText: cleanClauseText, contractClausePdfUrl: cleanClausePdfUrl })) {
    return res.status(400).json({
      success: false,
      error: 'La clause du contrat d’investissement (texte complet et/ou PDF officiel) est obligatoire avant toute création ou publication.'
    });
  }

  const parseFlexInt = (raw: unknown): number => {
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'string') {
      const cleaned = raw.replace(/[\s\u00A0\u202F]/g, '').replace(/,/g, '.');
      if (!cleaned) return NaN;
      return Number(cleaned);
    }
    return Number(raw);
  };
  const firstOfferPrice = Array.isArray(body.offers) ? parseFlexInt(body.offers[0]?.sharePrice) : 0;
  const price = parseFlexInt(body.sharePrice) || firstOfferPrice;
  const shareLimit = parseFlexInt(body.availableShares);
  if (!Number.isSafeInteger(price) || price <= 0 || price > 100_000_000) {
    return res.status(400).json({
      success: false,
      field: 'sharePrice',
      error: `Le prix unitaire de la part (sharePrice) doit être un entier positif (reçu : ${String(body.sharePrice ?? '')}).`
    });
  }
  if (!Number.isSafeInteger(shareLimit) || shareLimit < 1 || shareLimit > 10_000_000) {
    return res.status(400).json({
      success: false,
      field: 'availableShares',
      error: `Le nombre de parts disponibles (availableShares) doit être un entier positif (reçu : ${String(body.availableShares ?? '')}).`
    });
  }
  const parsedTarget = body.targetAmount !== undefined
    ? validateSafeNonNegativeInt(body.targetAmount, { max: 10_000_000_000 })
    : 10_000_000;
  if (parsedTarget === null) {
    return res.status(400).json({
      success: false,
      field: 'targetAmount',
      error: `Le montant cible (targetAmount) est invalide (reçu : ${String(body.targetAmount ?? '')}).`
    });
  }

  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const opId = (typeof body.id === 'string' && validateSafeId(body.id)) || `op-${Date.now()}`;
  const published = body.isPublished !== undefined ? Boolean(body.isPublished) : body.offerStatus === 'Ouvert';
  const allowedStatuses = new Set(['Brouillon', 'Ouvert', 'Suspendu', 'Fermé']);
  const statusStr = (typeof body.offerStatus === 'string' && allowedStatuses.has(body.offerStatus)
    ? body.offerStatus
    : published ? 'Ouvert' : 'Brouillon') as InvestmentOperation['offerStatus'];
  const clauseUpdatedAt = new Date().toISOString();

  const defaultOffer: InvestmentOffer = {
    id: `off-${Date.now()}-std`,
    ref: `OFF-${Date.now().toString().slice(-4)}`,
    title: `Parts Ordinaires - ${cleanTitle}`,
    category: cleanSector || cleanCategory || 'Souscription Ouverte',
    sharePrice: price,
    yield: cleanYieldStr || '15% à 18%',
    yieldType: 'Dividendes directs annuels',
    duration: cleanDuration || '12 Mois renouvelable',
    risk: 'Faible (Garanti par stock actif)',
    description: `Acquisition de parts dans l'opération ${cleanTitle}`,
    isOpen: statusStr === 'Ouvert',
    isPublished: published,
    ...(cleanClauseText ? { contractClauseText: cleanClauseText } : {}),
    ...(cleanClausePdfUrl ? { contractClausePdfUrl: cleanClausePdfUrl } : {}),
    ...(cleanClausePdfName ? { contractClausePdfName: cleanClausePdfName } : {}),
    contractClauseUpdatedAt: clauseUpdatedAt
  };

  const opSector = cleanSector === 'Électronique' || cleanSector === 'Électrotechnique' || cleanSector === 'Informatique'
    ? cleanSector
    : 'Électronique';

  const cleanRef = sanitizePlainText(body.ref, { maxLength: 40 }) || `OP-${Date.now().toString().slice(-4)}`;
  const newOp: InvestmentOperation = {
    id: opId,
    ref: cleanRef,
    title: cleanTitle,
    category: cleanCategory || opSector,
    sector: opSector,
    objective: cleanObjective || cleanDescription || '',
    ...(cleanConditions ? { conditions: cleanConditions } : {}),
    yield: cleanYieldStr || '15% à 18%',
    yieldType: 'Dividendes directs annuels',
    description: cleanDescription || cleanObjective || `Opération de financement pour ${cleanTitle}`,
    duration: cleanDuration || '12 Mois',
    risk: 'Faible',
    riskColor: 'emerald',
    targetAmount: parsedTarget || 10_000_000,
    collectedAmount: 0,
    percent: 0,
    distribution: cleanDistribution || 'Trimestrielle',
    investorsCount: 0,
    cycleNumber: 1,
    status: published ? 'published' : 'draft',
    offerStatus: statusStr,
    isPublished: published,
    sharePrice: price,
    availableShares: shareLimit,
    openDate: new Date().toLocaleDateString('fr-FR'),
    contractClauseText: cleanClauseText,
    ...(cleanClausePdfUrl ? { contractClausePdfUrl: cleanClausePdfUrl } : {}),
    ...(cleanClausePdfName ? { contractClausePdfName: cleanClausePdfName } : {}),
    contractClauseUpdatedAt: clauseUpdatedAt,
    offers: Array.isArray(body.offers) && body.offers.length > 0
      ? body.offers.map((offer: InvestmentOffer, idx: number) => ({
          ...offer,
          id: (typeof offer.id === 'string' && validateSafeId(offer.id)) || `off-${Date.now()}-${idx}`,
          title: sanitizePlainText(offer.title, { maxLength: 160 }) || defaultOffer.title,
          description: sanitizePlainText(offer.description, { maxLength: 1000 }) || defaultOffer.description,
          sharePrice: price,
          contractClauseText: cleanClauseText || undefined,
          contractClausePdfUrl: cleanClausePdfUrl || undefined,
          contractClausePdfName: cleanClausePdfName || undefined,
          contractClauseUpdatedAt: clauseUpdatedAt
        }))
      : [defaultOffer]
  };
  newOp.clauseDigest = computeOperationClauseDigest(newOp);

  operations.unshift(newOp);
  await initializeOperationInventory([{ operationId: opId, totalShares: shareLimit, committedShares: 0 }]);
  await writeJson(OPERATIONS_FILE, operations);
  broadcastDataChanged('operations');

  await addServerAuditLog(admin.name, 'create_operation', `Création et publication de l'opération "${newOp.title}" (${statusStr})`, 'operation', opId);
  if (newOp.isPublished && newOp.offerStatus !== 'Brouillon') {
    const activeRecipients = await listValidInvestorRecipients('active');
    const offersUrl = resolveInvestorSpaceUrl(req, 'bourse');
    dispatchBatchEmailsInBackground(
      'operation-published',
      activeRecipients,
      (recipient) =>
        sendInvestorOfferNotificationEmail({
          to: recipient.email,
          investorName: recipient.name,
          eventKind: newOp.offerStatus === 'Fermé' || newOp.offerStatus === 'Suspendu' ? 'closed' : 'published',
          operationTitle: newOp.title,
          sector: newOp.sector,
          sharePrice: newOp.sharePrice,
          yieldRate: newOp.yield,
          duration: newOp.duration,
          offerStatusLabel: newOp.offerStatus || 'Ouvert',
          summaryNote: newOp.objective || newOp.description,
          investorSpaceUrl: offersUrl
        })
    );
  }
  res.status(201).json({ success: true, operation: newOp });
}));

app.patch('/api/admin/operations/:id/status', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_operations');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const { offerStatus, isPublished, ref, publishedOnMobile, publishedOnWebsite } = req.body || {};
  const allowedStatuses = new Set(['Brouillon', 'Ouvert', 'Suspendu', 'Fermé']);
  if (offerStatus !== undefined && (typeof offerStatus !== 'string' || !allowedStatuses.has(offerStatus))) {
    return res.status(400).json({ success: false, error: 'Statut d’opération invalide.' });
  }
  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const idx = findOperationIndexByIdentifier(operations, id, ref);

  if (idx < 0) {
    return res.status(404).json({ success: false, error: 'Opération introuvable.' });
  }

  const canonicalId = operations[idx].id;
  const previousStatus = operations[idx].offerStatus;
  const previousPublished = Boolean(operations[idx].isPublished);
  const nextStatus = offerStatus ? (offerStatus as InvestmentOperation['offerStatus']) : operations[idx].offerStatus;
  const nextPublished = isPublished !== undefined ? Boolean(isPublished) : operations[idx].isPublished;
  if ((nextStatus === 'Ouvert' || nextPublished) && !hasValidOperationClause(operations[idx])) {
    return res.status(400).json({
      success: false,
      error: 'Impossible d’ouvrir ou de publier une opération sans clause du contrat d’investissement.'
    });
  }

  if (offerStatus) operations[idx].offerStatus = nextStatus;
  if (isPublished !== undefined) operations[idx].isPublished = nextPublished;
  if (publishedOnMobile !== undefined) operations[idx].publishedOnMobile = Boolean(publishedOnMobile);
  if (publishedOnWebsite !== undefined) operations[idx].publishedOnWebsite = Boolean(publishedOnWebsite);
  operations[idx].status = operations[idx].isPublished ? 'published' : 'draft';
  operations[idx].clauseDigest = computeOperationClauseDigest(operations[idx]);
  await writeJson(OPERATIONS_FILE, operations);
  broadcastDataChanged('operations');

  await addServerAuditLog(admin.name, 'update_operation_status', `Statut de l'opération "${operations[idx].title}" -> ${offerStatus || operations[idx].offerStatus}`, 'operation', canonicalId);

  const updatedOp = operations[idx];
  const statusChanged = updatedOp.offerStatus !== previousStatus || Boolean(updatedOp.isPublished) !== previousPublished;
  if (statusChanged && (updatedOp.isPublished || previousPublished)) {
    const isClosing = !updatedOp.isPublished || updatedOp.offerStatus === 'Fermé' || updatedOp.offerStatus === 'Suspendu';
    const isOpeningPublish = Boolean(updatedOp.isPublished) && updatedOp.offerStatus === 'Ouvert' && (!previousPublished || previousStatus === 'Brouillon');
    const eventKind: 'published' | 'updated' | 'closed' = isClosing
      ? 'closed'
      : isOpeningPublish
        ? 'published'
        : 'updated';
    const statusDisplay = !updatedOp.isPublished
      ? 'Clôturée / Retirée de la publication'
      : updatedOp.offerStatus || 'Mise à jour';
    const activeRecipients = await listValidInvestorRecipients('active');
    const offersUrl = resolveInvestorSpaceUrl(req, 'bourse');
    dispatchBatchEmailsInBackground(
      'operation-status-changed',
      activeRecipients,
      (recipient) =>
        sendInvestorOfferNotificationEmail({
          to: recipient.email,
          investorName: recipient.name,
          eventKind,
          operationTitle: updatedOp.title,
          sector: updatedOp.sector,
          sharePrice: updatedOp.sharePrice,
          yieldRate: updatedOp.yield,
          duration: updatedOp.duration,
          offerStatusLabel: statusDisplay,
          summaryNote: isClosing
            ? 'Les souscriptions pour cette opération sont actuellement clôturées ou suspendues.'
            : updatedOp.objective || updatedOp.description,
          investorSpaceUrl: offersUrl
        })
    );
  }
  res.json({ success: true, operation: operations[idx] });
}));

app.put('/api/admin/operations/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_operations');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const updates = req.body || {};
  if (typeof updates !== 'object' || Array.isArray(updates)) {
    return res.status(400).json({ success: false, error: 'Format des données invalide.' });
  }
  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const idx = findOperationIndexByIdentifier(operations, id, updates.ref ?? updates.reference, updates.title);

  if (idx < 0) {
    // Réconciliation / upsert propre si l'opération existe déjà côté Site officiel (siteSupabase) mais pas encore sur l'API principale.
    const cleanNewTitle = sanitizePlainText(updates.title, { minLength: 1, maxLength: OPERATION_FIELD_LIMITS.title, required: true });
    if (!cleanNewTitle) {
      return res.status(404).json({
        success: false,
        error: 'Opération introuvable sur le serveur principal. Renseignez au moins le titre et la clause pour la créer.'
      });
    }
    const upsertClauseText = typeof updates.contractClauseText === 'string'
      ? sanitizePlainText(updates.contractClauseText, { maxLength: OPERATION_FIELD_LIMITS.contractClauseText, allowNewlines: true })
      : '';
    const upsertClausePdfUrl = typeof updates.contractClausePdfUrl === 'string' && updates.contractClausePdfUrl.trim()
      ? validateSafeUrlOrPath(updates.contractClausePdfUrl)
      : '';
    const upsertClausePdfName = typeof updates.contractClausePdfName === 'string'
      ? sanitizePlainText(updates.contractClausePdfName, { maxLength: OPERATION_FIELD_LIMITS.contractClausePdfName })
      : '';
    if (upsertClauseText === null || upsertClausePdfUrl === null || upsertClausePdfName === null) {
      return res.status(400).json({ success: false, error: 'Données de clause d’investissement invalides.' });
    }
    const upsertPublished = updates.isPublished !== undefined ? Boolean(updates.isPublished) : updates.offerStatus === 'Ouvert';
    const allowedStatuses = new Set(['Brouillon', 'Ouvert', 'Suspendu', 'Fermé']);
    const upsertStatus = (typeof updates.offerStatus === 'string' && allowedStatuses.has(updates.offerStatus)
      ? updates.offerStatus
      : upsertPublished ? 'Ouvert' : 'Brouillon') as InvestmentOperation['offerStatus'];
    if ((upsertPublished || upsertStatus === 'Ouvert') && !hasValidOperationClause({ contractClauseText: upsertClauseText, contractClausePdfUrl: upsertClausePdfUrl })) {
      return res.status(400).json({
        success: false,
        error: 'La clause du contrat d’investissement (texte complet et/ou PDF officiel) est obligatoire avant toute publication.'
      });
    }
    const firstOfferPrice = Array.isArray(updates.offers) ? parseOperationFlexInt(updates.offers[0]?.sharePrice) : 0;
    const upsertPrice = parseOperationFlexInt(updates.sharePrice) || firstOfferPrice;
    const upsertLimit = parseOperationFlexInt(updates.availableShares);
    if (!Number.isSafeInteger(upsertPrice) || upsertPrice <= 0 || upsertPrice > 100_000_000) {
      return res.status(400).json({ success: false, field: 'sharePrice', error: 'Le prix unitaire de la part doit être un entier positif.' });
    }
    if (!Number.isSafeInteger(upsertLimit) || upsertLimit < 1 || upsertLimit > 10_000_000) {
      return res.status(400).json({ success: false, field: 'availableShares', error: 'Le nombre de parts disponibles doit être un entier positif.' });
    }
    const upsertTarget = updates.targetAmount !== undefined
      ? validateSafeNonNegativeInt(updates.targetAmount, { max: 10_000_000_000 })
      : upsertPrice * upsertLimit;
    if (upsertTarget === null) {
      return res.status(400).json({ success: false, field: 'targetAmount', error: 'Montant cible invalide.' });
    }
    const upsertSectorRaw = sanitizePlainText(updates.sector, { maxLength: OPERATION_FIELD_LIMITS.sector }) || '';
    const upsertSector = upsertSectorRaw === 'Électrotechnique' || upsertSectorRaw === 'Informatique' || upsertSectorRaw === 'Électronique'
      ? upsertSectorRaw
      : 'Électronique';
    const upsertDescription = sanitizePlainText(updates.description ?? '', { maxLength: OPERATION_FIELD_LIMITS.description, allowNewlines: true }) ?? '';
    const upsertObjective = sanitizePlainText(updates.objective ?? '', { maxLength: OPERATION_FIELD_LIMITS.objective, allowNewlines: true }) ?? '';
    const upsertYield = sanitizePlainText(updates.yield ?? '', { maxLength: OPERATION_FIELD_LIMITS.yield }) || '15% à 18%';
    const upsertDuration = sanitizePlainText(updates.duration ?? '', { maxLength: OPERATION_FIELD_LIMITS.duration }) || '12 Mois';
    const upsertDistribution = sanitizePlainText(updates.distribution ?? '', { maxLength: OPERATION_FIELD_LIMITS.distribution }) || 'Trimestrielle';
    const upsertRef = sanitizePlainText(updates.ref ?? updates.reference, { maxLength: 40 }) || `OP-${Date.now().toString().slice(-4)}`;
    const upsertClauseUpdatedAt = new Date().toISOString();
    const createdOp: InvestmentOperation = {
      id,
      ref: upsertRef,
      title: cleanNewTitle,
      category: sanitizePlainText(updates.category, { maxLength: OPERATION_FIELD_LIMITS.category }) || upsertSector,
      sector: upsertSector,
      objective: upsertObjective || upsertDescription,
      description: upsertDescription || upsertObjective || `Opération de financement pour ${cleanNewTitle}`,
      yield: upsertYield,
      yieldType: 'Dividendes directs annuels',
      duration: upsertDuration,
      risk: 'Faible',
      riskColor: 'emerald',
      targetAmount: upsertTarget,
      collectedAmount: 0,
      percent: 0,
      distribution: upsertDistribution,
      investorsCount: 0,
      cycleNumber: 1,
      status: upsertPublished ? 'published' : 'draft',
      offerStatus: upsertStatus,
      isPublished: upsertPublished,
      publishedOnMobile: updates.publishedOnMobile !== undefined ? Boolean(updates.publishedOnMobile) : true,
      publishedOnWebsite: updates.publishedOnWebsite !== undefined ? Boolean(updates.publishedOnWebsite) : false,
      sharePrice: upsertPrice,
      availableShares: upsertLimit,
      openDate: typeof updates.openDate === 'string' && updates.openDate.trim() ? updates.openDate.trim().slice(0, 40) : new Date().toLocaleDateString('fr-FR'),
      contractClauseText: upsertClauseText,
      ...(upsertClausePdfUrl ? { contractClausePdfUrl: upsertClausePdfUrl } : {}),
      ...(upsertClausePdfName ? { contractClausePdfName: upsertClausePdfName } : {}),
      contractClauseUpdatedAt: upsertClauseUpdatedAt,
      offers: Array.isArray(updates.offers) && updates.offers.length > 0
        ? updates.offers.map((offer: InvestmentOffer, offerIdx: number) => ({
            ...offer,
            id: (typeof offer.id === 'string' && validateSafeId(offer.id)) || `off-${Date.now()}-${offerIdx}`,
            title: sanitizePlainText(offer.title, { maxLength: 160 }) || `Parts Ordinaires - ${cleanNewTitle}`,
            description: sanitizePlainText(offer.description, { maxLength: 1000 }) || '',
            sharePrice: upsertPrice,
            isOpen: upsertStatus === 'Ouvert',
            isPublished: upsertPublished,
            contractClauseText: upsertClauseText || undefined,
            contractClausePdfUrl: upsertClausePdfUrl || undefined,
            contractClausePdfName: upsertClausePdfName || undefined,
            contractClauseUpdatedAt: upsertClauseUpdatedAt
          }))
        : [{
            id: `off-${Date.now()}-std`,
            ref: `OFF-${Date.now().toString().slice(-4)}`,
            title: `Parts Ordinaires - ${cleanNewTitle}`,
            category: upsertSector,
            sharePrice: upsertPrice,
            yield: upsertYield,
            yieldType: 'Dividendes directs annuels',
            duration: upsertDuration,
            risk: 'Faible (Garanti par stock actif)',
            description: `Acquisition de parts dans l'opération ${cleanNewTitle}`,
            isOpen: upsertStatus === 'Ouvert',
            isPublished: upsertPublished,
            ...(upsertClauseText ? { contractClauseText: upsertClauseText } : {}),
            ...(upsertClausePdfUrl ? { contractClausePdfUrl: upsertClausePdfUrl } : {}),
            ...(upsertClausePdfName ? { contractClausePdfName: upsertClausePdfName } : {}),
            contractClauseUpdatedAt: upsertClauseUpdatedAt
          }]
    };
    createdOp.clauseDigest = computeOperationClauseDigest(createdOp);
    operations.unshift(createdOp);
    await initializeOperationInventory([{ operationId: createdOp.id, totalShares: upsertLimit, committedShares: 0 }]);
    await writeJson(OPERATIONS_FILE, operations);
    broadcastDataChanged('operations');
    await addServerAuditLog(admin.name, 'upsert_operation', `Synchronisation/création de l'opération "${createdOp.title}" (${upsertStatus})`, 'operation', createdOp.id);
    return res.json({ success: true, created: true, operation: createdOp });
  }

  const current = operations[idx];
  const canonicalId = current.id;
  const requestedPrice = updates.sharePrice === undefined ? current.sharePrice : parseOperationFlexInt(updates.sharePrice);
  const requestedLimit = updates.availableShares === undefined ? current.availableShares : parseOperationFlexInt(updates.availableShares);
  if (requestedPrice !== undefined && (!Number.isSafeInteger(requestedPrice) || requestedPrice <= 0 || requestedPrice > 100_000_000)) {
    return res.status(400).json({ success: false, field: 'sharePrice', error: 'Le prix unitaire de la part doit être un nombre positif.' });
  }
  if (requestedLimit !== undefined && (!Number.isSafeInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 10_000_000)) {
    return res.status(400).json({ success: false, field: 'availableShares', error: 'Le nombre de parts disponibles doit être un entier positif.' });
  }
  if (requestedLimit !== undefined && !(await updateOperationInventory(canonicalId, requestedLimit))) {
    return res.status(409).json({ success: false, error: 'Le nombre de parts disponibles ne peut pas être inférieur aux parts déjà souscrites.' });
  }

  const cleanTitle = updates.title !== undefined
    ? sanitizePlainText(updates.title, { minLength: 1, maxLength: OPERATION_FIELD_LIMITS.title, required: true })
    : current.title;
  const cleanDescription = updates.description !== undefined
    ? sanitizePlainText(updates.description, { maxLength: OPERATION_FIELD_LIMITS.description, allowNewlines: true })
    : current.description;
  const cleanObjective = updates.objective !== undefined
    ? sanitizePlainText(updates.objective, { maxLength: OPERATION_FIELD_LIMITS.objective, allowNewlines: true })
    : current.objective;
  const cleanYield = updates.yield !== undefined
    ? sanitizePlainText(updates.yield, { maxLength: OPERATION_FIELD_LIMITS.yield })
    : current.yield;
  const cleanDuration = updates.duration !== undefined
    ? sanitizePlainText(updates.duration, { maxLength: OPERATION_FIELD_LIMITS.duration })
    : current.duration;
  const cleanDistribution = updates.distribution !== undefined
    ? sanitizePlainText(updates.distribution, { maxLength: OPERATION_FIELD_LIMITS.distribution })
    : current.distribution;
  const hasClauseUpdate =
    updates.contractClauseText !== undefined ||
    updates.contractClausePdfUrl !== undefined ||
    updates.contractClausePdfName !== undefined;
  const cleanClauseText = updates.contractClauseText !== undefined
    ? (typeof updates.contractClauseText === 'string'
      ? sanitizePlainText(updates.contractClauseText, { maxLength: OPERATION_FIELD_LIMITS.contractClauseText, allowNewlines: true })
      : null)
    : (current.contractClauseText || '');
  const cleanClausePdfUrl = updates.contractClausePdfUrl !== undefined
    ? (typeof updates.contractClausePdfUrl === 'string' && updates.contractClausePdfUrl.trim()
      ? validateSafeUrlOrPath(updates.contractClausePdfUrl)
      : '')
    : (current.contractClausePdfUrl || '');
  const cleanClausePdfName = updates.contractClausePdfName !== undefined
    ? (typeof updates.contractClausePdfName === 'string'
      ? sanitizePlainText(updates.contractClausePdfName, { maxLength: OPERATION_FIELD_LIMITS.contractClausePdfName })
      : '')
    : (current.contractClausePdfName || '');

  if (
    !cleanTitle ||
    cleanDescription === null ||
    cleanObjective === null ||
    cleanYield === null ||
    cleanDuration === null ||
    cleanDistribution === null ||
    cleanClauseText === null ||
    cleanClausePdfUrl === null ||
    cleanClausePdfName === null
  ) {
    const formatReason = (field: string, raw: unknown, max: number): string => {
      if (typeof raw !== 'string') return `${field} (format invalide)`;
      const len = raw.trim().length;
      return len > max ? `${field} (${len}/${max} car.)` : field;
    };
    const invalidFields: string[] = [];
    if (!cleanTitle) invalidFields.push(formatReason('title', updates.title, OPERATION_FIELD_LIMITS.title));
    if (cleanDescription === null) invalidFields.push(formatReason('description', updates.description, OPERATION_FIELD_LIMITS.description));
    if (cleanObjective === null) invalidFields.push(formatReason('objective', updates.objective, OPERATION_FIELD_LIMITS.objective));
    if (cleanYield === null) invalidFields.push(formatReason('yield', updates.yield, OPERATION_FIELD_LIMITS.yield));
    if (cleanDuration === null) invalidFields.push(formatReason('duration', updates.duration, OPERATION_FIELD_LIMITS.duration));
    if (cleanDistribution === null) invalidFields.push(formatReason('distribution', updates.distribution, OPERATION_FIELD_LIMITS.distribution));
    if (cleanClauseText === null) invalidFields.push(formatReason('contractClauseText', updates.contractClauseText, OPERATION_FIELD_LIMITS.contractClauseText));
    if (cleanClausePdfUrl === null) invalidFields.push('contractClausePdfUrl');
    if (cleanClausePdfName === null) invalidFields.push(formatReason('contractClausePdfName', updates.contractClausePdfName, OPERATION_FIELD_LIMITS.contractClausePdfName));
    return res.status(400).json({
      success: false,
      fields: invalidFields,
      error: `Champ(s) invalide(s) ou trop long(s) lors de la mise à jour : ${invalidFields.join(', ')}.`
    });
  }
  const allowedStatuses = new Set(['Brouillon', 'Ouvert', 'Suspendu', 'Fermé']);
  const nextOfferStatus = typeof updates.offerStatus === 'string' && allowedStatuses.has(updates.offerStatus)
    ? (updates.offerStatus as InvestmentOperation['offerStatus'])
    : current.offerStatus;
  const nextPublished = updates.isPublished !== undefined ? Boolean(updates.isPublished) : current.isPublished;

  if (
    (hasClauseUpdate || nextOfferStatus === 'Ouvert' || nextPublished) &&
    !hasValidOperationClause({ contractClauseText: cleanClauseText, contractClausePdfUrl: cleanClausePdfUrl })
  ) {
    return res.status(400).json({
      success: false,
      error: 'La clause du contrat d’investissement (texte complet et/ou PDF officiel) est obligatoire.'
    });
  }

  const previousClauseDigest = current.clauseDigest || computeOperationClauseDigest(current);
  const previousOfferStatus = current.offerStatus;
  const previousPublished = Boolean(current.isPublished);
  const clauseUpdatedAt = hasClauseUpdate ? new Date().toISOString() : current.contractClauseUpdatedAt;

  const cleanSectorUpdate = updates.sector !== undefined
    ? sanitizePlainText(updates.sector, { maxLength: OPERATION_FIELD_LIMITS.sector })
    : undefined;
  const nextSector = cleanSectorUpdate === 'Électronique' || cleanSectorUpdate === 'Électrotechnique' || cleanSectorUpdate === 'Informatique'
    ? cleanSectorUpdate
    : current.sector;
  const cleanCategoryUpdate = updates.category !== undefined
    ? sanitizePlainText(updates.category, { maxLength: OPERATION_FIELD_LIMITS.category })
    : undefined;
  const cleanRefUpdate = updates.ref !== undefined
    ? sanitizePlainText(updates.ref, { maxLength: 40 })
    : undefined;
  const nextTargetAmount = updates.targetAmount !== undefined
    ? (validateSafeNonNegativeInt(updates.targetAmount, { max: 10_000_000_000 }) ?? current.targetAmount)
    : current.targetAmount;

  operations[idx] = {
    ...current,
    ...(cleanRefUpdate ? { ref: cleanRefUpdate } : {}),
    title: cleanTitle,
    description: cleanDescription,
    objective: cleanObjective,
    sector: nextSector,
    ...(cleanCategoryUpdate ? { category: cleanCategoryUpdate } : {}),
    yield: cleanYield,
    duration: cleanDuration,
    distribution: cleanDistribution,
    targetAmount: nextTargetAmount,
    status: nextPublished ? 'published' : 'draft',
    offerStatus: nextOfferStatus,
    isPublished: nextPublished,
    publishedOnMobile: updates.publishedOnMobile !== undefined ? Boolean(updates.publishedOnMobile) : current.publishedOnMobile,
    publishedOnWebsite: updates.publishedOnWebsite !== undefined ? Boolean(updates.publishedOnWebsite) : current.publishedOnWebsite,
    sharePrice: requestedPrice,
    availableShares: requestedLimit,
    contractClauseText: cleanClauseText,
    contractClausePdfUrl: cleanClausePdfUrl,
    contractClausePdfName: cleanClausePdfName,
    contractClauseUpdatedAt: clauseUpdatedAt,
    offers: current.offers?.map((offer) => ({
      ...offer,
      sharePrice: requestedPrice ?? offer.sharePrice,
      contractClauseText: cleanClauseText || undefined,
      contractClausePdfUrl: cleanClausePdfUrl || undefined,
      contractClausePdfName: cleanClausePdfName || undefined,
      contractClauseUpdatedAt: clauseUpdatedAt
    }))
  };
  operations[idx].clauseDigest = computeOperationClauseDigest(operations[idx]);
  await writeJson(OPERATIONS_FILE, operations);
  broadcastDataChanged('operations');

  await addServerAuditLog(admin.name, 'update_operation', `Mise à jour de l'opération "${operations[idx].title}"`, 'operation', canonicalId);

  const updatedOp = operations[idx];
  const clauseChanged = updatedOp.clauseDigest !== previousClauseDigest;
  const offersUrl = resolveInvestorSpaceUrl(req, 'bourse');

  if (clauseChanged && (updatedOp.isPublished || updatedOp.offerStatus === 'Ouvert')) {
    const registeredRecipients = await listValidInvestorRecipients('registered');
    const clausePreview = cleanClauseText
      ? (cleanClauseText.length > 600 ? `${cleanClauseText.slice(0, 600)}…` : cleanClauseText)
      : 'La clause contractuelle officielle (et/ou son document PDF) vient d’être mise à jour.';
    dispatchBatchEmailsInBackground(
      'operation-clause-updated',
      registeredRecipients,
      (recipient) =>
        sendInvestorAnnouncementOrTermsEmail({
          to: recipient.email,
          investorName: recipient.name,
          category: 'clauses_investisseurs',
          title: `Clause contractuelle — ${updatedOp.title}`,
          message: clausePreview,
          publishedBy: admin.name,
          investorSpaceUrl: offersUrl
        })
    );
  }

  if (updatedOp.isPublished || previousPublished) {
    const isClosing = !updatedOp.isPublished || updatedOp.offerStatus === 'Fermé' || updatedOp.offerStatus === 'Suspendu';
    const isOpeningPublish = Boolean(updatedOp.isPublished) && updatedOp.offerStatus === 'Ouvert' && (!previousPublished || previousOfferStatus === 'Brouillon');
    const eventKind: 'published' | 'updated' | 'closed' = isClosing
      ? 'closed'
      : isOpeningPublish
        ? 'published'
        : 'updated';
    const activeRecipients = await listValidInvestorRecipients('active');
    dispatchBatchEmailsInBackground(
      'operation-updated',
      activeRecipients,
      (recipient) =>
        sendInvestorOfferNotificationEmail({
          to: recipient.email,
          investorName: recipient.name,
          eventKind,
          operationTitle: updatedOp.title,
          sector: updatedOp.sector,
          sharePrice: updatedOp.sharePrice,
          yieldRate: updatedOp.yield,
          duration: updatedOp.duration,
          offerStatusLabel: !updatedOp.isPublished ? 'Clôturée / Retirée' : (updatedOp.offerStatus || 'Mise à jour'),
          summaryNote: updatedOp.objective || updatedOp.description,
          investorSpaceUrl: offersUrl
        })
    );
  }

  res.json({ success: true, operation: operations[idx] });
}));

app.delete('/api/admin/operations/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_operations');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const targetIdx = findOperationIndexByIdentifier(operations, id);
  const target = targetIdx >= 0 ? operations[targetIdx] : undefined;

  if (!target) {
    return res.status(404).json({ success: false, error: 'Opération introuvable.' });
  }

  const remaining = operations.filter((op) => op.id !== target.id);
  await writeJson(OPERATIONS_FILE, remaining);
  await deleteOperationInventory(target.id);

  // Purge related clause acceptances referencing this operation
  const acceptances = await readJson<InvestorClauseAcceptance[]>(CLAUSE_ACCEPTANCES_FILE, []);
  const nextAcceptances = acceptances.filter((entry) => entry.operationId !== target.id);
  if (nextAcceptances.length !== acceptances.length) {
    await writeJson(CLAUSE_ACCEPTANCES_FILE, nextAcceptances);
    broadcastDataChanged('clause-acceptances');
  }

  // Purge any prior archives for this operation and its offers
  await deleteArchiveRecordsByEntityId(target.id, ['operation']);
  await deleteArchiveRecordsByParentId(target.id, ['offer']);

  // Mirror delete on Supabase table (service role) and clean orphan media
  const mirrorFilters = [{ column: 'id', value: target.id }];
  const targetRef = (target as InvestmentOperation & { reference?: unknown }).reference;
  if (typeof targetRef === 'string' && targetRef.trim()) {
    mirrorFilters.push({ column: 'reference', value: targetRef.trim() });
  }
  await deleteSupabaseMirrorRows('investment_operations', mirrorFilters);
  await cleanupUnreferencedArchiveMedia([target], true);

  await addServerAuditLog(admin.name, 'delete_operation', `Suppression définitive de l'opération "${target.title}"`, 'operation', target.id);
  broadcastDataChanged('archives');
  res.json({ success: true, deletedId: target.id, message: `Opération "${target.title}" supprimée définitivement.` });
}));

// Offers inside Operation
app.post('/api/admin/operations/:opId/offers', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_operations');
  if (!admin) return;
  const opId = validateSafeId(req.params.opId);
  if (!opId) {
    return res.status(400).json({ success: false, error: 'Identifiant d’opération invalide.' });
  }
  const { title, yieldStr, duration, risk, description, isOpen } = req.body || {};
  const cleanTitle = sanitizePlainText(title, { maxLength: 160 });
  const cleanYield = sanitizePlainText(yieldStr, { maxLength: 80 });
  const cleanDuration = sanitizePlainText(duration, { maxLength: 60 });
  const cleanRisk = sanitizePlainText(risk, { maxLength: 80 });
  const cleanDescription = sanitizePlainText(description, { maxLength: 2000, allowNewlines: true });
  if (cleanTitle === null || cleanYield === null || cleanDuration === null || cleanRisk === null || cleanDescription === null) {
    return res.status(400).json({ success: false, error: 'Données d’offre invalides.' });
  }

  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const op = operations.find((o) => o.id === opId);
  if (!op) {
    return res.status(404).json({ success: false, error: 'Opération parente introuvable.' });
  }
  const operationSharePrice = Number(op.sharePrice) || Number(op.offers?.[0]?.sharePrice);
  if (!Number.isSafeInteger(operationSharePrice) || operationSharePrice <= 0) {
    return res.status(400).json({ success: false, error: 'Définissez d’abord un prix unitaire valide sur l’opération.' });
  }

  const newOffer: InvestmentOffer = {
    id: `off-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    ref: `OFF-${Date.now().toString().slice(-4)}`,
    title: cleanTitle || 'Nouvelle Offre',
    category: 'Offre Spécifique',
    sharePrice: operationSharePrice,
    yield: cleanYield || '15% à 18%',
    yieldType: 'Dividendes directs annuels',
    duration: cleanDuration || '12 Mois',
    risk: cleanRisk || 'Faible',
    description: cleanDescription,
    isOpen: isOpen !== undefined ? Boolean(isOpen) : true,
    isPublished: true
  };

  if (!op.offers) op.offers = [];
  op.offers.push(newOffer);
  await writeJson(OPERATIONS_FILE, operations);

  await addServerAuditLog(admin.name, 'add_offer', `Ajout de l'offre "${newOffer.title}" dans l'opération "${op.title}"`, 'offer', newOffer.id);
  if (op.isPublished && newOffer.isPublished !== false) {
    const activeRecipients = await listValidInvestorRecipients('active');
    const offersUrl = resolveInvestorSpaceUrl(req, 'bourse');
    dispatchBatchEmailsInBackground(
      'offer-published',
      activeRecipients,
      (recipient) =>
        sendInvestorOfferNotificationEmail({
          to: recipient.email,
          investorName: recipient.name,
          eventKind: newOffer.isOpen ? 'published' : 'updated',
          operationTitle: `${op.title} — ${newOffer.title}`,
          sector: op.sector,
          sharePrice: newOffer.sharePrice,
          yieldRate: newOffer.yield,
          duration: newOffer.duration,
          offerStatusLabel: newOffer.isOpen ? 'Ouverte' : 'Fermée',
          summaryNote: newOffer.description || op.description,
          investorSpaceUrl: offersUrl
        })
    );
  }
  res.status(201).json({ success: true, offer: newOffer });
}));

app.delete('/api/admin/operations/:opId/offers/:offerId', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_operations');
  if (!admin) return;
  const opId = validateSafeId(req.params.opId);
  const offerId = validateSafeId(req.params.offerId);
  if (!opId || !offerId) {
    return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  }
  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const op = operations.find((o) => o.id === opId);
  if (!op) {
    return res.status(404).json({ success: false, error: 'Opération introuvable.' });
  }

  const offer = (op.offers || []).find((o) => o.id === offerId);
  if (!offer) return res.status(404).json({ success: false, error: 'Offre introuvable.' });
  op.offers = (op.offers || []).filter((o) => o.id !== offerId);
  await writeJson(OPERATIONS_FILE, operations);

  const acceptances = await readJson<InvestorClauseAcceptance[]>(CLAUSE_ACCEPTANCES_FILE, []);
  const nextAcceptances = acceptances.filter((entry) => entry.offerId !== offerId);
  if (nextAcceptances.length !== acceptances.length) {
    await writeJson(CLAUSE_ACCEPTANCES_FILE, nextAcceptances);
    broadcastDataChanged('clause-acceptances');
  }
  await deleteArchiveRecordsByEntityId(offerId, ['offer']);

  await addServerAuditLog(admin.name, 'delete_offer', `Suppression définitive de l'offre "${offer?.title || offerId}"`, 'offer', offerId);
  broadcastDataChanged('archives');
  res.json({ success: true, deletedId: offerId, message: 'Offre supprimée définitivement.' });
}));

// =========================================================================
// COURSES & ACADEMY MANAGEMENT API (ADMIN CONTROL & APPRENANT STREAM)
// =========================================================================

const DEFAULT_COURSE_CATEGORIES: Array<{ id: string; label: string; domain: string; isActive: boolean }> = [];

// =========================================================================
// CATALOGUE PRODUITS CRUD (PERSISTANCE POSTGRESQL)
// =========================================================================

function normalizeTokenText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function inferProductDomain(raw: Record<string, unknown>): 'electronique' | 'electrotechnique' | 'informatique' {
  const domainNorm = normalizeTokenText(raw.domain);
  if (domainNorm === 'electrotechnique' || domainNorm.includes('electrotech')) return 'electrotechnique';
  if (domainNorm === 'informatique' || domainNorm === 'info') return 'informatique';
  if (domainNorm === 'electronique' || domainNorm.includes('microelectron')) return 'electronique';

  const catNorm = normalizeTokenText(raw.category);
  const subNorm = normalizeTokenText(raw.subGroup);
  if (
    catNorm === 'electrotechnique' ||
    ['protection', 'commande', 'variateurs', 'alimentation', 'cablage'].includes(subNorm)
  ) {
    return 'electrotechnique';
  }
  if (
    catNorm === 'informatique' ||
    ['ordinateurs', 'composants_pc', 'peripheriques', 'reseau', 'energie_pc'].includes(subNorm)
  ) {
    return 'informatique';
  }
  return 'electronique';
}

function formatProductTitleServer(rawName: unknown): string {
  if (rawName === null || rawName === undefined) return '';
  const collapsed = String(rawName).replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  return collapsed.replace(/(?:\s*\.+)+\s*$/, '').trim();
}

function normalizeProductRecord(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const domain = inferProductDomain(item);
  const parsedPrice = Number(item.price);
  const parsedOldPrice = item.oldPrice !== undefined && item.oldPrice !== null && item.oldPrice !== '' ? Number(item.oldPrice) : undefined;
  const parsedStock = Number(item.stock);
  const isDraft = item.isDraft === true || item.isDraft === 'true';
  const isPublished = item.isPublished === false || item.isPublished === 'false' ? false : !isDraft;
  const cleanName = formatProductTitleServer(item.name);
  const rawImage = typeof item.image === 'string' ? item.image.trim() : '';
  const isOversizedInline = rawImage.startsWith('data:image/') && rawImage.length > PRODUCT_IMAGE_MAX_LEN;
  const effectiveImage = isOversizedInline ? '' : rawImage;
  const hasRealPhoto = effectiveImage.length > 0 && item.hasRealPhoto !== false && item.hasRealPhoto !== 'false';

  const cleanSpecsList = Array.isArray(item.specs)
    ? item.specs.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0).map((entry) => entry.trim())
    : Array.isArray(item.details)
    ? item.details.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0).map((entry) => entry.trim())
    : [];

  const rawDatasheet =
    typeof item.datasheetUrl === 'string' && item.datasheetUrl.trim()
      ? validateSafeUrlOrPath(item.datasheetUrl, 2048)
      : typeof item.pdfUrl === 'string' && item.pdfUrl.trim()
      ? validateSafeUrlOrPath(item.pdfUrl, 2048)
      : '';
  const cleanDatasheetUrl = rawDatasheet && rawDatasheet.length > 0 ? rawDatasheet : undefined;

  const rawVideoUrl =
    typeof item.videoUrl === 'string' && item.videoUrl.trim()
      ? validateSafeUrlOrPath(item.videoUrl, 2048)
      : '';
  const cleanVideoUrl = rawVideoUrl && rawVideoUrl.length > 0 ? rawVideoUrl : undefined;

  const rawYoutubeUrl =
    typeof item.youtubeUrl === 'string' && item.youtubeUrl.trim()
      ? validateSafeUrlOrPath(item.youtubeUrl, 2048)
      : '';
  const cleanYoutubeUrl = rawYoutubeUrl && rawYoutubeUrl.length > 0 ? rawYoutubeUrl : undefined;

  const cleanBrand = typeof item.brand === 'string' && item.brand.trim() ? item.brand.trim() : undefined;
  const cleanBadge = typeof item.badge === 'string' && item.badge.trim() ? item.badge.trim() : undefined;
  const cleanBadgeStyle =
    item.badgeStyle === 'gold' || item.badgeStyle === 'neutral' || item.badgeStyle === 'cyan'
      ? item.badgeStyle
      : undefined;
  const cleanSubGroup = typeof item.subGroup === 'string' && item.subGroup.trim() ? item.subGroup.trim() : undefined;
  const cleanSubGroupLabel =
    typeof item.subGroupLabel === 'string' && item.subGroupLabel.trim() ? item.subGroupLabel.trim() : undefined;

  const rawShowOnWeb =
    typeof item.show_on_web === 'boolean'
      ? item.show_on_web
      : item.show_on_web === 'true'
      ? true
      : item.show_on_web === 'false'
      ? false
      : typeof item.publishedOnWebsite === 'boolean'
      ? item.publishedOnWebsite
      : true;
  const rawShowOnApp =
    typeof item.show_on_app === 'boolean'
      ? item.show_on_app
      : item.show_on_app === 'true'
      ? true
      : item.show_on_app === 'false'
      ? false
      : typeof item.publishedOnMobile === 'boolean'
      ? item.publishedOnMobile
      : true;

  const coerceFlag = (val: unknown, fallback = false): boolean =>
    typeof val === 'boolean' ? val : val === 'true' ? true : val === 'false' ? false : fallback;

  const isCarousel = coerceFlag(item.is_carousel, false);
  const isSeenSection = coerceFlag(item.is_seen_section, false);
  const isDiscover = coerceFlag(item.is_discover, false);
  const isMoreChoice = coerceFlag(item.is_more_choice, false);
  const isPromoFlag = coerceFlag(item.is_promo, coerceFlag(item.isPromo, false));
  const legacyFeatured = coerceFlag(item.isFeaturedOnHome, coerceFlag(item.isPremium, false));
  const isWebFeatured = coerceFlag(item.is_featured, legacyFeatured);
  const isAppFlash = coerceFlag(item.app_flash, coerceFlag(item.isFlashSale, false));
  const legacyNew = coerceFlag(item.isNew, coerceFlag(item.isNewArrival, false));
  const isAppNew = coerceFlag(item.app_new, legacyNew);
  const isAppFeatured = coerceFlag(item.app_featured, legacyFeatured);
  const cleanWhatsappNumber =
    typeof item.whatsappNumber === 'string' && item.whatsappNumber.trim()
      ? sanitizePlainText(item.whatsappNumber, { maxLength: 40 }) || undefined
      : undefined;

  const normalized: Record<string, unknown> = {
    ...item,
    ...(cleanName ? { name: cleanName } : {}),
    domain,
    image: hasRealPhoto ? effectiveImage : '',
    hasRealPhoto,
    description: typeof item.description === 'string' ? item.description.trim() : '',
    specs: cleanSpecsList,
    details: cleanSpecsList,
    price: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0,
    stock: Number.isFinite(parsedStock) && parsedStock >= 0 ? parsedStock : 0,
    isDraft,
    isPublished,
    show_on_web: rawShowOnWeb,
    show_on_app: rawShowOnApp,
    publishedOnWebsite: rawShowOnWeb,
    publishedOnMobile: rawShowOnApp,
    is_carousel: isCarousel,
    is_seen_section: isSeenSection,
    is_discover: isDiscover,
    is_promo: isPromoFlag,
    is_featured: isWebFeatured,
    is_more_choice: isMoreChoice,
    app_flash: isAppFlash,
    app_new: isAppNew,
    app_featured: isAppFeatured,
    isPromo: isPromoFlag,
    isFlashSale: isAppFlash,
    isNew: isAppNew,
    isNewArrival: isAppNew,
    isFeaturedOnHome: isAppFeatured || isWebFeatured,
    isPremium: isAppFeatured || isWebFeatured
  };
  if (cleanWhatsappNumber) normalized.whatsappNumber = cleanWhatsappNumber;
  else delete normalized.whatsappNumber;

  if (parsedOldPrice !== undefined && Number.isFinite(parsedOldPrice) && parsedOldPrice > 0) {
    normalized.oldPrice = parsedOldPrice;
  } else {
    delete normalized.oldPrice;
  }
  if (cleanBrand) normalized.brand = cleanBrand;
  else delete normalized.brand;
  if (cleanBadge) normalized.badge = cleanBadge;
  else delete normalized.badge;
  if (cleanBadgeStyle) normalized.badgeStyle = cleanBadgeStyle;
  else delete normalized.badgeStyle;
  if (cleanSubGroup) normalized.subGroup = cleanSubGroup;
  else delete normalized.subGroup;
  if (cleanSubGroupLabel) normalized.subGroupLabel = cleanSubGroupLabel;
  else delete normalized.subGroupLabel;
  if (cleanVideoUrl) normalized.videoUrl = cleanVideoUrl;
  else delete normalized.videoUrl;
  if (cleanYoutubeUrl) normalized.youtubeUrl = cleanYoutubeUrl;
  else delete normalized.youtubeUrl;
  if (cleanDatasheetUrl) {
    normalized.datasheetUrl = cleanDatasheetUrl;
    normalized.pdfUrl = cleanDatasheetUrl;
  } else {
    delete normalized.datasheetUrl;
    delete normalized.pdfUrl;
  }
  const cleanCountryCode =
    typeof item.countryCode === 'string' && item.countryCode.trim()
      ? item.countryCode.trim().toUpperCase().slice(0, 8)
      : undefined;
  const cleanCountry =
    typeof item.country === 'string' && item.country.trim()
      ? item.country.trim().slice(0, 80)
      : undefined;
  const cleanFlag =
    typeof item.flag === 'string' && item.flag.trim()
      ? item.flag.trim().slice(0, 16)
      : undefined;
  if (cleanCountryCode) normalized.countryCode = cleanCountryCode;
  else delete normalized.countryCode;
  if (cleanCountry) normalized.country = cleanCountry;
  else delete normalized.country;
  if (cleanFlag) normalized.flag = cleanFlag;
  else delete normalized.flag;

  return normalized;
}

app.get('/api/catalog-bootstrap', publicCatalogRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const [
    rawProducts,
    storedGroups,
    config,
    security,
    admins,
    operations,
    inventoriesList,
    courses,
    activities,
    documents,
    authAdmin
  ] = await Promise.all([
    readJson<any[]>(PRODUCTS_FILE, []),
    readJson<Record<string, unknown>>(GROUPS_FILE, {}),
    loadConfig(),
    getAdminSecuritySettings(),
    listAdmins<ServerAdminUser>(),
    readJson<InvestmentOperation[]>(OPERATIONS_FILE, []),
    listOperationInventories(),
    readJson<any[]>(COURSES_FILE, []),
    readJson<InvestorActivity[]>(ACTIVITIES_FILE, []),
    readJson<InvestorDocument[]>(DOCUMENTS_FILE, []),
    getAuthenticatedAdmin(req)
  ]);

  const deletedProductIdSet = new Set(
    Array.isArray(config.deletedProductIds)
      ? config.deletedProductIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []
  );
  const rawCatalogTarget = normalizeTokenText(req.query.target || req.query.channel);
  const allActiveProducts = rawProducts
    .map(normalizeProductRecord)
    .filter((item): item is Record<string, unknown> => Boolean(item))
    .filter((item) => !deletedProductIdSet.has(String(item.id || '')));

  const products =
    authAdmin || !rawCatalogTarget || rawCatalogTarget === 'all'
      ? allActiveProducts
      : rawCatalogTarget === 'web'
      ? allActiveProducts.filter(
          (item) => item.isPublished !== false && item.isDraft !== true && item.show_on_web !== false
        )
      : rawCatalogTarget === 'app' || rawCatalogTarget === 'mobile' || rawCatalogTarget === 'apk'
      ? allActiveProducts.filter(
          (item) => item.isPublished !== false && item.isDraft !== true && item.show_on_app !== false
        )
      : allActiveProducts;

  const inventories = new Map(inventoriesList.map((item) => [item.operationId, item]));
  const publishedOps = operations
    .filter((op) => op.isPublished)
    .map((op) => ({
      ...op,
      availableShares: inventories.get(op.id)?.totalShares ?? op.availableShares,
      subscribedShares: inventories.get(op.id)?.committedShares ?? op.subscribedShares ?? 0,
      offers: (op.offers || []).filter((o) => o.isPublished)
    }));

  const hasPrincipalAdmin = admins.some((admin) => admin.role === 'admin_principal');
  const hasEnvMaster = Boolean(process.env.ADMIN_MASTER_PASSWORD?.trim());
  const hasEnvInitial = Boolean(process.env.ADMIN_INITIAL_EMAIL?.trim() && process.env.ADMIN_INITIAL_PASSWORD?.trim());

  const deletedCourseIdSet = new Set(
    Array.isArray(config.deletedCourseIds)
      ? config.deletedCourseIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []
  );

  res.json({
    success: true,
    products,
    deletedProductIds: Array.from(deletedProductIdSet),
    deletedCourseIds: Array.from(deletedCourseIdSet),
    groups: storedGroups,
    operations: publishedOps,
    courses: sortCoursesByDisplayOrder(courses)
      .filter((c) => !deletedCourseIdSet.has(String(c?.id || '')))
      .map(sanitizeCourseForPublic),
    activities: activities.filter((a) => a.isPublished !== false),
    documents: documents.filter((d) => d.isPublished !== false),
    config: {
      ...(authAdmin ? { customAdminUrl: security?.customAdminUrl || config.customAdminUrl } : {}),
      adminUrlVersion: security?.adminUrlVersion ?? 1,
      heroVideoUrl: config.heroVideoUrl && !config.heroVideoUrl.includes('electromen-hero.mp4') ? config.heroVideoUrl : '',
      formationsVideoUrl: config.formationsVideoUrl || '',
      academyConfig: normalizeAcademyConfig(config.academyConfig, config.formationsVideoUrl),
      businessProfile: normalizeBusinessProfile(config.businessProfile),
      isMaintenanceMode: Boolean(config.isMaintenanceMode),
      isInvestorChatOpen: config.isInvestorChatOpen !== false,
      isInvestmentsOpen: config.isInvestmentsOpen !== false,
      ...(Array.isArray(config.boutiques) ? { boutiques: config.boutiques } : {}),
      hasMasterPassword: Boolean(security?.masterPasswordHash || hasEnvMaster),
      hasPrincipalAdmin,
      needsAdminSetup: !hasPrincipalAdmin && !security?.masterPasswordHash && !hasEnvMaster && !hasEnvInitial,
      secondaryAdminsCount: admins.filter((admin) => admin.role === 'admin_secondaire').length
    }
  });
}));

app.get('/api/products', publicCatalogRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const [rawProducts, storedGroups, config, authAdmin] = await Promise.all([
    readJson<any[]>(PRODUCTS_FILE, []),
    readJson<Record<string, unknown>>(GROUPS_FILE, {}),
    loadConfig(),
    getAuthenticatedAdmin(req)
  ]);
  const deletedProductIdSet = new Set(
    Array.isArray(config.deletedProductIds)
      ? config.deletedProductIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []
  );
  const domainFilter = normalizeTokenText(req.query.domain);
  const rawTarget = normalizeTokenText(req.query.target || req.query.channel);
  const effectiveTarget =
    rawTarget === 'all' && authAdmin
      ? 'all'
      : rawTarget === 'web' || rawTarget === 'site'
      ? 'web'
      : 'app';

  const products = rawProducts
    .map(normalizeProductRecord)
    .filter((item): item is Record<string, unknown> => Boolean(item))
    .filter((item) => !deletedProductIdSet.has(String(item.id || '')))
    .filter((item) => !domainFilter || item.domain === domainFilter)
    .filter((item) => {
      if (effectiveTarget === 'all') return true;
      if (item.isPublished === false || item.isDraft === true) return false;
      return effectiveTarget === 'web' ? item.show_on_web !== false : item.show_on_app !== false;
    });
  res.json({ success: true, target: effectiveTarget, products, groups: storedGroups });
}));

app.get('/api/admin/products', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_products');
  if (!admin) return;
  const [rawProducts, config] = await Promise.all([
    readJson<any[]>(PRODUCTS_FILE, []),
    loadConfig()
  ]);
  const deletedProductIdSet = new Set(
    Array.isArray(config.deletedProductIds)
      ? config.deletedProductIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []
  );
  const products = rawProducts
    .map(normalizeProductRecord)
    .filter((item): item is Record<string, unknown> => Boolean(item))
    .filter((item) => !deletedProductIdSet.has(String(item.id || '')));
  return res.json({ success: true, products });
}));

app.patch('/api/admin/products/bulk-visibility', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_products');
  if (!admin) return;
  const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const validIds = Array.from(
    new Set(
      rawIds
        .map((value: unknown) => (typeof value === 'string' ? validateSafeId(value) : null))
        .filter((value: string | null): value is string => Boolean(value))
    )
  ).slice(0, 500);

  if (validIds.length === 0) {
    return res.status(400).json({ success: false, error: 'Sélectionnez au moins un produit valide.' });
  }

  const hasWeb = typeof req.body?.show_on_web === 'boolean';
  const hasApp = typeof req.body?.show_on_app === 'boolean';
  if (!hasWeb && !hasApp) {
    return res.status(400).json({
      success: false,
      error: 'Précisez au moins une visibilité à modifier (show_on_web et/ou show_on_app).'
    });
  }

  const nextShowOnWeb = hasWeb ? Boolean(req.body.show_on_web) : undefined;
  const nextShowOnApp = hasApp ? Boolean(req.body.show_on_app) : undefined;
  const idSet = new Set(validIds);
  const nowIso = new Date().toISOString();
  const products = await readJson<any[]>(PRODUCTS_FILE, []);
  const updatedProducts: Record<string, unknown>[] = [];

  for (let i = 0; i < products.length; i += 1) {
    const current = products[i];
    if (!current || typeof current !== 'object' || !idSet.has(String(current.id || ''))) {
      continue;
    }
    const merged = {
      ...current,
      ...(nextShowOnWeb !== undefined
        ? { show_on_web: nextShowOnWeb, publishedOnWebsite: nextShowOnWeb }
        : {}),
      ...(nextShowOnApp !== undefined
        ? { show_on_app: nextShowOnApp, publishedOnMobile: nextShowOnApp }
        : {}),
      updatedAt: nowIso
    };
    const normalized = normalizeProductRecord(merged) || merged;
    products[i] = normalized;
    updatedProducts.push(normalized);
  }

  if (updatedProducts.length === 0) {
    return res.status(404).json({ success: false, error: 'Aucun produit correspondant trouvé.' });
  }

  await writeJson(PRODUCTS_FILE, products);
  const summaryParts: string[] = [];
  if (nextShowOnWeb !== undefined) summaryParts.push(`Site web=${nextShowOnWeb ? 'ON' : 'OFF'}`);
  if (nextShowOnApp !== undefined) summaryParts.push(`App mobile=${nextShowOnApp ? 'ON' : 'OFF'}`);
  await addServerAuditLog(
    admin.name,
    'bulk_update_product_visibility',
    `Visibilité mise à jour sur ${updatedProducts.length} produit(s) (${summaryParts.join(', ')})`,
    'product',
    validIds.slice(0, 10).join(',')
  );
  broadcastDataChanged('products');
  return res.json({
    success: true,
    updatedCount: updatedProducts.length,
    products: updatedProducts
  });
}));

app.get('/api/groups', publicCatalogRateLimiter, asyncRoute(async (_req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const groups = await readJson<Record<string, unknown>>(GROUPS_FILE, {});
  res.json({ success: true, groups });
}));

app.put('/api/admin/groups', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_products');
  if (!admin) return;
  const body = req.body?.groups ?? req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ success: false, error: 'Données de catégories invalides.' });
  }
  await writeJson(GROUPS_FILE, body);
  res.json({ success: true, groups: body });
}));

app.post('/api/admin/products', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_products');
  if (!admin) return;
  const prod = req.body;
  if (!prod || typeof prod !== 'object' || Array.isArray(prod)) {
    return res.status(400).json({ success: false, error: 'Données produit invalides.' });
  }
  const rawCleanName = sanitizePlainText(prod.name, { minLength: 1, maxLength: 240, required: true });
  const cleanName = rawCleanName ? formatProductTitleServer(rawCleanName) : null;
  if (!cleanName) {
    return res.status(400).json({ success: false, error: 'Nom de produit valide requis (max 240 caractères).' });
  }
  const cleanDescription = prod.description !== undefined
    ? sanitizePlainText(prod.description, { maxLength: 12000, allowNewlines: true })
    : undefined;
  const validatedImage = prod.image !== undefined ? validateSafeUrlOrPath(prod.image, PRODUCT_IMAGE_MAX_LEN) : undefined;
  if (cleanDescription === null) {
    return res.status(400).json({ success: false, error: 'Description produit trop longue (max 12 000 caractères).' });
  }
  if (validatedImage === null) {
    return res.status(400).json({ success: false, error: 'URL image produit invalide ou image Base64 trop volumineuse (max 80 Ko recommandée).' });
  }
  const validatedVideo = prod.videoUrl !== undefined ? validateSafeUrlOrPath(prod.videoUrl, 2048) : undefined;
  const validatedYoutube = prod.youtubeUrl !== undefined ? validateSafeUrlOrPath(prod.youtubeUrl, 2048) : undefined;
  const validatedDatasheet = prod.datasheetUrl !== undefined
    ? validateSafeUrlOrPath(prod.datasheetUrl, 2048)
    : prod.pdfUrl !== undefined
    ? validateSafeUrlOrPath(prod.pdfUrl, 2048)
    : undefined;
  if (validatedVideo === null || validatedYoutube === null || validatedDatasheet === null) {
    const invalidUrlFields: string[] = [];
    if (validatedVideo === null) invalidUrlFields.push('videoUrl');
    if (validatedYoutube === null) invalidUrlFields.push('youtubeUrl');
    if (validatedDatasheet === null) invalidUrlFields.push('datasheetUrl/pdfUrl');
    return res.status(400).json({
      success: false,
      fields: invalidUrlFields,
      error: `URL invalide pour le(s) champ(s) : ${invalidUrlFields.join(', ')}.`
    });
  }
  const cleanImage = validatedImage !== undefined
    ? await offloadDataImageIfCloudConfigured(validatedImage)
    : undefined;
  const cleanPrice = prod.price !== undefined ? validateSafeNonNegativeInt(prod.price, { max: 500_000_000 }) : undefined;
  if (prod.price !== undefined && cleanPrice === null) {
    return res.status(400).json({ success: false, error: 'Prix du produit invalide.' });
  }
  const cleanStock = prod.stock !== undefined ? validateSafeNonNegativeInt(prod.stock, { max: 1_000_000 }) : undefined;
  if (prod.stock !== undefined && cleanStock === null) {
    return res.status(400).json({ success: false, error: 'Stock du produit invalide.' });
  }

  const nowIso = new Date().toISOString();
  const products = await readJson<any[]>(PRODUCTS_FILE, []);
  const newProd = normalizeProductRecord({
    ...prod,
    name: cleanName,
    ...(cleanDescription !== undefined ? { description: cleanDescription } : {}),
    ...(cleanImage !== undefined ? { image: cleanImage } : {}),
    ...(validatedVideo !== undefined ? { videoUrl: validatedVideo } : {}),
    ...(validatedYoutube !== undefined ? { youtubeUrl: validatedYoutube } : {}),
    ...(validatedDatasheet !== undefined ? { datasheetUrl: validatedDatasheet, pdfUrl: validatedDatasheet } : {}),
    ...(cleanPrice !== undefined && cleanPrice !== null ? { price: cleanPrice } : {}),
    ...(cleanStock !== undefined && cleanStock !== null ? { stock: cleanStock } : {}),
    id: (typeof prod.id === 'string' && validateSafeId(prod.id)) || `prod-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    ref: sanitizePlainText(prod.ref, { maxLength: 60 }) || '',
    createdAt: nowIso,
    updatedAt: nowIso
  }) || {
    ...prod,
    name: cleanName,
    id: (typeof prod.id === 'string' && validateSafeId(prod.id)) || `prod-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    ref: sanitizePlainText(prod.ref, { maxLength: 60 }) || '',
    createdAt: nowIso,
    updatedAt: nowIso
  };

  products.unshift(newProd);
  await writeJson(PRODUCTS_FILE, products);
  const configAfterCreate = await loadConfig();
  const createdId = String(newProd.id || '');
  if (createdId && Array.isArray(configAfterCreate.deletedProductIds) && configAfterCreate.deletedProductIds.includes(createdId)) {
    configAfterCreate.deletedProductIds = configAfterCreate.deletedProductIds.filter((item) => item !== createdId);
    await saveConfig(configAfterCreate);
  }
  await addServerAuditLog(admin.name, 'create_product', `Ajout du produit "${newProd.name}" (${newProd.ref})`, 'product', String(newProd.id));
  broadcastDataChanged('products');
  res.status(201).json({ success: true, product: newProd });
}));

app.post('/api/admin/products/bulk-csv', uploadAndImportRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_products');
  if (!admin) return;

  const rawList = Array.isArray(req.body?.products) ? req.body.products : null;
  if (!rawList || rawList.length === 0) {
    return res.status(400).json({ success: false, error: 'Aucun produit valide fourni pour l’import CSV.' });
  }
  if (rawList.length > 1000) {
    return res.status(400).json({ success: false, error: 'L’import CSV est limité à 1000 produits par lot.' });
  }

  const upsertByRef = req.body?.upsertByRef !== false;
  const rawMode = req.body?.importMode;
  const importMode: 'csv' | 'single' | 'batch' =
    rawMode === 'single' || rawMode === 'batch' ? rawMode : 'csv';
  const cleanFilename =
    sanitizePlainText(req.body?.filename, { maxLength: 160 }) ||
    (importMode === 'single' ? 'ajout-unitaire' : importMode === 'batch' ? 'import-lot' : 'import.csv');

  const existingProducts = await readJson<any[]>(PRODUCTS_FILE, []);
  const nextProducts = [...existingProducts];
  const indexById = new Map<string, number>();
  const indexByRef = new Map<string, number>();
  const usedIds = new Set<string>();

  nextProducts.forEach((item, idx) => {
    if (item && typeof item === 'object') {
      if (typeof item.id === 'string' && item.id.trim()) {
        indexById.set(item.id.trim(), idx);
        usedIds.add(item.id.trim());
      }
      if (typeof item.ref === 'string' && item.ref.trim()) {
        indexByRef.set(item.ref.trim().toLowerCase(), idx);
      }
    }
  });

  const newItems: Record<string, unknown>[] = [];
  const importedProducts: Record<string, unknown>[] = [];
  let createdCount = 0;
  let updatedCount = 0;
  const nowIso = new Date().toISOString();

  for (let i = 0; i < rawList.length; i += 1) {
    const raw = rawList[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return res.status(400).json({ success: false, error: `Ligne ${i + 1} : structure produit invalide.` });
    }

    const rawCleanName = sanitizePlainText(raw.name, { minLength: 1, maxLength: 160, required: true });
    const cleanName = rawCleanName ? formatProductTitleServer(rawCleanName) : null;
    if (!cleanName) {
      return res.status(400).json({ success: false, error: `Ligne ${i + 1} : nom de produit valide requis.` });
    }

    const cleanPrice = validateSafeNonNegativeInt(raw.price, { max: 500_000_000 });
    if (cleanPrice === null) {
      return res.status(400).json({ success: false, error: `Ligne ${i + 1} ("${cleanName}") : prix invalide.` });
    }

    const cleanOldPrice =
      raw.oldPrice !== undefined && raw.oldPrice !== null && raw.oldPrice !== ''
        ? validateSafeNonNegativeInt(raw.oldPrice, { max: 500_000_000 })
        : undefined;
    if (raw.oldPrice !== undefined && raw.oldPrice !== null && raw.oldPrice !== '' && cleanOldPrice === null) {
      return res.status(400).json({ success: false, error: `Ligne ${i + 1} ("${cleanName}") : ancien prix invalide.` });
    }

    const cleanStock =
      raw.stock !== undefined && raw.stock !== null && raw.stock !== ''
        ? validateSafeNonNegativeInt(raw.stock, { max: 1_000_000 })
        : 0;
    if (cleanStock === null) {
      return res.status(400).json({ success: false, error: `Ligne ${i + 1} ("${cleanName}") : quantité de stock invalide.` });
    }

    const cleanDescription =
      raw.description !== undefined
        ? sanitizePlainText(raw.description, { maxLength: 5000, allowNewlines: true })
        : '';
    if (cleanDescription === null) {
      return res.status(400).json({ success: false, error: `Ligne ${i + 1} ("${cleanName}") : description invalide.` });
    }

    const validatedImage = raw.image !== undefined && raw.image !== '' ? validateSafeUrlOrPath(raw.image, PRODUCT_IMAGE_MAX_LEN) : '';
    const cleanImage = (validatedImage ? await offloadDataImageIfCloudConfigured(validatedImage) : validatedImage) ?? '';

    const validatedVideo = raw.videoUrl !== undefined && raw.videoUrl !== '' ? validateSafeUrlOrPath(raw.videoUrl, 2048) : '';
    const cleanVideo = validatedVideo ?? '';

    const rawDatasheetInput = raw.datasheetUrl ?? raw.pdfUrl;
    const validatedDatasheet =
      rawDatasheetInput !== undefined && rawDatasheetInput !== null && rawDatasheetInput !== ''
        ? validateSafeUrlOrPath(rawDatasheetInput, 2048)
        : '';
    const cleanDatasheet = validatedDatasheet ?? '';

    const cleanBrand = sanitizePlainText(raw.brand, { maxLength: 120 }) || undefined;
    const cleanRefInput = sanitizePlainText(raw.ref, { maxLength: 60 }) || '';
    const cleanDomain =
      raw.domain === 'informatique' || raw.domain === 'electrotechnique' || raw.domain === 'electronique'
        ? raw.domain
        : null;
    if (!cleanDomain) {
      return res.status(400).json({
        success: false,
        error: `Ligne ${i + 1} ("${cleanName}") : boutique invalide (electronique, electrotechnique ou informatique).`
      });
    }
    const cleanCategory = sanitizePlainText(raw.category, { maxLength: 120 }) || 'electronique';
    const cleanCategoryLabel = sanitizePlainText(raw.categoryLabel, { maxLength: 160 }) || undefined;
    const cleanSubGroup = sanitizePlainText(raw.subGroup, { maxLength: 120 }) || undefined;
    const cleanSubGroupLabel = sanitizePlainText(raw.subGroupLabel, { maxLength: 160 }) || undefined;
    const cleanSpecs = Array.isArray(raw.specs)
      ? raw.specs
          .map((s: unknown) => sanitizePlainText(s, { maxLength: 240 }))
          .filter((s: string | null): s is string => Boolean(s))
      : [];
    const cleanDetails = Array.isArray(raw.details)
      ? raw.details
          .map((s: unknown) => sanitizePlainText(s, { maxLength: 240 }))
          .filter((s: string | null): s is string => Boolean(s))
      : cleanSpecs;

    const cleanStockStatus =
      raw.stockStatus === 'out_of_stock' || raw.stockStatus === 'on_order' || raw.stockStatus === 'in_stock'
        ? raw.stockStatus
        : cleanStock > 0
        ? 'in_stock'
        : 'out_of_stock';
    const normalizedStock = cleanStockStatus === 'out_of_stock' ? 0 : cleanStock;
    const cleanInStock = cleanStockStatus === 'in_stock' && normalizedStock > 0;
    const isDraft = raw.isDraft === true || raw.isDraft === 'true';
    const isPublished = raw.isPublished === false || raw.isPublished === 'false' ? false : !isDraft;

    let existingIdx: number | undefined;
    if (upsertByRef) {
      if (typeof raw.id === 'string' && validateSafeId(raw.id) && indexById.has(raw.id.trim())) {
        existingIdx = indexById.get(raw.id.trim());
      } else if (cleanRefInput && indexByRef.has(cleanRefInput.toLowerCase())) {
        existingIdx = indexByRef.get(cleanRefInput.toLowerCase());
      }
    }

    const basePayload: Record<string, unknown> = {
      name: cleanName,
      ...(cleanBrand ? { brand: cleanBrand } : {}),
      ref: cleanRefInput,
      domain: cleanDomain,
      category: cleanCategory,
      ...(cleanCategoryLabel ? { categoryLabel: cleanCategoryLabel } : {}),
      ...(cleanSubGroup ? { subGroup: cleanSubGroup } : {}),
      ...(cleanSubGroupLabel ? { subGroupLabel: cleanSubGroupLabel } : {}),
      price: cleanPrice,
      ...(cleanOldPrice !== undefined && cleanOldPrice !== null && cleanOldPrice > 0 ? { oldPrice: cleanOldPrice } : {}),
      stock: normalizedStock,
      stockStatus: cleanStockStatus,
      inStock: cleanInStock,
      description: cleanDescription,
      specs: cleanSpecs,
      details: cleanDetails,
      hasRealPhoto: Boolean(cleanImage),
      image: cleanImage,
      ...(cleanVideo ? { videoUrl: cleanVideo } : { videoUrl: null }),
      ...(cleanDatasheet ? { datasheetUrl: cleanDatasheet, pdfUrl: cleanDatasheet } : { datasheetUrl: null, pdfUrl: null }),
      isPublished,
      isDraft,
      isPromo: Boolean(raw.isPromo || (cleanOldPrice !== undefined && cleanOldPrice !== null && cleanOldPrice > cleanPrice)),
      isNew: Boolean(raw.isNew || raw.isNewArrival),
      isNewArrival: Boolean(raw.isNewArrival || raw.isNew),
      isFlashSale: Boolean(raw.isFlashSale),
      isFeaturedOnHome: Boolean(raw.isFeaturedOnHome)
    };

    if (existingIdx !== undefined) {
      const current = nextProducts[existingIdx] || {};
      const merged = normalizeProductRecord({
        ...current,
        ...basePayload,
        id: current.id,
        ref: cleanRefInput || current.ref,
        createdAt: current.createdAt || nowIso,
        updatedAt: nowIso
      }) || {
        ...current,
        ...basePayload,
        id: current.id,
        updatedAt: nowIso
      };
      nextProducts[existingIdx] = merged;
      importedProducts.push(merged);
      updatedCount += 1;
    } else {
      const safeId =
        (typeof raw.id === 'string' && !usedIds.has(raw.id.trim()) && validateSafeId(raw.id)) ||
        `prod-csv-${Date.now()}-${i}-${Math.floor(100 + Math.random() * 900)}`;
      const created = normalizeProductRecord({
        ...basePayload,
        id: safeId,
        createdAt: nowIso
      }) || {
        ...basePayload,
        id: safeId,
        createdAt: nowIso
      };
      newItems.push(created);
      importedProducts.push(created);
      createdCount += 1;
      if (typeof created.id === 'string') {
        usedIds.add(created.id);
      }
    }
  }

  const finalProducts = [...newItems, ...nextProducts];
  await writeJson(PRODUCTS_FILE, finalProducts);
  const modeAuditLabel =
    importMode === 'single' ? 'Ajout unitaire' : importMode === 'batch' ? 'Import multiple' : 'Import CSV';
  await addServerAuditLog(
    admin.name,
    importMode === 'single' ? 'create_product' : 'import_products_csv',
    `${modeAuditLabel} (${cleanFilename}) : ${createdCount} créé(s), ${updatedCount} mis à jour`,
    'product'
  );
  broadcastDataChanged('products');

  res.status(200).json({
    success: true,
    createdCount,
    updatedCount,
    importedCount: importedProducts.length,
    importedProducts,
    products: finalProducts
  });
}));

app.put('/api/admin/products/:id', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_products');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  const updateData = req.body;
  if (!id || !updateData || typeof updateData !== 'object' || Array.isArray(updateData)) {
    return res.status(400).json({ success: false, error: 'Identifiant ou données produit invalides.' });
  }
  const cleanUpdateName = updateData.name !== undefined
    ? formatProductTitleServer(sanitizePlainText(updateData.name, { minLength: 1, maxLength: 240, required: true }))
    : undefined;
  if (updateData.name !== undefined && !cleanUpdateName) {
    return res.status(400).json({ success: false, error: 'Nom de produit valide requis (max 240 caractères).' });
  }
  const cleanUpdateDescription = updateData.description !== undefined
    ? sanitizePlainText(updateData.description, { maxLength: 12000, allowNewlines: true })
    : undefined;
  if (cleanUpdateDescription === null) {
    return res.status(400).json({ success: false, error: 'Description produit trop longue (max 12 000 caractères).' });
  }
  const cleanPrice = updateData.price !== undefined ? validateSafeNonNegativeInt(updateData.price, { max: 500_000_000 }) : undefined;
  if (updateData.price !== undefined && cleanPrice === null) {
    return res.status(400).json({ success: false, error: 'Prix du produit invalide.' });
  }
  const cleanStock = updateData.stock !== undefined ? validateSafeNonNegativeInt(updateData.stock, { max: 1_000_000 }) : undefined;
  if (updateData.stock !== undefined && cleanStock === null) {
    return res.status(400).json({ success: false, error: 'Stock du produit invalide.' });
  }
  const validatedImage = updateData.image !== undefined ? validateSafeUrlOrPath(updateData.image, PRODUCT_IMAGE_MAX_LEN) : undefined;
  if (validatedImage === null) {
    return res.status(400).json({ success: false, error: 'URL d’image invalide ou image trop volumineuse (compressez à moins de 80 Ko).' });
  }
  const validatedVideo = updateData.videoUrl !== undefined ? validateSafeUrlOrPath(updateData.videoUrl, 2048) : undefined;
  const validatedYoutube = updateData.youtubeUrl !== undefined ? validateSafeUrlOrPath(updateData.youtubeUrl, 2048) : undefined;
  const validatedDatasheet = updateData.datasheetUrl !== undefined
    ? validateSafeUrlOrPath(updateData.datasheetUrl, 2048)
    : updateData.pdfUrl !== undefined
    ? validateSafeUrlOrPath(updateData.pdfUrl, 2048)
    : undefined;
  if (validatedVideo === null || validatedYoutube === null || validatedDatasheet === null) {
    const invalidUrlFields: string[] = [];
    if (validatedVideo === null) invalidUrlFields.push('videoUrl');
    if (validatedYoutube === null) invalidUrlFields.push('youtubeUrl');
    if (validatedDatasheet === null) invalidUrlFields.push('datasheetUrl/pdfUrl');
    return res.status(400).json({
      success: false,
      fields: invalidUrlFields,
      error: `URL invalide pour le(s) champ(s) : ${invalidUrlFields.join(', ')}.`
    });
  }
  const cleanImage = validatedImage !== undefined
    ? await offloadDataImageIfCloudConfigured(validatedImage)
    : undefined;

  const nowIso = new Date().toISOString();
  const products = await readJson<any[]>(PRODUCTS_FILE, []);
  const idx = products.findIndex((p) => p.id === id);

  const normalizedUpdate = {
    ...updateData,
    ...(cleanUpdateName !== undefined ? { name: cleanUpdateName } : {}),
    ...(cleanUpdateDescription !== undefined ? { description: cleanUpdateDescription } : {}),
    ...(cleanPrice !== undefined && cleanPrice !== null ? { price: cleanPrice } : {}),
    ...(cleanStock !== undefined && cleanStock !== null ? { stock: cleanStock } : {}),
    ...(cleanImage !== undefined && cleanImage !== null ? { image: cleanImage } : {}),
    ...(validatedVideo !== undefined ? { videoUrl: validatedVideo || null } : {}),
    ...(validatedYoutube !== undefined ? { youtubeUrl: validatedYoutube || null } : {}),
    ...(validatedDatasheet !== undefined ? { datasheetUrl: validatedDatasheet || null, pdfUrl: validatedDatasheet || null } : {}),
    updatedAt: nowIso
  };

  if (idx === -1) {
    const newProd = normalizeProductRecord({ ...normalizedUpdate, id }) || { ...normalizedUpdate, id };
    products.push(newProd);
    await writeJson(PRODUCTS_FILE, products);
    broadcastDataChanged('products');
    return res.json({ success: true, product: newProd });
  }

  products[idx] = normalizeProductRecord({ ...products[idx], ...normalizedUpdate, id }) || {
    ...products[idx],
    ...normalizedUpdate,
    id
  };
  await writeJson(PRODUCTS_FILE, products);
  await addServerAuditLog(admin.name, 'update_product', `Modification du produit "${products[idx].name}" (${products[idx].ref})`, 'product', id);
  broadcastDataChanged('products');
  res.json({ success: true, product: products[idx] });
}));

app.post('/api/admin/products/optimize-images', uploadAndImportRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_products');
  if (!admin) return;

  const rawUpdates = Array.isArray(req.body?.updates) ? req.body.updates : [];
  const rawBoutiques = Array.isArray(req.body?.boutiques) ? req.body.boutiques : [];
  if (rawUpdates.length === 0 && rawBoutiques.length === 0) {
    return res.status(400).json({ success: false, error: 'Aucune image optimisée fournie.' });
  }
  if (rawUpdates.length > 500 || rawBoutiques.length > 30) {
    return res.status(400).json({ success: false, error: 'Lot d’optimisation trop volumineux.' });
  }

  const updateMap = new Map<string, string>();
  for (const entry of rawUpdates) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const id = validateSafeId((entry as { id?: unknown }).id);
    const validatedImage = validateSafeUrlOrPath((entry as { image?: unknown }).image, PRODUCT_IMAGE_MAX_LEN);
    if (!id || !validatedImage) continue;
    const storedUrl = await offloadDataImageIfCloudConfigured(validatedImage);
    if (storedUrl) updateMap.set(id, storedUrl);
  }

  let updatedProductsCount = 0;
  let products = await readJson<any[]>(PRODUCTS_FILE, []);
  if (updateMap.size > 0) {
    const nowIso = new Date().toISOString();
    products = products.map((item) => {
      if (!item || typeof item.id !== 'string') return item;
      const nextImage = updateMap.get(item.id);
      if (!nextImage) return item;
      updatedProductsCount += 1;
      return normalizeProductRecord({
        ...item,
        image: nextImage,
        hasRealPhoto: true,
        updatedAt: nowIso
      }) || {
        ...item,
        image: nextImage,
        hasRealPhoto: true,
        updatedAt: nowIso
      };
    });
    if (updatedProductsCount > 0) {
      await writeJson(PRODUCTS_FILE, products);
      broadcastDataChanged('products');
    }
  }

  let updatedBoutiquesCount = 0;
  let nextBoutiques: unknown[] | undefined;
  if (rawBoutiques.length > 0) {
    const logoMap = new Map<string, string>();
    for (const b of rawBoutiques) {
      if (!b || typeof b !== 'object' || Array.isArray(b)) continue;
      const bId = validateSafeId((b as { id?: unknown }).id);
      const validatedLogo = validateSafeUrlOrPath((b as { logoUrl?: unknown }).logoUrl, PRODUCT_IMAGE_MAX_LEN);
      if (!bId || !validatedLogo) continue;
      const storedLogo = await offloadDataImageIfCloudConfigured(validatedLogo);
      if (storedLogo) logoMap.set(bId, storedLogo);
    }
    if (logoMap.size > 0) {
      const config = await loadConfig();
      if (Array.isArray(config.boutiques)) {
        config.boutiques = config.boutiques.map((b: Record<string, unknown>) => {
          const bId = typeof b.id === 'string' ? b.id : '';
          const nextLogo = logoMap.get(bId);
          if (!nextLogo) return b;
          updatedBoutiquesCount += 1;
          return { ...b, logoUrl: nextLogo };
        });
        if (updatedBoutiquesCount > 0) {
          await saveConfig(config);
          nextBoutiques = config.boutiques;
          broadcastDataChanged('config');
        }
      }
    }
  }

  if (updatedProductsCount > 0 || updatedBoutiquesCount > 0) {
    await addServerAuditLog(
      admin.name,
      'optimize_images',
      `Optimisation WebP effectuée (${updatedProductsCount} produit(s), ${updatedBoutiquesCount} logo(s) boutique)`,
      'product'
    );
  }

  res.json({
    success: true,
    updatedProductsCount,
    updatedBoutiquesCount,
    products,
    ...(nextBoutiques ? { boutiques: nextBoutiques } : {})
  });
}));

app.delete('/api/admin/products/:id', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'delete_products');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const products = await readJson<any[]>(PRODUCTS_FILE, []);
  const target = products.find((p) => p.id === id);
  if (!target) return res.status(404).json({ success: false, error: 'Produit introuvable.' });
  const filtered = products.filter((p) => p.id !== id);

  await writeJson(PRODUCTS_FILE, filtered);
  const configAfterDelete = await loadConfig();
  const nextDeletedIds = Array.from(
    new Set([...(Array.isArray(configAfterDelete.deletedProductIds) ? configAfterDelete.deletedProductIds : []), id])
  );
  configAfterDelete.deletedProductIds = nextDeletedIds;
  await saveConfig(configAfterDelete);

  await deleteArchiveRecordsByEntityId(target.id, ['product']);
  const productMirrorFilters = [{ column: 'id', value: target.id }];
  if (typeof target.websiteId === 'string' && target.websiteId.trim()) {
    productMirrorFilters.push({ column: 'id', value: target.websiteId.trim() });
  }
  const skuValue = typeof target.sku === 'string' && target.sku.trim()
    ? target.sku.trim()
    : typeof target.ref === 'string' && target.ref.trim()
      ? target.ref.trim()
      : '';
  if (skuValue) {
    productMirrorFilters.push({ column: 'sku', value: skuValue });
  }
  await deleteSupabaseMirrorRows('products', productMirrorFilters);
  await cleanupUnreferencedArchiveMedia([target], true);

  await addServerAuditLog(admin.name, 'delete_product', `Suppression définitive du produit "${target.name}" (${target.ref})`, 'product', id);
  broadcastDataChanged('products');
  broadcastDataChanged('archives');
  res.json({ success: true, deletedId: id, message: 'Produit supprimé définitivement.' });
}));

function hashEnrollmentToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function verifyEnrollmentToken(token: unknown, storedHash: unknown): boolean {
  if (typeof token !== 'string' || typeof storedHash !== 'string' || !token || !storedHash) return false;
  const actualBuf = Buffer.from(hashEnrollmentToken(token), 'hex');
  const expectedBuf = Buffer.from(storedHash, 'hex');
  if (actualBuf.length === 0 || actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

const ACADEMY_ACTION_TYPES = new Set(['enroll', 'payment', 'external', 'whatsapp', 'form']);
const ACADEMY_HERO_ANIMATIONS = new Set(['floating', 'parallax', 'gold-shimmer', 'none']);
const ACADEMY_COURSE_STATUSES = new Set(['published', 'draft', 'suspended', 'archived']);

const DEFAULT_ACADEMY_DOMAINS_SERVER: Array<{
  id: 'informatique' | 'electronique' | 'electrotechnique';
  label: string;
  description: string;
  isActive: boolean;
  categories: string[];
}> = [
  {
    id: 'informatique',
    label: 'Informatique',
    description: 'Développement, réseaux, bureautique et systèmes numériques.',
    isActive: true,
    categories: ['Réseaux & Télécoms', 'Développement Web', 'Maintenance Informatique', 'Bureautique & Data']
  },
  {
    id: 'electronique',
    label: 'Électronique',
    description: 'Conception de circuits, microcontrôleurs, IoT et réparation.',
    isActive: true,
    categories: ['Électronique embarquée', 'Arduino & IoT', 'Réparation cartes', 'Capteurs & Mesures']
  },
  {
    id: 'electrotechnique',
    label: 'Électrotechnique',
    description: 'Installations électriques, énergie solaire, automatismes et puissance.',
    isActive: true,
    categories: ['Énergie Solaire', 'Installations Bâtiment', 'Automatismes Industriels', 'Maintenance Électrique']
  }
];

const DEFAULT_ACADEMY_CONFIG_SERVER = {
  heroTitle: 'ELECTRO-MEN ACADÉMIQUE',
  heroSubtitle: 'Formation pratique : apprendre avec des livrables et des compétences concrètes.',
  heroImageUrl: '',
  heroAnimation: 'gold-shimmer',
  heroCta: {
    enabled: false,
    label: 'Découvrir nos formations',
    actionType: 'enroll',
    targetUrl: '',
    whatsappNumber: '+22667314605',
    whatsappMessage: 'Bonjour ELECTRO-MEN, je souhaite des informations sur vos formations.'
  },
  domains: DEFAULT_ACADEMY_DOMAINS_SERVER,
  emptyStateTitle: 'Aucune formation publiée pour le moment',
  emptyStateMessage: 'Nos prochains programmes pratiques en Informatique, Électronique et Électrotechnique seront publiés ici très bientôt.'
};

function sanitizeAcademyDomains(raw: unknown): Array<{
  id: 'informatique' | 'electronique' | 'electrotechnique';
  label: string;
  description: string;
  isActive: boolean;
  categories: string[];
}> {
  const allowedIds = ['informatique', 'electronique', 'electrotechnique'] as const;
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_ACADEMY_DOMAINS_SERVER;
  }
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of raw) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      if (typeof rec.id === 'string' && allowedIds.includes(rec.id as any)) {
        byId.set(rec.id, rec);
      }
    }
  }
  return DEFAULT_ACADEMY_DOMAINS_SERVER.map((def) => {
    const incoming = byId.get(def.id);
    if (!incoming) return def;
    const label = sanitizePlainText(incoming.label, { maxLength: 120 }) || def.label;
    const description =
      incoming.description !== undefined
        ? (sanitizePlainText(incoming.description, { maxLength: 600, allowNewlines: true }) ?? '')
        : def.description;
    const isActive = incoming.isActive !== false;
    const categories = Array.isArray(incoming.categories)
      ? incoming.categories
          .map((cat) => sanitizePlainText(cat, { maxLength: 120 }))
          .filter((v): v is string => Boolean(v && v.trim()))
          .slice(0, 60)
      : def.categories;
    return {
      id: def.id,
      label,
      description,
      isActive,
      categories
    };
  });
}

function sortCoursesByDisplayOrder<T extends { displayOrder?: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const orderA = typeof a?.displayOrder === 'number' && Number.isFinite(a.displayOrder) ? a.displayOrder : 9999;
    const orderB = typeof b?.displayOrder === 'number' && Number.isFinite(b.displayOrder) ? b.displayOrder : 9999;
    return orderA - orderB;
  });
}

function sanitizeAcademyButtonConfig(raw: unknown): {
  enabled: boolean;
  label: string;
  actionType: 'enroll' | 'payment' | 'external' | 'whatsapp' | 'form';
  targetUrl: string;
  whatsappNumber: string;
  whatsappMessage: string;
} | null | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const enabled = Boolean(source.enabled);
  const label = sanitizePlainText(source.label, { maxLength: 80 }) ?? '';
  const rawAction = typeof source.actionType === 'string' ? source.actionType : 'enroll';
  const actionType = ACADEMY_ACTION_TYPES.has(rawAction)
    ? (rawAction as 'enroll' | 'payment' | 'external' | 'whatsapp' | 'form')
    : 'enroll';
  const rawTarget = typeof source.targetUrl === 'string' ? source.targetUrl.trim() : '';
  const cleanTarget = rawTarget ? validateSafeUrlOrPath(rawTarget, 2048) : '';
  if (rawTarget && cleanTarget === null) return null;
  const rawWaNumber = typeof source.whatsappNumber === 'string' ? source.whatsappNumber.replace(/[^\d+\s-]/g, '').trim().slice(0, 28) : '';
  const whatsappMessage = sanitizePlainText(source.whatsappMessage, { maxLength: 500, allowNewlines: true }) ?? '';
  return {
    enabled,
    label: label || 'En savoir plus',
    actionType,
    targetUrl: cleanTarget || '',
    whatsappNumber: rawWaNumber || '+22667314605',
    whatsappMessage
  };
}

function normalizeAcademyConfig(raw: unknown, fallbackVideoUrl?: string): Record<string, unknown> {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const cleanTitle =
    sanitizePlainText(source.heroTitle, { maxLength: 240 }) ||
    DEFAULT_ACADEMY_CONFIG_SERVER.heroTitle;
  const cleanSubtitle =
    source.heroSubtitle !== undefined && source.heroSubtitle !== null
      ? (sanitizePlainText(source.heroSubtitle, { maxLength: 1000, allowNewlines: true }) ?? '')
      : DEFAULT_ACADEMY_CONFIG_SERVER.heroSubtitle;
  const rawImage = typeof source.heroImageUrl === 'string' ? source.heroImageUrl.trim() : '';
  const cleanImage = rawImage ? (validateSafeUrlOrPath(rawImage, 120_000) || '') : '';
  const rawAnim = typeof source.heroAnimation === 'string' ? source.heroAnimation : '';
  const heroAnimation = ACADEMY_HERO_ANIMATIONS.has(rawAnim)
    ? rawAnim
    : DEFAULT_ACADEMY_CONFIG_SERVER.heroAnimation;
  const cleanCta = sanitizeAcademyButtonConfig(source.heroCta);
  const hasExplicitVideo = Object.prototype.hasOwnProperty.call(source, 'formationsVideoUrl');
  const rawVideo = hasExplicitVideo
    ? (typeof source.formationsVideoUrl === 'string' ? source.formationsVideoUrl.trim() : '')
    : (fallbackVideoUrl || '');
  const cleanVideo = rawVideo && !rawVideo.includes('electromen-hero.mp4')
    ? (validateSafeUrlOrPath(rawVideo, 2048) || '')
    : '';
  const cleanEmptyTitle =
    source.emptyStateTitle !== undefined && source.emptyStateTitle !== null
      ? (sanitizePlainText(source.emptyStateTitle, { maxLength: 240 }) ?? '')
      : DEFAULT_ACADEMY_CONFIG_SERVER.emptyStateTitle;
  const cleanEmptyMessage =
    source.emptyStateMessage !== undefined && source.emptyStateMessage !== null
      ? (sanitizePlainText(source.emptyStateMessage, { maxLength: 1200, allowNewlines: true }) ?? '')
      : DEFAULT_ACADEMY_CONFIG_SERVER.emptyStateMessage;

  return {
    heroTitle: cleanTitle,
    heroSubtitle: cleanSubtitle,
    heroImageUrl: cleanImage,
    heroAnimation,
    heroCta: cleanCta || DEFAULT_ACADEMY_CONFIG_SERVER.heroCta,
    formationsVideoUrl: cleanVideo,
    domains: sanitizeAcademyDomains(source.domains),
    emptyStateTitle: cleanEmptyTitle,
    emptyStateMessage: cleanEmptyMessage,
    ...(typeof source.updatedBy === 'string' && source.updatedBy.trim() ? { updatedBy: source.updatedBy.trim() } : {}),
    ...(typeof source.updatedAt === 'string' && source.updatedAt.trim() ? { updatedAt: source.updatedAt.trim() } : {})
  };
}

function sanitizeCourseStringList(raw: unknown, maxItems = 30, maxLen = 240): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => sanitizePlainText(item, { maxLength: maxLen }))
    .filter((v): v is string => Boolean(v && v.trim()))
    .slice(0, maxItems);
}

function sanitizeCourseSyllabus(raw: unknown): Array<Record<string, unknown>> | null {
  if (raw === undefined) return null;
  if (!Array.isArray(raw)) return null;
  const result: Array<Record<string, unknown>> = [];
  for (let i = 0; i < Math.min(raw.length, 60); i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const mod = entry as Record<string, unknown>;
    const title = sanitizePlainText(mod.title, { maxLength: 160 });
    if (!title) continue;
    const rawId = typeof mod.id === 'string' ? mod.id.trim() : '';
    const id = validateSafeId(rawId) || `mod-${Date.now()}-${i}`;
    const duration = sanitizePlainText(mod.duration, { maxLength: 60 }) ?? '';
    const description = sanitizePlainText(mod.description, { maxLength: 1000, allowNewlines: true }) ?? '';
    const summary = sanitizePlainText(mod.summary, { maxLength: 400, allowNewlines: true }) ?? '';
    const rawVideoUrl = typeof mod.videoUrl === 'string' ? mod.videoUrl.trim() : '';
    const videoUrl = rawVideoUrl ? (validateSafeUrlOrPath(rawVideoUrl, 2048) || undefined) : undefined;
    const rawPdfUrl = typeof mod.pdfUrl === 'string' ? mod.pdfUrl.trim() : '';
    const pdfUrl = rawPdfUrl ? (validateSafeUrlOrPath(rawPdfUrl, 2048) || undefined) : undefined;
    const pdfTitle = sanitizePlainText(mod.pdfTitle, { maxLength: 120 }) ?? undefined;
    result.push({
      id,
      title,
      duration,
      ...(description ? { description } : {}),
      ...(summary ? { summary } : {}),
      ...(videoUrl ? { videoUrl } : {}),
      ...(pdfUrl ? { pdfUrl } : {}),
      ...(pdfTitle ? { pdfTitle } : {}),
      ...(typeof mod.isFree === 'boolean' ? { isFree: mod.isFree } : {})
    });
  }
  return result;
}

app.get('/api/academy-config', publicCatalogRateLimiter, asyncRoute(async (_req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const config = await loadConfig();
  res.json({
    success: true,
    academyConfig: normalizeAcademyConfig(config.academyConfig, config.formationsVideoUrl)
  });
}));

app.put('/api/admin/academy-config', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_courses');
  if (!admin) return;
  const body = req.body || {};
  if (typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ success: false, error: 'Données de configuration Académie invalides.' });
  }

  const cleanTitle = sanitizePlainText(body.heroTitle, { minLength: 1, maxLength: 240, required: true });
  if (!cleanTitle) {
    return res.status(400).json({ success: false, error: 'Le titre du Hero Académie est obligatoire (max 240 caractères).' });
  }
  const cleanSubtitle = body.heroSubtitle !== undefined
    ? (sanitizePlainText(body.heroSubtitle, { maxLength: 1000, allowNewlines: true }) ?? null)
    : '';
  if (cleanSubtitle === null) {
    return res.status(400).json({ success: false, error: 'Sous-titre du Hero Académie trop long (max 1 000 caractères).' });
  }
  const hasHeroImageField = Object.prototype.hasOwnProperty.call(body, 'heroImageUrl');
  const clearHeroImage = body.clearHeroImage === true;
  const rawImageUrl = typeof body.heroImageUrl === 'string' ? body.heroImageUrl.trim() : '';
  const cleanImageUrl = rawImageUrl ? validateSafeUrlOrPath(rawImageUrl, 120_000) : '';
  if (rawImageUrl && cleanImageUrl === null) {
    return res.status(400).json({ success: false, error: 'URL d’image du Hero invalide.' });
  }
  const rawAnim = typeof body.heroAnimation === 'string' ? body.heroAnimation : 'none';
  if (!ACADEMY_HERO_ANIMATIONS.has(rawAnim)) {
    return res.status(400).json({ success: false, error: 'Type d’animation Hero invalide.' });
  }
  const cleanCta = sanitizeAcademyButtonConfig(body.heroCta);
  if (cleanCta === null) {
    return res.status(400).json({ success: false, error: 'Configuration du bouton CTA du Hero invalide.' });
  }
  const hasVideoField = Object.prototype.hasOwnProperty.call(body, 'formationsVideoUrl');
  const rawVideoUrl = typeof body.formationsVideoUrl === 'string' ? body.formationsVideoUrl.trim() : '';
  const cleanVideoUrl = rawVideoUrl ? validateSafeUrlOrPath(rawVideoUrl, 2048) : (hasVideoField ? '' : undefined);
  if (rawVideoUrl && cleanVideoUrl === null) {
    return res.status(400).json({ success: false, error: 'URL de vidéo principale invalide.' });
  }

  const config = await loadConfig();
  const existingNormalized = normalizeAcademyConfig(config.academyConfig, config.formationsVideoUrl);
  const existingHeroImage = typeof existingNormalized.heroImageUrl === 'string'
    ? existingNormalized.heroImageUrl.trim()
    : '';
  const resolvedHeroImageUrl = clearHeroImage
    ? ''
    : hasHeroImageField && cleanImageUrl
    ? cleanImageUrl
    : existingHeroImage;
  const nowIso = new Date().toISOString();
  const nextFormationsVideo = hasVideoField
    ? (cleanVideoUrl || '')
    : (config.formationsVideoUrl && !config.formationsVideoUrl.includes('electromen-hero.mp4') ? config.formationsVideoUrl : '');
  const nextDomains =
    body.domains !== undefined
      ? sanitizeAcademyDomains(body.domains)
      : (existingNormalized.domains as Array<Record<string, unknown>>);
  const nextEmptyTitle =
    body.emptyStateTitle !== undefined
      ? (sanitizePlainText(body.emptyStateTitle, { maxLength: 240 }) ?? '')
      : String(existingNormalized.emptyStateTitle ?? DEFAULT_ACADEMY_CONFIG_SERVER.emptyStateTitle);
  const nextEmptyMessage =
    body.emptyStateMessage !== undefined
      ? (sanitizePlainText(body.emptyStateMessage, { maxLength: 1200, allowNewlines: true }) ?? '')
      : String(existingNormalized.emptyStateMessage ?? DEFAULT_ACADEMY_CONFIG_SERVER.emptyStateMessage);

  const nextAcademyConfig = {
    heroTitle: cleanTitle,
    heroSubtitle: cleanSubtitle,
    heroImageUrl: resolvedHeroImageUrl,
    heroAnimation: rawAnim,
    heroCta: cleanCta || DEFAULT_ACADEMY_CONFIG_SERVER.heroCta,
    formationsVideoUrl: nextFormationsVideo,
    domains: nextDomains,
    emptyStateTitle: nextEmptyTitle,
    emptyStateMessage: nextEmptyMessage,
    updatedBy: admin.name,
    updatedAt: nowIso
  };
  config.academyConfig = nextAcademyConfig;
  if (hasVideoField) {
    config.formationsVideoUrl = cleanVideoUrl || '';
  }
  await saveConfig(config);

  // Relecture contrôlée immédiate pour garantir que l'enregistrement a réellement persisté
  const rereadConfig = await loadConfig();
  const verifiedAcademyConfig = normalizeAcademyConfig(
    rereadConfig.academyConfig,
    rereadConfig.formationsVideoUrl
  );
  const verifiedHeroImage = typeof verifiedAcademyConfig.heroImageUrl === 'string'
    ? verifiedAcademyConfig.heroImageUrl.trim()
    : '';
  if (verifiedHeroImage !== resolvedHeroImageUrl) {
    return res.status(500).json({
      success: false,
      code: 'PERSISTENCE_MISMATCH',
      error: `Échec de vérification après sauvegarde : l’image du Hero attendue (« ${resolvedHeroImageUrl || 'vide'} ») ne correspond pas à la valeur relue (« ${verifiedHeroImage || 'vide'} »).`
    });
  }

  broadcastDataChanged('academy');
  broadcastDataChanged('config');

  await addServerAuditLog(
    admin.name,
    'update_academy_config',
    `Mise à jour du Hero Académie (« ${cleanTitle} », animation : ${rawAnim}, image : ${verifiedHeroImage ? 'définie' : 'vide'})`,
    'config',
    'academy'
  );
  res.json({ success: true, academyConfig: verifiedAcademyConfig });
}));

app.get('/api/courses', publicCatalogRateLimiter, asyncRoute(async (_req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const [courses, config] = await Promise.all([
    readJson<any[]>(COURSES_FILE, []),
    readJson<AdminConfig>(CONFIG_FILE, DEFAULT_CONFIG)
  ]);
  const deletedCourseIdSet = new Set(
    Array.isArray(config.deletedCourseIds)
      ? config.deletedCourseIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []
  );
  res.json({
    success: true,
    courses: sortCoursesByDisplayOrder(courses)
      .filter((c) => !deletedCourseIdSet.has(String(c?.id || '')))
      .map(sanitizeCourseForPublic)
  });
}));

app.get('/api/admin/courses', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_courses');
  if (!admin) return;
  applyNoCacheHeaders(res);
  const [courses, config] = await Promise.all([
    readJson<any[]>(COURSES_FILE, []),
    readJson<AdminConfig>(CONFIG_FILE, DEFAULT_CONFIG)
  ]);
  const deletedCourseIdSet = new Set(
    Array.isArray(config.deletedCourseIds)
      ? config.deletedCourseIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []
  );
  res.json({
    success: true,
    courses: sortCoursesByDisplayOrder(courses).filter((c) => !deletedCourseIdSet.has(String(c?.id || '')))
  });
}));

app.post('/api/admin/courses/reorder', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_courses');
  if (!admin) return;
  const { orderedIds } = req.body || {};
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    return res.status(400).json({ success: false, error: 'Liste d’ordre des formations invalide.' });
  }
  const safeIds = orderedIds
    .map((id: unknown) => validateSafeId(String(id || '')))
    .filter((id): id is string => Boolean(id));
  if (safeIds.length === 0) {
    return res.status(400).json({ success: false, error: 'Aucun identifiant de formation valide.' });
  }

  const courses = await readJson<any[]>(COURSES_FILE, []);
  const orderMap = new Map<string, number>();
  safeIds.forEach((id, index) => {
    orderMap.set(id, index + 1);
  });
  const nowIso = new Date().toISOString();
  let nextFallbackOrder = safeIds.length + 1;
  const updatedCourses = courses.map((course) => {
    if (orderMap.has(course.id)) {
      return {
        ...course,
        displayOrder: orderMap.get(course.id),
        updatedBy: admin.name,
        updatedAt: nowIso
      };
    }
    return {
      ...course,
      displayOrder:
        typeof course.displayOrder === 'number' && Number.isFinite(course.displayOrder)
          ? course.displayOrder + safeIds.length
          : nextFallbackOrder++
    };
  });

  await writeJson(COURSES_FILE, sortCoursesByDisplayOrder(updatedCourses));
  broadcastDataChanged('courses');
  await addServerAuditLog(
    admin.name,
    'reorder_courses',
    `Réorganisation de l’ordre d’affichage de ${safeIds.length} formation(s)`,
    'course',
    'reorder'
  );
  res.json({ success: true, courses: sortCoursesByDisplayOrder(updatedCourses) });
}));

app.post('/api/admin/courses', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_courses');
  if (!admin) return;
  const {
    title,
    domain,
    category,
    summary,
    description,
    imageUrl,
    videoUrl,
    accessUrl,
    pdfUrl,
    pdfTitle,
    duration,
    coursesCount,
    modulesCount,
    level,
    pedagogicalObjectives,
    prerequisites,
    deliverables,
    features,
    cta,
    syllabus,
    price,
    currency,
    isFree,
    isActive,
    displayOrder,
    status
  } = req.body || {};

  const cleanTitle = sanitizePlainText(title, { minLength: 1, maxLength: 240, required: true });
  if (!cleanTitle) {
    return res.status(400).json({ success: false, error: 'Titre de formation obligatoire (max 240 caractères).' });
  }
  if (!domain || !['electronique', 'electrotechnique', 'informatique'].includes(domain)) {
    return res.status(400).json({ success: false, error: 'Domaine pédagogique invalide (electronique, electrotechnique ou informatique).' });
  }
  const cleanCategory = sanitizePlainText(category, { maxLength: 160 }) || '';
  const cleanSummary = sanitizePlainText(summary, { maxLength: 1200, allowNewlines: true }) ?? '';
  const cleanDescription = sanitizePlainText(description, { maxLength: 12000, allowNewlines: true }) ?? '';
  const cleanImageUrl = validateSafeUrlOrPath(imageUrl, 120_000);
  const cleanVideoUrl = validateSafeUrlOrPath(videoUrl, 2048);
  const cleanAccessUrl = validateSafeUrlOrPath(accessUrl, 2048);
  const cleanPdfUrl = pdfUrl ? validateSafeUrlOrPath(pdfUrl, 2048) : '';
  const cleanPdfTitle = sanitizePlainText(pdfTitle, { maxLength: 240 }) ?? '';
  const cleanDuration = sanitizePlainText(duration, { maxLength: 120 }) ?? '';
  const cleanLevel = sanitizePlainText(level, { maxLength: 120 }) ?? '';
  const cleanCurrency = sanitizePlainText(currency, { maxLength: 24 }) || 'FCFA';
  const cleanCta = sanitizeAcademyButtonConfig(cta);
  const cleanSyllabus = sanitizeCourseSyllabus(syllabus) ?? [];
  const hasExplicitPrice = price !== undefined && price !== '' && price !== null;
  const parsedPrice = !hasExplicitPrice ? undefined : validateSafeNonNegativeInt(price, { max: 50_000_000 });
  const rawCount = coursesCount !== undefined ? coursesCount : modulesCount;
  const hasExplicitCount = rawCount !== undefined && rawCount !== '' && rawCount !== null;
  const parsedCoursesCount = !hasExplicitCount
    ? undefined
    : validateSafeNonNegativeInt(rawCount, { max: 1000 });
  const parsedDisplayOrder =
    displayOrder !== undefined && displayOrder !== '' && displayOrder !== null
      ? validateSafeNonNegativeInt(displayOrder, { max: 100_000 })
      : undefined;
  if (
    cleanImageUrl === null ||
    cleanVideoUrl === null ||
    cleanAccessUrl === null ||
    cleanPdfUrl === null ||
    cleanCta === null ||
    parsedPrice === null ||
    parsedDisplayOrder === null ||
    parsedCoursesCount === null ||
    (parsedCoursesCount !== undefined && parsedCoursesCount < 1)
  ) {
    const invalidCourseFields: string[] = [];
    if (cleanImageUrl === null) invalidCourseFields.push('imageUrl');
    if (cleanVideoUrl === null) invalidCourseFields.push('videoUrl');
    if (cleanAccessUrl === null) invalidCourseFields.push('accessUrl');
    if (cleanPdfUrl === null) invalidCourseFields.push('pdfUrl');
    if (cleanCta === null) invalidCourseFields.push('cta');
    if (parsedPrice === null) invalidCourseFields.push('price');
    if (parsedDisplayOrder === null) invalidCourseFields.push('displayOrder');
    if (parsedCoursesCount === null || (parsedCoursesCount !== undefined && parsedCoursesCount < 1)) {
      invalidCourseFields.push('coursesCount');
    }
    return res.status(400).json({
      success: false,
      fields: invalidCourseFields,
      error: `Champ(s) invalide(s) pour la formation : ${invalidCourseFields.join(', ')}.`
    });
  }

  const courses = await readJson<any[]>(COURSES_FILE, []);
  const initialStatus = ACADEMY_COURSE_STATUSES.has(status) ? status : 'published';
  const normalizedIsFree = Boolean(isFree || parsedPrice === 0);
  const finalPrice = normalizedIsFree ? 0 : parsedPrice;
  const nowIso = new Date().toISOString();
  const maxExistingOrder = courses.reduce(
    (max, item) =>
      typeof item?.displayOrder === 'number' && Number.isFinite(item.displayOrder)
        ? Math.max(max, item.displayOrder)
        : max,
    0
  );

  const newCourse = {
    id: `course-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    title: cleanTitle,
    domain,
    category: cleanCategory,
    ...(cleanSummary ? { summary: cleanSummary } : {}),
    description: cleanDescription,
    imageUrl: cleanImageUrl,
    videoUrl: cleanVideoUrl,
    accessUrl: cleanAccessUrl,
    hasAccessUrl: Boolean(cleanAccessUrl),
    ...(cleanPdfUrl ? { pdfUrl: cleanPdfUrl } : {}),
    ...(cleanPdfTitle ? { pdfTitle: cleanPdfTitle } : {}),
    duration: cleanDuration,
    ...(parsedCoursesCount !== undefined ? { coursesCount: parsedCoursesCount, modulesCount: parsedCoursesCount } : {}),
    level: cleanLevel,
    pedagogicalObjectives: sanitizeCourseStringList(pedagogicalObjectives, 20, 300),
    prerequisites: sanitizeCourseStringList(prerequisites, 20, 240),
    deliverables: sanitizeCourseStringList(deliverables, 20, 240),
    features: sanitizeCourseStringList(features, 20, 300),
    ...(cleanCta ? { cta: cleanCta } : {}),
    ...(finalPrice !== undefined ? { price: finalPrice } : {}),
    currency: cleanCurrency,
    isFree: normalizedIsFree,
    isActive: isActive !== undefined ? Boolean(isActive) : true,
    displayOrder: parsedDisplayOrder !== undefined ? parsedDisplayOrder : maxExistingOrder + 1,
    status: initialStatus,
    isPublished: initialStatus === 'published',
    dateAdded: new Date().toLocaleDateString('fr-FR'),
    updatedBy: admin.name,
    updatedAt: nowIso,
    syllabus: cleanSyllabus
  };

  courses.push(newCourse);
  await writeJson(COURSES_FILE, sortCoursesByDisplayOrder(courses));
  broadcastDataChanged('courses');

  await addServerAuditLog(admin.name, 'create_course', `Création de la formation "${newCourse.title}" (${newCourse.domain})`, 'course', newCourse.id);
  res.json({ success: true, course: newCourse });
}));

app.put('/api/admin/courses/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_courses');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  const body = req.body || {};
  if (!id || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ success: false, error: 'Identifiant ou données de formation invalides.' });
  }
  const courses = await readJson<any[]>(COURSES_FILE, []);
  const idx = courses.findIndex((c) => c.id === id);
  if (idx === -1) return res.status(404).json({ success: false, error: 'Formation introuvable.' });

  const current = courses[idx];
  const cleanTitle = body.title !== undefined ? sanitizePlainText(body.title, { minLength: 1, maxLength: 240, required: true }) : current.title;
  const cleanSummary = body.summary !== undefined ? (sanitizePlainText(body.summary, { maxLength: 1200, allowNewlines: true }) ?? '') : current.summary;
  const cleanDescription = body.description !== undefined ? sanitizePlainText(body.description, { maxLength: 12000, allowNewlines: true }) : current.description;
  const cleanImageUrl = body.imageUrl !== undefined ? validateSafeUrlOrPath(body.imageUrl, 120_000) : current.imageUrl;
  const cleanVideoUrl = body.videoUrl !== undefined ? validateSafeUrlOrPath(body.videoUrl, 2048) : current.videoUrl;
  const cleanAccessUrl = body.accessUrl !== undefined ? validateSafeUrlOrPath(body.accessUrl, 2048) : (current.accessUrl || '');
  const cleanPdfUrl = body.pdfUrl !== undefined ? (body.pdfUrl ? validateSafeUrlOrPath(body.pdfUrl, 2048) : '') : current.pdfUrl;
  const cleanPdfTitle = body.pdfTitle !== undefined ? (sanitizePlainText(body.pdfTitle, { maxLength: 240 }) ?? '') : current.pdfTitle;
  const cleanCurrency = body.currency !== undefined ? (sanitizePlainText(body.currency, { maxLength: 24 }) || 'FCFA') : (current.currency || 'FCFA');
  const cleanCta = body.cta !== undefined ? sanitizeAcademyButtonConfig(body.cta) : undefined;
  const cleanSyllabus = body.syllabus !== undefined ? sanitizeCourseSyllabus(body.syllabus) : null;
  const hasPriceUpdate = body.price !== undefined;
  const parsedPrice = !hasPriceUpdate
    ? current.price
    : body.price === '' || body.price === null
    ? undefined
    : validateSafeNonNegativeInt(body.price, { max: 50_000_000 });
  const rawCount = body.coursesCount !== undefined ? body.coursesCount : body.modulesCount;
  const hasCountUpdate = rawCount !== undefined;
  const parsedCoursesCount = !hasCountUpdate
    ? (current.coursesCount ?? current.modulesCount)
    : rawCount === '' || rawCount === null
    ? undefined
    : validateSafeNonNegativeInt(rawCount, { max: 1000 });
  const parsedDisplayOrder =
    body.displayOrder === undefined
      ? current.displayOrder
      : body.displayOrder === '' || body.displayOrder === null
      ? current.displayOrder
      : validateSafeNonNegativeInt(body.displayOrder, { max: 100_000 });

  if (
    !cleanTitle ||
    cleanDescription === null ||
    cleanImageUrl === null ||
    cleanVideoUrl === null ||
    cleanAccessUrl === null ||
    cleanPdfUrl === null ||
    cleanCta === null ||
    parsedPrice === null ||
    parsedDisplayOrder === null ||
    parsedCoursesCount === null ||
    (parsedCoursesCount !== undefined && parsedCoursesCount < 1)
  ) {
    const invalidCourseFields: string[] = [];
    if (!cleanTitle) invalidCourseFields.push('title');
    if (cleanDescription === null) invalidCourseFields.push('description');
    if (cleanImageUrl === null) invalidCourseFields.push('imageUrl');
    if (cleanVideoUrl === null) invalidCourseFields.push('videoUrl');
    if (cleanAccessUrl === null) invalidCourseFields.push('accessUrl');
    if (cleanPdfUrl === null) invalidCourseFields.push('pdfUrl');
    if (cleanCta === null) invalidCourseFields.push('cta');
    if (parsedPrice === null) invalidCourseFields.push('price');
    if (parsedDisplayOrder === null) invalidCourseFields.push('displayOrder');
    if (parsedCoursesCount === null || (parsedCoursesCount !== undefined && parsedCoursesCount < 1)) {
      invalidCourseFields.push('coursesCount');
    }
    return res.status(400).json({
      success: false,
      fields: invalidCourseFields,
      error: `Champ(s) invalide(s) lors de la mise à jour de la formation : ${invalidCourseFields.join(', ')}.`
    });
  }
  const nextStatus = typeof body.status === 'string' && ACADEMY_COURSE_STATUSES.has(body.status)
    ? body.status
    : (current.status || 'published');
  const normalizedIsFree = body.isFree !== undefined ? Boolean(body.isFree) : Boolean(current.isFree || parsedPrice === 0);
  const finalPrice = normalizedIsFree ? 0 : parsedPrice;
  const nowIso = new Date().toISOString();

  const { coursesCount: _oldCount, modulesCount: _oldModCount, price: _oldPrice, ...restCurrent } = current;

  const updated = {
    ...restCurrent,
    title: cleanTitle,
    category: body.category !== undefined ? (sanitizePlainText(body.category, { maxLength: 160 }) ?? '') : current.category,
    domain: body.domain && ['electronique', 'electrotechnique', 'informatique'].includes(body.domain) ? body.domain : current.domain,
    ...(cleanSummary !== undefined ? { summary: cleanSummary } : {}),
    description: cleanDescription,
    imageUrl: cleanImageUrl,
    videoUrl: cleanVideoUrl,
    accessUrl: cleanAccessUrl,
    hasAccessUrl: Boolean(cleanAccessUrl),
    ...(cleanPdfUrl !== undefined ? { pdfUrl: cleanPdfUrl || undefined } : {}),
    ...(cleanPdfTitle !== undefined ? { pdfTitle: cleanPdfTitle || undefined } : {}),
    duration: body.duration !== undefined ? (sanitizePlainText(body.duration, { maxLength: 120 }) ?? '') : current.duration,
    ...(parsedCoursesCount !== undefined ? { coursesCount: parsedCoursesCount, modulesCount: parsedCoursesCount } : {}),
    level: body.level !== undefined ? (sanitizePlainText(body.level, { maxLength: 120 }) ?? '') : current.level,
    ...(body.prerequisites !== undefined ? { prerequisites: sanitizeCourseStringList(body.prerequisites, 20, 240) } : {}),
    ...(body.deliverables !== undefined ? { deliverables: sanitizeCourseStringList(body.deliverables, 20, 240) } : {}),
    ...(body.pedagogicalObjectives !== undefined ? { pedagogicalObjectives: sanitizeCourseStringList(body.pedagogicalObjectives, 20, 300) } : {}),
    ...(body.features !== undefined ? { features: sanitizeCourseStringList(body.features, 20, 300) } : {}),
    ...(cleanCta !== undefined ? { cta: cleanCta } : {}),
    ...(cleanSyllabus !== null ? { syllabus: cleanSyllabus } : {}),
    ...(finalPrice !== undefined ? { price: finalPrice } : {}),
    currency: cleanCurrency,
    isFree: normalizedIsFree,
    isActive: body.isActive !== undefined ? Boolean(body.isActive) : (current.isActive !== false),
    ...(parsedDisplayOrder !== undefined ? { displayOrder: parsedDisplayOrder } : {}),
    status: nextStatus,
    id,
    isPublished: nextStatus === 'published',
    updatedBy: admin.name,
    updatedAt: nowIso
  };

  courses[idx] = updated;
  await writeJson(COURSES_FILE, sortCoursesByDisplayOrder(courses));
  broadcastDataChanged('courses');

  await addServerAuditLog(admin.name, 'update_course', `Modification de la formation "${updated.title}"`, 'course', id);
  res.json({ success: true, course: updated });
}));

app.patch('/api/admin/courses/:id/status', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_courses');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const { status, isActive } = req.body || {};
  if (status !== undefined && !ACADEMY_COURSE_STATUSES.has(status)) {
    return res.status(400).json({ success: false, error: 'Statut invalide.' });
  }
  if (status === undefined && isActive === undefined) {
    return res.status(400).json({ success: false, error: 'Aucun changement de statut fourni.' });
  }

  const courses = await readJson<any[]>(COURSES_FILE, []);
  const idx = courses.findIndex((c) => c.id === id);
  if (idx === -1) return res.status(404).json({ success: false, error: 'Formation introuvable.' });

  if (status !== undefined) {
    courses[idx].status = status;
    courses[idx].isPublished = status === 'published';
  }
  if (isActive !== undefined) {
    courses[idx].isActive = Boolean(isActive);
  }
  courses[idx].updatedBy = admin.name;
  courses[idx].updatedAt = new Date().toISOString();

  await writeJson(COURSES_FILE, courses);
  broadcastDataChanged('courses');

  await addServerAuditLog(
    admin.name,
    'update_course_status',
    `Statut de la formation "${courses[idx].title}" changé en ${courses[idx].status}${isActive !== undefined ? ` (active: ${Boolean(isActive)})` : ''}`,
    'course',
    id
  );
  res.json({ success: true, course: courses[idx] });
}));

app.delete('/api/admin/courses/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'delete_courses');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const courses = await readJson<any[]>(COURSES_FILE, []);
  const target = courses.find((c) => c.id === id);
  if (!target) return res.status(404).json({ success: false, error: 'Formation introuvable.' });

  const filtered = courses.filter((c) => c.id !== id);
  await writeJson(COURSES_FILE, filtered);
  const configAfterDelete = await readJson<AdminConfig>(CONFIG_FILE, DEFAULT_CONFIG);
  const nextDeletedCourseIds = Array.from(
    new Set([...(Array.isArray(configAfterDelete.deletedCourseIds) ? configAfterDelete.deletedCourseIds : []), id])
  );
  configAfterDelete.deletedCourseIds = nextDeletedCourseIds;
  await saveConfig(configAfterDelete);

  await deleteArchiveRecordsByEntityId(target.id, ['course']);
  await deleteSupabaseMirrorRows('courses', [{ column: 'id', value: target.id }]);
  await cleanupUnreferencedArchiveMedia([target], true);

  broadcastDataChanged('courses');
  broadcastDataChanged('archives');
  await addServerAuditLog(admin.name, 'delete_course', `Suppression définitive de la formation "${target.title}"`, 'course', id);
  res.json({ success: true, deletedId: id, message: 'Formation supprimée définitivement.' });
}));

// Course Enrollments & Payments (Reuse existing Mobile Money / Wallet / Admin Manual Validation flow)
const processingCourseEnrollments = new Set<string>();

app.post('/api/course-enrollments', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const body = req.body || {};
  const courseId = validateSafeId(body.courseId);
  if (!courseId) {
    return res.status(400).json({ success: false, error: 'Identifiant de formation invalide.' });
  }

  const courses = await readJson<any[]>(COURSES_FILE, []);
  const course = courses.find((c) => c.id === courseId && c.status !== 'draft' && c.status !== 'suspended' && c.isPublished !== false);
  if (!course) {
    return res.status(404).json({ success: false, error: 'Formation introuvable ou indisponible.' });
  }

  const studentName = sanitizePlainText(body.studentName, { minLength: 2, maxLength: 100, required: true });
  const studentPhone = validatePhoneInput(body.studentPhone);
  const studentEmail = body.studentEmail !== undefined && String(body.studentEmail).trim() !== ''
    ? validateEmailInput(body.studentEmail)
    : undefined;
  if (!studentName) {
    return res.status(400).json({ success: false, error: 'Veuillez saisir votre nom complet.' });
  }
  if (!studentPhone) {
    return res.status(400).json({ success: false, error: 'Veuillez renseigner un numéro WhatsApp / Mobile Money valide (8 chiffres minimum).' });
  }
  if (studentEmail === null) {
    return res.status(400).json({ success: false, error: 'Adresse e-mail invalide.' });
  }

  const hasNumericPrice = typeof course.price === 'number' && Number.isFinite(course.price) && course.price >= 0;
  if (!course.isFree && !hasNumericPrice) {
    return res.status(400).json({
      success: false,
      error: 'Tarif de cette formation non encore configuré par l’administration.'
    });
  }
  const authoritativeAmount = course.isFree || Number(course.price) === 0 ? 0 : Math.floor(Number(course.price));
  const rawMethod = sanitizePlainText(body.paymentMethod, { minLength: 2, maxLength: 100 }) || 'Orange Money';
  const useWallet = body.useWalletBalance === true || rawMethod === 'Solde Portefeuille Cash';

  const investor = await getAuthenticatedInvestor(req);
  if (useWallet && authoritativeAmount > 0 && !investor) {
    return res.status(401).json({ success: false, error: 'Connectez-vous à votre compte investisseur pour régler via votre portefeuille.' });
  }

  const rawIdempotencyKey = req.get('X-Idempotency-Key') ?? body.idempotencyKey;
  let idempotencyKey: string | undefined;
  if (rawIdempotencyKey !== undefined) {
    const validKey = validateSafeId(rawIdempotencyKey, 120);
    if (!validKey) {
      return res.status(400).json({ success: false, error: 'Clé d’idempotence invalide.' });
    }
    idempotencyKey = validKey;
  }

  const now = new Date();
  const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  })}`;
  const isInstantConfirmed = authoritativeAmount === 0 || (useWallet && Boolean(investor));
  const receiptToken = crypto.randomBytes(24).toString('hex');
  const receiptTokenHash = hashEnrollmentToken(receiptToken);

  let outcome;
  try {
    outcome = await createCourseEnrollmentAtomic<AtomicCourseEnrollmentRecord>({
      idempotencyKey,
      payWithWallet: useWallet && authoritativeAmount > 0,
      investorId: investor?.id,
      amount: authoritativeAmount,
      buildEnrollment: () => ({
        id: `enr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        reference: `FRM-${Math.floor(10000 + Math.random() * 90000)}`,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        courseId: course.id,
        courseTitle: String(course.title || 'Formation ELECTRO-MEN'),
        amount: authoritativeAmount,
        studentName,
        studentPhone,
        ...(studentEmail ? { studentEmail } : investor?.email ? { studentEmail: investor.email } : {}),
        ...(investor?.id ? { investorId: investor.id } : {}),
        paymentMethod: authoritativeAmount === 0
          ? 'Inscription Gratuite'
          : useWallet
          ? 'Solde Portefeuille Cash'
          : rawMethod,
        status: isInstantConfirmed ? 'Confirmé' : 'En attente',
        requestedAt: formattedDate,
        ...(isInstantConfirmed
          ? {
              validatedAt: formattedDate,
              validatedBy: authoritativeAmount === 0
                ? 'Inscription Gratuite Automatique'
                : 'Paiement Portefeuille Automatique'
            }
          : {}),
        receiptTokenHash
      }),
      buildWalletTransaction: (enrollment) => ({
        id: `tx-course-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        investorId: investor?.id,
        investorEmail: investor?.email,
        type: 'retrait',
        amount: authoritativeAmount,
        date: formattedDate,
        method: 'Portefeuille Cash (Formation)',
        phone: studentPhone,
        status: 'completed',
        reference: enrollment.reference,
        note: `Inscription formation : ${course.title}`
      })
    });
  } catch (error) {
    if (error instanceof FundRequestRuleError) {
      return res.status(error.statusCode).json({ success: false, error: error.message });
    }
    throw error;
  }

  if (outcome.duplicate) {
    return res.status(200).json({
      success: true,
      duplicate: true,
      enrollment: toPublicCourseEnrollment(outcome.enrollment, course.accessUrl)
    });
  }

  await addServerAuditLog(
    studentName,
    'course_enrollment',
    `Inscription à la formation "${course.title}" (${authoritativeAmount.toLocaleString('fr-FR')} FCFA · ${outcome.enrollment.paymentMethod} · ${outcome.enrollment.status})`,
    'course',
    outcome.enrollment.id
  );
  broadcastDataChanged('course-enrollments');
  if (outcome.walletBalance !== undefined) {
    broadcastDataChanged('investors');
  }
  if (outcome.enrollment.studentEmail) {
    dispatchTransactionalEmailInBackground('course-enrollment-created', () =>
      sendCourseEnrollmentEmail({
        to: outcome.enrollment.studentEmail!,
        studentName: outcome.enrollment.studentName,
        reference: outcome.enrollment.reference,
        courseTitle: outcome.enrollment.courseTitle,
        amountFcfa: outcome.enrollment.amount,
        paymentMethod: outcome.enrollment.paymentMethod,
        statusLabel: outcome.enrollment.status
      })
    );
  }

  return res.status(201).json({
    success: true,
    enrollment: toPublicCourseEnrollment(outcome.enrollment, course.accessUrl),
    receiptToken,
    ...(outcome.walletBalance !== undefined ? { walletBalance: outcome.walletBalance } : {}),
    ...(outcome.walletTransaction ? { walletTransaction: outcome.walletTransaction } : {})
  });
}));

app.post('/api/course-enrollments/my', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const investor = await getAuthenticatedInvestor(req);
  const rawReceipts = Array.isArray(req.body?.receipts) ? req.body.receipts.slice(0, 50) : [];
  const receiptTokenById = new Map<string, string>();
  for (const item of rawReceipts) {
    if (item && typeof item.enrollmentId === 'string' && typeof item.receiptToken === 'string') {
      const cleanId = validateSafeId(item.enrollmentId);
      if (cleanId && item.receiptToken.length >= 16 && item.receiptToken.length <= 128) {
        receiptTokenById.set(cleanId, item.receiptToken);
      }
    }
  }

  if (!investor && receiptTokenById.size === 0) {
    return res.json({ success: true, enrollments: [] });
  }

  const [enrollments, courses] = await Promise.all([
    readApplicationData<AtomicCourseEnrollmentRecord[]>('course-enrollments', []),
    readJson<any[]>(COURSES_FILE, [])
  ]);
  const courseAccessMap = new Map<string, string>(
    courses.map((c) => [String(c.id), typeof c.accessUrl === 'string' ? c.accessUrl : ''])
  );

  const authorized = enrollments.filter((enr) => {
    if (investor && enr.investorId && enr.investorId === investor.id) return true;
    const token = receiptTokenById.get(enr.id);
    if (token && verifyEnrollmentToken(token, enr.receiptTokenHash)) return true;
    return false;
  });

  return res.json({
    success: true,
    enrollments: authorized.map((enr) => toPublicCourseEnrollment(enr, courseAccessMap.get(enr.courseId)))
  });
}));

app.get('/api/admin/course-enrollments', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_courses', 'manage_funds', 'manage_subscriptions']);
  if (!admin) return;
  applyNoCacheHeaders(res);
  const [enrollments, courses] = await Promise.all([
    readApplicationData<AtomicCourseEnrollmentRecord[]>('course-enrollments', []),
    readJson<any[]>(COURSES_FILE, [])
  ]);
  const courseAccessMap = new Map<string, string>(
    courses.map((c) => [String(c.id), typeof c.accessUrl === 'string' ? c.accessUrl : ''])
  );
  return res.json({
    success: true,
    enrollments: enrollments.map((enr) => toPublicCourseEnrollment(enr, courseAccessMap.get(enr.courseId)))
  });
}));

app.post('/api/admin/course-enrollments/:id/confirm', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_courses', 'manage_funds', 'manage_subscriptions']);
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant d’inscription invalide.' });
  if (processingCourseEnrollments.has(id)) {
    return res.status(409).json({ success: false, error: 'Validation déjà en cours pour cette inscription.' });
  }
  processingCourseEnrollments.add(id);
  try {
    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit'
    })}`;
    const adminLabel = `${admin.name} (${admin.role === 'admin_principal' ? 'Super-Admin' : 'Admin Secondaire'})`;
    let conflictStatus: string | undefined;
    const updated = await updateApplicationRecord<AtomicCourseEnrollmentRecord>('course-enrollments', id, (current) => {
      if (current.status === 'Confirmé') {
        conflictStatus = current.status;
        return current;
      }
      return {
        ...current,
        status: 'Confirmé',
        validatedBy: adminLabel,
        validatedAt: formattedDate,
        rejectionReason: undefined
      };
    });
    if (!updated) return res.status(404).json({ success: false, error: 'Inscription introuvable.' });
    if (conflictStatus) {
      return res.status(409).json({ success: false, error: 'Ce paiement de formation est déjà validé.' });
    }

    const courses = await readJson<any[]>(COURSES_FILE, []);
    const course = courses.find((c) => c.id === updated.courseId);

    await addServerAuditLog(
      admin.name,
      'confirm_course_enrollment',
      `Validation du paiement formation ${updated.reference} (${updated.studentName} · ${updated.courseTitle})`,
      'course',
      id
    );
    broadcastDataChanged('course-enrollments');
    if (updated.studentEmail) {
      dispatchTransactionalEmailInBackground('course-enrollment-confirmed', () =>
        sendCourseStatusUpdateEmail({
          to: updated.studentEmail!,
          studentName: updated.studentName,
          reference: updated.reference,
          courseTitle: updated.courseTitle,
          approved: true
        })
      );
    }
    return res.json({
      success: true,
      enrollment: toPublicCourseEnrollment(updated, course?.accessUrl)
    });
  } finally {
    processingCourseEnrollments.delete(id);
  }
}));

app.post('/api/admin/course-enrollments/:id/reject', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_courses', 'manage_funds', 'manage_subscriptions']);
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant d’inscription invalide.' });
  const reason = sanitizePlainText(req.body?.reason, { maxLength: 300 }) || 'Paiement non reçu ou annulé par l’administration';
  const now = new Date();
  const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  })}`;
  const adminLabel = `${admin.name} (${admin.role === 'admin_principal' ? 'Super-Admin' : 'Admin Secondaire'})`;

  const updated = await updateApplicationRecord<AtomicCourseEnrollmentRecord>('course-enrollments', id, (current) => ({
    ...current,
    status: 'Refusé',
    rejectionReason: reason,
    validatedBy: adminLabel,
    validatedAt: formattedDate
  }));
  if (!updated) return res.status(404).json({ success: false, error: 'Inscription introuvable.' });

  await addServerAuditLog(
    admin.name,
    'reject_course_enrollment',
    `Refus du paiement formation ${updated.reference} (${reason})`,
    'course',
    id
  );
  broadcastDataChanged('course-enrollments');
  if (updated.studentEmail) {
    dispatchTransactionalEmailInBackground('course-enrollment-rejected', () =>
      sendCourseStatusUpdateEmail({
        to: updated.studentEmail!,
        studentName: updated.studentName,
        reference: updated.reference,
        courseTitle: updated.courseTitle,
        approved: false,
        reason
      })
    );
  }
  return res.json({ success: true, enrollment: toPublicCourseEnrollment(updated) });
}));

app.delete('/api/admin/course-enrollments/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['delete_courses', 'manage_courses']);
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant d’inscription invalide.' });
  const deleted = await deleteApplicationRecord('course-enrollments', id);
  if (!deleted) return res.status(404).json({ success: false, error: 'Inscription introuvable.' });
  await deleteArchiveRecordsByEntityId(id, ['course-enrollment']);
  await addServerAuditLog(admin.name, 'delete_course_enrollment', `Suppression définitive de l’inscription formation ${id}`, 'course', id);
  broadcastDataChanged('course-enrollments');
  broadcastDataChanged('archives');
  return res.json({ success: true, deletedId: id });
}));

// Category Management API
app.get('/api/course-categories', publicCatalogRateLimiter, asyncRoute(async (_req: Request, res: Response) => {
  const categories = await readJson<any[]>(COURSE_CATEGORIES_FILE, DEFAULT_COURSE_CATEGORIES);
  res.json({ success: true, categories });
}));

app.post('/api/admin/course-categories', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_courses');
  if (!admin) return;
  const { label, name, domain } = req.body || {};
  const cleanLabel = sanitizePlainText(label ?? name, { minLength: 1, maxLength: 160, required: true });
  if (!cleanLabel) {
    return res.status(400).json({ success: false, error: 'Libellé de catégorie obligatoire (max 160 caractères).' });
  }
  const cleanDomain = domain ?? 'electronique';
  if (!['electronique', 'electrotechnique', 'informatique'].includes(cleanDomain)) {
    return res.status(400).json({ success: false, error: 'Domaine invalide.' });
  }

  const categories = await readJson<any[]>(COURSE_CATEGORIES_FILE, DEFAULT_COURSE_CATEGORIES);
  const newCat = {
    id: `cat-${cleanDomain.slice(0, 4)}-${Date.now()}`,
    label: cleanLabel,
    name: cleanLabel,
    domain: cleanDomain,
    isActive: true
  };

  categories.push(newCat);
  await writeJson(COURSE_CATEGORIES_FILE, categories);

  await addServerAuditLog(admin.name, 'create_course_category', `Ajout de la catégorie de cours "${newCat.label}" (${cleanDomain})`, 'category', newCat.id);
  res.status(201).json({ success: true, category: newCat });
}));

app.put('/api/admin/course-categories/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_courses');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const { label, name, domain, isActive } = req.body || {};
  const categories = await readJson<any[]>(COURSE_CATEGORIES_FILE, DEFAULT_COURSE_CATEGORIES);
  const idx = categories.findIndex((c) => c.id === id);
  if (idx === -1) return res.status(404).json({ success: false, error: 'Catégorie introuvable.' });

  const cleanLabel = (label !== undefined || name !== undefined)
    ? sanitizePlainText(label ?? name, { minLength: 1, maxLength: 160, required: true })
    : undefined;
  if (cleanLabel === null) {
    return res.status(400).json({ success: false, error: 'Libellé de catégorie invalide (max 160 caractères).' });
  }
  if (cleanLabel) {
    categories[idx].label = cleanLabel;
    categories[idx].name = cleanLabel;
  }
  if (domain && ['electronique', 'electrotechnique', 'informatique'].includes(domain)) categories[idx].domain = domain;
  if (typeof isActive === 'boolean') categories[idx].isActive = isActive;

  await writeJson(COURSE_CATEGORIES_FILE, categories);
  await addServerAuditLog(admin.name, 'update_course_category', `Mise à jour de la catégorie de cours "${categories[idx].label}"`, 'category', id);
  res.json({ success: true, category: categories[idx] });
}));

app.delete('/api/admin/course-categories/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'delete_courses');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const categories = await readJson<any[]>(COURSE_CATEGORIES_FILE, DEFAULT_COURSE_CATEGORIES);
  const target = categories.find((c) => c.id === id);
  if (!target) return res.status(404).json({ success: false, error: 'Catégorie introuvable.' });

  const filtered = categories.filter((c) => c.id !== id);
  await writeJson(COURSE_CATEGORIES_FILE, filtered);
  await deleteArchiveRecordsByEntityId(target.id, ['course-category']);
  await deleteSupabaseMirrorRows('categories', [{ column: 'id', value: target.id }]);
  await addServerAuditLog(admin.name, 'delete_course_category', `Suppression définitive de la catégorie de cours "${target.label || target.name}"`, 'category', id);
  broadcastDataChanged('archives');
  res.json({ success: true, deletedId: target.id, message: 'Catégorie supprimée définitivement.' });
}));

// Investor Status & Admin Management
app.get('/api/admin/investors', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, [
    'manage_investors',
    'manage_investors_password',
    'manage_funds',
    'manage_wallet_adjust',
    'manage_subscriptions'
  ]);
  if (!admin) return;
  const investors = await listInvestors<ServerInvestorUser>();
  res.json({ investors: investors.map(publicInvestor) });
}));

app.post('/api/admin/investors', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_investors');
  if (!admin) return;
  const { lastName, firstName, email, phone, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ success: false, error: 'Veuillez renseigner l’adresse e-mail et le mot de passe.' });
  }
  const cleanEmail = validateEmailInput(email);
  const cleanPassword = password.trim();
  if (!cleanEmail) {
    return res.status(400).json({ success: false, error: 'L’adresse e-mail est invalide.' });
  }
  if (cleanPassword.length < 8 || cleanPassword.length > 128) {
    return res.status(400).json({ success: false, error: 'Le mot de passe doit comporter entre 8 et 128 caractères.' });
  }

  if (lastName !== undefined || firstName !== undefined || phone !== undefined) {
    if (typeof lastName !== 'string' || typeof firstName !== 'string' || typeof phone !== 'string') {
      return res.status(400).json({ success: false, error: 'Le nom, le prénom et le téléphone sont obligatoires pour créer un investisseur.' });
    }
    const identityCheck = validateRealIdentity(lastName, firstName, cleanEmail, phone);
    if (!identityCheck.valid) {
      return res.status(400).json({ success: false, error: identityCheck.error });
    }
    if (await findInvestorByEmail<ServerInvestorUser>(cleanEmail)) {
      return res.status(409).json({
        success: false,
        error: 'Un investisseur existe déjà avec cette adresse. Utilisez le mode activation pour conserver son dossier.'
      });
    }

    const numberField = (value: unknown): number | null => {
      if (value === undefined || value === null || value === '') return 0;
      const parsed = typeof value === 'number' ? value : Number(value);
      if (!Number.isSafeInteger(parsed) || parsed < 0) {
        return null;
      }
      return parsed;
    };
    let totalInvested = numberField(req.body.totalInvested);
    let sharesCount = numberField(req.body.sharesCount);
    const dividendsEarned = numberField(req.body.dividendsEarned);
    if (totalInvested === null || sharesCount === null || dividendsEarned === null) {
      return res.status(400).json({ success: false, error: 'Les montants et le nombre de parts doivent être des entiers positifs ou nuls.' });
    }

    const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
    let shareAllocations: InvestorShareAllocation[] = [];
    if (req.body.shareAllocations !== undefined) {
      const sanitizedAllocations = sanitizeShareAllocations(req.body.shareAllocations, operations);
      if (!sanitizedAllocations) {
        return res.status(400).json({ success: false, error: 'Répartition des parts par boutique/opération invalide.' });
      }
      shareAllocations = sanitizedAllocations;
      if (shareAllocations.length > 0) {
        sharesCount = shareAllocations.reduce((sum, item) => sum + item.shares, 0);
        const allocAmountSum = shareAllocations.reduce((sum, item) => sum + item.amount, 0);
        if (allocAmountSum > 0 || totalInvested === 0) {
          totalInvested = allocAmountSum;
        }
      }
    }

    const { hash, salt } = hashInvestorPassword(cleanPassword);
    const passwordEscrow = encryptInvestorEscrowPassword(cleanPassword);
    const cleanLastName = lastName.trim();
    const cleanFirstName = firstName.trim();
    const fullName = `${cleanFirstName} ${cleanLastName}`;
    const nowIso = new Date().toISOString();
    const investor: ServerInvestorUser = {
      id: crypto.randomUUID(),
      lastName: cleanLastName,
      firstName: cleanFirstName,
      name: fullName,
      email: cleanEmail,
      phone: phone.trim(),
      passwordHash: hash,
      passwordSalt: salt,
      passwordAlgorithm: INVESTOR_PASSWORD_ALGORITHM,
      passwordUpdatedAt: nowIso,
      passwordEscrow,
      status: 'en_attente',
      statusReason: 'Compte créé par l’administrateur, en attente de validation.',
      statusUpdatedAt: new Date().toLocaleDateString('fr-FR'),
      isVerified: false,
      createdAt: new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
      totalInvested,
      sharesCount,
      dividendsEarned,
      ...(shareAllocations.length > 0 ? { shareAllocations } : {}),
      role: 'investor'
    };
    try {
      await createInvestor(investor);
    } catch (error) {
      const conflictMessage = investorConflictMessage(error);
      if (conflictMessage) return res.status(409).json({ success: false, error: conflictMessage });
      throw error;
    }
    await addServerAuditLog(
      admin.name,
      'create_investor',
      `Création du compte investisseur ${fullName} (${cleanEmail}).`,
      'investor',
      investor.id
    );
    broadcastDataChanged('investors');
    return res.status(201).json({
      success: true,
      message: 'Compte investisseur créé. Il pourra se connecter avec le mot de passe fourni.',
      investor: publicInvestor(investor)
    });
  }

  const existingInvestor = await findInvestorByEmail<ServerInvestorUser>(cleanEmail);
  if (!existingInvestor) {
    return res.status(404).json({
      success: false,
      error: 'Aucun investisseur existant ne correspond à cette adresse. Utilisez l’adresse déjà enregistrée dans son dossier.'
    });
  }

  const updatedInvestor = await updateInvestor<ServerInvestorUser>(
    existingInvestor.id,
    (current) => ({
      ...withInvestorPassword(current, cleanPassword),
      email: cleanEmail,
      passwordEscrow: encryptInvestorEscrowPassword(cleanPassword)
    })
  );
  if (!updatedInvestor) {
    return res.status(404).json({ success: false, error: 'Le compte investisseur n’existe plus.' });
  }
  await deleteInvestorSessions(updatedInvestor.id);

  await addServerAuditLog(
    admin.name,
    'provision_investor_account',
    `Activation de l’accès investisseur pour ${updatedInvestor.email}; dossier et portefeuille existants conservés.`,
    'investor',
    updatedInvestor.id
  );
  broadcastDataChanged('investors');
  return res.json({
    success: true,
    message: 'Accès activé. Le profil, l’identifiant et les parts existants ont été conservés.',
    investor: publicInvestor(updatedInvestor)
  });
}));

app.get('/api/admin/investors/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, [
    'manage_investors',
    'manage_investors_password',
    'manage_funds',
    'manage_wallet_adjust',
    'manage_subscriptions'
  ]);
  if (!admin) return;
  const identifier = validateSafeId(req.params.id) || validateEmailInput(req.params.id);
  if (!identifier) return res.status(400).json({ success: false, error: 'Identifiant investisseur invalide.' });
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(identifier);
  if (!investor) return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });
  const legacyIdentity = investor as ServerInvestorUser & {
    investorId?: unknown;
    investor_id?: unknown;
    userId?: unknown;
    user_id?: unknown;
  };
  const legacyIds = [
    legacyIdentity.investorId,
    legacyIdentity.investor_id,
    legacyIdentity.userId,
    legacyIdentity.user_id
  ].filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  const subscriptions = await readInvestorSubscriptions<ShareSubscription>({
    id: investor.id,
    email: investor.email,
    legacyIds
  });
  return res.json({ success: true, investor: publicInvestor(investor), subscriptions });
}));

app.patch('/api/admin/investors/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_investors');
  if (!admin) return;
  const identifier = validateSafeId(req.params.id) || validateEmailInput(req.params.id);
  if (!identifier) return res.status(400).json({ success: false, error: 'Identifiant investisseur invalide.' });
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(identifier);
  if (!investor) return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });

  const body = req.body || {};
  const nextLastName = body.lastName === undefined ? investor.lastName : body.lastName;
  const nextFirstName = body.firstName === undefined ? investor.firstName : body.firstName;
  const nextEmail = body.email === undefined ? investor.email : body.email;
  const nextPhone = body.phone === undefined ? investor.phone : body.phone;
  const nextStatus = body.status === undefined ? investor.status : body.status;
  if (
    typeof nextLastName !== 'string' ||
    typeof nextFirstName !== 'string' ||
    typeof nextEmail !== 'string' ||
    typeof nextPhone !== 'string'
  ) {
    return res.status(400).json({ success: false, error: 'Les champs d’identité doivent être des textes valides.' });
  }
  const identityCheck = validateRealIdentity(nextLastName, nextFirstName, nextEmail, nextPhone, {
    allowEmptyPhone: body.phone === undefined && !investor.phone
  });
  if (!identityCheck.valid) return res.status(400).json({ success: false, error: identityCheck.error });
  if (body.statusReason !== undefined && (typeof body.statusReason !== 'string' || body.statusReason.length > 500)) {
    return res.status(400).json({ success: false, error: 'Le motif du statut doit être un texte de 500 caractères maximum.' });
  }
  const validStatuses: InvestorStatus[] = ['demande_non_soumise', 'en_attente', 'approuve', 'refuse', 'suspendu', 'bloque'];
  if (!validStatuses.includes(nextStatus)) {
    return res.status(400).json({ success: false, error: 'Statut investisseur invalide.' });
  }
  const parseAmount = (value: unknown, current: number): number | null => {
    if (value === undefined) return Number.isSafeInteger(current) && current >= 0 ? current : 0;
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  };
  let totalInvested = parseAmount(body.totalInvested, investor.totalInvested);
  let sharesCount = parseAmount(body.sharesCount, investor.sharesCount);
  const dividendsEarned = parseAmount(body.dividendsEarned, investor.dividendsEarned);
  const walletBalance =
    body.walletBalance === undefined
      ? getRealInvestorBalance(investor)
      : parseAmount(body.walletBalance, getRealInvestorBalance(investor));
  if (totalInvested === null || sharesCount === null || dividendsEarned === null || walletBalance === null) {
    return res.status(400).json({ success: false, error: 'Les montants et le nombre de parts doivent être des entiers positifs ou nuls.' });
  }

  let nextAllocations: InvestorShareAllocation[] | undefined = investor.shareAllocations;
  if (body.shareAllocations !== undefined) {
    const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
    const sanitizedAllocations = sanitizeShareAllocations(body.shareAllocations, operations);
    if (!sanitizedAllocations) {
      return res.status(400).json({ success: false, error: 'Répartition des parts par boutique/opération invalide.' });
    }
    nextAllocations = sanitizedAllocations;
    if (body.sharesCount === undefined) {
      sharesCount = sanitizedAllocations.reduce((sum, item) => sum + item.shares, 0);
    }
    if (body.totalInvested === undefined) {
      totalInvested = sanitizedAllocations.reduce((sum, item) => sum + item.amount, 0);
    }
  } else if (body.sharesCount === 0 || body.totalInvested === 0) {
    // Explicit reset to 0 clears stale allocations if caller didn't explicitly supply new ones
    if (body.sharesCount === 0 && body.totalInvested === 0) {
      nextAllocations = [];
    }
  }

  const oldSnapshot = {
    status: investor.status,
    totalInvested: investor.totalInvested || 0,
    sharesCount: investor.sharesCount || 0,
    dividendsEarned: investor.dividendsEarned || 0,
    walletBalance: getRealInvestorBalance(investor),
    email: investor.email,
    phone: investor.phone
  };
  const changeReason = sanitizePlainText(body.reason ?? body.statusReason, { maxLength: 300 }) || '';

  try {
    const updatedInvestor = await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
      ...current,
      lastName: nextLastName.trim(),
      firstName: nextFirstName.trim(),
      name: `${nextFirstName.trim()} ${nextLastName.trim()}`,
      email: nextEmail.trim().toLowerCase(),
      phone: nextPhone.trim(),
      status: nextStatus,
      statusReason: typeof body.statusReason === 'string'
        ? body.statusReason.trim()
        : nextStatus === current.status
          ? current.statusReason
          : `Statut mis à jour en "${nextStatus}" par l'administrateur.`,
      statusUpdatedAt: nextStatus === current.status ? current.statusUpdatedAt : new Date().toLocaleDateString('fr-FR'),
      totalInvested,
      sharesCount,
      dividendsEarned,
      walletBalance,
      ...(nextAllocations !== undefined ? { shareAllocations: nextAllocations } : {})
    }));
    if (!updatedInvestor) return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });
    if (investor.email.trim().toLowerCase() !== updatedInvestor.email.trim().toLowerCase()) {
      await deleteInvestorSessions(updatedInvestor.id);
    }
    const diffs: string[] = [];
    if (oldSnapshot.totalInvested !== updatedInvestor.totalInvested) diffs.push(`Investi: ${oldSnapshot.totalInvested} -> ${updatedInvestor.totalInvested} FCFA`);
    if (oldSnapshot.sharesCount !== updatedInvestor.sharesCount) diffs.push(`Parts: ${oldSnapshot.sharesCount} -> ${updatedInvestor.sharesCount}`);
    if (oldSnapshot.dividendsEarned !== updatedInvestor.dividendsEarned) diffs.push(`Dividendes: ${oldSnapshot.dividendsEarned} -> ${updatedInvestor.dividendsEarned} FCFA`);
    if (oldSnapshot.walletBalance !== getRealInvestorBalance(updatedInvestor)) diffs.push(`Solde: ${oldSnapshot.walletBalance} -> ${getRealInvestorBalance(updatedInvestor)} FCFA`);
    if (oldSnapshot.status !== updatedInvestor.status) diffs.push(`Statut: ${oldSnapshot.status} -> ${updatedInvestor.status}`);
    if (oldSnapshot.email !== updatedInvestor.email) diffs.push(`Email: ${oldSnapshot.email} -> ${updatedInvestor.email}`);
    if (oldSnapshot.phone !== updatedInvestor.phone) diffs.push(`Tél: ${oldSnapshot.phone} -> ${updatedInvestor.phone}`);

    await addServerAuditLog(
      admin.name,
      'update_investor',
      `Mise à jour ${updatedInvestor.name} (${updatedInvestor.email})${diffs.length > 0 ? ` — ${diffs.join(' | ')}` : ''}${changeReason ? ` | Motif: ${changeReason}` : ''}`,
      'investor',
      updatedInvestor.id
    );
    broadcastDataChanged('investors');
    broadcastDataChanged('fund-requests');
    broadcastDataChanged('profits');
    if (updatedInvestor.status !== investor.status && updatedInvestor.email) {
      const statusLabels: Record<InvestorStatus, string> = {
        demande_non_soumise: 'Demande non soumise',
        en_attente: 'En attente d’examen',
        approuve: 'Approuvé',
        refuse: 'Refusé',
        suspendu: 'Suspendu',
        bloque: 'Bloqué'
      };
      const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
      dispatchTransactionalEmailInBackground('investor-profile-status-updated', () =>
        sendInvestorStatusUpdateEmail({
          to: updatedInvestor.email,
          investorName: updatedInvestor.firstName || updatedInvestor.name,
          statusLabel: statusLabels[updatedInvestor.status] || String(updatedInvestor.status),
          reason: updatedInvestor.statusReason,
          investorSpaceUrl: profileUrl
        })
      );
    }

    const oldAdminInvEmail = investor.email.trim().toLowerCase();
    const newAdminInvEmail = updatedInvestor.email.trim().toLowerCase();
    const adminChangedFields: string[] = [];
    if (oldAdminInvEmail !== newAdminInvEmail) adminChangedFields.push('Adresse e-mail');
    if ((investor.firstName || '') !== (updatedInvestor.firstName || '') || (investor.lastName || '') !== (updatedInvestor.lastName || '')) {
      adminChangedFields.push('Nom / Prénom');
    }
    if ((investor.phone || '') !== (updatedInvestor.phone || '')) adminChangedFields.push('Téléphone');
    if (adminChangedFields.length > 0) {
      const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
      if (newAdminInvEmail) {
        dispatchTransactionalEmailInBackground('admin-investor-profile-updated', () =>
          sendAccountProfileUpdatedEmail({
            to: newAdminInvEmail,
            recipientName: updatedInvestor.firstName || updatedInvestor.name,
            changedFields: adminChangedFields,
            updatedBy: 'admin',
            ...(oldAdminInvEmail !== newAdminInvEmail
              ? { oldEmail: oldAdminInvEmail, newEmail: newAdminInvEmail }
              : {}),
            investorSpaceUrl: profileUrl
          })
        );
      }
      if (oldAdminInvEmail && oldAdminInvEmail !== newAdminInvEmail) {
        dispatchTransactionalEmailInBackground('admin-investor-email-changed-alert', () =>
          sendAccountProfileUpdatedEmail({
            to: oldAdminInvEmail,
            recipientName: investor.firstName || investor.name,
            changedFields: ['Adresse e-mail'],
            updatedBy: 'admin',
            oldEmail: oldAdminInvEmail,
            newEmail: newAdminInvEmail,
            isPreviousEmailAlert: true,
            investorSpaceUrl: profileUrl
          })
        );
      }
    }

    return res.json({ success: true, investor: publicInvestor(updatedInvestor) });
  } catch (error) {
    const conflictMessage = investorConflictMessage(error);
    if (conflictMessage) return res.status(409).json({ success: false, error: conflictMessage });
    throw error;
  }
}));

app.get('/api/admin/investors/:id/password', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_investors_password');
  if (!admin) return;
  const identifier = validateSafeId(req.params.id) || validateEmailInput(req.params.id);
  if (!identifier) return res.status(400).json({ success: false, error: 'Identifiant investisseur invalide.' });
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(identifier);
  if (!investor) return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });

  const escrowedPassword = decryptInvestorEscrowPassword(investor.passwordEscrow);
  const currentPassword =
    escrowedPassword ||
    (typeof investor.assignedPassword === 'string' && investor.assignedPassword.length > 0
      ? investor.assignedPassword
      : typeof investor.assignedPasswordPlainText === 'string' && investor.assignedPasswordPlainText.length > 0
        ? investor.assignedPasswordPlainText
        : null);

  await addServerAuditLog(
    admin.name,
    'view_investor_password',
    `Consultation du mot de passe du dossier investisseur ${investor.email}.`,
    'investor',
    investor.id
  );

  return res.json({
    success: true,
    hasPasswordConfigured: Boolean(
      (investor.passwordHash && investor.passwordSalt) ||
      investor.assignedPassword ||
      investor.assignedPasswordPlainText
    ),
    passwordAlgorithm: investor.passwordAlgorithm || (investor.passwordHash ? INVESTOR_PASSWORD_ALGORITHM : undefined),
    passwordUpdatedAt: investor.passwordUpdatedAt,
    currentPassword
  });
}));

app.put('/api/admin/investors/:id/password', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_investors_password');
  if (!admin) return;
  const identifier = validateSafeId(req.params.id) || validateEmailInput(req.params.id);
  if (!identifier) return res.status(400).json({ success: false, error: 'Identifiant investisseur invalide.' });
  const { password } = req.body || {};
  const cleanPassword = typeof password === 'string' ? password.trim() : '';
  if (cleanPassword.length < 8 || cleanPassword.length > 128) {
    return res.status(400).json({ success: false, error: 'Le mot de passe doit comporter entre 8 et 128 caractères.' });
  }
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(identifier);
  if (!investor) return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });
  const normalizedEmail = investor.email.trim().toLowerCase();
  const passwordEscrow = encryptInvestorEscrowPassword(cleanPassword);
  const updatedInvestor = await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
    ...withInvestorPassword(current, cleanPassword),
    email: current.email.trim().toLowerCase() || normalizedEmail,
    passwordEscrow
  }));
  if (!updatedInvestor) return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });
  await deleteInvestorSessions(updatedInvestor.id);
  await addServerAuditLog(
    admin.name,
    'reset_investor_password',
    `Modification du mot de passe de ${updatedInvestor.email}; sessions existantes révoquées.`,
    'investor',
    updatedInvestor.id
  );
  broadcastDataChanged('investors');
  if (updatedInvestor.email) {
    const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
    dispatchTransactionalEmailInBackground('admin-investor-password-changed', () =>
      sendPasswordChangedNotificationEmail({
        to: updatedInvestor.email,
        recipientName: updatedInvestor.firstName || updatedInvestor.name,
        methodLabel: 'Réinitialisation par l’administration ELECTRO-MEN',
        investorSpaceUrl: profileUrl
      })
    );
  }
  return res.json({
    success: true,
    message: 'Mot de passe mis à jour; l’investisseur pourra se connecter immédiatement avec ce mot de passe.',
    investor: publicInvestor(updatedInvestor)
  });
}));

app.patch('/api/admin/investors/:id/subscriptions/:subscriptionId', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_subscriptions');
  if (!admin) return;
  const identifier = validateSafeId(req.params.id) || validateEmailInput(req.params.id);
  const cleanSubId = validateSafeId(req.params.subscriptionId);
  if (!identifier || !cleanSubId) {
    return res.status(400).json({ success: false, error: 'Identifiant investisseur ou souscription invalide.' });
  }
  const investor = await findInvestorByIdentifier<ServerInvestorUser>(identifier);
  if (!investor) return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });
  const legacyIdentity = investor as ServerInvestorUser & {
    investorId?: unknown;
    investor_id?: unknown;
    userId?: unknown;
    user_id?: unknown;
  };
  const legacyIds = [
    legacyIdentity.investorId,
    legacyIdentity.investor_id,
    legacyIdentity.userId,
    legacyIdentity.user_id
  ].filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  const subscriptions = await readInvestorSubscriptions<ShareSubscription>({
    id: investor.id,
    email: investor.email,
    legacyIds
  });
  const target = subscriptions.find((item) => item.id === cleanSubId);
  if (!target) return res.status(404).json({ success: false, error: 'Souscription introuvable pour cet investisseur.' });

  const body = req.body || {};
  const shares = body.shares === undefined ? target.shares : Number(body.shares);
  const sharePrice = body.sharePrice === undefined ? target.sharePrice : Number(body.sharePrice);
  const totalAmount = body.totalAmount === undefined ? target.totalAmount : Number(body.totalAmount);
  const validStatuses: ShareSubscription['status'][] = ['pending_admin', 'approved_pending_payment', 'paid_and_issued', 'rejected'];
  const status = body.status === undefined ? target.status : body.status;
  if (
    !Number.isSafeInteger(shares) || shares < 1 ||
    !Number.isSafeInteger(sharePrice) || sharePrice < 1 ||
    !Number.isSafeInteger(totalAmount) || totalAmount < 0 ||
    !validStatuses.includes(status)
  ) {
    return res.status(400).json({ success: false, error: 'Parts, prix, montant ou statut de souscription invalide.' });
  }
  for (const field of ['approvedAt', 'paidAt', 'paymentMethod'] as const) {
    if (body[field] !== undefined && (typeof body[field] !== 'string' || body[field].length > 120)) {
      return res.status(400).json({ success: false, error: `Le champ ${field} est invalide.` });
    }
  }

  const updatedSubscription = await updateApplicationRecord<ShareSubscription>(
    'subscriptions',
    target.id,
    (current) => ({
      ...current,
      shares,
      sharePrice,
      totalAmount,
      status,
      ...(body.approvedAt !== undefined ? { approvedAt: body.approvedAt.trim() || undefined } : {}),
      ...(body.paidAt !== undefined ? { paidAt: body.paidAt.trim() || undefined } : {}),
      ...(body.paymentMethod !== undefined ? { paymentMethod: body.paymentMethod.trim() || undefined } : {})
    })
  );
  if (!updatedSubscription) return res.status(404).json({ success: false, error: 'Souscription introuvable.' });
  await addServerAuditLog(
    admin.name,
    'update_investor_subscription',
    `Souscription ${updatedSubscription.id} (${investor.email}) — Parts: ${target.shares} -> ${updatedSubscription.shares} | Montant: ${target.totalAmount} -> ${updatedSubscription.totalAmount} FCFA | Statut: ${target.status} -> ${updatedSubscription.status}`,
    'investor',
    investor.id
  );
  broadcastDataChanged('investors');
  broadcastDataChanged('subscriptions');
  const validEmail = validateEmailInput(investor.email);
  if (
    validEmail &&
    (updatedSubscription.status !== target.status ||
      updatedSubscription.shares !== target.shares ||
      updatedSubscription.totalAmount !== target.totalAmount)
  ) {
    const subStatusLabels: Record<ShareSubscription['status'], string> = {
      pending_admin: 'En attente de validation',
      approved_pending_payment: 'Approuvée — En attente de règlement',
      paid_and_issued: 'Paiement validé — Parts attribuées',
      rejected: 'Refusée'
    };
    const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
    dispatchTransactionalEmailInBackground('investor-subscription-patched', () =>
      sendSubscriptionStatusUpdateEmail({
        to: validEmail,
        investorName: investor.firstName || investor.name || updatedSubscription.investorName,
        operationTitle: updatedSubscription.operationTitle,
        shares: updatedSubscription.shares,
        amountFcfa: updatedSubscription.totalAmount,
        statusLabel: subStatusLabels[updatedSubscription.status] || updatedSubscription.status,
        investorSpaceUrl: profileUrl
      })
    );
  }
  return res.json({ success: true, subscription: updatedSubscription });
}));

app.get('/api/investor/status/:idOrEmail', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const sessionInvestor = await getAuthenticatedInvestor(req);
  if (!sessionInvestor) {
    await clearStaleSessionCookies(req, res);
    return res.status(401).json({ success: false, sessionInvalidated: true, error: 'Session expirée. Veuillez vous reconnecter.' });
  }
  const requestedIdentifier = req.params.idOrEmail.trim().toLowerCase();
  if (
    requestedIdentifier !== sessionInvestor.id.toLowerCase() &&
    requestedIdentifier !== sessionInvestor.email.trim().toLowerCase()
  ) {
    return res.status(403).json({ success: false, error: 'Accès refusé à ce compte investisseur.' });
  }
  return res.json({ success: true, investor: publicInvestor(sessionInvestor) });
}));

const handleUpdateInvestorStatus = async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_investors');
  if (!admin) return;
  const id = validateSafeId(req.params.id) || validateEmailInput(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant investisseur invalide.' });
  const { status, reason } = req.body || {};

  const validStatuses: InvestorStatus[] = ['demande_non_soumise', 'en_attente', 'approuve', 'refuse', 'suspendu', 'bloque'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ success: false, error: 'Statut investisseur invalide.' });
  }
  const cleanReason = reason !== undefined ? sanitizePlainText(reason, { maxLength: 500 }) : '';
  if (cleanReason === null) {
    return res.status(400).json({ success: false, error: 'Le motif du statut est invalide ou dépasse 500 caractères.' });
  }

  const inv = await findInvestorByIdentifier<ServerInvestorUser>(id);
  if (!inv) {
    return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });
  }

  const oldStatus = inv.status;
  const updatedInvestor = await updateInvestor<ServerInvestorUser>(inv.id, (current) => ({
    ...current,
    status,
    statusReason: cleanReason || (status === 'approuve' ? 'Compte formellement approuvé et validé par l’administrateur.' : `Statut mis à jour en "${status}" par l'administrateur.`),
    statusUpdatedAt: new Date().toLocaleDateString('fr-FR')
  }));
  if (!updatedInvestor) return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });

  await addServerAuditLog(admin.name, 'update_investor_status', `Statut de ${inv.name} modifié : "${oldStatus}" -> "${status}"`, 'investor', inv.id);
  broadcastDataChanged('investors');

  try {
    broadcastPresenceUpdate();
  } catch {}
  if (status !== oldStatus && updatedInvestor.email) {
    const statusLabels: Record<InvestorStatus, string> = {
      demande_non_soumise: 'Demande non soumise',
      en_attente: 'En attente d’examen',
      approuve: 'Approuvé',
      refuse: 'Refusé',
      suspendu: 'Suspendu',
      bloque: 'Bloqué'
    };
    const typedStatus = status as InvestorStatus;
    const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
    dispatchTransactionalEmailInBackground('investor-status-updated', () =>
      sendInvestorStatusUpdateEmail({
        to: updatedInvestor.email,
        investorName: updatedInvestor.firstName || updatedInvestor.name,
        statusLabel: statusLabels[typedStatus] || String(typedStatus),
        reason: updatedInvestor.statusReason,
        investorSpaceUrl: profileUrl
      })
    );
  }

  res.json({ success: true, investor: publicInvestor(updatedInvestor) });
};

app.post('/api/admin/investors/:id/status', asyncRoute(handleUpdateInvestorStatus));
app.patch('/api/admin/investors/:id/status', asyncRoute(handleUpdateInvestorStatus));

app.delete('/api/admin/investors/:id', asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Une session Super-Administrateur est requise pour supprimer un compte.' });
  }
  const admin = await getAuthenticatedAdmin(req);
  const id = validateSafeId(req.params.id) || validateEmailInput(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant investisseur invalide.' });
  const target = await findInvestorByIdentifier<ServerInvestorUser>(id);
  if (!target) {
    return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });
  }

  const normalizedEmail = normalizeInvestorEmail(target.email);
  const matchesTargetEmail = (raw: unknown): boolean =>
    typeof raw === 'string' && normalizeInvestorEmail(raw) === normalizedEmail;
  const cascadedArchiveIds = new Set<string>([target.id]);

  // 1. Delete related subscriptions and release reserved shares
  const allSubscriptions = await readJson<ShareSubscription[]>(SUBSCRIPTIONS_FILE, []);
  const deletedSubs = allSubscriptions.filter(
    (sub) =>
      sub.investorId === target.id ||
      matchesTargetEmail(sub.investorEmail)
  );
  if (deletedSubs.length > 0) {
    await writeJson(
      SUBSCRIPTIONS_FILE,
      allSubscriptions.filter((sub) => !deletedSubs.includes(sub))
    );
    for (const sub of deletedSubs) {
      cascadedArchiveIds.add(sub.id);
      if (sub.status !== 'rejected' && sub.operationId && sub.shares > 0) {
        await releaseOperationShares(sub.operationId, sub.shares);
      }
    }
    broadcastDataChanged('subscriptions');
    broadcastDataChanged('operations');
  }

  // 2. Delete related clause acceptances
  const allClauses = await readJson<InvestorClauseAcceptance[]>(CLAUSE_ACCEPTANCES_FILE, []);
  const nextClauses = allClauses.filter(
    (entry) =>
      entry.investorId !== target.id &&
      !matchesTargetEmail(entry.investorEmail)
  );
  if (nextClauses.length !== allClauses.length) {
    await writeJson(CLAUSE_ACCEPTANCES_FILE, nextClauses);
    broadcastDataChanged('clause-acceptances');
  }

  // 3. Delete related fund requests
  const allFundRequests = await readApplicationData<ServerFundOperationRequest[]>('fund-requests', []);
  const deletedRequests = allFundRequests.filter(
    (reqItem) =>
      reqItem.investorId === target.id ||
      matchesTargetEmail(reqItem.investorEmail)
  );
  if (deletedRequests.length > 0) {
    await writeApplicationData(
      'fund-requests',
      allFundRequests.filter((reqItem) => !deletedRequests.includes(reqItem))
    );
    for (const reqItem of deletedRequests) cascadedArchiveIds.add(reqItem.id);
    broadcastDataChanged('fund-requests');
  }

  // 4. Delete related wallet transactions
  const allWalletTx = await readApplicationData<ServerWalletTransaction[]>('wallet-transactions', []);
  const nextWalletTx = allWalletTx.filter(
    (tx) =>
      tx.investorId !== target.id &&
      !matchesTargetEmail(tx.investorEmail)
  );
  if (nextWalletTx.length !== allWalletTx.length) {
    await writeApplicationData('wallet-transactions', nextWalletTx);
  }

  // 5. Delete related investor messages
  const allMessages = await readJson<ServerInvestorMessage[]>(MESSAGES_FILE, []);
  const nextMessages = allMessages.filter(
    (msg) =>
      msg.senderId !== target.id &&
      !matchesTargetEmail(msg.senderEmail)
  );
  if (nextMessages.length !== allMessages.length) {
    await writeJson(MESSAGES_FILE, nextMessages);
    broadcastDataChanged('messages');
  }

  // 6. Remove investor account + sessions + OTPs + password resets atomically from DB
  const deleted = await deleteInvestor(target.id);
  if (!deleted) {
    return res.status(404).json({ success: false, error: 'Investisseur introuvable.' });
  }
  await purgeUserAuthArtifacts(target.id, target.email);

  // 7. Purge any archive copies referencing this investor or cascaded records
  for (const entityId of cascadedArchiveIds) {
    await deleteArchiveRecordsByEntityId(entityId);
  }

  // 8. Clear registration idempotency cache entries pointing to this investor
  for (const [key, entry] of recentInvestorRegisterKeys.entries()) {
    if (entry.investorId === target.id) {
      recentInvestorRegisterKeys.delete(key);
    }
  }

  // 9. Hard-delete from Supabase Auth (server-side service role only) and optional mirror tables
  const authDelete = await deleteSupabaseAuthUserByIdOrEmail({
    id: target.id,
    email: target.email
  });
  await deleteSupabaseMirrorRows('investors', [
    { column: 'id', value: target.id },
    { column: 'email', value: normalizedEmail }
  ]);
  await deleteSupabaseMirrorRows('profiles', [
    { column: 'id', value: target.id },
    { column: 'email', value: normalizedEmail }
  ]);

  // 10. Clean up any unreferenced avatar/media stored in Supabase Storage
  await cleanupUnreferencedArchiveMedia([target], true);

  await addServerAuditLog(
    admin?.name || 'Admin Principal',
    'delete_investor',
    `Suppression définitive du compte investisseur ${target.name} (${normalizedEmail}) et de ses données associées`,
    'investor',
    target.id
  );
  broadcastDataChanged('investors');
  broadcastDataChanged('archives');
  res.json({
    success: true,
    deletedId: target.id,
    deletedEmail: normalizedEmail,
    authDeletedCount: authDelete.deletedAuthUserIds.length,
    ...(authDelete.errors.length > 0 ? { warnings: authDelete.errors } : {}),
    message: `Compte investisseur de ${target.name} supprimé définitivement.`
  });
}));

// Audit Logs Management
app.get('/api/admin/audit-logs', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'view_audit');
  if (!admin) return;
  const logs = await readJson<AuditAction[]>(AUDIT_LOGS_FILE, []);
  res.json({ auditLogs: logs });
}));

app.get('/api/admin/audit-logs/export-pdf', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'view_audit');
  if (!admin) return;

  const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
  const statusFilter: 'all' | 'active' | 'reverted' =
    rawStatus === 'active' || rawStatus === 'reverted' ? rawStatus : 'all';
  const searchQuery =
    typeof req.query.search === 'string'
      ? (sanitizePlainText(req.query.search, { maxLength: 100 }) || '').toLowerCase()
      : '';

  const allLogs = await readJson<AuditAction[]>(AUDIT_LOGS_FILE, []);
  const orderedLogs = allLogs.slice().reverse();
  const filteredLogs = orderedLogs.filter((entry) => {
    if (statusFilter === 'active' && entry.isReverted) return false;
    if (statusFilter === 'reverted' && !entry.isReverted) return false;
    if (!searchQuery) return true;
    const haystack = [
      entry.date,
      entry.author,
      entry.authorRole,
      entry.actionType,
      entry.entityType,
      entry.targetId,
      entry.description
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(searchQuery);
  });

  const filterParts: string[] = [];
  if (statusFilter === 'active') filterParts.push('Statut : Actif');
  else if (statusFilter === 'reverted') filterParts.push('Statut : Annulé');
  else filterParts.push('Toutes les actions');
  if (searchQuery) filterParts.push(`Recherche : "${searchQuery}"`);
  filterParts.push(`${filteredLogs.length} entrée(s)`);

  const roleLabel = admin.role === 'admin_principal' ? 'Administrateur Principal' : 'Administrateur Secondaire';
  const pdfBytes = generateAuditLogPdfBytes(filteredLogs as PdfAuditEntry[], {
    exportedBy: admin.name,
    exportedByRole: roleLabel,
    filterSummary: filterParts.join(' • '),
    logoBytes: loadServerBrandLogoBytes()
  });

  const today = new Date().toISOString().slice(0, 10);
  await addServerAuditLog(
    admin.name,
    'export_audit_pdf',
    `Export PDF sécurisé du journal d’audit (${filteredLogs.length} entrée(s))`,
    'system'
  );

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="journal-audit-electromen-${today}.pdf"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).send(Buffer.from(pdfBytes));
}));

app.delete('/api/admin/audit-logs/:id', asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut supprimer une entrée du journal.' });
  }
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const logs = await readJson<AuditAction[]>(AUDIT_LOGS_FILE, []);
  const target = logs.find((log) => log.id === id);
  if (!target) return res.status(404).json({ success: false, error: 'Entrée du journal introuvable.' });
  const remaining = logs.filter((l) => l.id !== id);
  await writeJson(AUDIT_LOGS_FILE, remaining);
  await deleteArchiveRecordsByEntityId(target.id, ['audit-log']);
  broadcastDataChanged('archives');
  res.json({ success: true, deletedId: target.id, message: 'Entrée du journal supprimée définitivement.' });
}));

app.delete('/api/admin/audit-logs', asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut vider le journal d’audit.' });
  }
  await writeJson(AUDIT_LOGS_FILE, []);
  await deleteArchiveRecordsByEntityTypes(['audit-log', 'audit-log-batch']);
  broadcastDataChanged('archives');
  res.json({ success: true, message: 'Journal d’audit entièrement vidé définitivement.' });
}));

app.get('/api/admin/subscriptions', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_subscriptions', 'manage_investors', 'manage_operations']);
  if (!admin) return;
  const subscriptions = await readJson<ShareSubscription[]>(SUBSCRIPTIONS_FILE, []);
  res.json({ success: true, subscriptions });
}));

app.post('/api/admin/subscriptions/:id/approve', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_subscriptions');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant de souscription invalide.' });
  if (processingSubscriptions.has(id)) {
    return res.status(409).json({ success: false, error: 'Cette souscription est déjà en cours de traitement.' });
  }
  processingSubscriptions.add(id);

  try {
    const cleanCode = req.body?.adminPasswordCode !== undefined
      ? sanitizePlainText(req.body.adminPasswordCode, { maxLength: 80 })
      : undefined;
    if (cleanCode === null) {
      return res.status(400).json({ success: false, error: 'Code de validation invalide.' });
    }
    const nowFormatted = `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    let invalidState: string | undefined;
    const updated = await updateApplicationRecord<ShareSubscription>('subscriptions', id, (current) => {
      if (current.status !== 'pending_admin') {
        invalidState = current.status;
        return current;
      }
      return {
        ...current,
        status: 'approved_pending_payment',
        approvedAt: nowFormatted,
        ...(cleanCode ? { adminPasswordCode: cleanCode } : {})
      };
    });
    if (!updated) return res.status(404).json({ success: false, error: 'Souscription introuvable.' });
    if (invalidState) {
      return res.status(409).json({ success: false, error: `Cette souscription a déjà le statut "${invalidState}".` });
    }
    await addServerAuditLog(admin.name, 'approve_subscription', `Approbation souscription ${id} (${updated.investorName})`, 'subscription', id);
    broadcastDataChanged('subscriptions');
    if (updated.investorEmail) {
      const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
      dispatchTransactionalEmailInBackground('subscription-approved', () =>
        sendSubscriptionStatusUpdateEmail({
          to: updated.investorEmail,
          investorName: updated.investorName,
          operationTitle: updated.operationTitle,
          shares: updated.shares,
          amountFcfa: updated.totalAmount,
          statusLabel: 'Approuvée — En attente de règlement',
          investorSpaceUrl: profileUrl
        })
      );
    }
    return res.json({ success: true, subscription: updated });
  } finally {
    processingSubscriptions.delete(id);
  }
}));

app.post('/api/admin/subscriptions/:id/validate', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_subscriptions');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant de souscription invalide.' });
  if (processingSubscriptions.has(id)) {
    return res.status(409).json({ success: false, error: 'Validation déjà en cours pour cette souscription.' });
  }
  processingSubscriptions.add(id);

  try {
    const cleanMethod = sanitizePlainText(req.body?.paymentMethod, { maxLength: 80 }) || 'Mobile Money / Virement';
    const nowFormatted = `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

    let invalidState: string | undefined;
    let shouldCreditInvestor = false;
    const updated = await updateApplicationRecord<ShareSubscription>('subscriptions', id, (current) => {
      if (current.status === 'paid_and_issued' || current.status === 'rejected') {
        invalidState = current.status;
        return current;
      }
      shouldCreditInvestor = !current.sharesCredited;
      return {
        ...current,
        status: 'paid_and_issued',
        sharesCredited: true,
        paidAt: nowFormatted,
        paymentMethod: cleanMethod
      };
    });
    if (!updated) return res.status(404).json({ success: false, error: 'Souscription introuvable.' });
    if (invalidState) {
      return res.status(409).json({ success: false, error: `Cette souscription a déjà le statut "${invalidState}".` });
    }

    const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
    const operation = operations.find((op) => op.id === updated.operationId);
    const opSector: BoutiqueSector =
      operation?.sector && VALID_BOUTIQUE_SECTORS.has(operation.sector)
        ? operation.sector
        : 'Électronique';

    if (shouldCreditInvestor) {
      const investor = await findInvestorByIdentifier<ServerInvestorUser>(updated.investorId || updated.investorEmail);
      if (investor) {
        await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
          ...current,
          sharesCount: (current.sharesCount || 0) + updated.shares,
          totalInvested: (current.totalInvested || 0) + updated.totalAmount,
          shareAllocations: mergeInvestorShareAllocation(
            current.shareAllocations,
            opSector,
            updated.operationId,
            updated.operationTitle || operation?.title,
            updated.shares,
            updated.totalAmount
          )
        }));
      }
      if (operation) {
        operation.collectedAmount = (operation.collectedAmount || 0) + updated.totalAmount;
        operation.investorsCount = (operation.investorsCount || 0) + 1;
        if (operation.targetAmount && operation.targetAmount > 0) {
          operation.percent = Math.min(100, Math.round((operation.collectedAmount / operation.targetAmount) * 100));
        }
        await writeJson(OPERATIONS_FILE, operations);
      }
    }

    await addServerAuditLog(
      admin.name,
      'validate_subscription_payment',
      `Paiement validé & ${updated.shares} part(s) émise(s) pour ${updated.investorName} (${updated.operationTitle})`,
      'subscription',
      id
    );
    broadcastDataChanged('subscriptions');
    broadcastDataChanged('investors');
    broadcastDataChanged('operations');
    if (updated.investorEmail) {
      const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
      dispatchTransactionalEmailInBackground('subscription-validated', () =>
        sendSubscriptionStatusUpdateEmail({
          to: updated.investorEmail,
          investorName: updated.investorName,
          operationTitle: updated.operationTitle,
          shares: updated.shares,
          amountFcfa: updated.totalAmount,
          statusLabel: 'Paiement validé — Parts attribuées',
          note: `Mode de règlement : ${cleanMethod}`,
          investorSpaceUrl: profileUrl
        })
      );
    }
    return res.json({ success: true, subscription: updated });
  } finally {
    processingSubscriptions.delete(id);
  }
}));

app.post('/api/admin/subscriptions/:id/reject', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_subscriptions');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant de souscription invalide.' });
  if (processingSubscriptions.has(id)) {
    return res.status(409).json({ success: false, error: 'Une action est déjà en cours sur cette souscription.' });
  }
  processingSubscriptions.add(id);

  try {
    const cleanReason = req.body?.reason !== undefined ? sanitizePlainText(req.body.reason, { maxLength: 300 }) : undefined;
    if (cleanReason === null) {
      return res.status(400).json({ success: false, error: 'Le motif du refus est invalide.' });
    }
    let invalidState: string | undefined;
    let wasCreditedBefore = false;
    const updated = await updateApplicationRecord<ShareSubscription>('subscriptions', id, (current) => {
      if (current.status === 'paid_and_issued' || current.status === 'rejected') {
        invalidState = current.status;
        return current;
      }
      wasCreditedBefore = Boolean(current.sharesCredited);
      return {
        ...current,
        status: 'rejected',
        sharesCredited: false
      };
    });
    if (!updated) return res.status(404).json({ success: false, error: 'Souscription introuvable.' });
    if (invalidState) {
      return res.status(409).json({ success: false, error: `Cette souscription a déjà le statut "${invalidState}".` });
    }

    if (updated.operationId) {
      await releaseOperationShares(updated.operationId, updated.shares);
      const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
      const opIdx = operations.findIndex((op) => op.id === updated.operationId);
      if (opIdx >= 0) {
        operations[opIdx].subscribedShares = Math.max(0, (operations[opIdx].subscribedShares || 0) - updated.shares);
        if (wasCreditedBefore) {
          operations[opIdx].collectedAmount = Math.max(0, (operations[opIdx].collectedAmount || 0) - updated.totalAmount);
          if (operations[opIdx].targetAmount && operations[opIdx].targetAmount > 0) {
            operations[opIdx].percent = Math.min(100, Math.round((operations[opIdx].collectedAmount / operations[opIdx].targetAmount) * 100));
          }
        }
        await writeJson(OPERATIONS_FILE, operations);
      }
    }

    if (wasCreditedBefore) {
      const investor = await findInvestorByIdentifier<ServerInvestorUser>(updated.investorId || updated.investorEmail);
      if (investor) {
        await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
          ...current,
          sharesCount: Math.max(0, (current.sharesCount || 0) - updated.shares),
          totalInvested: Math.max(0, (current.totalInvested || 0) - updated.totalAmount)
        }));
        broadcastDataChanged('investors');
      }
    }

    await addServerAuditLog(admin.name, 'reject_subscription', `Refus souscription ${id} (${updated.investorName})`, 'subscription', id);
    broadcastDataChanged('subscriptions');
    broadcastDataChanged('operations');
    if (updated.investorEmail) {
      const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
      dispatchTransactionalEmailInBackground('subscription-rejected', () =>
        sendSubscriptionStatusUpdateEmail({
          to: updated.investorEmail,
          investorName: updated.investorName,
          operationTitle: updated.operationTitle,
          shares: updated.shares,
          amountFcfa: updated.totalAmount,
          statusLabel: 'Refusée',
          ...(cleanReason ? { note: cleanReason } : {}),
          investorSpaceUrl: profileUrl
        })
      );
    }
    return res.json({ success: true, subscription: updated });
  } finally {
    processingSubscriptions.delete(id);
  }
}));

app.delete('/api/admin/subscriptions/:id', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_subscriptions');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const reason = sanitizePlainText(req.body?.reason ?? req.query?.reason, { maxLength: 300 }) || 'Suppression par administrateur';
  const subscriptions = await readJson<ShareSubscription[]>(SUBSCRIPTIONS_FILE, []);
  const target = subscriptions.find((subscription) => subscription.id === id);
  if (!target) return res.status(404).json({ success: false, error: 'Souscription introuvable.' });
  await writeJson(SUBSCRIPTIONS_FILE, subscriptions.filter((subscription) => subscription.id !== id));
  if (target.status !== 'rejected' && target.operationId) {
    await releaseOperationShares(target.operationId, target.shares);
  }
  let investorRecalcAudit = '';
  if (target.status === 'paid_and_issued' && (target.investorId || target.investorEmail)) {
    const inv = await findInvestorByIdentifier<ServerInvestorUser>(target.investorId || target.investorEmail);
    if (inv) {
      const oldShares = inv.sharesCount || 0;
      const oldInvested = inv.totalInvested || 0;
      const nextShares = Math.max(0, oldShares - (target.shares || 0));
      const nextInvested = Math.max(0, oldInvested - (target.totalAmount || 0));
      const nextAllocs = Array.isArray(inv.shareAllocations)
        ? inv.shareAllocations
            .map((a) =>
              a.operationId === target.operationId
                ? {
                    ...a,
                    shares: Math.max(0, (a.shares || 0) - (target.shares || 0)),
                    amount: Math.max(0, (a.amount || 0) - (target.totalAmount || 0))
                  }
                : a
            )
            .filter((a) => a.shares > 0 || a.amount > 0)
        : [];
      await updateInvestor<ServerInvestorUser>(inv.id, (current) => ({
        ...current,
        sharesCount: nextShares,
        totalInvested: nextInvested,
        shareAllocations: nextAllocs
      }));
      investorRecalcAudit = ` | Recalcul ${inv.email}: parts ${oldShares} -> ${nextShares}, investi ${oldInvested} -> ${nextInvested} FCFA`;
    }
  }
  await deleteArchiveRecordsByEntityId(target.id, ['subscription']);
  await addServerAuditLog(admin.name, 'delete_subscription', `Suppression souscription ${id} (${target.shares} part(s), ${target.totalAmount} FCFA) | Motif: ${reason}${investorRecalcAudit}`, 'subscription', id);
  broadcastDataChanged('investors');
  broadcastDataChanged('subscriptions');
  broadcastDataChanged('operations');
  broadcastDataChanged('archives');
  res.json({ success: true, deletedId: target.id, message: 'Souscription supprimée et totaux investisseur recalculés.' });
}));

// Activities CRUD
app.post('/api/admin/activities', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_content');
  if (!admin) return;
  const { title, description, desc, badge, sector, photoUrl, imageUrl } = req.body || {};
  const cleanTitle = sanitizePlainText(title, { minLength: 1, maxLength: 160, required: true });
  const cleanDesc = sanitizePlainText(description ?? desc ?? '', { maxLength: 2000, allowNewlines: true });
  const cleanBadge = sanitizePlainText(badge, { maxLength: 60 });
  const cleanSector = sanitizePlainText(sector, { maxLength: 60 });
  const rawPhoto = photoUrl ?? imageUrl;
  const cleanPhotoUrl = rawPhoto !== undefined && rawPhoto !== '' ? validateSafeUrlOrPath(rawPhoto, 10000) : '';
  if (!cleanTitle || cleanDesc === null || cleanBadge === null || cleanSector === null || cleanPhotoUrl === null) {
    return res.status(400).json({ success: false, error: 'Données d’activité invalides.' });
  }

  const acts = await readJson<InvestorActivity[]>(ACTIVITIES_FILE, []);
  const newAct: InvestorActivity = {
    id: `act-${Date.now()}`,
    title: cleanTitle,
    description: cleanDesc,
    badge: cleanBadge || 'Réalisation',
    sector: cleanSector || 'Industrie',
    photoUrl: cleanPhotoUrl || undefined,
    imageUrl: cleanPhotoUrl || undefined,
    date: new Date().toLocaleDateString('fr-FR'),
    isPublished: true
  };
  acts.unshift(newAct);
  await writeJson(ACTIVITIES_FILE, acts);

  await addServerAuditLog(admin.name, 'add_activity', `Publication activité "${newAct.title}"`, 'activity', newAct.id);
  res.status(201).json({ success: true, activity: newAct });
}));

app.delete('/api/admin/activities/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_content');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const acts = await readJson<InvestorActivity[]>(ACTIVITIES_FILE, []);
  const target = acts.find((activity) => activity.id === id);
  if (!target) return res.status(404).json({ success: false, error: 'Activité introuvable.' });
  const remaining = acts.filter((a) => a.id !== id);
  await writeJson(ACTIVITIES_FILE, remaining);
  await deleteArchiveRecordsByEntityId(target.id, ['activity']);
  await deleteSupabaseMirrorRows('investor_activities', [{ column: 'id', value: target.id }]);
  await cleanupUnreferencedArchiveMedia([target], true);
  await addServerAuditLog(admin.name, 'delete_activity', `Suppression définitive activité "${target.title}"`, 'activity', id);
  broadcastDataChanged('archives');
  res.json({ success: true, deletedId: target.id, message: 'Activité supprimée définitivement.' });
}));

// Documents CRUD
app.post('/api/admin/documents', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_content');
  if (!admin) return;
  const { title, description, desc, fileUrl, url, format, size } = req.body || {};
  const cleanTitle = sanitizePlainText(title, { minLength: 1, maxLength: 160, required: true });
  const cleanDesc = sanitizePlainText(description ?? desc ?? '', { maxLength: 2000, allowNewlines: true });
  const rawFileUrl = fileUrl ?? url;
  const cleanFileUrl = rawFileUrl !== undefined && rawFileUrl !== '' ? validateSafeUrlOrPath(rawFileUrl, 2048) : '';
  const cleanFormat = sanitizePlainText(format, { maxLength: 30 });
  const cleanSize = sanitizePlainText(size, { maxLength: 40 });
  if (!cleanTitle || cleanDesc === null || cleanFileUrl === null || cleanFormat === null || cleanSize === null) {
    return res.status(400).json({ success: false, error: 'Données du document invalides.' });
  }

  const docs = await readJson<InvestorDocument[]>(DOCUMENTS_FILE, []);
  const newDoc: InvestorDocument = {
    id: `doc-${Date.now()}`,
    title: cleanTitle,
    description: cleanDesc,
    fileUrl: cleanFileUrl || '/assets/aistudio/Note_Regle_f4d3053f.pdf',
    format: cleanFormat || 'PDF',
    size: cleanSize || '1.2 Mo',
    date: new Date().toLocaleDateString('fr-FR'),
    isPublished: true
  };
  docs.unshift(newDoc);
  await writeJson(DOCUMENTS_FILE, docs);

  await addServerAuditLog(admin.name, 'add_document', `Publication document "${newDoc.title}"`, 'document', newDoc.id);
  if (newDoc.isPublished !== false) {
    const registeredRecipients = await listValidInvestorRecipients('registered');
    const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
    dispatchBatchEmailsInBackground(
      'document-published',
      registeredRecipients,
      (recipient) =>
        sendInvestorAnnouncementOrTermsEmail({
          to: recipient.email,
          investorName: recipient.name,
          category: 'conditions_generales',
          title: newDoc.title,
          message:
            newDoc.description ||
            'Un nouveau document officiel / conditions générales vient d’être publié dans votre espace investisseur.',
          publishedBy: admin.name,
          publishedAt: newDoc.date,
          investorSpaceUrl: profileUrl
        })
    );
  }
  res.status(201).json({ success: true, document: newDoc });
}));

app.delete('/api/admin/documents/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_content');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const docs = await readJson<InvestorDocument[]>(DOCUMENTS_FILE, []);
  const target = docs.find((document) => document.id === id);
  if (!target) return res.status(404).json({ success: false, error: 'Document introuvable.' });
  const remaining = docs.filter((d) => d.id !== id);
  await writeJson(DOCUMENTS_FILE, remaining);
  await deleteArchiveRecordsByEntityId(target.id, ['document']);
  await deleteSupabaseMirrorRows('investor_documents', [{ column: 'id', value: target.id }]);
  await cleanupUnreferencedArchiveMedia([target], true);
  await addServerAuditLog(admin.name, 'delete_document', `Suppression définitive document "${target.title}"`, 'document', id);
  broadcastDataChanged('archives');
  res.json({ success: true, deletedId: target.id, message: 'Document supprimé définitivement.' });
}));

// =========================================================================
// 7. BACKUP & HIGH-SECURITY TOTAL RESET (REMISE À ZÉRO TOTALE)
// =========================================================================

async function buildFullBackup() {
  return {
    exportDate: new Date().toISOString(),
    clients: (await listUsersByRole<ServerClientUser>('client')).map(({ passwordHash: _hash, passwordSalt: _salt, ...client }) => client),
    investors: (await listInvestors<ServerInvestorUser>()).map(publicInvestor),
    operations: await readJson(OPERATIONS_FILE, []),
    subscriptions: await readJson(SUBSCRIPTIONS_FILE, []),
    activities: await readJson(ACTIVITIES_FILE, []),
    documents: await readJson(DOCUMENTS_FILE, []),
    groups: await readJson(GROUPS_FILE, {}),
    courses: await readJson(COURSES_FILE, []),
    courseCategories: await readJson(COURSE_CATEGORIES_FILE, []),
    courseEnrollments: await readApplicationData('course-enrollments', []),
    products: await readJson(PRODUCTS_FILE, []),
    customOrders: await readJson(CUSTOM_ORDERS_FILE, []),
    auditLogs: await readJson(AUDIT_LOGS_FILE, [])
  };
}

app.get('/api/admin/backup', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut exporter une sauvegarde complète.' });
  }
  const backup = await buildFullBackup();
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="backup-electromen-${Date.now()}.json"`);
  res.json(backup);
}));

app.post('/api/admin/purge', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({
      success: false,
      error: 'Une session de l’administrateur principal est requise pour purger les données.'
    });
  }
  const admin = await getAuthenticatedAdmin(req);
  const rawTarget = req.body?.target;
  const allowedTargets = new Set(['requests', 'investors', 'wallets', 'all']);
  if (typeof rawTarget !== 'string' || !allowedTargets.has(rawTarget)) {
    return res.status(400).json({ success: false, error: 'Cible de purge invalide.' });
  }
  const target = rawTarget as 'requests' | 'investors' | 'wallets' | 'all';

  if (target === 'requests' || target === 'all') {
    await writeJson(SUBSCRIPTIONS_FILE, []);
    await writeApplicationData('fund-requests', []);
    await writeJson(CLAUSE_ACCEPTANCES_FILE, []);
    await resetAllCommittedOperationShares();
    const existingOps = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
    if (existingOps.length > 0) {
      await writeJson(
        OPERATIONS_FILE,
        existingOps.map((op) => ({ ...op, subscribedShares: 0 }))
      );
    }
    broadcastDataChanged('fund-requests');
    broadcastDataChanged('operations');
  }
  if (target === 'investors' || target === 'all') {
    const existingInvestors = await listInvestors<ServerInvestorUser>();
    await deleteAllSupabaseAuthUsersByEmails(
      existingInvestors.map((inv) => ({ id: inv.id, email: inv.email }))
    );
    await replaceInvestors<ServerInvestorUser>([]);
    for (const inv of existingInvestors) {
      await purgeUserAuthArtifacts(inv.id, inv.email);
    }
    recentInvestorRegisterKeys.clear();
    await deleteArchiveRecordsByEntityTypes(['investor', 'subscription', 'fund-request']);
    await writeJson(CLAUSE_ACCEPTANCES_FILE, []);
    broadcastDataChanged('investors');
    broadcastDataChanged('clause-acceptances');
    broadcastDataChanged('archives');
  }
  if (target === 'wallets' || target === 'all') {
    await resetAllInvestorWallets();
    await writeApplicationData('wallet-transactions', []);
    await writeJson(PROFIT_DISTRIBUTIONS_FILE, []);
    await deleteArchiveRecordsByEntityTypes(['profit-distribution', 'wallet-transaction']);
    broadcastDataChanged('investors');
    broadcastDataChanged('profits');
    broadcastDataChanged('fund-requests');
    broadcastDataChanged('archives');
  }
  if (target === 'all') {
    await writeJson(MESSAGES_FILE, []);
    await writeJson(ACTIVITIES_FILE, []);
    await writeJson(DOCUMENTS_FILE, []);
    await writeJson(CUSTOM_ORDERS_FILE, []);
    await writeJson(COURSE_ENROLLMENTS_FILE, []);
    await deleteArchiveRecordsByEntityTypes(['activity', 'document', 'course-enrollment']);
    broadcastDataChanged('archives');
  }

  invalidateApplicationDataCache();
  await addServerAuditLog(
    admin?.name || 'Admin Principal',
    'purge_test_data',
    `Purge persistante en base de données (cible : ${target})`,
    'system'
  );
  broadcastDataChanged('audit-logs');

  return res.json({
    success: true,
    target,
    message: `Purge « ${target} » enregistrée définitivement en base de données.`
  });
}));

app.post('/api/admin/total-reset', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({
      success: false,
      error: 'Une session de l’administrateur principal est requise pour la remise à zéro totale.'
    });
  }

  // 1. Create safety backup before wipe
  const backup = await buildFullBackup();
  const backupName = `backup-pre-reset-${Date.now()}.json`;
  await saveApplicationBackup(backupName, backup);

  // 2. Wipe all business data, Supabase Auth accounts (clients/investors), archives & operation inventories
  const [existingClients, existingInvestorsForReset] = await Promise.all([
    listUsersByRole<StoredUser>('client'),
    listInvestors<ServerInvestorUser>()
  ]);
  await deleteAllSupabaseAuthUsersByEmails([
    ...existingClients.map((u) => ({ id: u.id, email: u.email })),
    ...existingInvestorsForReset.map((inv) => ({ id: inv.id, email: inv.email }))
  ]);
  await replaceUsersByRole('client', []);
  await replaceInvestors<ServerInvestorUser>([]);
  recentInvestorRegisterKeys.clear();
  await clearArchiveRecords();
  await resetAllOperationInventories();
  await writeJson(OPERATIONS_FILE, []);
  await writeJson(SUBSCRIPTIONS_FILE, []);
  await writeJson(CLAUSE_ACCEPTANCES_FILE, []);
  await writeJson(ACTIVITIES_FILE, []);
  await writeJson(DOCUMENTS_FILE, []);
  await writeJson(GROUPS_FILE, {});
  await writeJson(COURSES_FILE, []);
  await writeJson(COURSE_CATEGORIES_FILE, []);
  await writeJson(COURSE_ENROLLMENTS_FILE, []);
  await writeJson(PRODUCTS_FILE, []);
  await writeJson(CUSTOM_ORDERS_FILE, []);
  await writeApplicationData('fund-requests', []);
  await writeApplicationData('wallet-transactions', []);
  await writeJson(PROFIT_DISTRIBUTIONS_FILE, []);
  await writeJson(MESSAGES_FILE, []);
  await clearUserOtps();
  await writeJson(AUDIT_LOGS_FILE, [
    {
      id: `aud-reset-${Date.now()}`,
      author: 'Franck Kaboré (Super-Admin)',
      date: `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR')}`,
      actionType: 'total_reset',
      description: `Remise à zéro totale effectuée par le Super-Administrateur. Sauvegarde préalable générée sous ${backupName}.`,
      entityType: 'system'
    }
  ]);
  invalidateApplicationDataCache();
  broadcastDataChanged('investors');
  broadcastDataChanged('fund-requests');
  broadcastDataChanged('audit-logs');

  console.log(`[ELECTRO-MEN SECURITY] REMISE À ZÉRO TOTALE EFFECTUÉE. Sauvegarde enregistrée : ${backupName}`);

  res.json({
    success: true,
    message: 'Remise à zéro totale effectuée avec succès. Toutes les données métier ont été effacées et l’application est revenue à l’état vierge.',
    backupName,
    backup
  });
}));

// =========================================================================
// 8. EXISTING SYSTEM & ADMIN CONFIG ROUTES
// =========================================================================

async function collectReferencedSupabaseObjectKeys(
  storage: SupabaseStorage,
  includeRemainingArchives: boolean
): Promise<Set<string>> {
  const [
    products,
    courses,
    activities,
    documents,
    operations,
    groups,
    config,
    remainingArchives
  ] = await Promise.all([
    readJson<unknown[]>(PRODUCTS_FILE, []),
    readJson<unknown[]>(COURSES_FILE, []),
    readJson<unknown[]>(ACTIVITIES_FILE, []),
    readJson<unknown[]>(DOCUMENTS_FILE, []),
    readJson<unknown[]>(OPERATIONS_FILE, []),
    readJson<Record<string, unknown>>(GROUPS_FILE, {}),
    readJson<AdminConfig>(CONFIG_FILE, DEFAULT_CONFIG),
    includeRemainingArchives ? listArchiveRecordsWithPayloads() : Promise.resolve([] as ArchivedRecord[])
  ]);

  const referenced = new Set<string>();
  const datasets: unknown[] = [
    products,
    courses,
    activities,
    documents,
    operations,
    groups,
    config.boutiques,
    config.heroVideoUrl,
    config.formationsVideoUrl,
    (config.academyConfig as Record<string, unknown> | undefined)?.heroImageUrl,
    remainingArchives.map((entry) => entry.payload)
  ];

  for (const data of datasets) {
    for (const key of collectSupabaseObjectKeysFromValue(data, storage)) {
      referenced.add(key);
    }
  }
  return referenced;
}

async function cleanupUnreferencedArchiveMedia(
  payloads: unknown[],
  includeRemainingArchives: boolean
): Promise<{ deletedMediaCount: number; failedMediaCount: number }> {
  let storage: SupabaseStorage | undefined;
  try {
    storage = getSupabaseStorage();
  } catch {
    storage = undefined;
  }
  if (!storage || payloads.length === 0) {
    return { deletedMediaCount: 0, failedMediaCount: 0 };
  }

  const candidateKeys = new Set<string>();
  for (const payload of payloads) {
    for (const key of collectSupabaseObjectKeysFromValue(payload, storage)) {
      candidateKeys.add(key);
    }
  }
  if (candidateKeys.size === 0) {
    return { deletedMediaCount: 0, failedMediaCount: 0 };
  }

  const stillReferenced = await collectReferencedSupabaseObjectKeys(storage, includeRemainingArchives);
  const orphanKeys = Array.from(candidateKeys).filter((key) => !stillReferenced.has(key));
  if (orphanKeys.length === 0) {
    return { deletedMediaCount: 0, failedMediaCount: 0 };
  }

  const result = await removeMediaFromSupabaseBucket(storage, orphanKeys);
  if (result.failedKeys.length > 0) {
    console.warn('[Corbeille Supabase cleanup] Échec partiel suppression fichiers:', result.failedKeys);
  }
  return {
    deletedMediaCount: result.deletedKeys.length,
    failedMediaCount: result.failedKeys.length
  };
}

app.get('/api/admin/archives', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'view_audit');
  if (!admin) return;
  res.json({ archives: await listArchiveRecords() });
}));

app.post('/api/admin/archives/:id/restore', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'view_audit');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant d’archive invalide.' });
  const record = await findArchiveRecord(id);
  if (!record || record.payload === undefined) {
    return res.status(404).json({ success: false, error: 'Élément archivé introuvable.' });
  }
  const payload = record.payload;
  let restored = false;

  switch (record.entityType) {
    case 'operation': {
      if (!isRecordWithId(payload)) break;
      const operation = payload as InvestmentOperation;
      const subscriptions = await readJson<ShareSubscription[]>(SUBSCRIPTIONS_FILE, []);
      const committedShares = subscriptions
        .filter((subscription) => subscription.operationId === operation.id && subscription.status !== 'rejected')
        .reduce((total, subscription) => total + subscription.shares, 0);
      const totalShares = Math.max(operation.availableShares || 0, committedShares);
      if (!await restoreJsonItem(OPERATIONS_FILE, operation)) {
        return res.status(409).json({ success: false, error: 'Une opération portant déjà cet identifiant existe.' });
      }
      await initializeOperationInventory([{ operationId: operation.id, totalShares, committedShares }]);
      restored = true;
      break;
    }
    case 'offer': {
      if (!isRecordWithId(payload) || !record.parentId) break;
      const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
      const operation = operations.find((item) => item.id === record.parentId);
      if (!operation) return res.status(409).json({ success: false, error: 'Restaurez d’abord l’opération parente.' });
      if ((operation.offers || []).some((offer) => offer.id === payload.id)) {
        return res.status(409).json({ success: false, error: 'Une offre portant déjà cet identifiant existe.' });
      }
      operation.offers = [...(operation.offers || []), payload as InvestmentOffer];
      await writeJson(OPERATIONS_FILE, operations);
      restored = true;
      break;
    }
    case 'product':
      restored = isRecordWithId(payload) && await restoreJsonItem(PRODUCTS_FILE, payload);
      break;
    case 'course':
      restored = isRecordWithId(payload) && await restoreJsonItem(COURSES_FILE, payload);
      break;
    case 'course-category':
      restored = isRecordWithId(payload) && await restoreJsonItem(COURSE_CATEGORIES_FILE, payload, DEFAULT_COURSE_CATEGORIES);
      break;
    case 'activity':
      restored = isRecordWithId(payload) && await restoreJsonItem(ACTIVITIES_FILE, payload);
      break;
    case 'document':
      restored = isRecordWithId(payload) && await restoreJsonItem(DOCUMENTS_FILE, payload);
      break;
    case 'subscription': {
      if (!isRecordWithId(payload)) break;
      const subscription = payload as ShareSubscription;
      if (subscription.status !== 'rejected' && subscription.operationId) {
        if (!await reserveOperationShares(subscription.operationId, subscription.shares)) {
          return res.status(409).json({ success: false, error: 'Le quota de parts de cette opération est désormais insuffisant.' });
        }
      }
      restored = await restoreJsonItem(SUBSCRIPTIONS_FILE, subscription);
      if (!restored && subscription.status !== 'rejected' && subscription.operationId) {
        await releaseOperationShares(subscription.operationId, subscription.shares);
      }
      break;
    }
    case 'audit-log':
      restored = isRecordWithId(payload) && await restoreJsonItem(AUDIT_LOGS_FILE, payload);
      break;
    case 'audit-log-batch': {
      if (!Array.isArray(payload) || !payload.every(isRecordWithId)) break;
      const logs = await readJson<AuditAction[]>(AUDIT_LOGS_FILE, []);
      const existingIds = new Set(logs.map((log) => log.id));
      if (payload.some((log) => existingIds.has(log.id))) {
        return res.status(409).json({ success: false, error: 'Certaines entrées du lot existent déjà.' });
      }
      await writeJson(AUDIT_LOGS_FILE, [...payload as AuditAction[], ...logs]);
      restored = true;
      break;
    }
    case 'investor':
      if (typeof payload === 'object' && payload !== null && (payload as StoredUser).role === 'investor') {
        await createInvestor(payload as ServerInvestorUser);
        broadcastDataChanged('investors');
        restored = true;
      }
      break;
    case 'admin-user':
      if (
        typeof payload === 'object' &&
        payload !== null &&
        ['admin_principal', 'admin_secondaire'].includes((payload as StoredUser).role)
      ) {
        await createUser(payload as ServerAdminUser);
        broadcastDataChanged('admins');
        restored = true;
      }
      break;
    case 'fund-request': {
      if (!isRecordWithId(payload)) break;
      const existing = await readApplicationData<ServerFundOperationRequest[]>('fund-requests', []);
      if (existing.some((item) => item.id === payload.id)) {
        return res.status(409).json({ success: false, error: 'Une demande portant déjà cet identifiant existe.' });
      }
      await appendApplicationRecord('fund-requests', payload as ServerFundOperationRequest);
      broadcastDataChanged('fund-requests');
      restored = true;
      break;
    }
    case 'profit-distribution': {
      if (!isRecordWithId(payload)) break;
      const existing = await readApplicationData<ServerProfitDistribution[]>('profit-distributions', []);
      if (existing.some((item) => item.id === payload.id)) {
        return res.status(409).json({ success: false, error: 'Une distribution portant déjà cet identifiant existe.' });
      }
      await appendApplicationRecord('profit-distributions', payload as ServerProfitDistribution);
      broadcastDataChanged('profits');
      restored = true;
      break;
    }
    default:
      return res.status(400).json({ success: false, error: 'Ce type d’élément ne peut pas être restauré.' });
  }

  if (!restored) {
    return res.status(500).json({ success: false, error: 'La restauration a échoué. L’archive a été conservée.' });
  }
  await deleteArchiveRecord(record.id);
  await addServerAuditLog(admin.name, 'restore_archive', `Restauration depuis la corbeille : "${record.label}" (${record.entityType})`, 'system', record.entityId);
  broadcastDataChanged('archives');
  return res.json({
    success: true,
    restoredId: record.id,
    restoredEntityType: record.entityType,
    message: `${record.label} restauré avec succès.`
  });
}));

app.delete('/api/admin/archives/:id', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'view_audit');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant d’archive invalide.' });

  const record = await findArchiveRecord(id);
  if (!record) {
    return res.status(404).json({ success: false, error: 'Élément introuvable dans la corbeille.' });
  }

  await deleteArchiveRecord(record.id);
  const mediaCleanup = await cleanupUnreferencedArchiveMedia([record.payload], true);

  await addServerAuditLog(
    admin.name,
    'purge_archive',
    `Suppression définitive de "${record.label}" (${record.entityType})${mediaCleanup.deletedMediaCount > 0 ? ` et ${mediaCleanup.deletedMediaCount} média(s) Supabase` : ''}`,
    'system',
    record.entityId
  );
  broadcastDataChanged('archives');
  return res.json({
    success: true,
    deletedId: record.id,
    deletedMediaCount: mediaCleanup.deletedMediaCount,
    failedMediaCount: mediaCleanup.failedMediaCount,
    message: mediaCleanup.deletedMediaCount > 0
      ? `« ${record.label} » supprimé définitivement (${mediaCleanup.deletedMediaCount} média(s) nettoyé(s) dans Supabase Storage).`
      : `« ${record.label} » supprimé définitivement.`
  });
}));

app.delete('/api/admin/archives', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'view_audit');
  if (!admin) return;

  const records = await listArchiveRecordsWithPayloads();
  if (records.length === 0) {
    return res.json({
      success: true,
      deletedCount: 0,
      deletedMediaCount: 0,
      failedMediaCount: 0,
      message: 'La corbeille est déjà vide.'
    });
  }

  const deletedCount = await clearArchiveRecords();
  const mediaCleanup = await cleanupUnreferencedArchiveMedia(
    records.map((entry) => entry.payload),
    false
  );

  await addServerAuditLog(
    admin.name,
    'empty_archives',
    `Vidage complet de la corbeille (${deletedCount} élément(s) supprimé(s)${mediaCleanup.deletedMediaCount > 0 ? `, ${mediaCleanup.deletedMediaCount} média(s) Supabase supprimé(s)` : ''})`,
    'system'
  );
  broadcastDataChanged('archives');
  return res.json({
    success: true,
    deletedCount,
    deletedMediaCount: mediaCleanup.deletedMediaCount,
    failedMediaCount: mediaCleanup.failedMediaCount,
    message: mediaCleanup.deletedMediaCount > 0
      ? `Corbeille vidée : ${deletedCount} élément(s) et ${mediaCleanup.deletedMediaCount} média(s) supprimés définitivement.`
      : `Corbeille vidée : ${deletedCount} élément(s) supprimé(s) définitivement.`
  });
}));

app.get('/api/health', publicCatalogRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  await checkUserStoreConnection();
  const admin = await getAuthenticatedAdmin(req);
  if (!admin) {
    return res.json({
      success: true,
      status: isMemoryStoreActive() ? 'degraded' : 'ok'
    });
  }
  const products = await readJson<unknown[]>(PRODUCTS_FILE, []);
  const admins = await listAdmins<ServerAdminUser>();
  return res.json({
    success: true,
    storage: isMemoryStoreActive() ? 'memory' : 'postgresql',
    productsCount: Array.isArray(products) ? products.length : 0,
    hasPrincipalAdmin: admins.some((a) => a.role === 'admin_principal'),
    envStatus: {
      hasDatabaseUrl: Boolean(process.env.DATABASE_URL?.trim()),
      hasSupabaseUrl: Boolean(process.env.SUPABASE_URL?.trim()),
      hasSupabaseServiceRoleKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
      hasSupabaseBucket: Boolean(process.env.SUPABASE_STORAGE_BUCKET?.trim()),
      hasInvestorCredentialKey: Boolean(process.env.INVESTOR_CREDENTIAL_KEY?.trim()),
      hasAdminInitialEmail: Boolean(process.env.ADMIN_INITIAL_EMAIL?.trim()),
      hasAdminInitialPassword: Boolean(process.env.ADMIN_INITIAL_PASSWORD?.trim()),
      hasAdminMasterPassword: Boolean(process.env.ADMIN_MASTER_PASSWORD?.trim())
    }
  });
}));

app.get('/api/admin/config', publicCatalogRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const [config, security, admins, authAdmin] = await Promise.all([
    loadConfig(),
    getAdminSecuritySettings(),
    listAdmins<ServerAdminUser>(),
    getAuthenticatedAdmin(req)
  ]);
  const hasPrincipalAdmin = admins.some((admin) => admin.role === 'admin_principal');
  const hasEnvMaster = Boolean(process.env.ADMIN_MASTER_PASSWORD?.trim());
  const hasEnvInitial = Boolean(process.env.ADMIN_INITIAL_EMAIL?.trim() && process.env.ADMIN_INITIAL_PASSWORD?.trim());
  res.json({
    ...(authAdmin ? { customAdminUrl: security?.customAdminUrl || config.customAdminUrl } : {}),
    adminUrlVersion: security?.adminUrlVersion ?? 1,
    heroVideoUrl: config.heroVideoUrl && !config.heroVideoUrl.includes('electromen-hero.mp4') ? config.heroVideoUrl : '',
    formationsVideoUrl: config.formationsVideoUrl || '',
    academyConfig: normalizeAcademyConfig(config.academyConfig, config.formationsVideoUrl),
    businessProfile: normalizeBusinessProfile(config.businessProfile),
    isMaintenanceMode: Boolean(config.isMaintenanceMode),
    isInvestorChatOpen: config.isInvestorChatOpen !== false,
    isInvestmentsOpen: config.isInvestmentsOpen !== false,
    ...(Array.isArray(config.boutiques) ? { boutiques: config.boutiques } : {}),
    hasMasterPassword: Boolean(security?.masterPasswordHash || hasEnvMaster),
    hasPrincipalAdmin,
    needsAdminSetup: !hasPrincipalAdmin && !security?.masterPasswordHash && !hasEnvMaster && !hasEnvInitial,
    secondaryAdminsCount: admins.filter((admin) => admin.role === 'admin_secondaire').length
  });
}));

app.get('/api/admin/route-status', publicCatalogRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const rawPath = typeof req.query.path === 'string' ? req.query.path : '/';
  const security = await getAdminSecuritySettings();
  const adminUrlVersion = security?.adminUrlVersion ?? 1;

  if (isRetiredAdminRoutePath(rawPath, security)) {
    return res.status(404).json({
      success: false,
      active: false,
      retired: true,
      adminUrlVersion,
      error: 'Ce lien d’administration n’existe pas ou a été définitivement désactivé.'
    });
  }

  return res.json({
    success: true,
    active: isActiveAdminRoutePath(rawPath, security),
    retired: false,
    adminUrlVersion
  });
}));

app.get('/api/admin/email-status', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await getAuthenticatedAdmin(req);
  if (!admin) {
    return res.status(401).json({
      success: false,
      error: 'Authentification administrateur requise.'
    });
  }
  const status = getEmailConfigurationStatus();
  const lastDelivery = getLastEmailDeliveryDiagnostic();
  return res.json({
    success: true,
    emailStatus: {
      configured: status.configured,
      incomplete: status.incomplete,
      provider: status.provider,
      code: status.code,
      missingFields: status.missingFields,
      senderEmail: status.senderEmail,
      senderName: status.senderName,
      senderSource: status.senderSource,
      errorMessage: status.errorMessage,
      lastDelivery
    }
  });
}));

app.post('/api/admin/email-test', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await getAuthenticatedAdmin(req);
  if (!admin) {
    return res.status(401).json({
      success: false,
      error: 'Authentification administrateur requise.'
    });
  }

  const rawTo = typeof req.body?.to === 'string' && req.body.to.trim() ? req.body.to.trim() : admin.email;
  const cleanTo = validateEmailInput(rawTo);
  if (!cleanTo) {
    return res.status(400).json({
      success: false,
      accepted: false,
      error: 'Veuillez saisir une adresse e-mail de destination valide.'
    });
  }

  const configStatus = getEmailConfigurationStatus();
  if (!configStatus.configured) {
    console.error(`[ELECTRO-MEN Email] /api/admin/email-test [${configStatus.code}] : ${configStatus.errorMessage}`);
    return res.status(503).json({
      success: false,
      accepted: false,
      code: configStatus.code,
      missingFields: configStatus.missingFields,
      error: configStatus.errorMessage
    });
  }

  try {
    const result = await sendAdminDiagnosticTestEmail({
      to: cleanTo,
      requestedBy: admin.name || admin.email
    });
    await addServerAuditLog(
      admin.name || admin.email,
      'email_diagnostic_test_ok',
      `Test e-mail Gmail SMTP accepté (${result.statusCode}) vers ${cleanTo}${result.messageId ? ` (id: ${result.messageId})` : ''}.`,
      'system',
      'email-test'
    );
    return res.json({
      success: true,
      accepted: true,
      provider: 'gmail-smtp',
      statusCode: result.statusCode,
      ...(result.messageId ? { messageId: result.messageId } : {}),
      senderEmail: result.senderEmail,
      senderName: result.senderName,
      to: cleanTo,
      message: result.messageId
        ? `E-mail de test accepté par Gmail SMTP (code ${result.statusCode}, id : ${result.messageId}) vers ${cleanTo}.`
        : `E-mail de test accepté par Gmail SMTP (code ${result.statusCode}) vers ${cleanTo}.`
    });
  } catch (error) {
    const isNotConfigured = error instanceof EmailDeliveryNotConfiguredError;
    const isDeliveryError = error instanceof EmailDeliveryError;
    const code = isNotConfigured || isDeliveryError ? error.code : 'EMAIL_PROVIDER_REJECTED';
    const providerStatus = isDeliveryError ? error.statusCode : undefined;
    const errMessage = error instanceof Error ? error.message : String(error);
    console.error(
      `[ELECTRO-MEN Email][Gmail SMTP] /api/admin/email-test ÉCHEC [${code}] (SMTP ${providerStatus ?? 'N/A'}) : ${errMessage}`
    );
    await addServerAuditLog(
      admin.name || admin.email,
      'email_diagnostic_test_failed',
      `Échec test e-mail Gmail SMTP vers ${cleanTo} [${code}] : ${errMessage}`,
      'system',
      'email-test'
    );
    return res.status(isNotConfigured ? 503 : 502).json({
      success: false,
      accepted: false,
      code,
      ...(providerStatus ? { statusCode: providerStatus } : {}),
      error: errMessage
    });
  }
}));

function validateBoutiqueDomainStrict(raw: Record<string, unknown>) {
  return resolveStrictBoutiqueDomain(raw.category ?? raw.domain ?? raw.tabId);
}

app.get('/api/admin/boutiques', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_delivery', 'manage_content', 'manage_products']);
  if (!admin) return;
  const config = await loadConfig();
  const list = Array.isArray(config.boutiques) ? config.boutiques : [];
  return res.json({ success: true, boutiques: list, allowedDomains: ALLOWED_BOUTIQUE_DOMAINS });
}));

app.post('/api/admin/boutiques', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_delivery', 'manage_content', 'manage_products']);
  if (!admin) return;
  const raw = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
  if (!raw) return res.status(400).json({ success: false, error: 'Données de boutique invalides.' });
  const domain = validateBoutiqueDomainStrict(raw);
  if (!domain) {
    return res.status(400).json({
      success: false,
      error: 'Catégorie de boutique invalide. Uniquement Électronique, Informatique ou Électrotechnique.'
    });
  }
  const bName = sanitizePlainText(raw.name, { maxLength: 160 });
  if (!bName) return res.status(400).json({ success: false, error: 'Nom de boutique requis.' });
  const validatedLogo = raw.logoUrl !== undefined && raw.logoUrl !== '' ? validateSafeUrlOrPath(raw.logoUrl, PRODUCT_IMAGE_MAX_LEN) : undefined;
  if (raw.logoUrl !== undefined && raw.logoUrl !== '' && validatedLogo === null) {
    return res.status(400).json({ success: false, field: 'logoUrl', error: `URL de logo invalide pour « ${bName} ».` });
  }
  const cleanLogoUrl = validatedLogo ? await offloadDataImageIfCloudConfigured(validatedLogo) : '';
  const id = validateSafeId(raw.id, 100) || `btq-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const created = {
    id,
    name: bName,
    category: domain,
    categoryLabel: BOUTIQUE_DOMAIN_TO_SECTOR[domain],
    tabId: `boutique_${domain}`,
    location: sanitizePlainText(raw.location, { maxLength: 160 }) ?? '',
    country: sanitizePlainText(raw.country, { maxLength: 160 }) ?? '',
    flag: sanitizePlainText(raw.flag, { maxLength: 24 }) ?? '',
    activities: sanitizePlainText(raw.activities, { maxLength: 600 }) ?? '',
    phone: sanitizePlainText(raw.phone, { maxLength: 40 }) ?? '',
    whatsapp: sanitizePlainText(raw.whatsapp, { maxLength: 40 }) ?? '',
    logoUrl: cleanLogoUrl || '',
    status: raw.status === 'Inactif' ? 'Inactif' : 'Actif'
  };
  const config = await loadConfig();
  const currentList = Array.isArray(config.boutiques) ? config.boutiques : [];
  config.boutiques = [...currentList, created];
  await saveConfig(config);
  await addServerAuditLog(admin.name, 'create_boutique', `Création boutique "${bName}" (${BOUTIQUE_DOMAIN_TO_SECTOR[domain]})`, 'content', id);
  broadcastDataChanged('config');
  return res.status(201).json({ success: true, boutique: created, boutiques: config.boutiques });
}));

app.patch('/api/admin/boutiques/:id', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_delivery', 'manage_content', 'manage_products']);
  if (!admin) return;
  const id = validateSafeId(req.params.id, 100);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant de boutique invalide.' });
  const raw = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
  if (!raw) return res.status(400).json({ success: false, error: 'Données de mise à jour invalides.' });

  const config = await loadConfig();
  const currentList = (Array.isArray(config.boutiques) ? config.boutiques : []) as Array<Record<string, unknown>>;
  const idx = currentList.findIndex((b) => String(b.id) === id);
  if (idx === -1) return res.status(404).json({ success: false, error: 'Boutique introuvable.' });

  const existing = currentList[idx];
  const nextDomain =
    raw.category !== undefined || raw.domain !== undefined || raw.tabId !== undefined
      ? validateBoutiqueDomainStrict(raw)
      : validateBoutiqueDomainStrict(existing);
  if (!nextDomain) {
    return res.status(400).json({
      success: false,
      error: 'Catégorie de boutique invalide. Uniquement Électronique, Informatique ou Électrotechnique.'
    });
  }

  const validatedLogo = raw.logoUrl !== undefined && raw.logoUrl !== '' ? validateSafeUrlOrPath(raw.logoUrl, PRODUCT_IMAGE_MAX_LEN) : undefined;
  if (raw.logoUrl !== undefined && raw.logoUrl !== '' && validatedLogo === null) {
    return res.status(400).json({ success: false, field: 'logoUrl', error: 'URL de logo invalide.' });
  }
  const cleanLogoUrl =
    raw.logoUrl !== undefined
      ? (validatedLogo ? await offloadDataImageIfCloudConfigured(validatedLogo) : '')
      : existing.logoUrl;

  const updated = {
    ...existing,
    id,
    name: raw.name !== undefined ? (sanitizePlainText(raw.name, { maxLength: 160 }) || String(existing.name || '')) : existing.name,
    category: nextDomain,
    categoryLabel: BOUTIQUE_DOMAIN_TO_SECTOR[nextDomain],
    tabId: `boutique_${nextDomain}`,
    location: raw.location !== undefined ? (sanitizePlainText(raw.location, { maxLength: 160 }) ?? '') : existing.location,
    country: raw.country !== undefined ? (sanitizePlainText(raw.country, { maxLength: 160 }) ?? '') : existing.country,
    flag: raw.flag !== undefined ? (sanitizePlainText(raw.flag, { maxLength: 24 }) ?? '') : existing.flag,
    activities: raw.activities !== undefined ? (sanitizePlainText(raw.activities, { maxLength: 600 }) ?? '') : existing.activities,
    phone: raw.phone !== undefined ? (sanitizePlainText(raw.phone, { maxLength: 40 }) ?? '') : existing.phone,
    whatsapp: raw.whatsapp !== undefined ? (sanitizePlainText(raw.whatsapp, { maxLength: 40 }) ?? '') : existing.whatsapp,
    logoUrl: cleanLogoUrl || '',
    status: raw.status === 'Inactif' ? 'Inactif' : raw.status === 'Actif' ? 'Actif' : existing.status
  };
  currentList[idx] = updated;
  config.boutiques = currentList;
  await saveConfig(config);
  await addServerAuditLog(admin.name, 'update_boutique', `Mise à jour boutique "${String(updated.name)}" (${BOUTIQUE_DOMAIN_TO_SECTOR[nextDomain]})`, 'content', id);
  broadcastDataChanged('config');
  return res.json({ success: true, boutique: updated, boutiques: currentList });
}));

app.delete('/api/admin/boutiques/:id', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_delivery', 'manage_content', 'manage_products']);
  if (!admin) return;
  const id = validateSafeId(req.params.id, 100);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant de boutique invalide.' });
  const config = await loadConfig();
  const currentList = (Array.isArray(config.boutiques) ? config.boutiques : []) as Array<Record<string, unknown>>;
  const target = currentList.find((b) => String(b.id) === id);
  if (!target) return res.status(404).json({ success: false, error: 'Boutique introuvable.' });
  config.boutiques = currentList.filter((b) => String(b.id) !== id);
  await saveConfig(config);
  await addServerAuditLog(admin.name, 'delete_boutique', `Suppression boutique "${String(target.name || id)}"`, 'content', id);
  broadcastDataChanged('config');
  return res.json({ success: true, deletedId: id, boutiques: config.boutiques });
}));

app.put('/api/admin/boutiques', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminAnyPermission(req, res, ['manage_delivery', 'manage_content', 'manage_products']);
  if (!admin) return;
  const boutiques: unknown[] | null = Array.isArray(req.body?.boutiques) ? req.body.boutiques : null;
  if (!boutiques) {
    return res.status(400).json({ success: false, error: 'Liste de boutiques invalide.' });
  }
  const invalidBoutiqueLogos: string[] = [];
  const invalidBoutiqueDomains: string[] = [];
  const sanitized = await Promise.all(
    boutiques
      .filter((b: unknown): b is Record<string, unknown> => Boolean(b && typeof b === 'object' && !Array.isArray(b)))
      .slice(0, 20)
      .map(async (b: Record<string, unknown>) => {
        const bName = sanitizePlainText(b.name, { maxLength: 160 }) || 'Boutique';
        const strictDomain = validateBoutiqueDomainStrict(b);
        if (!strictDomain) {
          invalidBoutiqueDomains.push(bName);
        }
        const validatedLogo = b.logoUrl !== undefined && b.logoUrl !== '' ? validateSafeUrlOrPath(b.logoUrl, PRODUCT_IMAGE_MAX_LEN) : undefined;
        if (b.logoUrl !== undefined && b.logoUrl !== '' && validatedLogo === null) {
          invalidBoutiqueLogos.push(bName);
        }
        const cleanLogoUrl = validatedLogo ? await offloadDataImageIfCloudConfigured(validatedLogo) : undefined;
        const cleanPhone = b.phone !== undefined ? (sanitizePlainText(b.phone, { maxLength: 40 }) ?? '') : undefined;
        const cleanWhatsapp = b.whatsapp !== undefined ? (sanitizePlainText(b.whatsapp, { maxLength: 40 }) ?? '') : undefined;
        return {
          ...b,
          name: bName,
          ...(strictDomain ? {
            category: strictDomain,
            categoryLabel: BOUTIQUE_DOMAIN_TO_SECTOR[strictDomain],
            tabId: `boutique_${strictDomain}`
          } : {}),
          location: sanitizePlainText(b.location, { maxLength: 160 }) ?? '',
          country: sanitizePlainText(b.country, { maxLength: 160 }) ?? '',
          flag: sanitizePlainText(b.flag, { maxLength: 24 }) ?? '',
          activities: sanitizePlainText(b.activities, { maxLength: 600 }) ?? '',
          ...(cleanPhone !== undefined ? { phone: cleanPhone } : {}),
          ...(cleanWhatsapp !== undefined ? { whatsapp: cleanWhatsapp } : {}),
          ...(b.logoUrl !== undefined ? { logoUrl: cleanLogoUrl || '' } : {})
        };
      })
  );
  if (invalidBoutiqueDomains.length > 0) {
    return res.status(400).json({
      success: false,
      field: 'category',
      error: `Catégorie invalide pour : ${invalidBoutiqueDomains.join(', ')}. Uniquement Électronique, Informatique ou Électrotechnique.`
    });
  }
  if (invalidBoutiqueLogos.length > 0) {
    return res.status(400).json({
      success: false,
      field: 'logoUrl',
      error: `URL de logo invalide pour la/les boutique(s) : ${invalidBoutiqueLogos.join(', ')}.`
    });
  }
  const config = await loadConfig();
  config.boutiques = sanitized;
  await saveConfig(config);
  await addServerAuditLog(admin.name, 'replace_boutiques', `Mise à jour des ${sanitized.length} boutique(s) (3 domaines autorisés).`, 'content');
  broadcastDataChanged('config');
  res.json({ success: true, boutiques: sanitized });
}));

const EMPTY_SERVER_BUSINESS_PROFILE = {
  youtubeUrl: '',
  facebookUrl: '',
  tiktokUrl: '',
  whatsappNumber: '',
  zone: '',
  openingHours: '',
  about: '',
  howToOrder: '',
  warrantyReturns: '',
  faq: '',
  legalNotice: ''
};

function validateStrictSocialHttpUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const safe = validateSafeUrlOrPath(trimmed, 512);
  if (!safe || !/^https?:\/\//i.test(safe)) return null;
  return safe;
}

function normalizeBusinessProfile(raw: unknown): {
  youtubeUrl: string;
  facebookUrl: string;
  tiktokUrl: string;
  whatsappNumber: string;
  zone: string;
  openingHours: string;
  about: string;
  howToOrder: string;
  warrantyReturns: string;
  faq: string;
  legalNotice: string;
  updatedAt?: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...EMPTY_SERVER_BUSINESS_PROFILE };
  }
  const src = raw as Record<string, unknown>;
  const safeStr = (val: unknown, maxLength: number, allowNewlines = false): string => {
    const cleaned = sanitizePlainText(val, { maxLength, allowNewlines });
    return cleaned ?? '';
  };
  return {
    youtubeUrl: validateStrictSocialHttpUrl(src.youtubeUrl) ?? '',
    facebookUrl: validateStrictSocialHttpUrl(src.facebookUrl) ?? '',
    tiktokUrl: validateStrictSocialHttpUrl(src.tiktokUrl) ?? '',
    whatsappNumber: safeStr(src.whatsappNumber, 40),
    zone: safeStr(src.zone, 200),
    openingHours: safeStr(src.openingHours, 300, true),
    about: safeStr(src.about, 4000, true),
    howToOrder: safeStr(src.howToOrder, 4000, true),
    warrantyReturns: safeStr(src.warrantyReturns, 4000, true),
    faq: safeStr(src.faq, 6000, true),
    legalNotice: safeStr(src.legalNotice, 6000, true),
    ...(typeof src.updatedAt === 'string' && src.updatedAt.trim() ? { updatedAt: src.updatedAt.trim() } : {})
  };
}

app.get('/api/business-profile', publicCatalogRateLimiter, asyncRoute(async (_req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const config = await loadConfig();
  res.json({
    success: true,
    businessProfile: normalizeBusinessProfile(config.businessProfile)
  });
}));

app.put('/api/admin/business-profile', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const admin = await requireAdminPermission(req, res, 'manage_content');
  if (!admin) return;

  const rawBody = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? (req.body.businessProfile && typeof req.body.businessProfile === 'object' && !Array.isArray(req.body.businessProfile)
        ? req.body.businessProfile
        : req.body)
    : null) as Record<string, unknown> | null;

  if (!rawBody) {
    return res.status(400).json({ success: false, error: 'Données d’informations professionnelles invalides.' });
  }

  const youtubeUrl = validateStrictSocialHttpUrl(rawBody.youtubeUrl);
  if (youtubeUrl === null) {
    return res.status(400).json({
      success: false,
      field: 'youtubeUrl',
      error: 'URL YouTube invalide. Utilisez un lien complet commençant par https:// ou http://, ou laissez vide.'
    });
  }
  const facebookUrl = validateStrictSocialHttpUrl(rawBody.facebookUrl);
  if (facebookUrl === null) {
    return res.status(400).json({
      success: false,
      field: 'facebookUrl',
      error: 'URL Facebook invalide. Utilisez un lien complet commençant par https:// ou http://, ou laissez vide.'
    });
  }
  const tiktokUrl = validateStrictSocialHttpUrl(rawBody.tiktokUrl);
  if (tiktokUrl === null) {
    return res.status(400).json({
      success: false,
      field: 'tiktokUrl',
      error: 'URL TikTok invalide. Utilisez un lien complet commençant par https:// ou http://, ou laissez vide.'
    });
  }

  const fieldChecks: Array<{ key: string; label: string; maxLength: number; allowNewlines?: boolean }> = [
    { key: 'whatsappNumber', label: 'Numéro WhatsApp / téléphone', maxLength: 40 },
    { key: 'zone', label: 'Zone / quartier', maxLength: 200 },
    { key: 'openingHours', label: 'Horaires d’ouverture', maxLength: 300, allowNewlines: true },
    { key: 'about', label: 'À propos', maxLength: 4000, allowNewlines: true },
    { key: 'howToOrder', label: 'Comment commander / Livraison & retrait', maxLength: 4000, allowNewlines: true },
    { key: 'warrantyReturns', label: 'Garantie / Retours & SAV', maxLength: 4000, allowNewlines: true },
    { key: 'faq', label: 'FAQ', maxLength: 6000, allowNewlines: true },
    { key: 'legalNotice', label: 'Mentions légales / Confidentialité', maxLength: 6000, allowNewlines: true }
  ];

  const cleanedText: Record<string, string> = {};
  for (const field of fieldChecks) {
    const cleaned = sanitizePlainText(rawBody[field.key], {
      maxLength: field.maxLength,
      allowNewlines: Boolean(field.allowNewlines)
    });
    if (cleaned === null) {
      return res.status(400).json({
        success: false,
        field: field.key,
        error: `Le champ "${field.label}" est invalide ou dépasse ${field.maxLength} caractères.`
      });
    }
    cleanedText[field.key] = cleaned;
  }

  const nextProfile = {
    youtubeUrl,
    facebookUrl,
    tiktokUrl,
    whatsappNumber: cleanedText.whatsappNumber,
    zone: cleanedText.zone,
    openingHours: cleanedText.openingHours,
    about: cleanedText.about,
    howToOrder: cleanedText.howToOrder,
    warrantyReturns: cleanedText.warrantyReturns,
    faq: cleanedText.faq,
    legalNotice: cleanedText.legalNotice,
    updatedAt: new Date().toISOString()
  };

  const config = await loadConfig();
  config.businessProfile = nextProfile;
  await saveConfig(config);
  broadcastDataChanged('config');

  const populatedCount = Object.entries(nextProfile).filter(
    ([key, val]) => key !== 'updatedAt' && typeof val === 'string' && val.trim().length > 0
  ).length;
  await addServerAuditLog(
    admin.name || admin.email,
    'update_business_profile',
    `Mise à jour des informations professionnelles & réseaux sociaux (${populatedCount} champ(s) renseigné(s)).`,
    'config',
    'business-profile'
  );

  res.json({ success: true, businessProfile: nextProfile });
}));

app.post('/api/auth/setup-admin', authRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const existingPrincipal = await findAdminByRole<ServerAdminUser>('admin_principal');
  const security = await getAdminSecuritySettings();
  const hasEnvMaster = Boolean(process.env.ADMIN_MASTER_PASSWORD?.trim());
  const hasEnvInitial = Boolean(process.env.ADMIN_INITIAL_EMAIL?.trim() && process.env.ADMIN_INITIAL_PASSWORD?.trim());

  if (existingPrincipal || security?.masterPasswordHash || hasEnvMaster || hasEnvInitial) {
    return res.status(403).json({
      success: false,
      error: 'La configuration initiale administrateur est déjà verrouillée. Connectez-vous avec vos identifiants.'
    });
  }

  const cleanEmail = validateEmailInput(req.body?.email);
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const cleanName = sanitizePlainText(req.body?.name, { minLength: 2, maxLength: 80 }) || 'Administrateur principal';
  const cleanPhone = typeof req.body?.phone === 'string' && req.body.phone.trim()
    ? (validatePhoneInput(req.body.phone) || '+22656283526')
    : (process.env.ADMIN_INITIAL_PHONE?.trim() || '+22656283526');

  if (!cleanEmail || rawPassword.length < 8 || rawPassword.length > 128) {
    return res.status(400).json({
      success: false,
      error: 'Veuillez saisir un email valide et un mot de passe administrateur de 8 à 128 caractères.'
    });
  }

  const { hash, salt } = hashPasswordSecure(rawPassword);
  const principalAdmin: ServerAdminUser = {
    id: crypto.randomUUID(),
    name: cleanName,
    email: cleanEmail,
    phone: cleanPhone,
    role: 'admin_principal',
    permissions: [...ALL_ADMIN_PERMISSIONS],
    passwordHash: hash,
    passwordSalt: salt,
    passwordAlgorithm: 'pbkdf2-sha512-310k',
    isProtected: true,
    addedDate: new Date().toLocaleDateString('fr-FR')
  };

  await createUser(principalAdmin);
  if (security && !security.masterPasswordHash) {
    const masterCreds = hashInvestorPassword(rawPassword);
    await updateAdminSecuritySettings({
      ...security,
      masterPasswordHash: masterCreds.hash,
      masterPasswordSalt: masterCreds.salt
    });
  }
  const customAdminUrl = security?.customAdminUrl || (await loadConfig()).customAdminUrl;
  const adminUrlVersion = security?.adminUrlVersion ?? 1;
  const token = await establishUserSession(principalAdmin, req, res, ADMIN_SESSION_COOKIE, 24 * 60 * 60 * 1000);
  await addServerAuditLog(principalAdmin.name, 'setup_initial_admin', `Configuration initiale du compte administrateur principal (${cleanEmail}).`, 'system', principalAdmin.id);
  broadcastDataChanged('admins');
  broadcastDataChanged('config');

  return res.status(201).json({
    success: true,
    user: {
      id: principalAdmin.id,
      name: principalAdmin.name,
      email: principalAdmin.email,
      phone: principalAdmin.phone,
      role: principalAdmin.role,
      permissions: getAdminEffectivePermissions(principalAdmin)
    },
    token,
    customAdminUrl,
    adminUrlVersion
  });
}));

app.post('/api/auth/login', authRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const { email, password, masterPin } = req.body || {};
  const security = await getAdminSecuritySettings();
  const customAdminUrl = security?.customAdminUrl || (await loadConfig()).customAdminUrl;
  const adminUrlVersion = security?.adminUrlVersion ?? 1;
  const ipKey = `admin-ip:${getClientIp(req)}`;
  const ipRateLimit = checkRateLimit(ipKey);
  if (!ipRateLimit.allowed) {
    res.setHeader('Retry-After', String(ipRateLimit.remainingSeconds ?? 60));
    return res.status(429).json({
      success: false,
      error: `Trop de tentatives de connexion administrateur. Réessayez dans ${ipRateLimit.remainingSeconds} secondes.`
    });
  }

  const ensurePrincipalAdmin = async (seedPassword: string): Promise<ServerAdminUser> => {
    const existingPrincipal = await findAdminByRole<ServerAdminUser>('admin_principal');
    if (existingPrincipal) return existingPrincipal;
    const fallbackEmail = process.env.ADMIN_INITIAL_EMAIL?.trim().toLowerCase() || 'admin@electromen.bf';
    const existingByEmail = await findUserByEmail<ServerAdminUser>(fallbackEmail);
    if (existingByEmail && (existingByEmail.role === 'admin_principal' || existingByEmail.role === 'admin_secondaire')) {
      return existingByEmail;
    }
    const { hash, salt } = hashPasswordSecure(seedPassword);
    const created: ServerAdminUser = {
      id: crypto.randomUUID(),
      name: process.env.ADMIN_INITIAL_NAME?.trim() || 'Administrateur principal',
      email: fallbackEmail,
      phone: process.env.ADMIN_INITIAL_PHONE?.trim() || '+22656283526',
      role: 'admin_principal',
      permissions: [...ALL_ADMIN_PERMISSIONS],
      passwordHash: hash,
      passwordSalt: salt,
      passwordAlgorithm: 'pbkdf2-sha512',
      isProtected: true,
      addedDate: new Date().toLocaleDateString('fr-FR')
    };
    await createUser(created);
    return created;
  };

  if (masterPin !== undefined) {
    if (typeof masterPin !== 'string' || !masterPin.trim() || masterPin.length > 128) {
      recordFailedAttempt(ipKey);
      return res.status(400).json({ success: false, error: 'Format du code secret invalide.' });
    }
    const validDbPin = Boolean(security && verifyMasterCode(masterPin, security));
    const validEnvPin = verifyEnvSecretMatch(masterPin, process.env.ADMIN_MASTER_PASSWORD);

    if (validDbPin || validEnvPin) {
      const principal = await ensurePrincipalAdmin(masterPin.trim());
      recordSuccessfulAttempt(ipKey);
      const token = await establishUserSession(principal, req, res, ADMIN_SESSION_COOKIE, 24 * 60 * 60 * 1000);
      return res.json({
        success: true,
        user: {
          id: principal.id,
          name: principal.name,
          email: principal.email,
          role: principal.role,
          permissions: getAdminEffectivePermissions(principal)
        },
        token,
        customAdminUrl,
        adminUrlVersion
      });
    }

    recordFailedAttempt(ipKey);
    return res.status(401).json({
      success: false,
      error: 'Code secret Super-Administrateur incorrect.'
    });
  }

  if (email !== undefined || password !== undefined) {
    const cleanEmail = validateEmailInput(email);
    if (!cleanEmail || typeof password !== 'string' || !password.trim() || password.length > 128) {
      recordFailedAttempt(ipKey);
      return res.status(400).json({ success: false, error: 'Adresse e-mail et mot de passe valides requis.' });
    }
    const emailAttemptKey = `admin:${cleanEmail}`;
    const emailRateLimit = checkRateLimit(emailAttemptKey);
    if (!emailRateLimit.allowed) {
      res.setHeader('Retry-After', String(emailRateLimit.remainingSeconds ?? 60));
      return res.status(429).json({
        success: false,
        error: `Compte administrateur temporairement verrouillé. Réessayez dans ${emailRateLimit.remainingSeconds} secondes.`
      });
    }

    const cleanPass = password.trim();
    const envInitialEmail = process.env.ADMIN_INITIAL_EMAIL?.trim().toLowerCase();
    const matchesEnvInitial = Boolean(
      envInitialEmail &&
      cleanEmail === envInitialEmail &&
      verifyEnvSecretMatch(cleanPass, process.env.ADMIN_INITIAL_PASSWORD)
    );
    const matchesEnvMasterWithInitialEmail = Boolean(
      envInitialEmail &&
      cleanEmail === envInitialEmail &&
      verifyEnvSecretMatch(cleanPass, process.env.ADMIN_MASTER_PASSWORD)
    );
    let admin = await findUserByEmail<ServerAdminUser>(cleanEmail);

    if (!admin && (matchesEnvInitial || matchesEnvMasterWithInitialEmail)) {
      admin = await ensurePrincipalAdmin(cleanPass);
    }

    if (admin && (admin.role === 'admin_principal' || admin.role === 'admin_secondaire')) {
      const hasPbkdf2Hash = Boolean(
        (admin.passwordAlgorithm === 'pbkdf2-sha512' || admin.passwordAlgorithm === 'pbkdf2-sha512-310k') &&
        admin.passwordSalt
      );
      const storedMatch = hasPbkdf2Hash
        ? verifyPasswordSecure(cleanPass, admin.passwordHash, admin.passwordSalt!, admin.passwordAlgorithm)
        : admin.passwordHash === legacyHash(cleanPass) || cleanPass === admin.assignedPasswordPlainText;
      const principalMasterMatch = admin.role === 'admin_principal' && (
        Boolean(security && verifyMasterCode(cleanPass, security)) ||
        verifyEnvSecretMatch(cleanPass, process.env.ADMIN_MASTER_PASSWORD)
      );
      const isMatch = storedMatch || matchesEnvInitial || principalMasterMatch;

      if (isMatch) {
        recordSuccessfulAttempt(ipKey);
        recordSuccessfulAttempt(emailAttemptKey);
        if (matchesEnvInitial || admin.assignedPasswordPlainText || !admin.passwordSalt || admin.passwordAlgorithm !== 'pbkdf2-sha512-310k') {
          const { assignedPasswordPlainText: _legacyPassword, ...withoutLegacyPassword } = admin;
          admin = {
            ...withoutLegacyPassword,
            ...hashPasswordSecure(cleanPass),
            passwordAlgorithm: 'pbkdf2-sha512-310k'
          };
          await updateUser(admin.id, admin);
        }
        const token = await establishUserSession(admin, req, res, ADMIN_SESSION_COOKIE, 24 * 60 * 60 * 1000);

        return res.json({
          success: true,
          user: {
            id: admin.id,
            name: admin.name,
            email: admin.email,
            phone: admin.phone,
            role: admin.role,
            permissions: getAdminEffectivePermissions(admin)
          },
          token,
          customAdminUrl,
          adminUrlVersion
        });
      }
    }

    recordFailedAttempt(ipKey);
    recordFailedAttempt(emailAttemptKey);
    return res.status(401).json({
      success: false,
      error: 'Adresse email ou mot de passe incorrect.'
    });
  }

  return res.status(400).json({
    success: false,
    error: 'Veuillez renseigner votre email et mot de passe, ou le code maître.'
  });
}));

app.post('/api/auth/logout', asyncRoute(async (req: Request, res: Response) => {
  const token = getAdminSessionToken(req);
  if (token) await deleteInvestorSession(crypto.createHash('sha256').update(token).digest('hex'));
  clearHttpOnlySessionCookie(req, res, ADMIN_SESSION_COOKIE);
  return res.json({ success: true });
}));

app.post('/api/auth/verify', asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  const candidates: string[] = [];
  if (typeof req.body?.token === 'string' && req.body.token.trim()) {
    candidates.push(req.body.token.trim());
  }
  const authorization = req.headers.authorization;
  if (typeof authorization === 'string' && authorization.toLowerCase().startsWith('bearer ')) {
    const bearer = authorization.slice(7).trim();
    if (bearer && !candidates.includes(bearer)) candidates.push(bearer);
  }
  const cookie = getRequestCookie(req, ADMIN_SESSION_COOKIE);
  if (cookie && !candidates.includes(cookie)) {
    candidates.push(cookie);
  }
  for (const token of candidates) {
    const user = await findUserBySession<ServerAdminUser>(crypto.createHash('sha256').update(token).digest('hex'));
    if (user && (user.role === 'admin_principal' || user.role === 'admin_secondaire')) {
      const security = await getAdminSecuritySettings();
      setHttpOnlySessionCookie(req, res, ADMIN_SESSION_COOKIE, token, 24 * 60 * 60);
      return res.json({
        valid: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          permissions: getAdminEffectivePermissions(user)
        },
        customAdminUrl: security?.customAdminUrl || (await loadConfig()).customAdminUrl,
        adminUrlVersion: security?.adminUrlVersion ?? 1
      });
    }
  }

  return res.json({ valid: false });
}));

app.get('/api/admin/users', asyncRoute(async (req: Request, res: Response) => {
  const admin = await getAuthenticatedAdmin(req);
  if (!admin) return res.status(401).json({ success: false, error: 'Authentification administrateur requise.' });
  const admins = await listAdmins<ServerAdminUser>();
  const sanitized = admins.map((a) => ({
    id: a.id,
    name: a.name,
    email: a.email,
    phone: a.phone,
    role: a.role,
    permissions: getAdminEffectivePermissions(a),
    isProtected: a.isProtected,
    addedDate: a.addedDate
  }));

  res.json(sanitized);
}));

const recentAdminUserIdempotencyKeys = new Map<string, { at: number; response: Record<string, unknown>; status: number }>();

function readValidAdminIdempotencyKey(req: Request): { ok: true; key?: string } | { ok: false; error: string } {
  const raw = req.get('X-Idempotency-Key') ?? req.body?.idempotencyKey;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true };
  }
  const validKey = validateSafeId(String(raw).trim(), 120);
  if (!validKey) {
    return { ok: false, error: 'Clé X-Idempotency-Key invalide.' };
  }
  return { ok: true, key: validKey };
}

function pruneAdminIdempotencyCache(now = Date.now()): void {
  const ttlMs = 15 * 60 * 1000;
  for (const [key, entry] of recentAdminUserIdempotencyKeys.entries()) {
    if (now - entry.at > ttlMs) {
      recentAdminUserIdempotencyKeys.delete(key);
    }
  }
  if (recentAdminUserIdempotencyKeys.size > 500) {
    const oldestKey = recentAdminUserIdempotencyKeys.keys().next().value;
    if (oldestKey) recentAdminUserIdempotencyKeys.delete(oldestKey);
  }
}

app.post('/api/admin/users', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut gérer les comptes administrateurs.' });
  }
  const idemCheck = readValidAdminIdempotencyKey(req);
  if (!idemCheck.ok) {
    return res.status(400).json({ success: false, error: idemCheck.error });
  }
  const idempotencyKey = idemCheck.key ? `create:${idemCheck.key}` : undefined;
  pruneAdminIdempotencyCache();
  if (idempotencyKey) {
    const cached = recentAdminUserIdempotencyKeys.get(idempotencyKey);
    if (cached) {
      return res.status(cached.status).json(cached.response);
    }
  }

  const actor = await getAuthenticatedAdmin(req);
  const { email, name, phone, role, password, permissions } = req.body || {};
  const cleanEmail = validateEmailInput(email);
  if (!cleanEmail) {
    return res.status(400).json({ success: false, error: 'Adresse e-mail invalide.' });
  }
  if (role !== 'admin_secondaire') {
    return res.status(400).json({ success: false, error: 'Seul un rôle administrateur secondaire peut être attribué ici.' });
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({ success: false, error: 'Le mot de passe doit comporter entre 8 et 128 caractères.' });
  }

  const cleanPhone =
    typeof phone === 'string' && phone.trim().length > 0 ? validatePhoneInput(phone) : '';
  if (cleanPhone === null) {
    return res.status(400).json({ success: false, error: 'Numéro de téléphone invalide.' });
  }

  const sanitizedName =
    name !== undefined && String(name).trim().length > 0
      ? sanitizePlainText(name, { minLength: 2, maxLength: 80, required: true })
      : cleanEmail.split('@')[0];
  if (!sanitizedName) {
    return res.status(400).json({ success: false, error: 'Nom administrateur invalide.' });
  }

  const passwordCheck = validateStrongPassword(password, {
    email: cleanEmail,
    firstName: sanitizedName
  });
  if (!passwordCheck.isValid) {
    return res.status(400).json({
      success: false,
      error: passwordCheck.error || 'Mot de passe trop faible. Utilisez au moins 8 caractères avec majuscule, minuscule, chiffre et caractère spécial.'
    });
  }

  if (await findUserByEmail<StoredUser>(cleanEmail)) {
    return res.status(409).json({ success: false, error: 'Un compte existe déjà avec cette adresse e-mail.' });
  }
  const resolvedPermissions = permissions !== undefined
    ? (sanitizeAdminPermissions(permissions) ?? [])
    : [];
  const { hash, salt } = hashPasswordSecure(password);
  const newAdmin: ServerAdminUser = {
    id: crypto.randomUUID(),
    name: sanitizedName,
    email: cleanEmail,
    phone: cleanPhone,
    role,
    permissions: resolvedPermissions,
    passwordHash: hash,
    passwordSalt: salt,
    passwordAlgorithm: 'pbkdf2-sha512-310k',
    isProtected: false,
    addedDate: new Date().toLocaleDateString('fr-FR')
  };
  await createUser(newAdmin);
  await addServerAuditLog(actor?.name || 'Admin Principal', 'create_secondary_admin', `Création administrateur secondaire ${cleanEmail} (${resolvedPermissions.length} droit(s))`, 'system', newAdmin.id);
  broadcastDataChanged('admins');
  const payload = {
    success: true,
    message: `Administrateur ${cleanEmail} autorisé avec succès.`,
    admin: {
      id: newAdmin.id,
      name: newAdmin.name,
      email: newAdmin.email,
      phone: newAdmin.phone,
      role: newAdmin.role,
      permissions: resolvedPermissions,
      isProtected: false,
      addedDate: newAdmin.addedDate
    }
  };
  if (idempotencyKey) {
    recentAdminUserIdempotencyKeys.set(idempotencyKey, { at: Date.now(), response: payload, status: 201 });
  }
  return res.status(201).json(payload);
}));

app.patch('/api/admin/users/:id/permissions', asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut attribuer ou retirer des droits.' });
  }
  const actor = await getAuthenticatedAdmin(req);
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const target = await findUserById<ServerAdminUser>(id);
  if (!target || target.role !== 'admin_secondaire') {
    return res.status(404).json({ success: false, error: 'Administrateur secondaire introuvable.' });
  }
  const sanitized = sanitizeAdminPermissions(req.body?.permissions);
  if (sanitized === undefined) {
    return res.status(400).json({ success: false, error: 'Liste des permissions invalide (tableau attendu).' });
  }
  await updateUser(id, {
    ...target,
    permissions: sanitized
  });
  await addServerAuditLog(
    actor?.name || 'Admin Principal',
    'update_admin_permissions',
    `Droits de ${target.email} mis à jour (${sanitized.length} permission(s) active(s)).`,
    'system',
    id
  );
  broadcastDataChanged('admins');
  return res.json({ success: true, permissions: sanitized });
}));

app.patch('/api/admin/users/:id/password', asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut modifier un mot de passe administrateur.' });
  }
  const idemCheck = readValidAdminIdempotencyKey(req);
  if (!idemCheck.ok) {
    return res.status(400).json({ success: false, error: idemCheck.error });
  }
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });

  const idempotencyKey = idemCheck.key ? `pw:${id}:${idemCheck.key}` : undefined;
  pruneAdminIdempotencyCache();
  if (idempotencyKey) {
    const cached = recentAdminUserIdempotencyKeys.get(idempotencyKey);
    if (cached) {
      return res.status(cached.status).json(cached.response);
    }
  }

  const { password } = req.body || {};
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({ success: false, error: 'Le mot de passe doit comporter entre 8 et 128 caractères.' });
  }
  const target = await findUserById<ServerAdminUser>(id);
  if (!target || target.role !== 'admin_secondaire') {
    return res.status(404).json({ success: false, error: 'Administrateur secondaire introuvable.' });
  }
  const passwordCheck = validateStrongPassword(password, {
    email: target.email,
    firstName: target.name
  });
  if (!passwordCheck.isValid) {
    return res.status(400).json({
      success: false,
      error: passwordCheck.error || 'Mot de passe trop faible. Utilisez au moins 8 caractères avec majuscule, minuscule, chiffre et caractère spécial.'
    });
  }
  const { hash, salt } = hashPasswordSecure(password);
  const { assignedPasswordPlainText: _legacyPassword, ...withoutLegacyPassword } = target;
  await updateUser(id, {
    ...withoutLegacyPassword,
    passwordHash: hash,
    passwordSalt: salt,
    passwordAlgorithm: 'pbkdf2-sha512-310k'
  });
  broadcastDataChanged('admins');
  const payload = { success: true };
  if (idempotencyKey) {
    recentAdminUserIdempotencyKeys.set(idempotencyKey, { at: Date.now(), response: payload, status: 200 });
  }
  return res.json(payload);
}));

app.delete('/api/admin/users/:id', asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut supprimer un compte administrateur.' });
  }
  const actor = await getAuthenticatedAdmin(req);
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const target = await findUserById<ServerAdminUser>(id);
  if (!target) return res.status(404).json({ success: false, error: 'Administrateur introuvable.' });
  if (target.isProtected) return res.status(403).json({ success: false, error: 'Impossible de supprimer le compte propriétaire protégé.' });

  const deleted = await deleteUser(id);
  if (!deleted) {
    return res.status(404).json({ success: false, error: 'Administrateur introuvable.' });
  }
  await purgeUserAuthArtifacts(target.id, target.email);
  await deleteArchiveRecordsByEntityId(target.id, ['admin-user']);

  const targetEmailNorm = normalizeInvestorEmail(target.email);
  for (const [key, cached] of recentAdminUserIdempotencyKeys.entries()) {
    const respAdmin = cached.response?.admin as { id?: string; email?: string } | undefined;
    if (respAdmin?.id === target.id || (respAdmin?.email && normalizeInvestorEmail(respAdmin.email) === targetEmailNorm)) {
      recentAdminUserIdempotencyKeys.delete(key);
    }
  }

  const authDelete = await deleteSupabaseAuthUserByIdOrEmail({
    id: target.id,
    email: target.email
  });

  await addServerAuditLog(actor?.name || 'Admin Principal', 'delete_secondary_admin', `Suppression définitive du compte administrateur "${target.name}" (${targetEmailNorm})`, 'role', id);
  broadcastDataChanged('admins');
  broadcastDataChanged('archives');
  res.json({
    success: true,
    deletedId: id,
    deletedEmail: targetEmailNorm,
    authDeletedCount: authDelete.deletedAuthUserIds.length,
    ...(authDelete.errors.length > 0 ? { warnings: authDelete.errors } : {}),
    message: `Administrateur ${target.name} supprimé définitivement.`
  });
}));

app.post('/api/admin/change-master-password', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Une session Super-Administrateur est requise.' });
  }
  const { newPassword } = req.body || {};
  const cleanNewPassword = typeof newPassword === 'string' ? newPassword.trim() : '';
  if (cleanNewPassword.length < 8 || cleanNewPassword.length > 128) {
    return res.status(400).json({ success: false, error: 'Le code maître doit comporter entre 8 et 128 caractères.' });
  }
  const current = await getAdminSecuritySettings();
  if (!current) return res.status(500).json({ success: false, error: 'Configuration de sécurité introuvable.' });
  const { hash, salt } = hashInvestorPassword(cleanNewPassword);
  await updateAdminSecuritySettings({ ...current, masterPasswordHash: hash, masterPasswordSalt: salt });
  broadcastDataChanged('config');
  return res.json({ success: true, message: 'Le code maître a été modifié.' });
}));

app.post('/api/admin/change-url', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  applyNoCacheHeaders(res);
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Une session Super-Administrateur est requise.' });
  }
  const actor = await getAuthenticatedAdmin(req);
  const current = await getAdminSecuritySettings();
  if (!current) return res.status(500).json({ success: false, error: 'Configuration de sécurité introuvable.' });

  const validation = validateNewAdminRoutePath(req.body?.newUrl, current);
  if (!validation.valid) {
    return res.status(validation.status).json({ success: false, error: validation.error });
  }

  const retiredCurrent = normalizeAdminRoutePath(current.customAdminUrl);
  const previousAdminUrls = Array.from(
    new Set([...current.previousAdminUrls.map(normalizeAdminRoutePath), retiredCurrent])
  );
  const nextVersion = Math.max(1, Number(current.adminUrlVersion) || 1) + 1;
  const updated = {
    ...current,
    customAdminUrl: validation.normalizedPath,
    previousAdminUrls,
    adminUrlVersion: nextVersion
  };
  await updateAdminSecuritySettings(updated);

  const config = await loadConfig();
  config.customAdminUrl = validation.normalizedPath;
  await saveConfig(config);

  await addServerAuditLog(
    actor?.name || 'Admin Principal',
    'update_admin_url',
    `Changement du lien d’administration vers ${validation.normalizedPath} (version ${nextVersion}) — ancien lien ${retiredCurrent} invalidé définitivement.`,
    'role',
    retiredCurrent
  );
  broadcastDataChanged('config');
  return res.json({
    success: true,
    customAdminUrl: validation.normalizedPath,
    adminUrlVersion: nextVersion,
    invalidatedUrl: retiredCurrent
  });
}));

app.post('/api/admin/hero-video', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_content');
  if (!admin) return;
  const rawUrl = req.body?.videoUrl === undefined || req.body?.videoUrl === null ? '' : req.body.videoUrl;
  const cleanUrl = validateSafeUrlOrPath(rawUrl, 2048);
  if (cleanUrl === null) {
    return res.status(400).json({ success: false, field: 'videoUrl', error: 'URL vidéo Hero invalide.' });
  }

  const config = await loadConfig();
  config.heroVideoUrl = cleanUrl;
  await saveConfig(config);
  broadcastDataChanged('config');
  res.json({ success: true, heroVideoUrl: config.heroVideoUrl });
}));

app.post('/api/admin/formations-video', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_content', 'manage_courses']);
  if (!admin) return;
  const rawUrl = req.body?.videoUrl === undefined || req.body?.videoUrl === null ? '' : req.body.videoUrl;
  const cleanUrl = validateSafeUrlOrPath(rawUrl, 2048);
  if (cleanUrl === null) {
    return res.status(400).json({ success: false, field: 'videoUrl', error: 'URL vidéo Académie invalide.' });
  }

  const config = await loadConfig();
  config.formationsVideoUrl = cleanUrl;
  config.academyConfig = {
    ...normalizeAcademyConfig(config.academyConfig, cleanUrl),
    formationsVideoUrl: cleanUrl,
    updatedBy: admin.name,
    updatedAt: new Date().toISOString()
  };
  await saveConfig(config);
  broadcastDataChanged('academy');
  broadcastDataChanged('config');
  res.json({ success: true, formationsVideoUrl: config.formationsVideoUrl, academyConfig: config.academyConfig });
}));

app.post('/api/admin/maintenance', asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Seul l’administrateur principal peut modifier le mode maintenance.' });
  }
  const { isMaintenanceMode } = req.body;
  const config = await loadConfig();
  config.isMaintenanceMode = Boolean(isMaintenanceMode);
  await saveConfig(config);
  res.json({ success: true, isMaintenanceMode: config.isMaintenanceMode });
}));

app.post('/api/upload', uploadAndImportRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_products', 'manage_courses', 'manage_content', 'manage_operations']);
  if (!admin) return;

  const { fileBase64, mimeType } = req.body || {};
  let parsedUpload;
  try {
    parsedUpload = parseBase64MediaUpload(fileBase64, mimeType);
  } catch (err) {
    if (err instanceof InvalidMediaUploadError) {
      return res.status(400).json({ success: false, error: err.message });
    }
    throw err;
  }

  let supabaseStorage = null;
  try {
    supabaseStorage = getSupabaseStorage();
  } catch (error) {
    if (error instanceof MediaStorageConfigurationError) {
      return res.status(503).json({ success: false, error: error.message });
    }
    throw error;
  }

  const filename = `media-${Date.now()}-${crypto.randomBytes(8).toString('hex')}${parsedUpload.extension}`;
  const folder = parsedUpload.contentType.startsWith('video/') ? 'videos' : 'uploads';

  if (supabaseStorage) {
    const objectKey = createMediaObjectKey(folder, filename);
    try {
      const { publicUrl } = await uploadMediaToSupabaseBucket(
        supabaseStorage,
        objectKey,
        parsedUpload.buffer,
        parsedUpload.contentType,
        '2592000'
      );
      return res.json({
        success: true,
        url: publicUrl,
        size: parsedUpload.buffer.length,
        filename,
        bucket: supabaseStorage.bucket,
        storage: 'supabase'
      });
    } catch (error) {
      const message = error instanceof SupabaseStorageUploadError
        ? error.message
        : error instanceof Error && error.message
        ? error.message
        : 'Échec de l’envoi du fichier vers Supabase Storage.';
      const statusCode = error instanceof SupabaseStorageUploadError ? error.statusCode : 502;
      const code = error instanceof SupabaseStorageUploadError ? (error.code || `STORAGE_${statusCode}`) : 'STORAGE_UPLOAD_ERROR';
      const bucket = error instanceof SupabaseStorageUploadError ? (error.bucket || supabaseStorage.bucket) : supabaseStorage.bucket;
      console.error('Supabase media upload failed:', { bucket, statusCode, code, message });
      return res.status(statusCode).json({ success: false, code, bucket, error: message });
    }
  }

  if (process.env.VERCEL) {
    return res.status(503).json({
      success: false,
      error: 'Stockage média Supabase Storage non configuré en environnement serverless.'
    });
  }
  await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
  const destination = path.resolve(UPLOADS_DIR, filename);
  if (!destination.startsWith(UPLOADS_DIR + path.sep)) {
    return res.status(400).json({ success: false, error: 'Chemin de fichier média invalide.' });
  }
  await fs.promises.writeFile(destination, parsedUpload.buffer);
  return res.json({
    success: true,
    url: `/uploads/${filename}`,
    size: parsedUpload.buffer.length,
    filename,
    storage: 'local'
  });
}));

app.post('/api/upload/signed-url', uploadAndImportRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_products', 'manage_courses', 'manage_content', 'manage_operations']);
  if (!admin) return;

  const { mimeType, filename: rawFilename, fileSize, mediaKind } = req.body || {};
  if (fileSize !== undefined) {
    const parsedSize = typeof fileSize === 'number' ? fileSize : Number(fileSize);
    if (!Number.isFinite(parsedSize) || parsedSize <= 0 || parsedSize > MAX_MEDIA_SIZE_BYTES) {
      return res.status(400).json({
        success: false,
        error: 'La taille du fichier doit être comprise entre 1 octet et 50 Mo maximum.'
      });
    }
  }

  let uploadSpec;
  try {
    uploadSpec = resolveAllowedMediaUpload(mimeType, rawFilename);
    if (mediaKind === 'video' && !uploadSpec.contentType.startsWith('video/')) {
      throw new InvalidMediaUploadError('Formats vidéo acceptés uniquement : .mp4, .webm et .mov.');
    }
  } catch (err) {
    if (err instanceof InvalidMediaUploadError) {
      return res.status(400).json({ success: false, error: err.message });
    }
    throw err;
  }

  let storage = null;
  try {
    storage = getSupabaseStorage();
  } catch (error) {
    if (error instanceof MediaStorageConfigurationError) {
      return res.status(503).json({
        success: false,
        storageConfigured: false,
        localDevFallback: !process.env.VERCEL,
        error: error.message
      });
    }
    throw error;
  }
  if (!storage) {
    return res.status(503).json({
      success: false,
      storageConfigured: false,
      localDevFallback: !process.env.VERCEL,
      error: 'Supabase Storage n’est pas configuré pour le téléversement direct. Configurez SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY ou collez directement une URL vidéo (Supabase MP4 ou YouTube).'
    });
  }

  const filename = `media-${Date.now()}-${crypto.randomBytes(8).toString('hex')}${uploadSpec.extension}`;
  const folder = uploadSpec.contentType.startsWith('video/') ? 'videos' : 'uploads';
  const objectKey = createMediaObjectKey(folder, filename);
  let signedResult = await storage.client.storage.from(storage.bucket).createSignedUploadUrl(objectKey);
  if (signedResult.error && /bucket/i.test(signedResult.error.message || '')) {
    try {
      await storage.client.storage.createBucket(storage.bucket, {
        public: true,
        fileSizeLimit: MAX_MEDIA_SIZE_BYTES
      });
      signedResult = await storage.client.storage.from(storage.bucket).createSignedUploadUrl(objectKey);
    } catch {
      // Keep original signedResult error below
    }
  }
  if (signedResult.error || !signedResult.data?.signedUrl) {
    console.error('Supabase signed upload URL failed:', {
      bucket: storage.bucket,
      message: signedResult.error?.message
    });
    const errMeta = (signedResult.error || {}) as { statusCode?: unknown; status?: unknown; error?: unknown };
    const rawStatus = Number(errMeta.statusCode ?? errMeta.status);
    const statusCode = Number.isFinite(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 502;
    const code = typeof errMeta.error === 'string' && errMeta.error.trim() ? errMeta.error.trim() : `STORAGE_${statusCode}`;
    const rawDetail = signedResult.error?.message || 'erreur bucket';
    const friendlyBucketError = /bucket/i.test(rawDetail)
      ? `Le bucket Supabase Storage « ${storage.bucket} » est introuvable ou inaccessible (${rawDetail}).`
      : `Impossible de préparer l’envoi vers le bucket Supabase Storage « ${storage.bucket} » (${rawDetail}).`;
    return res.status(statusCode).json({
      success: false,
      code,
      bucket: storage.bucket,
      error: friendlyBucketError
    });
  }
  const { data: publicUrlData } = storage.client.storage.from(storage.bucket).getPublicUrl(objectKey);
  return res.json({
    success: true,
    signedUrl: signedResult.data.signedUrl,
    token: signedResult.data.token,
    path: signedResult.data.path,
    publicUrl: publicUrlData.publicUrl,
    contentType: uploadSpec.contentType,
    filename,
    bucket: storage.bucket,
    storage: 'supabase'
  });
}));

app.post(
  '/api/upload/local-video',
  uploadAndImportRateLimiter,
  express.raw({
    type: ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'],
    limit: '50mb'
  }),
  asyncRoute(async (req: Request, res: Response) => {
    if (process.env.VERCEL) {
      return res.status(413).json({
        success: false,
        error: 'Sur Vercel, les vidéos doivent être envoyées directement vers Supabase Storage.'
      });
    }
    const admin = await requireAdminAnyPermission(req, res, ['manage_products', 'manage_courses', 'manage_content']);
    if (!admin) return;

    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const declaredType = req.headers['x-video-mime'] || req.headers['content-type'];
    const declaredName = req.headers['x-video-filename'];
    let spec;
    try {
      spec = resolveAllowedMediaUpload(declaredType, declaredName);
      if (!spec.contentType.startsWith('video/')) {
        throw new InvalidMediaUploadError('Seuls les formats vidéo MP4, WebM et MOV sont acceptés.');
      }
      validateMediaBuffer(buffer, spec.contentType);
    } catch (err) {
      if (err instanceof InvalidMediaUploadError) {
        return res.status(400).json({ success: false, error: err.message });
      }
      throw err;
    }

    const filename = `video-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${spec.extension}`;
    await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
    const destination = path.resolve(UPLOADS_DIR, filename);
    if (!destination.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(400).json({ success: false, error: 'Chemin de fichier invalide.' });
    }
    await fs.promises.writeFile(destination, buffer);
    return res.json({
      success: true,
      url: `/uploads/${filename}`,
      size: buffer.length,
      filename,
      storage: 'local'
    });
  })
);

// =========================================================================
// INVESTOR & ADMIN MESSAGING + WRITTEN CUSTOM ORDERS
// =========================================================================

app.get('/api/messages', asyncRoute(async (req: Request, res: Response) => {
  const [admin, investor, config] = await Promise.all([
    getAuthenticatedAdmin(req),
    getAuthenticatedInvestor(req),
    loadConfig()
  ]);
  if (!admin && !investor) {
    return res.status(401).json({ success: false, error: 'Connexion requise pour consulter la messagerie.' });
  }
  const messages = await readJson<ServerInvestorMessage[]>(MESSAGES_FILE, []);
  const visibleMessages = messages
    .filter((m) => m && typeof m.text === 'string')
    .map((m) => {
      if (admin) return m;
      if (investor && m.senderId === investor.id) return m;
      const { senderEmail: _hiddenEmail, ...safeMessage } = m;
      return safeMessage;
    });
  return res.json({
    success: true,
    messages: visibleMessages,
    isInvestorChatOpen: config.isInvestorChatOpen !== false
  });
}));

app.post('/api/messages', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const [admin, investor, config] = await Promise.all([
    getAuthenticatedAdmin(req),
    getAuthenticatedInvestor(req),
    loadConfig()
  ]);
  if (!admin && !investor) {
    return res.status(401).json({ success: false, error: 'Connexion requise pour publier un message.' });
  }
  if (admin && !hasAdminPermission(admin, 'manage_content') && !investor) {
    return res.status(403).json({ success: false, error: 'Droit Messagerie requis pour publier en tant qu’administrateur.' });
  }
  if (!admin && investor) {
    if (investor.status === 'bloque' || investor.status === 'suspendu') {
      return res.status(403).json({ success: false, error: 'Votre compte est suspendu.' });
    }
    if (config.isInvestorChatOpen === false) {
      return res.status(403).json({ success: false, error: 'La messagerie des investisseurs est actuellement suspendue par l’administrateur.' });
    }
  }

  const { text } = req.body || {};
  const cleanText = sanitizePlainText(text, { minLength: 1, maxLength: 1500, required: true, allowNewlines: true });
  if (!cleanText) {
    return res.status(400).json({ success: false, error: 'Veuillez saisir un message texte valide (1 500 caractères max).' });
  }

  const now = new Date();
  const senderIsAdmin = Boolean(
    admin && hasAdminPermission(admin, 'manage_content') && !(req.body?.senderRole === 'investor' && investor)
  );
  const msg: ServerInvestorMessage = {
    id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    senderId: senderIsAdmin ? admin!.id : investor!.id,
    senderName: senderIsAdmin
      ? `${admin!.name} (${admin!.role === 'admin_principal' ? 'Super-Admin' : 'Admin'})`
      : investor!.name,
    senderEmail: senderIsAdmin ? admin!.email : investor!.email,
    senderRole: senderIsAdmin ? 'admin' : 'investor',
    messageType: 'text',
    text: cleanText,
    time: now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
    createdAt: now.toISOString()
  };

  const messages = await readJson<ServerInvestorMessage[]>(MESSAGES_FILE, []);
  messages.push(msg);
  await writeJson(MESSAGES_FILE, messages);
  broadcastDataChanged('messages');

  let emailBatch: { queued: boolean; total: number; warning?: string } | undefined;
  if (senderIsAdmin && req.body?.broadcastEmail === true) {
    const registeredRecipients = await listValidInvestorRecipients('registered');
    const profileUrl = resolveInvestorSpaceUrl(req, 'profil');
    emailBatch = dispatchBatchEmailsInBackground(
      'admin-message-broadcast',
      registeredRecipients,
      (recipient) =>
        sendInvestorAnnouncementOrTermsEmail({
          to: recipient.email,
          investorName: recipient.name,
          category: 'annonce',
          title: 'Communication officielle ELECTRO-MEN',
          message: cleanText,
          publishedBy: admin!.name,
          investorSpaceUrl: profileUrl
        })
    );
  }

  return res.status(201).json({
    success: true,
    message: msg,
    ...(emailBatch
      ? {
          emailNotificationQueued: emailBatch.queued,
          emailRecipientCount: emailBatch.total,
          ...(emailBatch.warning ? { emailWarning: emailBatch.warning } : {})
        }
      : {})
  });
}));

app.post('/api/admin/announcements', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_content', 'manage_operations']);
  if (!admin) return;

  const rawCategory = req.body?.category;
  const allowedCategories = new Set<'annonce' | 'conditions_generales' | 'clauses_investisseurs'>([
    'annonce',
    'conditions_generales',
    'clauses_investisseurs'
  ]);
  const category: 'annonce' | 'conditions_generales' | 'clauses_investisseurs' =
    typeof rawCategory === 'string' && allowedCategories.has(rawCategory as 'annonce' | 'conditions_generales' | 'clauses_investisseurs')
      ? (rawCategory as 'annonce' | 'conditions_generales' | 'clauses_investisseurs')
      : 'annonce';

  const cleanTitle = sanitizePlainText(req.body?.title, { minLength: 2, maxLength: 160, required: true });
  const cleanMessage = sanitizePlainText(req.body?.message, { minLength: 5, maxLength: 4000, required: true, allowNewlines: true });
  if (!cleanTitle || !cleanMessage) {
    return res.status(400).json({
      success: false,
      error: 'Veuillez saisir un objet (2 à 160 caractères) et un message complet (5 à 4 000 caractères).'
    });
  }

  const categoryLabels: Record<typeof category, string> = {
    annonce: 'Annonce importante',
    conditions_generales: 'Mise à jour des Conditions Générales',
    clauses_investisseurs: 'Modification des Clauses Investisseurs'
  };

  const now = new Date();
  const formattedText = `[${categoryLabels[category]}] ${cleanTitle}\n${cleanMessage}`;
  const msg: ServerInvestorMessage = {
    id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    senderId: admin.id,
    senderName: `${admin.name} (${admin.role === 'admin_principal' ? 'Super-Admin' : 'Admin'})`,
    senderEmail: admin.email,
    senderRole: 'admin',
    messageType: 'text',
    text: formattedText.length > 1500 ? `${formattedText.slice(0, 1497)}…` : formattedText,
    time: now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
    createdAt: now.toISOString()
  };

  const messages = await readJson<ServerInvestorMessage[]>(MESSAGES_FILE, []);
  messages.push(msg);
  await writeJson(MESSAGES_FILE, messages);
  broadcastDataChanged('messages');

  const registeredRecipients = await listValidInvestorRecipients('registered');
  const profileUrl = resolveInvestorSpaceUrl(req, category === 'clauses_investisseurs' ? 'bourse' : 'profil');
  const emailBatch = dispatchBatchEmailsInBackground(
    `announcement-${category}`,
    registeredRecipients,
    (recipient) =>
      sendInvestorAnnouncementOrTermsEmail({
        to: recipient.email,
        investorName: recipient.name,
        category,
        title: cleanTitle,
        message: cleanMessage,
        publishedBy: admin.name,
        publishedAt: now.toLocaleDateString('fr-FR'),
        investorSpaceUrl: profileUrl
      })
  );

  await addServerAuditLog(
    admin.name,
    'publish_investor_announcement',
    `${categoryLabels[category]} : "${cleanTitle}" (${emailBatch.total} destinataire(s))`,
    'system',
    msg.id
  );

  return res.status(201).json({
    success: true,
    message: msg,
    announcement: {
      category,
      title: cleanTitle,
      message: cleanMessage
    },
    emailNotificationQueued: emailBatch.queued,
    recipientCount: emailBatch.total,
    ...(emailBatch.warning ? { emailWarning: emailBatch.warning } : {})
  });
}));

app.patch('/api/admin/messages/status', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_content');
  if (!admin) return;
  const isInvestorChatOpen = Boolean(req.body?.isInvestorChatOpen);
  const config = await loadConfig();
  config.isInvestorChatOpen = isInvestorChatOpen;
  await saveConfig(config);
  await addServerAuditLog(
    admin.name,
    'toggle_investor_chat',
    `Messagerie investisseurs ${isInvestorChatOpen ? 'activée' : 'suspendue'}`,
    'system'
  );
  broadcastDataChanged('messages');
  return res.json({ success: true, isInvestorChatOpen });
}));

app.patch('/api/admin/investments/status', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_operations');
  if (!admin) return;
  const isInvestmentsOpen = Boolean(req.body?.isInvestmentsOpen);
  const config = await loadConfig();
  const previousOpen = config.isInvestmentsOpen !== false;
  config.isInvestmentsOpen = isInvestmentsOpen;
  await saveConfig(config);
  await addServerAuditLog(
    admin.name,
    'toggle_investments_status',
    `Section investissements ${isInvestmentsOpen ? 'ouverte' : 'fermée'}`,
    'system'
  );
  broadcastDataChanged('config');
  if (isInvestmentsOpen !== previousOpen) {
    const activeRecipients = await listValidInvestorRecipients('active');
    const offersUrl = resolveInvestorSpaceUrl(req, 'bourse');
    dispatchBatchEmailsInBackground(
      'investments-global-status',
      activeRecipients,
      (recipient) =>
        sendInvestorOfferNotificationEmail({
          to: recipient.email,
          investorName: recipient.name,
          eventKind: 'global_status',
          operationTitle: 'Portail des Investissements ELECTRO-MEN',
          offerStatusLabel: isInvestmentsOpen
            ? 'Ouverture des investissements'
            : 'Fermeture temporaire des investissements',
          summaryNote: isInvestmentsOpen
            ? 'Les souscriptions aux offres actives ELECTRO-MEN sont désormais ouvertes dans votre espace.'
            : 'Les nouvelles souscriptions sont temporairement suspendues par l’administration ELECTRO-MEN.',
          investorSpaceUrl: offersUrl
        })
    );
  }
  return res.json({ success: true, isInvestmentsOpen });
}));

app.delete('/api/admin/messages/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_content');
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const messages = await readJson<ServerInvestorMessage[]>(MESSAGES_FILE, []);
  if (!messages.some((m) => m.id === id)) {
    return res.status(404).json({ success: false, error: 'Message introuvable.' });
  }
  await writeJson(MESSAGES_FILE, messages.filter((m) => m.id !== id));
  await addServerAuditLog(admin.name, 'delete_message', `Suppression du message ${id}`, 'system', id);
  broadcastDataChanged('messages');
  return res.json({ success: true });
}));

app.delete('/api/admin/messages', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'manage_content');
  if (!admin) return;
  await writeJson(MESSAGES_FILE, []);
  await addServerAuditLog(admin.name, 'clear_messages', 'Suppression de tout le fil de discussion investisseurs', 'system');
  broadcastDataChanged('messages');
  return res.json({ success: true });
}));

app.post('/api/custom-orders', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const body = req.body || {};
  const customerName = sanitizePlainText(body.customerName, { minLength: 2, maxLength: 80, required: true });
  const customerPhone = validatePhoneInput(body.customerPhone);
  const customerEmail = body.customerEmail ? validateEmailInput(body.customerEmail) : undefined;
  if (body.customerEmail && !customerEmail) {
    return res.status(400).json({ success: false, error: 'Adresse e-mail invalide.' });
  }
  const articleTitle = sanitizePlainText(body.articleTitle, { minLength: 2, maxLength: 140, required: true });
  const description = sanitizePlainText(body.description, { minLength: 5, maxLength: 2000, required: true, allowNewlines: true });
  if (!customerName || !customerPhone || !articleTitle || !description) {
    return res.status(400).json({
      success: false,
      error: 'Veuillez renseigner votre nom, un numéro de téléphone valide, le nom de l’article et la description de votre commande.'
    });
  }

  const allowedDomains = new Set(['electronique', 'electrotechnique', 'informatique', 'autre']);
  const domain = typeof body.domain === 'string' && allowedDomains.has(body.domain)
    ? (body.domain as ServerCustomOrder['domain'])
    : 'autre';
  const parsedQty = body.quantity !== undefined ? validateSafePositiveInt(body.quantity, { max: 10000 }) : 1;
  if (parsedQty === null) {
    return res.status(400).json({ success: false, error: 'Quantité invalide (entier entre 1 et 10 000).' });
  }
  let budgetFcfa: number | undefined;
  if (body.budgetFcfa !== undefined && body.budgetFcfa !== '' && body.budgetFcfa !== null) {
    const parsedBudget = validateSafePositiveInt(body.budgetFcfa, { max: 1_000_000_000 });
    if (parsedBudget === null) {
      return res.status(400).json({ success: false, error: 'Budget estimatif invalide.' });
    }
    budgetFcfa = parsedBudget;
  }
  const source: ServerCustomOrder['source'] = body.source === 'messagerie' ? 'messagerie' : 'boutique';

  const now = new Date();
  const order: ServerCustomOrder = {
    id: `cmd-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    reference: `CMD-${Math.floor(100000 + Math.random() * 900000)}`,
    customerName,
    customerPhone,
    ...(customerEmail ? { customerEmail } : {}),
    domain,
    articleTitle,
    description,
    quantity: parsedQty,
    ...(budgetFcfa !== undefined ? { budgetFcfa } : {}),
    status: 'nouvelle',
    source,
    createdAt: now.toISOString()
  };

  await appendApplicationRecord('custom-orders', order);
  broadcastDataChanged('custom-orders');
  await addServerAuditLog(
    customerName,
    'create_custom_order',
    `Nouvelle commande écrite (${order.reference}) : ${articleTitle} x${parsedQty} (${domain})`,
    'system',
    order.id
  );
  if (customerEmail) {
    const domainLabels: Record<ServerCustomOrder['domain'], string> = {
      electronique: 'Composants Électroniques',
      electrotechnique: 'Électrotechnique & Puissance',
      informatique: 'Équipements Informatiques',
      autre: 'Commande sur mesure'
    };
    dispatchTransactionalEmailInBackground('custom-order-created', () =>
      sendOrderConfirmationEmail({
        to: customerEmail,
        customerName,
        reference: order.reference,
        itemsSummary: articleTitle,
        quantity: parsedQty,
        amountFcfa: budgetFcfa,
        domainLabel: domainLabels[domain]
      })
    );
  }
  return res.status(201).json({ success: true, order });
}));

app.post('/api/cart-orders', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const body = req.body || {};
  const customerName = sanitizePlainText(body.customerName, { minLength: 2, maxLength: 80, required: true });
  const customerPhone = validatePhoneInput(body.customerPhone);
  const rawEmail = typeof body.customerEmail === 'string' ? body.customerEmail.trim() : '';
  const customerEmail = rawEmail ? validateEmailInput(rawEmail) : undefined;
  if (rawEmail && !customerEmail) {
    return res.status(400).json({ success: false, error: 'Adresse e-mail invalide.' });
  }
  const deliveryAddress = sanitizePlainText(body.deliveryAddress, { maxLength: 250 }) || 'À préciser avec le vendeur';
  if (!customerName || !customerPhone) {
    return res.status(400).json({
      success: false,
      error: 'Veuillez renseigner votre nom complet et un numéro WhatsApp valide.'
    });
  }

  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
  if (rawItems.length === 0) {
    return res.status(400).json({ success: false, error: 'Votre panier est vide.' });
  }

  const rawProducts = await readJson<any[]>(PRODUCTS_FILE, []);
  const catalogById = new Map<string, Record<string, unknown>>();
  for (const rawProduct of rawProducts) {
    const normalized = normalizeProductRecord(rawProduct);
    if (normalized && typeof normalized.id === 'string') {
      catalogById.set(normalized.id, normalized);
    }
  }

  const resolvedLines: Array<{ title: string; ref: string; quantity: number; unitPrice: number; domain: string }> = [];
  let totalQuantity = 0;
  let authoritativeSubtotal = 0;

  for (const item of rawItems) {
    const productId = validateSafeId(item?.productId);
    const quantity = validateSafePositiveInt(item?.quantity, { min: 1, max: 1000 });
    if (!productId || quantity === null) {
      return res.status(400).json({ success: false, error: 'Article ou quantité invalide dans le panier.' });
    }
    const product = catalogById.get(productId);
    if (!product) {
      return res.status(404).json({ success: false, error: 'Un article du panier est introuvable dans le catalogue.' });
    }
    const title = typeof product.name === 'string' && product.name ? product.name : 'Article ELECTRO-MEN';
    const ref = typeof product.ref === 'string' ? product.ref.trim() : '';
    const unitPrice = typeof product.price === 'number' && Number.isFinite(product.price) ? Math.max(0, product.price) : 0;
    const dom = typeof product.domain === 'string' ? product.domain : 'autre';
    resolvedLines.push({ title, ref, quantity, unitPrice, domain: dom });
    totalQuantity += quantity;
    authoritativeSubtotal += unitPrice * quantity;
  }

  const allowedDomains = new Set(['electronique', 'electrotechnique', 'informatique', 'autre']);
  const primaryDomain = typeof body.domain === 'string' && allowedDomains.has(body.domain)
    ? (body.domain as ServerCustomOrder['domain'])
    : (allowedDomains.has(resolvedLines[0].domain) ? (resolvedLines[0].domain as ServerCustomOrder['domain']) : 'autre');

  const itemsSummary = resolvedLines.length === 1
    ? `${resolvedLines[0].title}${resolvedLines[0].ref ? ` (${resolvedLines[0].ref})` : ''}`
    : `${resolvedLines[0].title} et ${resolvedLines.length - 1} autre(s) article(s)`;
  const description = [
    `Livraison : ${deliveryAddress}`,
    ...resolvedLines.map(
      (line, index) =>
        `${index + 1}. ${line.title}${line.ref ? ` (Réf: ${line.ref})` : ''} — Qté: ${line.quantity} × ${line.unitPrice.toLocaleString('fr-FR')} FCFA`
    )
  ].join('\n');

  const now = new Date();
  const order: ServerCustomOrder = {
    id: `pan-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    reference: `PAN-${Math.floor(100000 + Math.random() * 900000)}`,
    customerName,
    customerPhone,
    ...(customerEmail ? { customerEmail } : {}),
    domain: primaryDomain,
    articleTitle: itemsSummary.slice(0, 140),
    description: description.slice(0, 2000),
    quantity: totalQuantity,
    budgetFcfa: authoritativeSubtotal,
    status: 'nouvelle',
    source: 'panier',
    createdAt: now.toISOString()
  };

  await appendApplicationRecord('custom-orders', order);
  broadcastDataChanged('custom-orders');
  await addServerAuditLog(
    customerName,
    'create_cart_order',
    `Commande panier (${order.reference}) : ${resolvedLines.length} référence(s), ${totalQuantity} article(s), ${authoritativeSubtotal.toLocaleString('fr-FR')} FCFA`,
    'system',
    order.id
  );

  if (customerEmail) {
    const domainLabels: Record<ServerCustomOrder['domain'], string> = {
      electronique: 'Boutique Électronique',
      electrotechnique: 'Boutique Électrotechnique',
      informatique: 'Boutique Informatique',
      autre: 'Boutique ELECTRO-MEN'
    };
    dispatchTransactionalEmailInBackground('cart-order-created', () =>
      sendOrderConfirmationEmail({
        to: customerEmail,
        customerName,
        reference: order.reference,
        itemsSummary,
        quantity: totalQuantity,
        amountFcfa: authoritativeSubtotal,
        domainLabel: domainLabels[primaryDomain],
        nextStepText:
          'Votre commande a été préparée pour finalisation WhatsApp avec notre conseiller boutique (frais de livraison et règlement convenus ensemble).'
      })
    );
  }

  return res.status(201).json({ success: true, order });
}));

app.get('/api/admin/custom-orders', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_content', 'manage_products', 'manage_investors']);
  if (!admin) return;
  const orders = await readApplicationData<ServerCustomOrder[]>('custom-orders', []);
  return res.json({ success: true, orders });
}));

app.patch('/api/admin/custom-orders/:id/status', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_content', 'manage_products', 'manage_investors']);
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const allowedStatuses = new Set(['nouvelle', 'en_cours', 'traitee', 'annulee']);
  const nextStatus = req.body?.status;
  if (typeof nextStatus !== 'string' || !allowedStatuses.has(nextStatus)) {
    return res.status(400).json({ success: false, error: 'Statut de commande invalide.' });
  }
  const adminNote = req.body?.adminNote !== undefined
    ? sanitizePlainText(req.body.adminNote, { maxLength: 500, allowNewlines: true }) || ''
    : undefined;

  const updated = await updateApplicationRecord<ServerCustomOrder>('custom-orders', id, (current) => ({
    ...current,
    status: nextStatus as ServerCustomOrder['status'],
    ...(adminNote !== undefined ? { adminNote } : {}),
    updatedAt: new Date().toISOString()
  }));
  if (!updated) return res.status(404).json({ success: false, error: 'Commande introuvable.' });
  broadcastDataChanged('custom-orders');
  await addServerAuditLog(
    admin.name,
    'update_custom_order_status',
    `Commande personnalisée ${updated.reference} passée au statut "${nextStatus}"`,
    'system',
    id
  );
  if (updated.customerEmail) {
    const orderStatusLabels: Record<ServerCustomOrder['status'], string> = {
      nouvelle: 'Enregistrée',
      en_cours: 'En cours de traitement',
      traitee: 'Traitée / Finalisée',
      annulee: 'Annulée'
    };
    dispatchTransactionalEmailInBackground('custom-order-status-updated', () =>
      sendOrderStatusUpdateEmail({
        to: updated.customerEmail!,
        customerName: updated.customerName,
        reference: updated.reference,
        articleTitle: updated.articleTitle,
        statusLabel: orderStatusLabels[updated.status] || updated.status,
        adminNote: updated.adminNote
      })
    );
  }
  return res.json({ success: true, order: updated });
}));

app.delete('/api/admin/custom-orders/:id', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminAnyPermission(req, res, ['manage_content', 'manage_products', 'manage_investors']);
  if (!admin) return;
  const id = validateSafeId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
  const removed = await deleteApplicationRecord('custom-orders', id);
  if (!removed) return res.status(404).json({ success: false, error: 'Commande introuvable.' });
  await deleteArchiveRecordsByEntityId(id, ['custom-order']);
  broadcastDataChanged('custom-orders');
  broadcastDataChanged('archives');
  await addServerAuditLog(admin.name, 'delete_custom_order', `Suppression définitive de la commande personnalisée ${id}`, 'system', id);
  return res.json({ success: true, deletedId: id });
}));

// Dedicated streaming route for videos with HTTP Range support
app.get('/assets/videos/:filename', asyncRoute(async (req: Request, res: Response) => {
  let storage;
  try {
    storage = getSupabaseStorage();
  } catch (error) {
    if (error instanceof MediaStorageConfigurationError) {
      return res.status(503).json({ error: error.message });
    }
    throw error;
  }
  if (storage) {
    let objectKey: string;
    try {
      objectKey = createMediaObjectKey('videos', req.params.filename);
    } catch (error) {
      if (error instanceof InvalidMediaUploadError) {
        return res.status(400).json({ error: error.message });
      }
      throw error;
    }
    const { data } = storage.client.storage.from(storage.bucket).getPublicUrl(objectKey);
    return res.redirect(302, data.publicUrl);
  }

  const filename = path.basename(req.params.filename);
  const publicVideo = path.resolve('public/assets/videos', filename);
  const distVideo = path.resolve('dist/assets/videos', filename);
  const target = fs.existsSync(publicVideo) ? publicVideo : fs.existsSync(distVideo) ? distVideo : null;
  if (target) {
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    return res.sendFile(target);
  }
  return res.status(404).json({ error: 'Fichier vidéo introuvable.' });
}));




// =========================================================================
// REAL-TIME USER PRESENCE TRACKING & STREAMING (ACTIVE SESSIONS)
// =========================================================================

export interface ActiveUserSession {
  sessionId: string;
  userId?: string;
  userName: string;
  userEmail?: string;
  userPhone?: string;
  userRole: 'admin' | 'investor' | 'client' | 'visitor';
  investorStatus?: string;
  currentTab: string;
  pageTitle: string;
  ip: string;
  deviceType: 'Mobile' | 'Tablette' | 'Ordinateur';
  browser: string;
  connectedAt: number;
  lastSeen: number;
}

const activeSessions = new Map<string, ActiveUserSession>();
const sseClients = new Set<Response>();

function cleanStaleSessions(): boolean {
  const now = Date.now();
  let changed = false;
  for (const [sid, session] of activeSessions.entries()) {
    if (now - session.lastSeen > 130000) {
      activeSessions.delete(sid);
      changed = true;
    }
  }
  return changed;
}

if (!process.env.VERCEL) {
  const presenceTimer = setInterval(() => {
    if (cleanStaleSessions()) {
      broadcastPresenceUpdate();
    }
  }, 5000);
  presenceTimer.unref?.();
}

function getPresenceSnapshot() {
  const now = Date.now();
  cleanStaleSessions();
  const sessions = Array.from(activeSessions.values())
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .map((s) => ({
      ...s,
      secondsAgo: Math.max(0, Math.round((now - s.lastSeen) / 1000)),
      durationMinutes: Math.max(1, Math.round((now - s.connectedAt) / 60000))
    }));

  const breakdown = {
    total: sessions.length,
    admins: sessions.filter((s) => s.userRole === 'admin').length,
    investors: sessions.filter((s) => s.userRole === 'investor').length,
    clients: sessions.filter((s) => s.userRole === 'client').length,
    visitors: sessions.filter((s) => s.userRole === 'visitor').length
  };

  return { sessions, breakdown, timestamp: now };
}

function broadcastPresenceUpdate() {
  if (sseClients.size === 0) return;
  const payload = `data: ${JSON.stringify(getPresenceSnapshot())}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function parseDeviceFromUserAgent(ua?: string): { deviceType: 'Mobile' | 'Tablette' | 'Ordinateur'; browser: string } {
  if (!ua) return { deviceType: 'Ordinateur', browser: 'Navigateur Web' };
  const lower = ua.toLowerCase();
  let deviceType: 'Mobile' | 'Tablette' | 'Ordinateur' = 'Ordinateur';
  if (/ipad|tablet|(android(?!.*mobile))/i.test(lower)) {
    deviceType = 'Tablette';
  } else if (/iphone|android.*mobile|mobile|blackberry|phone/i.test(lower)) {
    deviceType = 'Mobile';
  }

  let browser = 'Navigateur Web';
  if (lower.includes('chrome') && !lower.includes('edg')) browser = 'Google Chrome';
  else if (lower.includes('safari') && !lower.includes('chrome')) browser = 'Safari';
  else if (lower.includes('firefox')) browser = 'Firefox';
  else if (lower.includes('edg')) browser = 'Microsoft Edge';
  else if (lower.includes('opera') || lower.includes('opr')) browser = 'Opera';

  return { deviceType, browser };
}

// Endpoint: Heartbeat ping from clients (session-verified role binding to prevent role spoofing)
app.post('/api/presence/heartbeat', heartbeatRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  const { sessionId, userName, userEmail, userPhone, userRole, currentTab, pageTitle } = req.body || {};
  const cleanSessionId = validateSafeId(sessionId, 80);
  if (!cleanSessionId) {
    return res.status(400).json({ success: false, error: 'Session ID valide requis' });
  }

  const clientIp = getClientIp(req);
  const ua = req.headers['user-agent'] || '';
  const { deviceType, browser } = parseDeviceFromUserAgent(ua);
  const now = Date.now();

  const [authAdmin, authInvestor, authClient] = await Promise.all([
    getAuthenticatedAdmin(req),
    getAuthenticatedInvestor(req),
    getAuthenticatedClient(req)
  ]);

  const existing = activeSessions.get(cleanSessionId);
  const connectedAt = existing ? existing.connectedAt : now;

  let verifiedRole: ActiveUserSession['userRole'] = 'visitor';
  let verifiedUserId: string | undefined;
  let verifiedName = sanitizePlainText(userName, { maxLength: 100 }) || existing?.userName || 'Visiteur En Ligne';
  let verifiedEmail = (userEmail !== undefined ? validateEmailInput(userEmail) : undefined) || existing?.userEmail;
  let verifiedPhone = (userPhone !== undefined ? validatePhoneInput(userPhone) : undefined) || existing?.userPhone;
  let verifiedInvestorStatus: string | undefined;

  if (authAdmin) {
    verifiedRole = 'admin';
    verifiedUserId = authAdmin.id;
    verifiedName = authAdmin.name;
    verifiedEmail = authAdmin.email;
    verifiedPhone = authAdmin.phone || verifiedPhone;
  } else if (authInvestor) {
    verifiedRole = 'investor';
    verifiedUserId = authInvestor.id;
    verifiedName = authInvestor.name;
    verifiedEmail = authInvestor.email;
    verifiedPhone = authInvestor.phone || verifiedPhone;
    verifiedInvestorStatus = authInvestor.status;
  } else if (authClient) {
    verifiedRole = 'client';
    verifiedUserId = authClient.id;
    verifiedName = authClient.name;
    verifiedEmail = authClient.email;
    verifiedPhone = authClient.phone || verifiedPhone;
  }

  const session: ActiveUserSession = {
    sessionId: cleanSessionId,
    userId: verifiedUserId,
    userName: verifiedName,
    userEmail: verifiedEmail,
    userPhone: verifiedPhone,
    userRole: verifiedRole,
    investorStatus: verifiedInvestorStatus,
    currentTab: sanitizePlainText(currentTab, { maxLength: 50 }) || existing?.currentTab || 'accueil',
    pageTitle: sanitizePlainText(pageTitle, { maxLength: 150 }) || existing?.pageTitle || 'Portail ELECTRO-MEN',
    ip: clientIp,
    deviceType,
    browser,
    connectedAt,
    lastSeen: now
  };

  activeSessions.set(cleanSessionId, session);
  broadcastPresenceUpdate();

  res.json({
    success: true,
    activeCount: activeSessions.size
  });
}));

// Endpoint: Explicit leave
app.post('/api/presence/leave', (req: Request, res: Response) => {
  const cleanSessionId = validateSafeId(req.body?.sessionId, 80);
  if (cleanSessionId && activeSessions.has(cleanSessionId)) {
    activeSessions.delete(cleanSessionId);
    broadcastPresenceUpdate();
  }
  res.json({ success: true });
});

// Endpoint: Get online users snapshot (Admin with view_realtime)
app.get('/api/presence/online-users', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'view_realtime');
  if (!admin) return;
  res.json(getPresenceSnapshot());
}));

// Endpoint: Server-Sent Events stream for instant real-time updates (Admin with view_realtime)
app.get('/api/presence/stream', asyncRoute(async (req: Request, res: Response) => {
  const admin = await requireAdminPermission(req, res, 'view_realtime');
  if (!admin) return;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', process.env.VERCEL ? 'close' : 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  if (process.env.VERCEL) {
    res.write(`retry: 5000\ndata: ${JSON.stringify(getPresenceSnapshot())}\n\n`);
    res.end();
    return;
  }

  sseClients.add(res);

  // Send initial snapshot immediately
  res.write(`data: ${JSON.stringify(getPresenceSnapshot())}\n\n`);

  req.on('close', () => {
    sseClients.delete(res);
  });
}));

// Endpoint: Admin disconnects a session
app.post('/api/admin/disconnect-session', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({ success: false, error: 'Une session Super-Administrateur est requise.' });
  }
  const admin = await getAuthenticatedAdmin(req);
  const sessionId = validateSafeId(req.body?.sessionId, 80);
  if (!sessionId) {
    return res.status(400).json({ success: false, error: 'Session ID valide requis.' });
  }
  const target = activeSessions.get(sessionId);
  activeSessions.delete(sessionId);
  broadcastPresenceUpdate();
  if (target) {
    await addServerAuditLog(admin?.name || 'Admin Principal', 'disconnect_session', `Déconnexion forcée de la session de ${target.userName} (${target.ip})`, 'system', sessionId);
  }
  return res.json({ success: true, message: 'Session déconnectée.' });
}));

// =========================================================================
// SERVER START & VITE SPA INTEGRATION
// =========================================================================

// =========================================================================
// SITE WEB /GESTION PROXY (UNIQUE SOURCE DE VÉRITÉ : API DU SITE VERCEL)
// =========================================================================

app.get('/api/admin/site-gestion/status', asyncRoute(async (req: Request, res: Response) => {
  const admin = await getAuthenticatedAdmin(req);
  if (!admin) {
    return res.status(401).json({ success: false, error: 'Authentification administrateur requise.' });
  }
  const status = getSiteGestionStatus();
  return res.json({ success: true, ...status });
}));

app.get('/api/admin/site-gestion/managers', asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({
      success: false,
      error: 'Seul l’administrateur principal peut consulter et gérer les comptes gestionnaires.'
    });
  }
  try {
    const managers = await listSiteGestionManagers();
    return res.json({ success: true, managers, status: getSiteGestionStatus() });
  } catch (err) {
    if (err instanceof SiteGestionProxyError) {
      return res.status(err.status).json({
        success: false,
        code: err.code,
        error: err.message,
        status: getSiteGestionStatus()
      });
    }
    throw err;
  }
}));

app.post('/api/admin/site-gestion/managers', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({
      success: false,
      error: 'Seul l’administrateur principal peut créer un compte gestionnaire.'
    });
  }
  const admin = await getAuthenticatedAdmin(req);
  try {
    const manager = await createSiteGestionManager({
      email: req.body?.email,
      password: req.body?.password,
      name: req.body?.name,
      permissions: req.body?.permissions
    });
    await addServerAuditLog(
      admin?.name || 'Admin Principal',
      'create_gestion_manager',
      `Création du gestionnaire web ${manager.email} (rôle: gestion) via l’API du site`,
      'system',
      manager.id
    );
    return res.status(201).json({
      success: true,
      manager,
      message: `Compte gestionnaire ${manager.email} créé avec le rôle « gestion ».`
    });
  } catch (err) {
    if (err instanceof SiteGestionProxyError) {
      return res.status(err.status).json({
        success: false,
        code: err.code,
        error: err.message
      });
    }
    throw err;
  }
}));

app.patch('/api/admin/site-gestion/managers/:id/permissions', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({
      success: false,
      error: 'Seul l’administrateur principal peut modifier les droits d’un gestionnaire.'
    });
  }
  const admin = await getAuthenticatedAdmin(req);
  try {
    const manager = await updateSiteGestionManagerPermissions(
      req.params.id,
      req.body?.permissions
    );
    await addServerAuditLog(
      admin?.name || 'Admin Principal',
      'update_gestion_permissions',
      `Mise à jour immédiate des permissions de ${manager.email} : ${manager.permissions.join(', ') || 'aucune'}`,
      'system',
      manager.id
    );
    return res.json({
      success: true,
      manager,
      message: `Droits mis à jour pour ${manager.email}.`
    });
  } catch (err) {
    if (err instanceof SiteGestionProxyError) {
      return res.status(err.status).json({
        success: false,
        code: err.code,
        error: err.message
      });
    }
    throw err;
  }
}));

app.delete('/api/admin/site-gestion/managers/:id', sensitiveActionRateLimiter, asyncRoute(async (req: Request, res: Response) => {
  if (!await hasPrincipalAdminSession(req)) {
    return res.status(403).json({
      success: false,
      error: 'Seul l’administrateur principal peut révoquer un compte gestionnaire.'
    });
  }
  const admin = await getAuthenticatedAdmin(req);
  try {
    const result = await deleteSiteGestionManager(req.params.id);
    await addServerAuditLog(
      admin?.name || 'Admin Principal',
      'delete_gestion_manager',
      `Suppression / révocation du compte gestionnaire web (${result.deletedId})`,
      'system',
      result.deletedId
    );
    return res.json({
      success: true,
      deletedId: result.deletedId,
      message: 'Compte gestionnaire révoqué sur le site web.'
    });
  } catch (err) {
    if (err instanceof SiteGestionProxyError) {
      return res.status(err.status).json({
        success: false,
        code: err.code,
        error: err.message
      });
    }
    throw err;
  }
}));

app.get('/api/admin/site-gestion/sync', asyncRoute(async (req: Request, res: Response) => {
  const admin = await getAuthenticatedAdmin(req);
  if (!admin) {
    return res.status(401).json({ success: false, error: 'Authentification administrateur requise.' });
  }
  const canSync =
    admin.role === 'admin_principal' ||
    hasAdminPermissionFromList(admin.role, admin.permissions, 'manage_funds') ||
    hasAdminPermissionFromList(admin.role, admin.permissions, 'manage_subscriptions') ||
    hasAdminPermissionFromList(admin.role, admin.permissions, 'manage_investors') ||
    hasAdminPermissionFromList(admin.role, admin.permissions, 'manage_content') ||
    hasAdminPermissionFromList(admin.role, admin.permissions, 'manage_products');
  if (!canSync) {
    return res.status(403).json({
      success: false,
      error: 'Accès refusé pour la synchronisation avec /gestion.'
    });
  }
  try {
    const payload = await fetchSiteGestionDecisions();
    return res.json({ success: true, ...payload });
  } catch (err) {
    if (err instanceof SiteGestionProxyError) {
      return res.status(err.status).json({
        success: false,
        code: err.code,
        error: err.message,
        status: getSiteGestionStatus()
      });
    }
    throw err;
  }
}));

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ success: false, error: 'Route API introuvable.' });
});

function resolvePublicOrDistAsset(fileName: string): string | null {
  const candidates = process.env.NODE_ENV === 'production'
    ? [path.resolve('dist', fileName), path.resolve('public', fileName)]
    : [path.resolve('public', fileName), path.resolve('dist', fileName)];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

app.get('/manifest.json', (_req: Request, res: Response, next: NextFunction) => {
  const manifestPath = resolvePublicOrDistAsset('manifest.json');
  if (!manifestPath) return next();
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  return res.sendFile(manifestPath);
});

app.get('/sw.js', (_req: Request, res: Response, next: NextFunction) => {
  const swPath = resolvePublicOrDistAsset('sw.js');
  if (!swPath) return next();
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  return res.sendFile(swPath);
});

app.use(asyncRoute(async (req: Request, res: Response, next: NextFunction) => {
  if (!['GET', 'HEAD'].includes(req.method)) return next();
  if (
    req.path.startsWith('/api/') ||
    req.path.startsWith('/uploads/') ||
    req.path.startsWith('/assets/') ||
    req.path.startsWith('/icons/') ||
    /^\/(@vite|@react-refresh|node_modules|src)\//.test(req.path) ||
    /\.(js|mjs|css|map|png|jpg|jpeg|webp|gif|svg|ico|woff2?|ttf|json|txt|xml|mp4|webm|mov)$/i.test(req.path)
  ) {
    return next();
  }

  const settings = await getAdminSecuritySettings();
  if (isRetiredAdminRoutePath(req.path, settings)) {
    applyNoCacheHeaders(res);
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res
      .status(404)
      .type('html')
      .send(
        '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>404 — Page introuvable | ELECTRO-MEN</title></head><body style="font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#f8fafc;color:#0f172a;margin:0;padding:24px"><main style="max-width:420px;text-align:center;background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:32px;box-shadow:0 10px 30px rgba(15,23,42,.06)"><p style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#dc2626;margin:0 0 8px">Erreur 404</p><h1 style="font-size:22px;margin:0 0 10px">Lien introuvable ou désactivé</h1><p style="font-size:14px;line-height:1.5;color:#475569;margin:0 0 20px">Cette adresse n’est plus valide ou a été définitivement révoquée.</p><a href="/" style="display:inline-block;padding:10px 18px;border-radius:12px;background:#0f172a;color:#fff;text-decoration:none;font-size:13px;font-weight:700">Retour à l’accueil</a></main></body></html>'
      );
  }

  if (isActiveAdminRoutePath(req.path, settings)) {
    applyNoCacheHeaders(res);
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('X-Admin-Route', 'active');
  }

  if (process.env.VERCEL) {
    const distIndex = path.resolve('dist', 'index.html');
    if (fs.existsSync(distIndex)) {
      applyNoCacheHeaders(res);
      const html = await fs.promises.readFile(distIndex, 'utf8');
      return res.status(200).type('html').send(html);
    }
  }

  return next();
}));

export function formatTechnicalErrorMessage(error: unknown): { code: string; message: string } {
  const chain: Array<{ message?: string; code?: string }> = [];
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (typeof current === 'object') {
      const record = current as { message?: unknown; code?: unknown; cause?: unknown };
      chain.push({
        message: typeof record.message === 'string' ? redactPostgresCredentials(record.message) : undefined,
        code: typeof record.code === 'string' ? record.code : undefined
      });
      current = record.cause;
    } else {
      chain.push({ message: redactPostgresCredentials(String(current)) });
      break;
    }
  }

  const codes = Array.from(new Set(chain.map((item) => item.code).filter((c): c is string => Boolean(c))));
  const codeSet = new Set(codes);
  const rawPgCode = codes[codes.length - 1] || codes[0];
  const combinedText = chain.map((item) => item.message || '').join(' | ').toLowerCase();

  if (codeSet.has('28P01') || codeSet.has('28000') || combinedText.includes('password authentication failed')) {
    return {
      code: rawPgCode || 'PG_AUTH_FAILED',
      message: 'Service base de données momentanément indisponible (erreur d’authentification).'
    };
  }
  if (
    codeSet.has('SELF_SIGNED_CERT_IN_CHAIN') ||
    codeSet.has('DEPTH_ZERO_SELF_SIGNED_CERT') ||
    codeSet.has('UNABLE_TO_VERIFY_LEAF_SIGNATURE') ||
    combinedText.includes('self-signed certificate') ||
    combinedText.includes('certificate')
  ) {
    return {
      code: rawPgCode || 'PG_SSL_ERROR',
      message: 'Connexion sécurisée SSL/TLS à la base de données momentanément indisponible.'
    };
  }
  if (
    codeSet.has('ENETUNREACH') ||
    codeSet.has('ECONNREFUSED') ||
    codeSet.has('ENOTFOUND') ||
    codeSet.has('EAI_AGAIN')
  ) {
    return {
      code: rawPgCode || 'PG_UNREACHABLE',
      message: 'Base de données momentanément injoignable. Veuillez réessayer dans quelques instants.'
    };
  }
  if (
    codeSet.has('ETIMEDOUT') ||
    combinedText.includes('timeout') ||
    combinedText.includes('connection terminated')
  ) {
    return {
      code: rawPgCode || 'PG_TIMEOUT',
      message: 'Délai de réponse du serveur dépassé. Veuillez réessayer.'
    };
  }
  if (codeSet.has('23503')) {
    return {
      code: '23503',
      message: 'Opération impossible en raison d’une référence liée inexistante.'
    };
  }
  if (codeSet.has('42P01') || codeSet.has('42703')) {
    return {
      code: rawPgCode || 'PG_SCHEMA_ERROR',
      message: 'Structure de données serveur indisponible. Contactez l’administrateur.'
    };
  }
  if (combinedText.includes('non initialisée')) {
    return {
      code: 'DB_NOT_INITIALIZED',
      message: 'La connexion à la base de données n’est pas encore prête.'
    };
  }
  return {
    code: rawPgCode || 'SERVER_ERROR',
    message: 'Une erreur technique serveur est survenue. Veuillez réessayer.'
  };
}

const apiErrorHandler: ErrorRequestHandler = (error, req, res, next) => {
  logPostgresError(`API ${req.method} ${req.originalUrl || req.path}`, error, process.env.DATABASE_URL);
  if (res.headersSent) return next(error);
  const formatted = formatTechnicalErrorMessage(error);
  const isDbOutage =
    isApplicationStoreDegraded() ||
    formatted.code === 'PG_UNREACHABLE' ||
    formatted.code === 'PG_TIMEOUT' ||
    formatted.code === 'DB_NOT_INITIALIZED';
  res.status(isDbOutage ? 503 : 500).json({
    success: false,
    degraded: isDbOutage,
    code: formatted.code,
    error: formatted.message
  });
};
app.use(apiErrorHandler);

let initializationPromise: Promise<AdminConfig> | null = null;

export function ensureServerInitialized(): Promise<AdminConfig> {
  if (!initializationPromise) {
    initializationPromise = initializeServerState().catch((err) => {
      initializationPromise = null;
      throw err;
    });
  }
  return initializationPromise;
}

async function initializeServerState(): Promise<AdminConfig> {
  const legacyAdminConfig = readLegacyAdminConfig();
  const hasConfiguredAdminInJson = legacyAdminConfig.admins.length > 0;
  const initialEmail = process.env.ADMIN_INITIAL_EMAIL?.trim().toLowerCase();
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  const initialName = process.env.ADMIN_INITIAL_NAME?.trim() || 'Administrateur principal';
  const initialPhone = process.env.ADMIN_INITIAL_PHONE?.trim() || '+22656283526';

  if (Boolean(initialEmail) !== Boolean(initialPassword)) {
    console.warn('[AI Studio] ADMIN_INITIAL_EMAIL et ADMIN_INITIAL_PASSWORD doivent être configurées ensemble pour initialiser le compte administrateur.');
  }
  if (initialPassword && (initialPassword.length < 4 || initialPassword.length > 128)) {
    console.warn('[AI Studio] ADMIN_INITIAL_PASSWORD ignoré : longueur invalide (4 à 128 caractères attendus).');
  }

  const shouldBootstrapAdmin =
    !hasConfiguredAdminInJson &&
    Boolean(initialEmail) &&
    Boolean(initialPassword) &&
    initialPassword!.length >= 4 &&
    initialPassword!.length <= 128;

  const bootstrapAdmin: ServerAdminUser | undefined = shouldBootstrapAdmin && initialEmail && initialPassword
    ? (() => {
        const { hash, salt } = hashPasswordSecure(initialPassword);
        return {
          id: crypto.randomUUID(),
          name: initialName,
          email: initialEmail,
          phone: initialPhone,
          role: 'admin_principal',
          passwordHash: hash,
          passwordSalt: salt,
          passwordAlgorithm: 'pbkdf2-sha512-310k',
          isProtected: true,
          addedDate: new Date().toLocaleDateString('fr-FR')
        };
      })()
    : undefined;

  await initializeUserStore({
    legacyInvestorFile: INVESTORS_FILE,
    legacyClientFile: CLIENTS_FILE,
    legacyAdmins: () => legacyAdminConfig.admins.map((admin) => {
      if (!admin.assignedPasswordPlainText) return admin;
      const { assignedPasswordPlainText, ...legacyAdmin } = admin;
      return {
        ...legacyAdmin,
        ...hashPasswordSecure(assignedPasswordPlainText),
        passwordAlgorithm: 'pbkdf2-sha512-310k'
      };
    }) as StoredUser[],
    bootstrapAdmin
  });
  await initializeApplicationStore(DATA_DIR, DEFAULT_CONFIG);
  const config = await loadConfig();
  const envMasterPassword = process.env.ADMIN_MASTER_PASSWORD?.trim();
  let initialMasterPassword = { hash: '', salt: '' };
  if (envMasterPassword) {
    if (envMasterPassword.length < 4 || envMasterPassword.length > 128) {
      console.warn('[AI Studio] ADMIN_MASTER_PASSWORD ignoré : longueur invalide (4 à 128 caractères attendus).');
    } else {
      initialMasterPassword = hashInvestorPassword(envMasterPassword);
    }
  }
  await initializeAdminSecurity({
    customAdminUrl: normalizeAdminRoutePath(config.customAdminUrl || '/electromen-gestion'),
    masterPasswordHash: initialMasterPassword.hash,
    masterPasswordSalt: initialMasterPassword.salt,
    previousAdminUrls: [],
    adminUrlVersion: 1
  });
  if (initialMasterPassword.hash) {
    const currentSecurity = await getAdminSecuritySettings();
    if (currentSecurity && !currentSecurity.masterPasswordHash) {
      await updateAdminSecuritySettings({
        ...currentSecurity,
        masterPasswordHash: initialMasterPassword.hash,
        masterPasswordSalt: initialMasterPassword.salt
      });
    }
  }

  const existingInvestors = await listInvestors<ServerInvestorUser>();
  for (const investor of existingInvestors) {
    if (investor.passwordHash && investor.passwordSalt) {
      if (investor.assignedPassword) {
        const { hash, salt } = hashInvestorPassword(investor.assignedPassword);
        const { assignedPassword: _legacyPassword, ...withoutLegacyPassword } = investor;
        await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
          ...withoutLegacyPassword,
          passwordHash: hash,
          passwordSalt: salt,
          passwordAlgorithm: 'pbkdf2-sha512-v2'
        }));
      }
      continue;
    }
    if (!investor.assignedPassword) {
      console.error(`[ELECTRO-MEN] Compte investisseur ${investor.id} sans mot de passe récupérable — ignoré au démarrage pour préserver l’accès administrateur.`);
      continue;
    }
    const { hash, salt } = hashInvestorPassword(investor.assignedPassword);
    const { assignedPassword: _legacyPassword, ...withoutLegacyPassword } = investor;
    await updateInvestor<ServerInvestorUser>(investor.id, (current) => ({
      ...withoutLegacyPassword,
      passwordHash: hash,
      passwordSalt: salt,
      passwordAlgorithm: 'pbkdf2-sha512-v2'
    }));
  }

  const operations = await readJson<InvestmentOperation[]>(OPERATIONS_FILE, []);
  const subscriptions = await readJson<ShareSubscription[]>(SUBSCRIPTIONS_FILE, []);
  const normalizedOperations = operations.map((operation) => {
    const sharePrice = Number(operation.sharePrice) || Number(operation.offers?.[0]?.sharePrice) || 0;
    const availableShares = Number.isSafeInteger(operation.availableShares) && (operation.availableShares || 0) > 0
      ? operation.availableShares as number
      : operation.offers?.reduce((total, offer) => total + (Number.isSafeInteger(offer.maxShares) ? offer.maxShares || 0 : 0), 0) ||
        (sharePrice > 0 && operation.targetAmount > 0 ? Math.floor(operation.targetAmount / sharePrice) : 0);
    const subscribedShares = subscriptions
      .filter((subscription) => subscription.operationId === operation.id && subscription.status !== 'rejected')
      .reduce((total, subscription) => total + subscription.shares, 0);
    return {
      ...operation,
      sharePrice: sharePrice > 0 ? sharePrice : operation.sharePrice,
      availableShares: Math.max(availableShares, subscribedShares),
      subscribedShares
    };
  });
  await initializeOperationInventory(normalizedOperations.map((operation): OperationInventory => ({
    operationId: operation.id,
    totalShares: operation.availableShares || 0,
    committedShares: operation.subscribedShares || 0
  })));
  if (JSON.stringify(operations) !== JSON.stringify(normalizedOperations)) {
    await writeJson(OPERATIONS_FILE, normalizedOperations);
  }
  await saveConfig({ ...config, admins: [], activeTokens: {}, masterPasswordHash: '', masterPasswordHint: '' });
  return config;
}

async function startServer() {
  const config = await ensureServerInitialized();
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve('dist');
  const publicDir = path.resolve('public');

  if (isProd) {
    app.use(express.static(distDir));
    app.use(express.static(publicDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.use(express.static(publicDir));
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 ELECTRO-MEN Full-Stack Server active on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
    console.log(`🔐 Admin URL : ${config.customAdminUrl}`);
  });
}

if (!process.env.VERCEL && !process.env.VITEST && process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

export default app;
