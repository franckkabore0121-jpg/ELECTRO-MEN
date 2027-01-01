import type { CustomOrderRecord } from '../components/CustomOrderModal.tsx';
import type { CourseEnrollment, FundOperationRequest, ShareSubscription } from '../data/mockData.ts';

export const GESTION_ROLE = 'gestion' as const;
export const GESTION_WEB_SOURCE = 'gestion_web' as const;

export type GestionPermissionCategory = 'acces' | 'investissements' | 'commandes' | 'paiements';

export const GESTION_PERMISSION_CATEGORY_LABELS: Record<GestionPermissionCategory, string> = {
  acces: 'Accès & Audit (gestion & financement)',
  investissements: 'Investissements & Comptes investisseurs',
  commandes: 'Commandes',
  paiements: 'Paiements & Dividendes'
};

export const RESTRICTED_GESTION_CATALOG_NOTICE =
  'Restriction métier : un gestionnaire (/gestion) ne peut pas ajouter, publier ou modifier les produits du catalogue.';

export type GestionPermission =
  | 'access_gestion'
  | 'view_gestion_audit'
  | 'view_investments'
  | 'confirm_investments'
  | 'view_investor_accounts'
  | 'close_operations'
  | 'view_orders'
  | 'manage_orders'
  | 'view_payments'
  | 'confirm_course_payments'
  | 'confirm_client_payments'
  | 'confirm_investor_payments'
  | 'approve_payments'
  | 'distribute_dividends'
  | 'manage_profit_distributions';

export interface GestionPermissionDefinition {
  id: GestionPermission;
  category: GestionPermissionCategory;
  label: string;
  description: string;
}

export const GESTION_PERMISSION_DEFINITIONS: GestionPermissionDefinition[] = [
  {
    id: 'access_gestion',
    category: 'acces',
    label: 'Accès espace gestion',
    description: 'Autoriser la connexion et l’utilisation de l’espace /gestion.'
  },
  {
    id: 'view_gestion_audit',
    category: 'acces',
    label: 'Accès audit (gestion & financement)',
    description: 'Consulter uniquement le journal d’audit gestion et financement.'
  },
  {
    id: 'view_investments',
    category: 'investissements',
    label: 'Voir les investissements et leur statut',
    description: 'Consulter les investissements, souscriptions, messages, preuves et leur statut.'
  },
  {
    id: 'confirm_investments',
    category: 'investissements',
    label: 'Approuver / refuser investissements et paiements',
    description: 'Approuver, valider ou refuser les demandes d’investissement et dépôts.'
  },
  {
    id: 'view_investor_accounts',
    category: 'investissements',
    label: 'Voir les comptes investisseurs',
    description: 'Consulter les comptes investisseurs avec la même présentation et les mêmes détails que l’administrateur principal.'
  },
  {
    id: 'close_operations',
    category: 'investissements',
    label: 'Clôtures d’opérations',
    description: 'Valider et enregistrer la clôture des opérations de financement.'
  },
  {
    id: 'view_orders',
    category: 'commandes',
    label: 'Voir les commandes',
    description: 'Consulter la liste des commandes et demandes personnalisées.'
  },
  {
    id: 'manage_orders',
    category: 'commandes',
    label: 'Mettre à jour les commandes',
    description: 'Modifier le statut des commandes (en cours, traitée, annulée).'
  },
  {
    id: 'view_payments',
    category: 'paiements',
    label: 'Voir les paiements',
    description: 'Consulter les paiements, dépôts, retraits et historiques.'
  },
  {
    id: 'confirm_course_payments',
    category: 'paiements',
    label: 'Paiement des formations',
    description: 'Confirmer directement les paiements et inscriptions aux formations.'
  },
  {
    id: 'confirm_client_payments',
    category: 'paiements',
    label: 'Paiement des clients',
    description: 'Confirmer directement les paiements reçus des clients.'
  },
  {
    id: 'confirm_investor_payments',
    category: 'paiements',
    label: 'Paiement des investisseurs',
    description: 'Confirmer directement les paiements et versements des investisseurs.'
  },
  {
    id: 'approve_payments',
    category: 'paiements',
    label: 'Approbation des paiements',
    description: 'Approuver les paiements en attente de validation.'
  },
  {
    id: 'distribute_dividends',
    category: 'paiements',
    label: 'Partage des dividendes',
    description: 'Effectuer et enregistrer le partage des dividendes.'
  },
  {
    id: 'manage_profit_distributions',
    category: 'paiements',
    label: 'Gérer et valider partages de bénéfices',
    description: 'Gérer, calculer et valider les partages de bénéfices, dividendes et clôtures associées.'
  }
];

export const ALL_GESTION_PERMISSIONS: GestionPermission[] = GESTION_PERMISSION_DEFINITIONS.map(
  (def) => def.id
);

const VALID_GESTION_PERMISSION_SET = new Set<string>(ALL_GESTION_PERMISSIONS);

export function sanitizeGestionPermissions(input: unknown): GestionPermission[] {
  if (!Array.isArray(input)) return [];
  const result: GestionPermission[] = [];
  for (const item of input) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (VALID_GESTION_PERMISSION_SET.has(clean) && !result.includes(clean as GestionPermission)) {
        result.push(clean as GestionPermission);
      }
    }
  }
  return result;
}

export function sanitizeExtraRoles(input: unknown): string[] {
  if (input === null || input === undefined || input === '') return [];
  let rawList: unknown[] = [];
  if (Array.isArray(input)) {
    rawList = input;
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed || trimmed === '[]' || trimmed === '{}') return [];
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) rawList = parsed;
      } catch {
        return [];
      }
    } else if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return [];
      rawList = inner.split(',').map((item) => item.trim().replace(/^"+|"+$/g, ''));
    } else {
      rawList = trimmed.split(',');
    }
  } else {
    return [];
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || clean.length > 64) continue;
    if (!/^[a-zA-Z0-9_.:-]+$/.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

export interface SiteGestionManager {
  id: string;
  email: string;
  name?: string;
  role: string;
  extra_roles?: string[];
  permissions: GestionPermission[];
  active?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SiteGestionStatus {
  configured: boolean;
  siteUrl: string;
  gestionUrl: string;
  missingEnv: string[];
  message?: string;
}

export interface SiteGestionDecision {
  id: string;
  entityType: 'investment' | 'fund_request' | 'subscription' | 'order' | 'course_enrollment' | 'dividend';
  reference?: string;
  status: string;
  source: string;
  decidedBy: string;
  decidedAt: string;
  rejectionReason?: string;
  note?: string;
}

export interface SiteGestionSyncPayload {
  decisions: SiteGestionDecision[];
  syncedAt: string;
  gestionUrl: string;
}

export const DEFAULT_OFFICIAL_SITE_URL = 'https://electromen-site-officiel.vercel.app';

export function buildGestionUrl(rawSiteUrl?: string | null): string {
  const candidate = (rawSiteUrl || '').trim() || DEFAULT_OFFICIAL_SITE_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return `${DEFAULT_OFFICIAL_SITE_URL}/gestion`;
    }
    const cleanOrigin = parsed.origin.replace(/\/+$/, '');
    return `${cleanOrigin}/gestion`;
  } catch {
    return `${DEFAULT_OFFICIAL_SITE_URL}/gestion`;
  }
}

export function isProcessedViaGestionWeb(
  item?: { decisionSource?: string; processedVia?: string; validatedBy?: string } | null
): boolean {
  if (!item) return false;
  return item.decisionSource === GESTION_WEB_SOURCE || item.processedVia === GESTION_WEB_SOURCE;
}

function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function formatDecisionTimestamp(raw: string): string {
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function mapFundStatus(raw: string): FundOperationRequest['status'] | null {
  const normalized = raw.trim().toLowerCase();
  if (['confirmé', 'confirme', 'confirmed', 'approved', 'approuve', 'approuvé', 'validated', 'valide', 'validé', 'paid'].includes(normalized)) {
    return 'Confirmé';
  }
  if (['refusé', 'refuse', 'rejected', 'denied', 'annule', 'annulé', 'cancelled', 'canceled'].includes(normalized)) {
    return 'Refusé';
  }
  if (['en cours de traitement', 'processing', 'en_cours', 'en cours'].includes(normalized)) {
    return 'En cours de traitement';
  }
  return null;
}

function mapSubscriptionStatus(raw: string): ShareSubscription['status'] | null {
  const normalized = raw.trim().toLowerCase();
  if (['paid_and_issued', 'confirmé', 'confirme', 'confirmed', 'validated', 'valide', 'validé', 'paid'].includes(normalized)) {
    return 'paid_and_issued';
  }
  if (['approved_pending_payment', 'approved', 'approuve', 'approuvé'].includes(normalized)) {
    return 'approved_pending_payment';
  }
  if (['rejected', 'refusé', 'refuse', 'denied', 'cancelled', 'canceled', 'annulé', 'annule'].includes(normalized)) {
    return 'rejected';
  }
  return null;
}

function mapOrderStatus(raw: string): CustomOrderRecord['status'] | null {
  const normalized = raw.trim().toLowerCase();
  if (['traitee', 'traitée', 'completed', 'done', 'delivered', 'livree', 'livrée', 'confirmed', 'confirmée', 'confirmee'].includes(normalized)) {
    return 'traitee';
  }
  if (['en_cours', 'en cours', 'processing', 'in_progress'].includes(normalized)) {
    return 'en_cours';
  }
  if (['annulee', 'annulée', 'cancelled', 'canceled', 'rejected', 'refusée', 'refusee'].includes(normalized)) {
    return 'annulee';
  }
  if (['nouvelle', 'new', 'pending'].includes(normalized)) {
    return 'nouvelle';
  }
  return null;
}

function findMatchingDecision(
  decisions: SiteGestionDecision[],
  allowedTypes: Array<SiteGestionDecision['entityType']>,
  id: string,
  reference?: string
): SiteGestionDecision | undefined {
  const cleanId = normalizeText(id).toLowerCase();
  const cleanRef = normalizeText(reference).toLowerCase();
  return decisions.find((decision) => {
    if (!allowedTypes.includes(decision.entityType)) return false;
    const decId = normalizeText(decision.id).toLowerCase();
    const decRef = normalizeText(decision.reference).toLowerCase();
    return Boolean(
      (cleanId && decId === cleanId) ||
      (cleanRef && (decRef === cleanRef || decId === cleanRef))
    );
  });
}

export function applyGestionDecisionsToFundRequests(
  requests: FundOperationRequest[],
  decisions: SiteGestionDecision[]
): FundOperationRequest[] {
  if (!Array.isArray(decisions) || decisions.length === 0) return requests;
  return requests.map((req) => {
    const match = findMatchingDecision(decisions, ['fund_request', 'investment'], req.id, req.reference);
    if (!match) return req;
    const mappedStatus = mapFundStatus(match.status);
    if (!mappedStatus) return req;
    return {
      ...req,
      status: mappedStatus,
      decisionSource: match.source || GESTION_WEB_SOURCE,
      processedVia: match.source || GESTION_WEB_SOURCE,
      validatedBy: match.decidedBy || req.validatedBy || 'Gestionnaire Web',
      validatedAt: formatDecisionTimestamp(match.decidedAt) || req.validatedAt,
      rejectionReason: mappedStatus === 'Refusé' ? match.rejectionReason || match.note || req.rejectionReason : req.rejectionReason
    };
  });
}

export function applyGestionDecisionsToSubscriptions(
  subscriptions: ShareSubscription[],
  decisions: SiteGestionDecision[]
): ShareSubscription[] {
  if (!Array.isArray(decisions) || decisions.length === 0) return subscriptions;
  return subscriptions.map((sub) => {
    const match = findMatchingDecision(decisions, ['subscription', 'investment'], sub.id, sub.id);
    if (!match) return sub;
    const mappedStatus = mapSubscriptionStatus(match.status);
    if (!mappedStatus) return sub;
    const formattedDate = formatDecisionTimestamp(match.decidedAt);
    const manager = match.decidedBy || 'Gestionnaire Web';
    return {
      ...sub,
      status: mappedStatus,
      decisionSource: match.source || GESTION_WEB_SOURCE,
      processedVia: match.source || GESTION_WEB_SOURCE,
      validatedBy: manager,
      validatedAt: formattedDate || sub.validatedAt,
      approvedAt: mappedStatus === 'approved_pending_payment' || mappedStatus === 'paid_and_issued' ? formattedDate || sub.approvedAt : sub.approvedAt,
      paidAt: mappedStatus === 'paid_and_issued' ? formattedDate || sub.paidAt : sub.paidAt,
      rejectedAt: mappedStatus === 'rejected' ? formattedDate || sub.rejectedAt : sub.rejectedAt,
      rejectionReason: mappedStatus === 'rejected' ? match.rejectionReason || match.note || sub.rejectionReason : sub.rejectionReason
    };
  });
}

export function applyGestionDecisionsToCustomOrders(
  orders: CustomOrderRecord[],
  decisions: SiteGestionDecision[]
): CustomOrderRecord[] {
  if (!Array.isArray(decisions) || decisions.length === 0) return orders;
  return orders.map((order) => {
    const match = findMatchingDecision(decisions, ['order'], order.id, order.reference);
    if (!match) return order;
    const mappedStatus = mapOrderStatus(match.status);
    if (!mappedStatus) return order;
    const formattedDate = formatDecisionTimestamp(match.decidedAt);
    const manager = match.decidedBy || 'Gestionnaire Web';
    return {
      ...order,
      status: mappedStatus,
      decisionSource: match.source || GESTION_WEB_SOURCE,
      processedVia: match.source || GESTION_WEB_SOURCE,
      validatedBy: manager,
      validatedAt: formattedDate || order.validatedAt,
      updatedBy: manager,
      updatedAt: match.decidedAt || order.updatedAt,
      adminNote: match.note || order.adminNote
    };
  });
}

function mapCourseEnrollmentStatus(raw: string): CourseEnrollment['status'] | null {
  const normalized = raw.trim().toLowerCase();
  if (['confirmé', 'confirme', 'confirmed', 'approved', 'approuve', 'approuvé', 'validated', 'valide', 'validé', 'paid'].includes(normalized)) {
    return 'Confirmé';
  }
  if (['refusé', 'refuse', 'rejected', 'denied', 'annule', 'annulé', 'cancelled', 'canceled'].includes(normalized)) {
    return 'Refusé';
  }
  if (['en attente', 'pending'].includes(normalized)) {
    return 'En attente';
  }
  return null;
}

export function applyGestionDecisionsToCourseEnrollments(
  enrollments: CourseEnrollment[],
  decisions: SiteGestionDecision[]
): CourseEnrollment[] {
  if (!Array.isArray(decisions) || decisions.length === 0) return enrollments;
  return enrollments.map((enrollment) => {
    const match = findMatchingDecision(
      decisions,
      ['course_enrollment'],
      enrollment.id,
      enrollment.reference
    );
    if (!match) return enrollment;
    const mappedStatus = mapCourseEnrollmentStatus(match.status);
    if (!mappedStatus) return enrollment;
    const formattedDate = formatDecisionTimestamp(match.decidedAt);
    const manager = match.decidedBy || 'Gestionnaire Web';
    return {
      ...enrollment,
      status: mappedStatus,
      decisionSource: match.source || GESTION_WEB_SOURCE,
      processedVia: match.source || GESTION_WEB_SOURCE,
      validatedBy: manager,
      validatedAt: formattedDate || enrollment.validatedAt,
      rejectionReason:
        mappedStatus === 'Refusé'
          ? match.rejectionReason || match.note || enrollment.rejectionReason
          : enrollment.rejectionReason
    };
  });
}

export function getGestionDecisionEntityLabel(entityType: SiteGestionDecision['entityType']): string {
  switch (entityType) {
    case 'course_enrollment':
      return 'Formation';
    case 'dividend':
      return 'Dividende';
    case 'order':
      return 'Commande';
    case 'fund_request':
      return 'Paiement / Fonds';
    case 'subscription':
      return 'Souscription';
    case 'investment':
    default:
      return 'Investissement';
  }
}

export type AuditDomainCategory =
  | 'all'
  | 'orders'
  | 'payments'
  | 'investments'
  | 'connections'
  | 'finance'
  | 'gestion'
  | 'roles';

export const AUDIT_DOMAIN_LABELS: Record<AuditDomainCategory, string> = {
  all: 'Tout',
  orders: 'Commandes',
  payments: 'Paiements',
  investments: 'Investissements',
  connections: 'Connexions',
  finance: 'Finance',
  gestion: 'Gestion',
  roles: 'Rôles'
};

export function isGestionFinanceAuditDecision(decision: SiteGestionDecision): boolean {
  return (
    decision.entityType === 'fund_request' ||
    decision.entityType === 'subscription' ||
    decision.entityType === 'investment' ||
    decision.entityType === 'dividend' ||
    decision.entityType === 'course_enrollment' ||
    decision.entityType === 'order'
  );
}

export function classifyAuditDomain(entry: {
  actionType?: string;
  entityType?: string;
  description?: string;
  source?: string;
}): Exclude<AuditDomainCategory, 'all'> {
  const hay = `${entry.actionType || ''} ${entry.entityType || ''} ${entry.description || ''} ${entry.source || ''}`.toLowerCase();

  if (/(role|rôle|permission|admin_secondaire|admin_principal|master_password|code maître|security|url|accès|acces)/.test(hay)) {
    return 'roles';
  }
  if (/(login|logout|connexion|déconnexion|deconnexion|session|auth|otp|presence|connecté|connecte|password_reset)/.test(hay)) {
    return 'connections';
  }
  if (entry.source === GESTION_WEB_SOURCE || /(gestion_web|\/gestion|gestionnaire)/.test(hay)) {
    if (/(order|commande|devis)/.test(hay)) return 'orders';
    if (/(dividend|dividende|profit|finance|résultat|bénéfice|retrait|trésorerie|tresorerie|solde|wallet|portefeuille)/.test(hay)) return 'finance';
    if (/(payment|paiement|fund_request|course_enrollment|dépôt|depot)/.test(hay)) return 'payments';
    if (/(investment|investissement|subscription|souscription|part)/.test(hay)) return 'investments';
    return 'gestion';
  }
  if (/(order|commande|devis)/.test(hay)) return 'orders';
  if (/(dividend|dividende|profit|bénéfice|benefice|wallet|portefeuille|solde|trésorerie|tresorerie|finance|purge_funds)/.test(hay)) {
    return 'finance';
  }
  if (/(payment|paiement|fund_request|dépôt|depot|retrait|enrollment|inscription|formation_paiement)/.test(hay)) {
    return 'payments';
  }
  if (/(investment|investissement|subscription|souscription|project|projet|operation|opération|investor|investisseur|share|part)/.test(hay)) {
    return 'investments';
  }
  return 'gestion';
}
