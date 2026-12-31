import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { GestionManagersSection } from './GestionManagersSection.tsx';
import { AccountRoleCard } from './shared/AccountRoleCard.tsx';
import {
  AUDIT_DOMAIN_LABELS,
  applyGestionDecisionsToCourseEnrollments,
  applyGestionDecisionsToCustomOrders,
  applyGestionDecisionsToFundRequests,
  applyGestionDecisionsToSubscriptions,
  buildGestionUrl,
  classifyAuditDomain,
  getGestionDecisionEntityLabel,
  isProcessedViaGestionWeb,
  type AuditDomainCategory,
  type SiteGestionDecision,
  type SiteGestionStatus,
  type SiteGestionSyncPayload
} from '../utils/gestionSync.ts';
import {
  Product,
  ProductStockStatus,
  getProductStockStatus,
  getStockStatusLabel,
  AcademyButtonConfig,
  AcademyConfig,
  BusinessProfileConfig,
  DEFAULT_ACADEMY_CONFIG,
  EMPTY_BUSINESS_PROFILE,
  Course,
  CourseEnrollment,
  CourseModule,
  InvestmentProject,
  InvestmentOffer,
  ShareSubscription,
  WalletTransaction,
  InvestorWallet,
  EmailNotification,
  AppNotification,
  FundOperationRequest,
  ProfitDistribution,
  CategoryGroup,
  InvestorActivity,
  InvestorDocument,
  INFORMATIQUE_GROUPS,
  ELECTRONIQUE_GROUPS,
  ELECTROTECHNIQUE_GROUPS,
  MarketplaceBoutique
} from '../data/mockData.ts';
import {
  BoutiqueSector,
  InvestorMessage,
  RegisteredInvestor,
  ShareAllocation
} from './ScreenBourseIR.tsx';
import { ExportProductsModal } from './ExportProductsModal.tsx';
import { ImportProductsCsvModal } from './ImportProductsCsvModal.tsx';
import { AcademyHeroAdminPanel } from './AcademyHeroAdminPanel.tsx';
import { CourseAdvancedFields } from './CourseAdvancedFields.tsx';
import { CustomOrderRecord } from './CustomOrderModal.tsx';
import { CountryFlagBadge, CountryFlagSelect, CountryFlagSvg } from './CountryFlagBadge.tsx';
import { COUNTRY_OPTIONS, resolveCountryMeta } from '../utils/countries.ts';
import { formatInvestorShortCode, getInvestorInitials } from '../utils/investorCode.ts';
import { exportProductCatalogPdf, triggerPdfDownload } from '../utils/brandPdf.ts';
import { exportProductsToCsv } from '../utils/csvProducts.ts';
import {
  formatProductTitle,
  getProductPlacementBadges,
  NO_CACHE_FETCH_INIT,
  parseProductSpecsToRows,
  ProductSpecRow,
  resolveProductDatasheetUrl,
  resolveProductPlacements,
  resolveProductVisibility,
  serializeProductSpecRows,
  withNoCacheParam
} from '../utils/productFormat.ts';
import { ProductImage } from './ProductImage.tsx';
import { useOnlineStatus } from '../utils/pwa.ts';
import {
  compressImageDataUrl,
  compressImageSourceToFile,
  estimateDataUrlBytes,
  isHeavyBase64Image
} from '../utils/imageCompression.ts';
import {
  compressAndUploadProductImage,
  isValidImageFile,
  ProductImageUploadError
} from '../utils/productImageUpload.ts';
import {
  uploadVideoDirect,
  validateExternalVideoUrl,
  validateVideoFile
} from '../utils/videoUpload.ts';
import { uploadProductDatasheetPdf } from '../utils/pdfUpload.ts';
import {
  ADMIN_PERMISSION_DEFINITIONS,
  ALL_ADMIN_PERMISSIONS,
  AdminPermission,
  DEFAULT_SECONDARY_ADMIN_PERMISSIONS
} from '../data/adminPermissions.ts';
import {
  INVESTOR_PASSWORD_ERROR,
  INVESTOR_PASSWORD_HINT,
  OPERATION_FIELD_LIMITS,
  sanitizeSafeNavigationUrl,
  validateOperationFieldLengths,
  validateStrongPassword
} from '../utils/validation.ts';
import { extractYouTubeVideoId, isYouTubeShortsUrl, normalizeYouTubeUrlIfNeeded } from '../utils/youtube.ts';
import { YouTubeCleanPlayer } from './YouTubeCleanPlayer.tsx';
import {
  checkProductExistsOnSiteSupabaseBySku,
  diagnoseSiteSupabaseTables,
  getProductPublicationBadge,
  getProductPublicationDestinations,
  getPublicationBadge,
  getPublicationDestinations,
  isSiteProductSyncedLocally,
  isSiteSupabaseConfigured,
  normalizeSiteProductCategory,
  siteSupabase,
  subscribeToSiteSupabaseRealtime,
  type PublicationDestinationFlags,
  type PublishDestinationSelection,
  type SiteSupabaseTableDiagnostic
} from '../utils/siteSupabase.ts';
import {
  adminApiDelete,
  adminApiFetch,
  AdminApiError,
  createIdempotencyKey,
  markEntityDeleted
} from '../utils/adminApi.ts';

export type AdminRole = 'admin_principal' | 'admin_secondaire' | 'utilisateur';

export interface AuditAction {
  id: string;
  author: string;
  date: string;
  actionType: string;
  description: string;
  entityType: 'product' | 'course' | 'video' | 'role' | 'subscription' | 'wallet' | 'investor' | 'promo' | 'delivery' | 'notification' | 'chat' | 'system';
  previousState?: any;
  newState?: any;
  targetId?: string;
  isReverted?: boolean;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: AdminRole;
  permissions?: AdminPermission[];
  isProtected?: boolean;
  addedDate: string;
}

export interface AdminArchive {
  id: string;
  entityType: string;
  entityId: string;
  label: string;
  parentId?: string;
  archivedAt: string;
  previewImage?: string;
}

export interface AdminPageProps {
  currentAdminRole: AdminRole;
  currentAdminName: string;
  currentAdminPermissions?: AdminPermission[];

  adminCustomUrl: string;
  adminUrlVersion?: number;
  onChangeAdminCustomUrl: (newUrl: string) => void | Promise<void>;
  onChangeAdminMasterPassword: (newPassword: string) => Promise<void>;

  siteBaseUrl?: string;
  onChangeSiteBaseUrl?: (newBaseUrl: string) => void;

  heroVideoUrl: string;
  onChangeHeroVideoUrl: (newUrl: string) => void;

  academyConfig?: AcademyConfig;
  onSaveAcademyConfig?: (
    nextConfig: AcademyConfig,
    options?: { clearHeroImage?: boolean }
  ) => Promise<{
    siteSynced?: boolean;
    missingSiteTable?: boolean;
    siteError?: string;
    verifiedHeroImageUrl?: string;
    savedConfig?: AcademyConfig;
  } | void>;

  businessProfile?: BusinessProfileConfig;
  onSaveBusinessProfile?: (nextProfile: BusinessProfileConfig) => Promise<BusinessProfileConfig | void>;

  products: Product[];
  siteSupabaseConfigured?: boolean;
  isLoadingProducts?: boolean;
  onRefreshProducts?: () => void;
  onUpdateProduct: (p: Product, targets?: PublishDestinationSelection) => void | Promise<void>;
  onAddProduct: (p: Product, targets?: PublishDestinationSelection) => void | Promise<void>;
  onDeleteProduct: (id: string, targets?: PublishDestinationSelection) => void | Promise<boolean | void>;
  onBulkUpdateProductVisibility?: (
    ids: string[],
    patch: { show_on_web?: boolean; show_on_app?: boolean }
  ) => Promise<void> | void;
  onImportProducts?: (
    items: Product[],
    options: { upsertByRef: boolean; filename: string; importMode?: 'csv' | 'single' | 'batch' }
  ) => Promise<{ createdCount: number; updatedCount: number }>;
  onOptimizeImages?: (payload: {
    updates: Array<{ id: string; image: string }>;
    boutiques?: Array<{ id: string; logoUrl?: string }>;
  }) => Promise<{ updatedProductsCount: number; updatedBoutiquesCount: number }>;

  courses: Course[];
  onUpdateCourse: (c: Course, targets?: PublishDestinationSelection) => void | Promise<void>;
  onAddCourse: (c: Course, targets?: PublishDestinationSelection) => void | Promise<void>;
  onDeleteCourse: (id: string, targets?: PublishDestinationSelection) => void | Promise<boolean | void>;
  onUpdateCourseStatus?: (id: string, payload: { status?: Course['status']; isActive?: boolean }) => Promise<void>;
  onReorderCourses?: (orderedIds: string[]) => Promise<void>;
  courseEnrollments?: CourseEnrollment[];
  onConfirmCourseEnrollment?: (id: string) => Promise<void> | void;
  onRejectCourseEnrollment?: (id: string, reason: string) => Promise<void> | void;
  onDeleteCourseEnrollment?: (id: string) => Promise<boolean | void> | void;

  subscriptions: ShareSubscription[];
  onApproveSubscription: (id: string, code?: string) => void | Promise<void>;
  onForceValidateSubscription: (id: string) => void | Promise<void>;
  onRejectSubscription: (id: string) => void | Promise<void>;
  projects: InvestmentProject[];
  onUpdateProject: (p: InvestmentProject, targets?: PublishDestinationSelection) => void | Promise<void>;
  onAddProject: (p: InvestmentProject, targets?: PublishDestinationSelection) => void | Promise<void>;

  registeredInvestors: RegisteredInvestor[];
  onUpdateInvestorStatus?: (investorId: string, status: any, reason?: string) => void;
  walletsByEmail: Record<string, InvestorWallet>;
  onAdjustWallet: (email: string, deltaBalance: number, reason: string) => void;
  transactions: WalletTransaction[];
  emails: EmailNotification[];

  customOrders?: CustomOrderRecord[];
  onUpdateCustomOrderStatus?: (
    id: string,
    status: CustomOrderRecord['status'],
    adminNote?: string
  ) => Promise<void> | void;
  onDeleteCustomOrder?: (id: string) => Promise<boolean | void> | void;

  appNotifications?: AppNotification[];
  onAddNotification?: (notif: Omit<AppNotification, 'id' | 'timestamp'>) => void;

  isInvestorChatOpen?: boolean;
  onToggleInvestorChat?: () => void;
  isInvestmentsOpen?: boolean;
  onToggleInvestmentsOpen?: () => void;
  investorMessages?: InvestorMessage[];
  onSendAdminMessage?: (
    text: string,
    broadcastEmail?: boolean
  ) => void | Promise<{ emailNotificationQueued?: boolean; emailRecipientCount?: number; emailWarning?: string } | void>;
  onPublishInvestorAnnouncement?: (payload: {
    category: 'annonce' | 'conditions_generales' | 'clauses_investisseurs';
    title: string;
    message: string;
  }) => Promise<{ recipientCount: number; emailNotificationQueued: boolean; emailWarning?: string }>;

  auditLogs: AuditAction[];
  onAddAuditLog: (action: Omit<AuditAction, 'id'>) => void;
  onRevertAuditAction: (actionId: string) => void;
  onRelaunchAuditAction?: (actionId: string, updatedStateOverride?: any) => void;

  isMaintenanceMode?: boolean;
  onToggleMaintenanceMode?: (active: boolean) => void;
  onDistributeProfits?: (
    projectName: string,
    totalAmount: number,
    notes?: string,
    sector?: BoutiqueSector,
    period?: string,
    companyAmount?: number,
    operationId?: string,
    idempotencyKey?: string,
    options?: {
      distributionMode?: 'prorata_parts' | 'egalitaire_manuel';
      totalProfit?: number;
      promoBonusAmount?: number;
      investorsPercent?: number;
      companyPercent?: number;
      promoBonusPercent?: number;
    }
  ) => boolean | void | Promise<boolean | void>;
  customGroups?: Record<string, { id: string; label: string }[]>;
  onAddCustomGroup?: (domain: 'electronique' | 'electrotechnique' | 'informatique', group: { id: string; label: string }) => void;

  fundRequests?: FundOperationRequest[];
  onConfirmFundRequest?: (reqId: string) => void | Promise<void>;
  onRejectFundRequest?: (reqId: string, reason: string) => void | Promise<void>;
  onSetFundRequestProcessing?: (reqId: string) => void | Promise<void>;

  profitDistributions?: ProfitDistribution[];
  onDeleteInvestor?: (investorId: string) => void | Promise<boolean | void>;
  onCreateInvestor?: (data: {
    email: string;
    password: string;
    lastName?: string;
    firstName?: string;
    phone?: string;
    totalInvested?: number;
    sharesCount?: number;
    dividendsEarned?: number;
    shareAllocations?: ShareAllocation[];
  }) => Promise<void>;
  onUpdateInvestor?: (investorId: string, data: Partial<RegisteredInvestor>) => Promise<void>;
  onResetInvestorPassword?: (investorId: string, password: string) => Promise<void>;
  onUpdateInvestorSubscription?: (
    investorId: string,
    subscriptionId: string,
    data: Partial<ShareSubscription>
  ) => Promise<void>;
  onDeleteSubscription?: (subId: string) => void | Promise<boolean | void>;
  onDeleteFundRequest?: (reqId: string) => void | Promise<boolean | void>;
  onDeleteProject?: (projectId: string, targets?: PublishDestinationSelection) => void | Promise<boolean | void>;
  onDeleteProfitDistribution?: (distId: string) => void | Promise<boolean | void>;
  onDeleteInvestorMessage?: (msgId: string) => void | Promise<boolean | void>;
  onClearInvestorMessages?: () => void | Promise<boolean | void>;
  onPurgeTestData?: (target: 'all' | 'requests' | 'investors' | 'wallets') => void | Promise<boolean | void>;

  domainGroups?: Record<'electronique' | 'electrotechnique' | 'informatique', CategoryGroup[]>;
  onAddGroup?: (domain: 'electronique' | 'electrotechnique' | 'informatique', group: CategoryGroup) => void | Promise<boolean | void>;
  onDeleteGroup?: (domain: 'electronique' | 'electrotechnique' | 'informatique', groupId: string) => void | Promise<boolean | void>;

  onDeleteAuditLog?: (logId: string) => void | Promise<boolean | void>;
  onClearAuditLogs?: () => void | Promise<boolean | void>;
  onTotalReset?: () => void | Promise<void>;

  investorActivities?: InvestorActivity[];
  onAddInvestorActivity?: (act: InvestorActivity, targets?: PublishDestinationSelection) => void | Promise<void>;
  onDeleteInvestorActivity?: (actId: string, targets?: PublishDestinationSelection) => void | Promise<boolean | void>;

  investorDocuments?: InvestorDocument[];
  onAddInvestorDocument?: (doc: InvestorDocument, targets?: PublishDestinationSelection) => void | Promise<void>;
  onDeleteInvestorDocument?: (docId: string, targets?: PublishDestinationSelection) => void | Promise<boolean | void>;

  marketplaceBoutiques?: MarketplaceBoutique[];
  onSaveBoutique?: (boutique: MarketplaceBoutique, targets?: PublishDestinationSelection) => void | Promise<void>;
  onDeleteBoutique?: (boutiqueId: string, targets?: PublishDestinationSelection) => void | Promise<boolean | void>;
  onUpdateBoutiqueFlag?: (boutiqueId: string, newFlag: string, countryName?: string, targets?: PublishDestinationSelection) => void | Promise<void>;
  onUpdateBoutiqueLogo?: (boutiqueId: string, logoUrl: string, targets?: PublishDestinationSelection) => void | Promise<void>;

  onArchiveRestored?: (entityType: string) => void | Promise<void>;

  onRefreshAdminSession?: () => Promise<boolean>;
  onExitAdmin: () => void;
}

export const AdminPage: React.FC<AdminPageProps> = ({
  currentAdminRole,
  currentAdminName,
  currentAdminPermissions = [],
  adminCustomUrl,
  adminUrlVersion = 1,
  onChangeAdminCustomUrl,
  onChangeAdminMasterPassword,
  siteBaseUrl = 'https://electromen.bf',
  onChangeSiteBaseUrl,
  heroVideoUrl,
  onChangeHeroVideoUrl,
  academyConfig = DEFAULT_ACADEMY_CONFIG,
  onSaveAcademyConfig,
  businessProfile = EMPTY_BUSINESS_PROFILE,
  onSaveBusinessProfile,
  products = [],
  siteSupabaseConfigured,
  isLoadingProducts = false,
  onRefreshProducts,
  onUpdateProduct,
  onAddProduct,
  onDeleteProduct,
  onBulkUpdateProductVisibility,
  onImportProducts,
  onOptimizeImages,
  courses = [],
  onUpdateCourse,
  onAddCourse,
  onDeleteCourse,
  onUpdateCourseStatus,
  onReorderCourses,
  courseEnrollments = [],
  onConfirmCourseEnrollment,
  onRejectCourseEnrollment,
  onDeleteCourseEnrollment,
  subscriptions = [],
  onApproveSubscription,
  onForceValidateSubscription,
  onRejectSubscription,

  projects = [],
  onUpdateProject,
  onAddProject,
  isInvestmentsOpen = true,
  onToggleInvestmentsOpen,
  registeredInvestors = [],
  onUpdateInvestorStatus,
  walletsByEmail = {},
  onAdjustWallet,
  transactions = [],
  auditLogs = [],
  onAddAuditLog,
  onRevertAuditAction,
  onRelaunchAuditAction,
  customOrders = [],
  onUpdateCustomOrderStatus,
  onDeleteCustomOrder,
  appNotifications = [],
  onAddNotification,
  isInvestorChatOpen = true,
  onToggleInvestorChat,
  investorMessages = [],
  onSendAdminMessage,
  onPublishInvestorAnnouncement,
  isMaintenanceMode = false,
  onToggleMaintenanceMode,
  onDistributeProfits,
  customGroups = {},
  onAddCustomGroup,
  fundRequests = [],
  onConfirmFundRequest,
  onRejectFundRequest,
  onSetFundRequestProcessing,
  profitDistributions = [],
  onDeleteInvestor,
  onCreateInvestor,
  onUpdateInvestor,
  onResetInvestorPassword,
  onUpdateInvestorSubscription,
  onDeleteSubscription,
  onDeleteFundRequest,
  onDeleteProject,
  onDeleteProfitDistribution,
  onDeleteInvestorMessage,
  onClearInvestorMessages,
  onPurgeTestData,
  domainGroups = {
    electronique: ELECTRONIQUE_GROUPS,
    electrotechnique: ELECTROTECHNIQUE_GROUPS,
    informatique: INFORMATIQUE_GROUPS
  },
  onAddGroup,
  onDeleteGroup,
  onDeleteAuditLog,
  onClearAuditLogs,
  onTotalReset,
  investorActivities = [],
  onAddInvestorActivity,
  onDeleteInvestorActivity,
  investorDocuments = [],
  onAddInvestorDocument,
  onDeleteInvestorDocument,
  marketplaceBoutiques = [],
  onSaveBoutique,
  onDeleteBoutique,
  onUpdateBoutiqueFlag,
  onUpdateBoutiqueLogo,
  onArchiveRestored,
  onRefreshAdminSession,
  onExitAdmin
}) => {
  // Navigation tabs in clean white admin
  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'realtime' | 'market' | 'academy' | 'investors' | 'subscriptions' | 'funds' | 'content' | 'audit' | 'roles' | 'gestion' | 'archives'
  >('dashboard');
  const [siteGestionDecisions, setSiteGestionDecisions] = useState<SiteGestionDecision[]>([]);
  const [siteGestionUrl, setSiteGestionUrl] = useState<string>(() => buildGestionUrl(siteBaseUrl));
  const [siteGestionLastSyncedAt, setSiteGestionLastSyncedAt] = useState<string | null>(null);
  const [siteGestionSyncError, setSiteGestionSyncError] = useState<string | null>(null);
  const [isSyncingSiteGestion, setIsSyncingSiteGestion] = useState(false);

  const syncSiteGestionDecisions = useCallback(async () => {
    setIsSyncingSiteGestion(true);
    setSiteGestionSyncError(null);
    try {
      const data = await adminApiFetch<SiteGestionSyncPayload & { success: boolean }>(
        '/api/admin/site-gestion/sync'
      );
      if (data.gestionUrl) {
        setSiteGestionUrl(data.gestionUrl);
      }
      setSiteGestionDecisions(Array.isArray(data.decisions) ? data.decisions : []);
      setSiteGestionLastSyncedAt(data.syncedAt || new Date().toISOString());
    } catch (err) {
      setSiteGestionSyncError(
        err instanceof Error
          ? err.message
          : 'Impossible de synchroniser les décisions depuis l’API du site web (/gestion).'
      );
    } finally {
      setIsSyncingSiteGestion(false);
    }
  }, []);

  const handleSiteGestionStatusLoaded = useCallback((st: SiteGestionStatus) => {
    if (st.gestionUrl) setSiteGestionUrl(st.gestionUrl);
  }, []);

  const syncedFundRequests = useMemo(
    () => applyGestionDecisionsToFundRequests(fundRequests, siteGestionDecisions),
    [fundRequests, siteGestionDecisions]
  );
  const syncedSubscriptions = useMemo(
    () => applyGestionDecisionsToSubscriptions(subscriptions, siteGestionDecisions),
    [subscriptions, siteGestionDecisions]
  );
  const syncedCustomOrders = useMemo(
    () => applyGestionDecisionsToCustomOrders(customOrders, siteGestionDecisions),
    [customOrders, siteGestionDecisions]
  );
  const syncedCourseEnrollments = useMemo(
    () => applyGestionDecisionsToCourseEnrollments(courseEnrollments, siteGestionDecisions),
    [courseEnrollments, siteGestionDecisions]
  );
  const isOnline = useOnlineStatus();
  const [archivesLoading, setArchivesLoading] = useState(false);
  const [isExportingCatalogPdf, setIsExportingCatalogPdf] = useState(false);
  const [isExportingAuditPdf, setIsExportingAuditPdf] = useState(false);
  const [auditExportError, setAuditExportError] = useState<string | null>(null);
  const [auditStatusFilter, setAuditStatusFilter] = useState<'all' | 'active' | 'reverted'>('all');
  const [auditSearchQuery, setAuditSearchQuery] = useState('');
  const [auditDomainFilter, setAuditDomainFilter] = useState<AuditDomainCategory>('all');
  const [siteRealtimeStatus, setSiteRealtimeStatus] = useState<'idle' | 'subscribed' | 'error'>('idle');
  const [siteTableDiagnostics, setSiteTableDiagnostics] = useState<SiteSupabaseTableDiagnostic[]>([]);
  const [isCheckingSiteDiagnostics, setIsCheckingSiteDiagnostics] = useState(false);

  const runSiteDiagnostics = useCallback(async () => {
    setIsCheckingSiteDiagnostics(true);
    try {
      const results = await diagnoseSiteSupabaseTables(siteSupabase);
      setSiteTableDiagnostics(results);
    } catch {
      // Errors are surfaced individually per table inside diagnoseSiteSupabaseTables
    } finally {
      setIsCheckingSiteDiagnostics(false);
    }
  }, []);

  const refreshArchives = async () => {
    setArchivesLoading(true);
    try {
      const response = await fetch(`/api/admin/archives?_t=${Date.now()}`, {
        cache: 'no-store',
        credentials: 'same-origin'
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Impossible de charger la corbeille.');
      if (Array.isArray(data.archives)) {
        setArchives(data.archives);
        setArchiveError(null);
      }
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : 'Impossible de charger la corbeille.');
    } finally {
      setArchivesLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'archives') return;
    let active = true;
    const syncArchives = async () => {
      setArchivesLoading(true);
      try {
        const response = await fetch(`/api/admin/archives?_t=${Date.now()}`, {
          cache: 'no-store',
          credentials: 'same-origin'
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Impossible de charger la corbeille.');
        if (active && Array.isArray(data.archives)) {
          setArchives(data.archives);
          setArchiveError(null);
        }
      } catch (error) {
        if (active) setArchiveError(error instanceof Error ? error.message : 'Impossible de charger la corbeille.');
      } finally {
        if (active) setArchivesLoading(false);
      }
    };
    void syncArchives();

    const isVercelHost =
      typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');
    if (isVercelHost || typeof EventSource === 'undefined') {
      return () => {
        active = false;
      };
    }

    const eventSource = new EventSource('/api/events/stream');
    const onDataChanged = (event: Event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data);
        if (data.resource === 'archives') void syncArchives();
      } catch {
        // Ignore malformed live-data messages; the next event or tab visit will retry.
      }
    };
    eventSource.addEventListener('DATA_CHANGED', onDataChanged);
    return () => {
      active = false;
      eventSource.removeEventListener('DATA_CHANGED', onDataChanged);
      eventSource.close();
    };
  }, [activeTab]);

  const isPrincipal = currentAdminRole === 'admin_principal';
  const hasPerm = (perm: AdminPermission): boolean =>
    isPrincipal || (currentAdminRole === 'admin_secondaire' && currentAdminPermissions.includes(perm));
  const canViewRealtime = hasPerm('view_realtime');

  useEffect(() => {
    if (
      activeTab === 'gestion' ||
      activeTab === 'roles' ||
      activeTab === 'audit' ||
      activeTab === 'funds' ||
      activeTab === 'subscriptions' ||
      activeTab === 'investors' ||
      activeTab === 'academy'
    ) {
      void syncSiteGestionDecisions();
    }
    if (activeTab === 'audit' || activeTab === 'dashboard') {
      void runSiteDiagnostics();
    }
  }, [activeTab, syncSiteGestionDecisions, runSiteDiagnostics]);

  // Synchronisation automatique Supabase Realtime + retour au premier plan / reconnexion réseau
  useEffect(() => {
    void syncSiteGestionDecisions();
    void runSiteDiagnostics();

    let lastRefreshAt = 0;
    const triggerAutoRefresh = (includeCatalog = false) => {
      const now = Date.now();
      if (now - lastRefreshAt < 2500) return;
      lastRefreshAt = now;
      void syncSiteGestionDecisions();
      void runSiteDiagnostics();
      if (includeCatalog && onRefreshProducts) {
        void onRefreshProducts();
      }
    };

    const unsubscribeRealtime = subscribeToSiteSupabaseRealtime({
      onProductsChange: () => triggerAutoRefresh(true),
      onBoutiquesChange: () => triggerAutoRefresh(true),
      onCoursesChange: () => triggerAutoRefresh(false),
      onAcademySettingsChange: () => triggerAutoRefresh(false),
      onAppContentsChange: () => triggerAutoRefresh(false),
      onStatusChange: (status) => {
        if (status === 'SUBSCRIBED') {
          setSiteRealtimeStatus('subscribed');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setSiteRealtimeStatus('error');
        }
      }
    });

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        triggerAutoRefresh(true);
      }
    };

    window.addEventListener('focus', handleResume);
    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      unsubscribeRealtime();
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [syncSiteGestionDecisions, runSiteDiagnostics, onRefreshProducts]);

  const allAdminTabs: Array<{
    id: 'dashboard' | 'realtime' | 'market' | 'academy' | 'content' | 'investors' | 'subscriptions' | 'funds' | 'roles' | 'gestion' | 'archives' | 'audit';
    label: string;
    shortLabel: string;
    group: 'pilotage' | 'catalogue' | 'finance' | 'securite';
    icon: string;
    visible: boolean;
  }> = [
    { id: 'dashboard', label: 'Tableau de Bord', shortLabel: 'Vue d’ensemble', group: 'pilotage', icon: 'dashboard', visible: true },
    { id: 'realtime', label: 'En Direct (Temps Réel)', shortLabel: 'Temps réel', group: 'pilotage', icon: 'sensors', visible: canViewRealtime },
    { id: 'market', label: 'Produits (3 Rayons)', shortLabel: 'Produits', group: 'catalogue', icon: 'inventory_2', visible: hasPerm('manage_products') || hasPerm('delete_products') },
    { id: 'academy', label: 'Académie & Formations', shortLabel: 'Académie', group: 'catalogue', icon: 'school', visible: hasPerm('manage_courses') || hasPerm('delete_courses') },
    { id: 'content', label: 'Boutiques & Médias', shortLabel: 'Boutiques & Médias', group: 'catalogue', icon: 'storefront', visible: hasPerm('manage_content') },
    {
      id: 'investors',
      label: 'Investisseurs & Messagerie',
      shortLabel: 'Investisseurs',
      group: 'finance',
      icon: 'forum',
      visible:
        hasPerm('manage_investors') ||
        hasPerm('manage_investors_password') ||
        hasPerm('manage_content') ||
        hasPerm('manage_subscriptions') ||
        hasPerm('view_investor_accounts') ||
        hasPerm('view_investments') ||
        hasPerm('approve_investments_payments') ||
        hasPerm('manage_profit_distributions')
    },
    {
      id: 'subscriptions',
      label: 'Projets & Souscriptions',
      shortLabel: 'Projets & Parts',
      group: 'finance',
      icon: 'verified_user',
      visible:
        hasPerm('manage_subscriptions') ||
        hasPerm('manage_operations') ||
        hasPerm('manage_content') ||
        hasPerm('view_investments') ||
        hasPerm('approve_investments_payments') ||
        hasPerm('manage_profit_distributions')
    },
    {
      id: 'funds',
      label: 'Dépôts & Retraits',
      shortLabel: 'Trésorerie',
      group: 'finance',
      icon: 'account_balance',
      visible:
        hasPerm('manage_funds') ||
        hasPerm('manage_wallet_adjust') ||
        hasPerm('view_investments') ||
        hasPerm('approve_investments_payments')
    },
    { id: 'roles', label: 'Rôles & Sécurité', shortLabel: 'Sécurité', group: 'securite', icon: 'key', visible: isPrincipal },
    { id: 'archives', label: 'Corbeille / Archives', shortLabel: 'Archives', group: 'securite', icon: 'delete', visible: isPrincipal || hasPerm('view_audit') },
    { id: 'audit', label: 'Audit général', shortLabel: 'Audit général', group: 'securite', icon: 'fact_check', visible: isPrincipal || hasPerm('view_audit') }
  ];
  const allowedAdminTabs = allAdminTabs.filter((tab) => tab.visible);
  const adminNavSections: Array<{ id: 'pilotage' | 'catalogue' | 'finance' | 'securite'; title: string }> = [
    { id: 'pilotage', title: 'Pilotage' },
    { id: 'catalogue', title: 'Catalogue & Médias' },
    { id: 'finance', title: 'Investissement & Trésorerie' },
    { id: 'securite', title: 'Contrôle & Sécurité' }
  ];

  useEffect(() => {
    if (activeTab === 'gestion') {
      setActiveTab('roles');
      return;
    }
    if (!allowedAdminTabs.some((tab) => tab.id === activeTab)) {
      setActiveTab('dashboard');
    }
  }, [activeTab, currentAdminRole, currentAdminPermissions]);

  // Real-Time Connected Users State (Real-time SSE & Presence Stream)
  interface LiveUserPresence {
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
    secondsAgo: number;
    durationMinutes: number;
  }

  const [liveUsers, setLiveUsers] = useState<LiveUserPresence[]>([]);
  const [presenceBreakdown, setPresenceBreakdown] = useState<{
    total: number;
    admins: number;
    investors: number;
    clients: number;
    visitors: number;
  }>({
    total: 0,
    admins: 0,
    investors: 0,
    clients: 0,
    visitors: 0
  });
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false);
  const [disconnectingSid, setDisconnectingSid] = useState<string | null>(null);

  // Synchronize connected users via SSE and backup polling (only if allowed)
  useEffect(() => {
    if (!canViewRealtime) {
      setLiveUsers([]);
      setRealtimeConnected(false);
      return;
    }

    let eventSource: EventSource | null = null;
    let pollInterval: any = null;

    const fetchSnapshot = () => {
      fetch('/api/presence/online-users', { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.sessions)) {
            setLiveUsers(data.sessions);
            if (data.breakdown) setPresenceBreakdown(data.breakdown);
            setRealtimeConnected(true);
          }
        })
        .catch(() => setRealtimeConnected(false));
    };

    fetchSnapshot();

    try {
      eventSource = new EventSource('/api/presence/stream');
      eventSource.onopen = () => {
        setRealtimeConnected(true);
      };
      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data && Array.isArray(data.sessions)) {
            setLiveUsers(data.sessions);
            if (data.breakdown) setPresenceBreakdown(data.breakdown);
            setRealtimeConnected(true);
          }
        } catch {}
      };
      eventSource.onerror = () => {
        setRealtimeConnected(false);
      };
    } catch {
      pollInterval = setInterval(fetchSnapshot, 4000);
    }

    pollInterval = setInterval(fetchSnapshot, 5000);

    return () => {
      if (eventSource) eventSource.close();
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [canViewRealtime]);

  const handleDisconnectSession = async (sessionId: string) => {
    if (!confirm("Voulez-vous forcer la déconnexion de cette session utilisateur ?")) return;
    setDisconnectingSid(sessionId);
    try {
      await fetch('/api/admin/disconnect-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId })
      });
      setLiveUsers((prev) => prev.filter((u) => u.sessionId !== sessionId));
    } catch {}
    setDisconnectingSid(null);
  };

  // Custom Admin Route edit state
  const [editingUrl, setEditingUrl] = useState(adminCustomUrl);
  const [urlMessage, setUrlMessage] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [isSavingAdminUrl, setIsSavingAdminUrl] = useState(false);
  const [masterPasswordInput, setMasterPasswordInput] = useState('');
  const [masterPasswordConfirm, setMasterPasswordConfirm] = useState('');
  const [masterPasswordMessage, setMasterPasswordMessage] = useState<string | null>(null);
  const [masterPasswordError, setMasterPasswordError] = useState<string | null>(null);
  const [isSavingMasterPassword, setIsSavingMasterPassword] = useState(false);

  // Diagnostic serveur e-mail (Gmail SMTP / OTP Mot de passe oublié)
  const [emailDiagnostic, setEmailDiagnostic] = useState<{
    configured: boolean;
    incomplete: boolean;
    provider: 'gmail-smtp' | null;
    code: string;
    missingFields: string[];
    senderEmail: string;
    senderName: string;
    senderSource: 'env' | 'default';
    errorMessage: string;
    lastDelivery: {
      ok: boolean;
      context: string;
      code?: string;
      statusCode?: number;
      messageId?: string;
      message: string;
      at: string;
    } | null;
  } | null>(null);
  const [emailDiagLoading, setEmailDiagLoading] = useState(false);
  const [emailDiagError, setEmailDiagError] = useState<string | null>(null);
  const [emailTestTo, setEmailTestTo] = useState('');
  const [emailTestLoading, setEmailTestLoading] = useState(false);
  const [emailTestResult, setEmailTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const loadEmailDiagnostic = async () => {
    setEmailDiagLoading(true);
    setEmailDiagError(null);
    try {
      const data = await adminApiFetch<{
        success?: boolean;
        error?: string;
        emailStatus?: {
          configured: boolean;
          incomplete: boolean;
          provider: 'gmail-smtp' | null;
          code: string;
          missingFields: string[];
          senderEmail: string;
          senderName: string;
          senderSource: 'env' | 'default';
          errorMessage: string;
          lastDelivery: {
            ok: boolean;
            context: string;
            code?: string;
            statusCode?: number;
            messageId?: string;
            message: string;
            at: string;
          } | null;
        };
      }>(withNoCacheParam('/api/admin/email-status'));
      if (!data?.success || !data?.emailStatus) {
        setEmailDiagError(data?.error || 'Impossible de vérifier l’état du service e-mail.');
        return;
      }
      setEmailDiagnostic(data.emailStatus);
    } catch (err) {
      setEmailDiagError(
        err instanceof AdminApiError
          ? err.message
          : 'Impossible de contacter le diagnostic e-mail du serveur.'
      );
    } finally {
      setEmailDiagLoading(false);
    }
  };

  const handleSendDiagnosticTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailTestLoading(true);
    setEmailTestResult(null);
    try {
      const res = await fetch(withNoCacheParam('/api/admin/email-test'), {
        method: 'POST',
        ...NO_CACHE_FETCH_INIT,
        headers: {
          ...NO_CACHE_FETCH_INIT.headers,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ to: emailTestTo.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setEmailTestResult({
          ok: false,
          message: data?.error || `Échec du test e-mail (HTTP ${res.status}).`
        });
      } else {
        setEmailTestResult({
          ok: true,
          message:
            data?.message ||
            `E-mail de test accepté par Gmail SMTP${data?.messageId ? ` (id : ${data.messageId})` : ''}.`
        });
      }
      void loadEmailDiagnostic();
    } catch (err) {
      setEmailTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Impossible de joindre le serveur pour le test e-mail.'
      });
    } finally {
      setEmailTestLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'roles' && isPrincipal) {
      void loadEmailDiagnostic();
    }
  }, [activeTab, isPrincipal]);

  // Official Domain Base URL edit state
  const [siteBaseUrlInput, setSiteBaseUrlInput] = useState(siteBaseUrl);
  const [seoMessage, setSeoMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setEditingUrl(adminCustomUrl);
  }, [adminCustomUrl]);

  useEffect(() => {
    setSiteBaseUrlInput(siteBaseUrl);
  }, [siteBaseUrl]);

  const [bizProfileDraft, setBizProfileDraft] = useState<BusinessProfileConfig>({
    ...EMPTY_BUSINESS_PROFILE,
    ...businessProfile
  });
  const [isSavingBizProfile, setIsSavingBizProfile] = useState(false);
  const [bizProfileMessage, setBizProfileMessage] = useState('');
  const [bizProfileError, setBizProfileError] = useState('');
  const [isBizProfileOpen, setIsBizProfileOpen] = useState(true);

  useEffect(() => {
    setBizProfileDraft({
      ...EMPTY_BUSINESS_PROFILE,
      ...businessProfile
    });
  }, [businessProfile]);

  const updateBizField = (field: keyof BusinessProfileConfig, value: string) => {
    setBizProfileDraft((prev) => ({ ...prev, [field]: value }));
    if (bizProfileError) setBizProfileError('');
    if (bizProfileMessage) setBizProfileMessage('');
  };

  const handleSaveBizProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveBusinessProfile) return;
    setBizProfileError('');
    setBizProfileMessage('');
    setIsSavingBizProfile(true);
    try {
      const payload: BusinessProfileConfig = {
        youtubeUrl: bizProfileDraft.youtubeUrl.trim(),
        facebookUrl: bizProfileDraft.facebookUrl.trim(),
        tiktokUrl: bizProfileDraft.tiktokUrl.trim(),
        whatsappNumber: bizProfileDraft.whatsappNumber.trim(),
        zone: bizProfileDraft.zone.trim(),
        openingHours: bizProfileDraft.openingHours.trim(),
        about: bizProfileDraft.about.trim(),
        howToOrder: bizProfileDraft.howToOrder.trim(),
        warrantyReturns: bizProfileDraft.warrantyReturns.trim(),
        faq: bizProfileDraft.faq.trim(),
        legalNotice: bizProfileDraft.legalNotice.trim()
      };
      const saved = await onSaveBusinessProfile(payload);
      if (saved) {
        setBizProfileDraft({ ...EMPTY_BUSINESS_PROFILE, ...saved });
      }
      setBizProfileMessage('Informations professionnelles et réseaux sociaux enregistrés et synchronisés.');
    } catch (err) {
      setBizProfileError(
        err instanceof Error ? err.message : 'Erreur lors de l’enregistrement des informations professionnelles.'
      );
    } finally {
      setIsSavingBizProfile(false);
    }
  };

  const handleClearAllBizProfile = () => {
    setBizProfileDraft({ ...EMPTY_BUSINESS_PROFILE });
    setBizProfileError('');
    setBizProfileMessage('Champs vidés dans le formulaire. Cliquez sur « Enregistrer les informations » pour appliquer et masquer sur le site et l’application.');
  };

  // Video URL edit state
  const [videoInput, setVideoInput] = useState(heroVideoUrl);
  const [videoMessage, setVideoMessage] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<{
    isUploading: boolean;
    isError?: boolean;
    target?: 'product' | 'course' | 'academy' | 'boutique' | 'media';
    code?: string;
    bucket?: string;
    message: string;
  }>({
    isUploading: false,
    message: ''
  });
  const uploadClearTimerRef = useRef<number | null>(null);
  const [videoUploadState, setVideoUploadState] = useState<{
    target: 'product' | 'course' | 'hero' | null;
    isUploading: boolean;
    progress: number;
    message: string;
    error: string | null;
  }>({
    target: null,
    isUploading: false,
    progress: 0,
    message: '',
    error: null
  });

  // Market add/edit form state
  const [isAddProdOpen, setIsAddProdOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [newProdName, setNewProdName] = useState('');
  const [newProdBrand, setNewProdBrand] = useState('');
  const [newProdCountryCode, setNewProdCountryCode] = useState('');
  const [newProdCountry, setNewProdCountry] = useState('');
  const [newProdFlag, setNewProdFlag] = useState('');
  const [newProdRef, setNewProdRef] = useState('');
  const [newProdDomain, setNewProdDomain] = useState<'electronique' | 'electrotechnique' | 'informatique'>('informatique');
  const [newProdSubGroup, setNewProdSubGroup] = useState<string>('ordinateurs');
  const [newProdCategoryAutoDetected, setNewProdCategoryAutoDetected] = useState<string | null>('Ordinateurs & Postes de Travail');
  const [newProdPrice, setNewProdPrice] = useState<number | ''>('');
  const [newProdOldPrice, setNewProdOldPrice] = useState<number | ''>('');
  const [newProdStock, setNewProdStock] = useState<number | ''>('');
  const [newProdStockStatus, setNewProdStockStatus] = useState<ProductStockStatus>('in_stock');
  const [productStockFilter, setProductStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock' | 'on_order'>('all');
  const [productDomainFilter, setProductDomainFilter] = useState<'all' | 'informatique' | 'electronique' | 'electrotechnique'>('all');
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [courseSearchQuery, setCourseSearchQuery] = useState('');
  const [courseDomainFilter, setCourseDomainFilter] = useState<'all' | 'informatique' | 'electronique' | 'electrotechnique'>('all');
  const [boutiqueSearchQuery, setBoutiqueSearchQuery] = useState('');
  const [investorSearchQuery, setInvestorSearchQuery] = useState('');
  const [projectSearchQuery, setProjectSearchQuery] = useState('');
  const [projectStatusFilter, setProjectStatusFilter] = useState<'all' | 'Ouvert' | 'Fermé' | 'Brouillon'>('all');
  const [fundSearchQuery, setFundSearchQuery] = useState('');

  const catalogDomainCounts = products.reduce(
    (acc, p) => {
      const domain = normalizeSiteProductCategory(p.category, p.domain);
      acc[domain] += 1;
      return acc;
    },
    { informatique: 0, electronique: 0, electrotechnique: 0 }
  );

  const [productChannelFilter, setProductChannelFilter] = useState<'all' | 'web_only' | 'app_only' | 'both'>('all');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [isBulkUpdatingVisibility, setIsBulkUpdatingVisibility] = useState(false);

  const catalogChannelCounts = products.reduce(
    (acc, p) => {
      const { showOnWeb, showOnApp } = resolveProductVisibility(p);
      acc.all += 1;
      if (showOnWeb && showOnApp) acc.both += 1;
      else if (showOnWeb && !showOnApp) acc.web_only += 1;
      else if (!showOnWeb && showOnApp) acc.app_only += 1;
      return acc;
    },
    { all: 0, web_only: 0, app_only: 0, both: 0 }
  );

  const filteredCatalogProducts = products.filter((p) => {
    const normalizedDomain = normalizeSiteProductCategory(p.category, p.domain);
    if (productDomainFilter !== 'all' && normalizedDomain !== productDomainFilter) return false;
    if (productChannelFilter !== 'all') {
      const { showOnWeb, showOnApp } = resolveProductVisibility(p);
      if (productChannelFilter === 'web_only' && !(showOnWeb && !showOnApp)) return false;
      if (productChannelFilter === 'app_only' && !(!showOnWeb && showOnApp)) return false;
      if (productChannelFilter === 'both' && !(showOnWeb && showOnApp)) return false;
    }
    if (productStockFilter !== 'all') {
      if ((productStockFilter as string) === 'featured' && !p.isFeaturedOnHome) return false;
      if ((productStockFilter as string) === 'flash' && !p.isFlashSale) return false;
      if ((productStockFilter as string) !== 'featured' && (productStockFilter as string) !== 'flash' && getProductStockStatus(p) !== productStockFilter) {
        return false;
      }
    }
    const q = productSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return [p.name, p.ref, p.brand, p.categoryLabel, normalizedDomain]
      .filter(Boolean)
      .some((field) => String(field).toLowerCase().includes(q));
  });
  const [newProdDesc, setNewProdDesc] = useState('');
  const [newProdSpecRows, setNewProdSpecRows] = useState<ProductSpecRow[]>([]);
  const [newProdDatasheetUrl, setNewProdDatasheetUrl] = useState('');
  const [datasheetUploadState, setDatasheetUploadState] = useState<{
    isUploading: boolean;
    progress: number;
    message: string;
    error: string | null;
  }>({ isUploading: false, progress: 0, message: '', error: null });
  const [newProdImage, setNewProdImage] = useState('');
  const [newProdHasRealPhoto, setNewProdHasRealPhoto] = useState(false);
  const [newProdVideoUrl, setNewProdVideoUrl] = useState('');
  const [newProdIsDraft, setNewProdIsDraft] = useState(false);
  const [newProdIsFeaturedOnHome, setNewProdIsFeaturedOnHome] = useState(false);
  const [newProdIsPromo, setNewProdIsPromo] = useState(false);
  const [newProdIsNew, setNewProdIsNew] = useState(false);
  const [newProdIsFlashSale, setNewProdIsFlashSale] = useState(false);
  const [newProdWhatsappNumber, setNewProdWhatsappNumber] = useState('');
  const [newProdWebCarousel, setNewProdWebCarousel] = useState(false);
  const [newProdWebSeenSection, setNewProdWebSeenSection] = useState(false);
  const [newProdWebDiscover, setNewProdWebDiscover] = useState(false);
  const [newProdWebFeatured, setNewProdWebFeatured] = useState(false);
  const [newProdWebMoreChoice, setNewProdWebMoreChoice] = useState(false);
  const [newProdAppFeatured, setNewProdAppFeatured] = useState(false);
  const [notifyUsersOnPublish, setNotifyUsersOnPublish] = useState(true);
  const effectiveSiteSupabaseConfigured =
    siteSupabaseConfigured ?? isSiteSupabaseConfigured();
  const [publishToMobile, setPublishToMobile] = useState(true);
  const [publishToWebsite, setPublishToWebsite] = useState(true);
  const [publishTargetError, setPublishTargetError] = useState<string | null>(null);
  const userTouchedWebsiteToggleRef = useRef(false);
  const activeEditCheckIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isAddProdOpen || !editingProductId || userTouchedWebsiteToggleRef.current) return;
    const currentProd = products.find((p) => p.id === editingProductId);
    if (!currentProd || typeof currentProd.show_on_web === 'boolean') return;
    const isSynced =
      Boolean(getProductPublicationDestinations(currentProd).website) ||
      isSiteProductSyncedLocally(currentProd);
    if (isSynced) {
      setPublishToWebsite(true);
    }
  }, [isAddProdOpen, editingProductId, products]);
  const [deleteProductTargetModal, setDeleteProductTargetModal] = useState<{
    isOpen: boolean;
    product: Product | null;
    deleteMobile: boolean;
    deleteWebsite: boolean;
    error: string | null;
    busy: boolean;
  }>({
    isOpen: false,
    product: null,
    deleteMobile: true,
    deleteWebsite: false,
    error: null,
    busy: false
  });

  // Product Preview modal before publish
  const [previewProduct, setPreviewProduct] = useState<Product | null>(null);
  const [isExportProductsOpen, setIsExportProductsOpen] = useState<boolean>(false);
  const [isImportCsvOpen, setIsImportCsvOpen] = useState<boolean>(false);
  const [csvImportFeedback, setCsvImportFeedback] = useState<string | null>(null);
  const [isOptimizingImages, setIsOptimizingImages] = useState<boolean>(false);
  const [imageOptimizationFeedback, setImageOptimizationFeedback] = useState<string | null>(null);

  // Course add/edit form state & enrollment management state
  const [isAddCourseOpen, setIsAddCourseOpen] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [academySectionTab, setAcademySectionTab] = useState<'courses' | 'enrollments' | 'hero'>('courses');
  const [courseFormTab, setCourseFormTab] = useState<'general' | 'modules' | 'cta' | 'publish'>('general');
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [newCourseDomain, setNewCourseDomain] = useState<'electronique' | 'electrotechnique' | 'informatique'>('informatique');
  const [newCourseCategory, setNewCourseCategory] = useState('');
  const [newCoursePrice, setNewCoursePrice] = useState<number | ''>('');
  const [newCourseIsFree, setNewCourseIsFree] = useState(false);
  const [newCourseLevel, setNewCourseLevel] = useState('');
  const [newCourseDuration, setNewCourseDuration] = useState('');
  const [newCourseCoursesCount, setNewCourseCoursesCount] = useState<number | ''>('');
  const [newCourseImageUrl, setNewCourseImageUrl] = useState('');
  const [courseImageError, setCourseImageError] = useState<string | null>(null);
  const [newCourseAccessUrl, setNewCourseAccessUrl] = useState('');
  const [newCourseStatus, setNewCourseStatus] = useState<'published' | 'draft' | 'suspended' | 'archived'>('published');
  const [newCourseSummary, setNewCourseSummary] = useState('');
  const [newCourseDesc, setNewCourseDesc] = useState('');
  const [newCourseCurrency, setNewCourseCurrency] = useState('FCFA');
  const [newCoursePrerequisites, setNewCoursePrerequisites] = useState<string[]>([]);
  const [newCourseDeliverables, setNewCourseDeliverables] = useState<string[]>([]);
  const [newCourseDisplayOrder, setNewCourseDisplayOrder] = useState<number | ''>('');
  const [newCourseIsActive, setNewCourseIsActive] = useState(true);
  const [newCourseCta, setNewCourseCta] = useState<AcademyButtonConfig>({
    enabled: false,
    label: 'S’inscrire',
    actionType: 'enroll',
    targetUrl: '',
    whatsappNumber: '+22667314605',
    whatsappMessage: ''
  });
  const [newCoursePdfUrl, setNewCoursePdfUrl] = useState('');
  const [newCoursePdfTitle, setNewCoursePdfTitle] = useState('');
  const [newCourseVideoUrl, setNewCourseVideoUrl] = useState('');
  const [newCourseModules, setNewCourseModules] = useState<CourseModule[]>([]);
  const [academyActionFeedback, setAcademyActionFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isReorderingCourses, setIsReorderingCourses] = useState(false);
  const [notifyCourseOnPublish, setNotifyCourseOnPublish] = useState(false);
  const [coursePublishMobile, setCoursePublishMobile] = useState(true);
  const [coursePublishWebsite, setCoursePublishWebsite] = useState(false);
  const [courseTargetError, setCourseTargetError] = useState<string | null>(null);
  const [isSavingCourse, setIsSavingCourse] = useState(false);
  const [courseEnrollFilter, setCourseEnrollFilter] = useState<'all' | 'En attente' | 'Confirmé' | 'Refusé'>('all');
  const [processingCourseEnrollIds, setProcessingCourseEnrollIds] = useState<Record<string, boolean>>({});
  const [rejectingEnrollment, setRejectingEnrollment] = useState<CourseEnrollment | null>(null);
  const [rejectEnrollmentReason, setRejectEnrollmentReason] = useState('');

  // Boutiques add/edit & destination state
  const [isBoutiqueFormOpen, setIsBoutiqueFormOpen] = useState(false);
  const [editingBoutiqueId, setEditingBoutiqueId] = useState<string | null>(null);
  const [boutiqueNameInput, setBoutiqueNameInput] = useState('');
  const [boutiqueCategoryInput, setBoutiqueCategoryInput] = useState<'electronique' | 'electrotechnique' | 'informatique'>('electronique');
  const [boutiqueLocationInput, setBoutiqueLocationInput] = useState('Ouagadougou');
  const [boutiqueFlagInput, setBoutiqueFlagInput] = useState('🇧🇫');
  const [boutiqueCountryInput, setBoutiqueCountryInput] = useState('Burkina Faso');
  const [boutiqueCountryCodeInput, setBoutiqueCountryCodeInput] = useState('BF');
  const [boutiqueActivitiesInput, setBoutiqueActivitiesInput] = useState('');
  const [boutiquePhoneInput, setBoutiquePhoneInput] = useState('');
  const [boutiqueLogoInput, setBoutiqueLogoInput] = useState('');
  const [boutiqueStatusInput, setBoutiqueStatusInput] = useState<'Actif' | 'Inactif'>('Actif');
  const [boutiquePublishMobile, setBoutiquePublishMobile] = useState(true);
  const [boutiquePublishWebsite, setBoutiquePublishWebsite] = useState(false);
  const [boutiqueFormError, setBoutiqueFormError] = useState<string | null>(null);
  const [isSavingBoutique, setIsSavingBoutique] = useState(false);

  // Generic destination-aware delete modal for Boutiques, Courses, Operations, Activities, Documents
  const [deleteEntityModal, setDeleteEntityModal] = useState<{
    isOpen: boolean;
    title: string;
    itemName: string;
    itemMeta?: string;
    badgeLabel: string;
    deleteMobile: boolean;
    deleteWebsite: boolean;
    error: string | null;
    busy: boolean;
    onConfirm: (targets: PublishDestinationSelection) => Promise<void>;
  }>({
    isOpen: false,
    title: '',
    itemName: '',
    itemMeta: '',
    badgeLabel: 'Mobile',
    deleteMobile: true,
    deleteWebsite: false,
    error: null,
    busy: false,
    onConfirm: async () => {}
  });

  // Investor Chat Admin Message state & Custom Written Orders state
  const [adminChatText, setAdminChatText] = useState('');
  const [adminChatBroadcastEmail, setAdminChatBroadcastEmail] = useState(false);
  const [adminChatStatusMsg, setAdminChatStatusMsg] = useState<string | null>(null);
  const [isSendingAdminChat, setIsSendingAdminChat] = useState(false);
  const [adminChatError, setAdminChatError] = useState<string | null>(null);
  const [announcementCategory, setAnnouncementCategory] = useState<'annonce' | 'conditions_generales' | 'clauses_investisseurs'>('annonce');
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementMessage, setAnnouncementMessage] = useState('');
  const [isPublishingAnnouncement, setIsPublishingAnnouncement] = useState(false);
  const [announcementFeedback, setAnnouncementFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [customOrderFilter, setCustomOrderFilter] = useState<'all' | CustomOrderRecord['status']>('all');
  const [updatingCustomOrderId, setUpdatingCustomOrderId] = useState<string | null>(null);

  // Total reset is authorized by the active administrator session.
  const [isTotalResetModalOpen, setIsTotalResetModalOpen] = useState(false);
  const [resetConfirmedCheckbox, setResetConfirmedCheckbox] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null);

  // Editing Secondary Admin Password Modal
  const [editingSecondaryAdminPass, setEditingSecondaryAdminPass] = useState<{
    user: AdminUser;
    newPass: string;
    confirmPass?: string;
    showPass?: boolean;
    error?: string | null;
    busy?: boolean;
  } | null>(null);

  // Confirmation modal state
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void | Promise<void>;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });
  const [confirmModalBusy, setConfirmModalBusy] = useState(false);
  const [adminPurgeFeedback, setAdminPurgeFeedback] = useState<string | null>(null);
  const [groupModalFeedback, setGroupModalFeedback] = useState<string | null>(null);

  // Profit Distribution Modal State
  const [isDistributeModalOpen, setIsDistributeModalOpen] = useState(false);
  const [distSector, setDistSector] = useState<BoutiqueSector>('Électronique');
  const [distOperationId, setDistOperationId] = useState<string>('');
  const [distPeriod, setDistPeriod] = useState('3ème Trimestre 2026');
  const [distProjectName, setDistProjectName] = useState('');
  const [distAmount, setDistAmount] = useState<number>(70000);
  const [distCompanyAmount, setDistCompanyAmount] = useState<number>(25000);
  const [distPromoBonusAmount, setDistPromoBonusAmount] = useState<number>(5000);
  const [distTotalProfit, setDistTotalProfit] = useState<number>(100000);
  const [distInvestorsPercent, setDistInvestorsPercent] = useState<number>(70);
  const [distCompanyPercent, setDistCompanyPercent] = useState<number>(25);
  const [distPromoBonusPercent, setDistPromoBonusPercent] = useState<number>(5);
  const [distMode, setDistMode] = useState<'prorata_parts' | 'egalitaire_manuel'>('prorata_parts');
  const [distNotes, setDistNotes] = useState('Distribution directe des bénéfices validés');
  const [isDistributingProfit, setIsDistributingProfit] = useState(false);
  const [profitDistIdempotencyKey, setProfitDistIdempotencyKey] = useState<string>('');
  const [profitDistError, setProfitDistError] = useState<string | null>(null);

  // Per-item anti-double-click action locks
  const [processingSubIds, setProcessingSubIds] = useState<Record<string, boolean>>({});
  const [processingFundIds, setProcessingFundIds] = useState<Record<string, boolean>>({});
  const [closingOperationIds, setClosingOperationIds] = useState<Record<string, boolean>>({});

  // Custom Category / Group Creation State
  const [isAddGroupModalOpen, setIsAddGroupModalOpen] = useState(false);
  const [newGroupDomain, setNewGroupDomain] = useState<'electronique' | 'electrotechnique' | 'informatique'>('electronique');
  const [newGroupLabel, setNewGroupLabel] = useState('');

  // Fund Requests Management State
  const [fundFilterStatus, setFundFilterStatus] = useState<'all' | 'En attente' | 'En cours de traitement' | 'Confirmé' | 'Refusé'>('all');
  const [fundFilterType, setFundFilterType] = useState<'all' | 'depot' | 'retrait'>('all');
  const [rejectingFundReq, setRejectingFundReq] = useState<FundOperationRequest | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');

  // Investor Activities & Documents states
  const [isAddActivityOpen, setIsAddActivityOpen] = useState(false);
  const [newActivityTitle, setNewActivityTitle] = useState('');
  const [newActivityDesc, setNewActivityDesc] = useState('');
  const [newActivitySector, setNewActivitySector] = useState('Électronique & IoT');
  const [newActivityBadge, setNewActivityBadge] = useState('Production Active');
  const [newActivityImage, setNewActivityImage] = useState('');
  const [newActivityDate, setNewActivityDate] = useState('Octobre 2026');
  const [activityPublishMobile, setActivityPublishMobile] = useState(true);
  const [activityPublishWebsite, setActivityPublishWebsite] = useState(false);
  const [activityFormError, setActivityFormError] = useState<string | null>(null);
  const [isSavingActivity, setIsSavingActivity] = useState(false);

  const [isAddDocOpen, setIsAddDocOpen] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocDesc, setNewDocDesc] = useState('');
  const [newDocFormat, setNewDocFormat] = useState('PDF Juridique (Certifié)');
  const [newDocSize, setNewDocSize] = useState('178 Ko');
  const [newDocUrl, setNewDocUrl] = useState('');
  const [docPublishMobile, setDocPublishMobile] = useState(true);
  const [docPublishWebsite, setDocPublishWebsite] = useState(false);
  const [docFormError, setDocFormError] = useState<string | null>(null);
  const [isSavingDoc, setIsSavingDoc] = useState(false);

  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [secondaryAdminPermissions, setSecondaryAdminPermissions] = useState<AdminPermission[]>([]);
  const [savingAdminPermId, setSavingAdminPermId] = useState<string | null>(null);
  const [adminPermFeedback, setAdminPermFeedback] = useState<string | null>(null);
  const [adminPermDrafts, setAdminPermDrafts] = useState<Record<string, AdminPermission[]>>({});
  const [expandedPermAdminId, setExpandedPermAdminId] = useState<string | null>(null);

  // Sync admin users from backend API (Principal Admin only)
  useEffect(() => {
    localStorage.removeItem('electromen_admin_users');
    if (!isPrincipal) {
      setAdminUsers([]);
      return;
    }
    let active = true;
    const refreshAdmins = () => {
      fetch('/api/admin/users', { credentials: 'same-origin', cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (active && Array.isArray(data)) {
            setAdminUsers(data);
          }
        })
        .catch(() => {});
    };
    refreshAdmins();

    const eventSource = new EventSource('/api/events/stream');
    const onDataChanged = (event: Event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data);
        if (data.resource === 'admins') refreshAdmins();
      } catch {}
    };
    eventSource.addEventListener('DATA_CHANGED', onDataChanged);
    return () => {
      active = false;
      eventSource.removeEventListener('DATA_CHANGED', onDataChanged);
      eventSource.close();
    };
  }, [isPrincipal]);

  // Synchronize selected operation & idempotency key when Profit Distribution modal opens or sector changes
  const openProfitDistributionModal = () => {
    const firstMatchingOp =
      projects.find((p) => (p.sector || p.category) === distSector) || projects[0];
    if (firstMatchingOp) {
      const opSector = ((firstMatchingOp.sector || firstMatchingOp.category) as BoutiqueSector) || distSector;
      if (['Électronique', 'Électrotechnique', 'Informatique'].includes(opSector)) {
        setDistSector(opSector);
      }
      setDistOperationId(firstMatchingOp.id);
      setDistProjectName(firstMatchingOp.title);
    } else {
      setDistOperationId('');
      setDistProjectName('');
    }
    setProfitDistIdempotencyKey(`dist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setProfitDistError(null);
    setIsDistributeModalOpen(true);
  };

  // Video Master Controls for Administrator
  const heroVideoRef = useRef<HTMLVideoElement | null>(null);

  const parseVideoSource = (rawUrl?: string): {
    isEmbed: boolean;
    youtubeId?: string;
    isShorts?: boolean;
    embedUrl?: string;
    cleanUrl: string;
  } => {
    const url = (rawUrl || '').trim();
    if (
      !url ||
      url.includes('BigBuckBunny') ||
      url.includes('commondatastorage.googleapis.com') ||
      url.includes('mixkit.co') ||
      url.includes('electromen-hero.mp4')
    ) {
      return { isEmbed: false, cleanUrl: '' };
    }
    const youtubeId = extractYouTubeVideoId(url);
    if (youtubeId) {
      return {
        isEmbed: true,
        youtubeId,
        isShorts: isYouTubeShortsUrl(url),
        cleanUrl: url
      };
    }
    const vimeoMatch = url.match(/vimeo\.com\/(?:channels\/(?:\w+\/)?|groups\/([^\/]*)\/videos\/|album\/(\d+)\/video\/|video\/|)(\d+)/i);
    if (vimeoMatch && vimeoMatch[3]) {
      return {
        isEmbed: true,
        embedUrl: `https://player.vimeo.com/video/${vimeoMatch[3]}?autoplay=1&muted=1&loop=1`,
        cleanUrl: url
      };
    }
    return { isEmbed: false, cleanUrl: url };
  };

  const [isHeroPlaying, setIsHeroPlaying] = useState(true);
  const [isHeroMuted, setIsHeroMuted] = useState(true);
  const [heroVolume, setHeroVolume] = useState(0.8);

  const toggleHeroPlay = () => {
    if (heroVideoRef.current) {
      if (heroVideoRef.current.paused) {
        heroVideoRef.current.play();
        setIsHeroPlaying(true);
      } else {
        heroVideoRef.current.pause();
        setIsHeroPlaying(false);
      }
    }
  };

  const toggleHeroMute = () => {
    if (heroVideoRef.current) {
      heroVideoRef.current.muted = !heroVideoRef.current.muted;
      setIsHeroMuted(heroVideoRef.current.muted);
    }
  };

  const handleHeroVolumeChange = (vol: number) => {
    setHeroVolume(vol);
    if (heroVideoRef.current) {
      heroVideoRef.current.volume = vol;
      if (vol > 0 && heroVideoRef.current.muted) {
        heroVideoRef.current.muted = false;
        setIsHeroMuted(false);
      }
    }
  };

  // Funding Operations (Projets d'Investissement) creation & publication state
  const [isAddProjectOpen, setIsAddProjectOpen] = useState(false);
  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjCategory, setNewProjCategory] = useState<'Électronique' | 'Électrotechnique' | 'Informatique'>('Électronique');
  const [newProjObjective, setNewProjObjective] = useState('');
  const [newProjTarget, setNewProjTarget] = useState<number>(10000000);
  const [newProjDuration, setNewProjDuration] = useState('12 Mois');
  const [newProjYield, setNewProjYield] = useState('15% à 18%');
  const [newProjDistribution, setNewProjDistribution] = useState('Trimestrielle');
  const [newProjSharePrice, setNewProjSharePrice] = useState<number>(0);
  const [newProjAvailableShares, setNewProjAvailableShares] = useState<number>(0);
  const [newProjStatus, setNewProjStatus] = useState<'Ouvert' | 'Brouillon'>('Ouvert');
  const [newProjConditions, setNewProjConditions] = useState('Conditions définies spécifiquement pour cette opération.');
  const [newProjOfferTitle, setNewProjOfferTitle] = useState('Parts Ordinaires Standard');
  const [newProjOfferDesc, setNewProjOfferDesc] = useState('Souscription ouverte avec attribution directe de parts certifiées.');
  const [newProjClauseText, setNewProjClauseText] = useState('');
  const [newProjClausePdfUrl, setNewProjClausePdfUrl] = useState('');
  const [newProjClausePdfName, setNewProjClausePdfName] = useState('');
  const [newProjClauseUploading, setNewProjClauseUploading] = useState(false);
  const [newProjClauseError, setNewProjClauseError] = useState<string | null>(null);
  const [projPublishMobile, setProjPublishMobile] = useState(true);
  const [projPublishWebsite, setProjPublishWebsite] = useState(false);
  const [projTargetError, setProjTargetError] = useState<string | null>(null);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [editingOperation, setEditingOperation] = useState<{
    id: string;
    sharePrice: string;
    availableShares: string;
    contractClauseText: string;
    contractClausePdfUrl: string;
    contractClausePdfName: string;
    publishMobile: boolean;
    publishWebsite: boolean;
    uploadingPdf?: boolean;
    saving?: boolean;
    error?: string | null;
  } | null>(null);
  const [investorProvisioningMode, setInvestorProvisioningMode] = useState<'existing' | 'new'>('existing');
  const [newInvestor, setNewInvestor] = useState({
    email: '',
    password: '',
    passwordConfirm: '',
    lastName: '',
    firstName: '',
    phone: '',
    totalInvested: '0',
    sharesCount: '0',
    dividendsEarned: '0'
  });
  const [investorCreateError, setInvestorCreateError] = useState<string | null>(null);
  const [investorCreateMessage, setInvestorCreateMessage] = useState<string | null>(null);
  const [isCreatingInvestor, setIsCreatingInvestor] = useState(false);
  const [expandedInvestorId, setExpandedInvestorId] = useState<string | null>(null);
  const [investorDetail, setInvestorDetail] = useState<{ investor: RegisteredInvestor; subscriptions: ShareSubscription[] } | null>(null);
  const [investorDetailLoading, setInvestorDetailLoading] = useState(false);
  const [investorDetailError, setInvestorDetailError] = useState<string | null>(null);
  const [investorDossierTab, setInvestorDossierTab] = useState<'identity' | 'kyc' | 'operations' | 'history'>('identity');
  const [investorSectionTab, setInvestorSectionTab] = useState<'accounts' | 'communications' | 'custom_orders'>('accounts');
  const [isCreateInvestorOpen, setIsCreateInvestorOpen] = useState(false);
  const [dossierHistoryQuery, setDossierHistoryQuery] = useState('');
  const [investorEdit, setInvestorEdit] = useState<RegisteredInvestor | null>(null);
  const [investorEditError, setInvestorEditError] = useState<string | null>(null);
  const [investorEditMessage, setInvestorEditMessage] = useState<string | null>(null);
  const [investorResetPassword, setInvestorResetPassword] = useState('');
  const [investorPasswordError, setInvestorPasswordError] = useState<string | null>(null);
  const [investorPasswordMessage, setInvestorPasswordMessage] = useState<string | null>(null);
  const [investorManagementLoading, setInvestorManagementLoading] = useState(false);
  const [editingInvestorSubscription, setEditingInvestorSubscription] = useState<ShareSubscription | null>(null);
  const [subscriptionEditError, setSubscriptionEditError] = useState<string | null>(null);
  const [subscriptionEditMessage, setSubscriptionEditMessage] = useState<string | null>(null);
  const [sessionTemporaryPasswords, setSessionTemporaryPasswords] = useState<Record<string, { password: string; updatedAt: string }>>({});
  const [revealedTempPasswordKeys, setRevealedTempPasswordKeys] = useState<Record<string, boolean>>({});
  const [investorDossierPasswords, setInvestorDossierPasswords] = useState<
    Record<string, { currentPassword: string | null; loading: boolean; error?: string }>
  >({});
  const [revealedDossierPasswordIds, setRevealedDossierPasswordIds] = useState<Record<string, boolean>>({});
  const [showNewInvestorPassword, setShowNewInvestorPassword] = useState(false);
  const [showNewInvestorPasswordConfirm, setShowNewInvestorPasswordConfirm] = useState(false);
  const [newInvestorPasswordError, setNewInvestorPasswordError] = useState<string | null>(null);
  const [showResetInvestorPassword, setShowResetInvestorPassword] = useState(false);
  const [newInvestorAllocations, setNewInvestorAllocations] = useState<ShareAllocation[]>([]);
  const [allocationsTouched, setAllocationsTouched] = useState(false);
  const [archives, setArchives] = useState<AdminArchive[]>([]);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveTypeFilter, setArchiveTypeFilter] = useState<string>('all');
  const [busyArchiveId, setBusyArchiveId] = useState<string | null>(null);
  const [isEmptyingTrash, setIsEmptyingTrash] = useState(false);
  const [pendingTrashConfirm, setPendingTrashConfirm] = useState<
    | { mode: 'single'; archive: AdminArchive }
    | { mode: 'empty'; count: number }
    | null
  >(null);

  const generateProvisionalPassword = (): string => {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    const specials = '!@#$%&*?';
    const all = `${upper}${lower}${digits}${specials}`;
    const pick = (pool: string, rand: number) => pool[rand % pool.length];

    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const randomValues = new Uint32Array(24);
      crypto.getRandomValues(randomValues);
      const chars = [
        pick(upper, randomValues[0]),
        pick(lower, randomValues[1]),
        pick(digits, randomValues[2]),
        pick(specials, randomValues[3])
      ];
      for (let i = 4; i < 12; i += 1) {
        chars.push(pick(all, randomValues[i]));
      }
      for (let i = chars.length - 1; i > 0; i -= 1) {
        const j = randomValues[12 + i] % (i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
      }
      return chars.join('');
    }
    return `Elm!${Math.floor(1000 + Math.random() * 9000)}aB`;
  };

  const uploadClausePdfFile = async (file: File): Promise<{ url: string; name: string }> => {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      throw new Error('Veuillez sélectionner uniquement un document au format PDF (.pdf).');
    }
    const maxPdfBytes = 12 * 1024 * 1024;
    if (file.size <= 0 || file.size > maxPdfBytes) {
      throw new Error('Le fichier PDF de la clause doit faire au maximum 12 Mo.');
    }
    const fileBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') {
          reject(new Error('Impossible de lire le fichier PDF sélectionné.'));
          return;
        }
        resolve(reader.result);
      };
      reader.onerror = () => reject(new Error('Lecture du fichier PDF impossible.'));
      reader.readAsDataURL(file);
    });
    const res = await fetch('/api/upload', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileBase64, mimeType: 'application/pdf' })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success || typeof data.url !== 'string') {
      throw new Error(data.error || 'Échec du téléversement du PDF de la clause.');
    }
    return { url: data.url, name: file.name };
  };

  const validatePublishTargets = (targets: PublishDestinationSelection): string | null => {
    if (!targets.mobile && !targets.website) {
      return 'Veuillez sélectionner au moins une destination de publication (Application mobile et/ou Site officiel).';
    }
    if (targets.website && !effectiveSiteSupabaseConfigured) {
      return 'Le client siteSupabase du Site officiel n’est pas configuré (variables VITE_SITE_SUPABASE_URL et VITE_SITE_SUPABASE_ANON_KEY manquantes).';
    }
    return null;
  };

  const renderPublicationBadge = (item?: PublicationDestinationFlags | null) => {
    const badge = getPublicationBadge(item);
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 whitespace-nowrap ${
          badge.label === 'Mobile + Site web'
            ? 'bg-[#FCEAA7]/70 text-[#4A3100] border-[#D4AF37]'
            : badge.label === 'Site web'
            ? 'bg-[#FBF7EC] text-[#7A5403] border-[#E5D29A]'
            : 'bg-white text-slate-700 border-[#E6DEC8]'
        }`}
        title={`Publié sur : ${badge.label}`}
      >
        <span className="material-symbols-outlined text-[11px]">
          {badge.label === 'Mobile + Site web'
            ? 'devices'
            : badge.label === 'Site web'
            ? 'language'
            : 'smartphone'}
        </span>
        <span>{badge.label}</span>
      </span>
    );
  };

  const renderDestinationSelector = ({
    mobile,
    website,
    onChangeMobile,
    onChangeWebsite,
    error,
    subtitle = 'Choisissez manuellement sur quelle(s) base(s) publier ou mettre à jour cet élément.'
  }: {
    mobile: boolean;
    website: boolean;
    onChangeMobile: (checked: boolean) => void;
    onChangeWebsite: (checked: boolean) => void;
    error: string | null;
    subtitle?: string;
  }) => (
    <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <label className="text-xs text-slate-900 font-bold flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[#8A6304] text-base">hub</span>
            <span>Destination de publication *</span>
          </label>
          <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        <span
          className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${
            effectiveSiteSupabaseConfigured
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-amber-50 text-amber-800 border-amber-200'
          }`}
        >
          {effectiveSiteSupabaseConfigured
            ? 'siteSupabase connecté'
            : 'siteSupabase non configuré'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label
          className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
            mobile
              ? 'bg-[#FBF7EC] border-[#C59B27] ring-1 ring-[#D4AF37]/25 text-slate-900'
              : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:border-slate-300'
          }`}
        >
          <input
            type="checkbox"
            checked={mobile}
            onChange={(e) => onChangeMobile(e.target.checked)}
            className="mt-0.5 rounded accent-[#9E7308] text-[#8A6304] focus:ring-0"
          />
          <div className="min-w-0">
            <span className="block text-xs font-bold text-slate-900">
              Application mobile (base principale Supabase)
            </span>
            <span className="block text-[10px] text-slate-500 mt-0.5">
              Base principale de l’application mobile ELECTRO-MEN.
            </span>
          </div>
        </label>

        <label
          className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
            website
              ? 'bg-[#FBF7EC] border-[#C59B27] ring-1 ring-[#D4AF37]/25 text-slate-900'
              : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:border-slate-300'
          }`}
        >
          <input
            type="checkbox"
            checked={website}
            onChange={(e) => onChangeWebsite(e.target.checked)}
            className="mt-0.5 rounded accent-[#9E7308] text-[#8A6304] focus:ring-0"
          />
          <div className="min-w-0">
            <span
              className={`block text-xs font-bold ${
                website ? 'text-[#7A5403]' : 'text-slate-900'
              }`}
            >
              Site officiel (base secondaire siteSupabase)
            </span>
            <span className="block text-[10px] text-slate-500 mt-0.5">
              Base dédiée au site vitrine officiel (VITE_SITE_SUPABASE_*).
            </span>
          </div>
        </label>
      </div>

      {error && (
        <div
          role="alert"
          className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold flex items-center gap-1.5"
        >
          <span className="material-symbols-outlined text-sm shrink-0">error</span>
          <span>{error}</span>
        </div>
      )}
    </div>
  );

  const handleCreateAndPublishOperation = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewProjClauseError(null);
    setProjTargetError(null);
    if (!hasPerm('manage_operations')) {
      alert('Action restreinte : Vous ne disposez pas du droit de gestion des opérations.');
      return;
    }
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setProjTargetError('Mode hors ligne : la création ou publication d’une opération nécessite une connexion Internet.');
      return;
    }
    const targetError = validatePublishTargets({
      mobile: projPublishMobile,
      website: projPublishWebsite
    });
    if (targetError) {
      setProjTargetError(targetError);
      return;
    }
    if (!newProjTitle.trim()) {
      alert("Veuillez saisir le titre de l'opération de financement.");
      return;
    }
    if (!Number.isSafeInteger(newProjSharePrice) || newProjSharePrice <= 0) {
      alert('Veuillez définir un prix unitaire valide pour cette opération.');
      return;
    }
    if (!Number.isSafeInteger(newProjAvailableShares) || newProjAvailableShares < 1) {
      alert('Veuillez définir un nombre de parts disponibles supérieur à zéro.');
      return;
    }
    const trimmedClauseText = newProjClauseText.trim();
    const trimmedClausePdfUrl = newProjClausePdfUrl.trim();
    if (!trimmedClauseText && !trimmedClausePdfUrl) {
      setNewProjClauseError(
        "La clause du contrat d'investissement est obligatoire (saisissez le texte intégral de la clause et/ou importez le PDF officiel)."
      );
      return;
    }
    const opLengthCheck = validateOperationFieldLengths({
      title: newProjTitle.trim(),
      category: newProjCategory,
      sector: newProjCategory,
      description: newProjObjective.trim() || `Opération de financement pour ${newProjTitle.trim()}`,
      objective: newProjObjective.trim() || `Financement participatif d'équipements et stocks industriels pour ${newProjTitle.trim()}`,
      yield: newProjYield.trim() || '15% à 18%',
      duration: newProjDuration.trim() || '12 Mois',
      distribution: newProjDistribution || 'Trimestrielle',
      conditions: newProjConditions.trim(),
      contractClauseText: trimmedClauseText,
      contractClausePdfName: newProjClausePdfName.trim()
    });
    if (!opLengthCheck.isValid) {
      alert(opLengthCheck.error || "Certains champs de l'opération dépassent la longueur maximale autorisée.");
      return;
    }

    const opId = `op-${Date.now()}`;
    const isPub = newProjStatus === 'Ouvert';
    const price = Number(newProjSharePrice);
    const clauseUpdatedAt = new Date().toISOString();

    const defaultOffer: InvestmentOffer = {
      id: `off-${Date.now()}-std`,
      ref: `OFF-${Date.now().toString().slice(-4)}`,
      title: newProjOfferTitle.trim() || `Parts Ordinaires - ${newProjTitle.trim()}`,
      category: `${newProjCategory} • Souscription Directe`,
      sharePrice: price,
      yield: newProjYield.trim() || '15% à 18%',
      yieldType: 'Dividendes directs',
      duration: newProjDuration.trim() || '12 Mois',
      risk: 'Faible (Garanti par stock actif)',
      description: newProjOfferDesc.trim() || `Souscription standard à l'opération ${newProjTitle.trim()}`,
      isOpen: isPub,
      isPublished: isPub,
      minShares: 1,
      maxShares: newProjAvailableShares,
      status: isPub ? 'Ouverte' : 'Brouillon',
      ...(trimmedClauseText ? { contractClauseText: trimmedClauseText } : {}),
      ...(trimmedClausePdfUrl ? { contractClausePdfUrl: trimmedClausePdfUrl } : {}),
      ...(newProjClausePdfName.trim() ? { contractClausePdfName: newProjClausePdfName.trim() } : {})
    };

    const selectedTargets: PublishDestinationSelection = {
      mobile: projPublishMobile,
      website: projPublishWebsite
    };

    const newProject: InvestmentProject = {
      id: opId,
      ref: `OP-${Date.now().toString().slice(-4)}`,
      title: newProjTitle.trim(),
      category: newProjCategory,
      sector: newProjCategory,
      categoryStyle: newProjCategory === 'Électronique' ? 'gold' : newProjCategory === 'Électrotechnique' ? 'cyan' : 'neutral',
      description: newProjObjective.trim() || `Opération de financement pour ${newProjTitle.trim()}`,
      objective: newProjObjective.trim() || `Financement participatif d'équipements et stocks industriels pour ${newProjTitle.trim()}`,
      conditions: newProjConditions.trim(),
      contractClauseText: trimmedClauseText,
      ...(trimmedClausePdfUrl ? { contractClausePdfUrl: trimmedClausePdfUrl } : {}),
      ...(newProjClausePdfName.trim() ? { contractClausePdfName: newProjClausePdfName.trim() } : {}),
      contractClauseUpdatedAt: clauseUpdatedAt,
      targetAmount: Number(newProjTarget) || 10000000,
      collectedAmount: 0,
      percent: 0,
      yield: newProjYield.trim() || '15% à 18%',
      yieldType: 'Dividendes directs annuels',
      duration: newProjDuration.trim() || '12 Mois',
      risk: 'Faible',
      riskColor: 'emerald',
      distribution: newProjDistribution || 'Trimestrielle',
      investorsCount: 0,
      cycleNumber: 1,
      status: isPub ? 'published' : 'draft',
      offerStatus: newProjStatus,
      isPublished: isPub,
      sharePrice: price,
      availableShares: newProjAvailableShares,
      subscribedShares: 0,
      openDate: new Date().toLocaleDateString('fr-FR'),
      offers: [defaultOffer],
      publishedOnMobile: selectedTargets.mobile,
      publishedOnWebsite: selectedTargets.website
    };

    setIsSavingProject(true);
    try {
      if (onAddProject) {
        await Promise.resolve(onAddProject(newProject, selectedTargets));
      }

      const destLabel = getPublicationBadge(newProject).label;
      onAddAuditLog({
        author: currentAdminName,
        date: new Date().toLocaleString('fr-FR'),
        actionType: 'create_operation',
        description: `Création et ${isPub ? 'publication officielle' : 'enregistrement en brouillon'} de l'opération "${newProjTitle.trim()}" [${destLabel}] (Cible: ${Number(newProjTarget).toLocaleString('fr-FR')} FCFA)`,
        entityType: 'subscription'
      });

      setNewProjTitle('');
      setNewProjObjective('');
      setNewProjTarget(10000000);
      setNewProjDuration('12 Mois');
      setNewProjYield('15% à 18%');
      setNewProjSharePrice(0);
      setNewProjAvailableShares(0);
      setNewProjConditions('Conditions définies spécifiquement pour cette opération.');
      setNewProjOfferTitle('Parts Ordinaires Standard');
      setNewProjOfferDesc('Souscription ouverte avec attribution directe de parts certifiées.');
      setNewProjClauseText('');
      setNewProjClausePdfUrl('');
      setNewProjClausePdfName('');
      setNewProjClauseError(null);
      setNewProjStatus('Ouvert');
      setProjPublishMobile(true);
      setProjPublishWebsite(false);
      setProjTargetError(null);
      setIsAddProjectOpen(false);
    } catch (err) {
      setProjTargetError(
        err instanceof Error
          ? err.message
          : "Erreur lors de l'enregistrement de l'opération d'investissement."
      );
    } finally {
      setIsSavingProject(false);
    }
  };

  // Secondary admin & Gestionnaire creation panel states
  const [isAddSecondaryAdminOpen, setIsAddSecondaryAdminOpen] = useState(false);
  const [isAddGestionManagerOpen, setIsAddGestionManagerOpen] = useState(false);
  const [secondaryAdminEmailInput, setSecondaryAdminEmailInput] = useState('');
  const [secondaryAdminNameInput, setSecondaryAdminNameInput] = useState('');
  const [secondaryAdminPhoneInput, setSecondaryAdminPhoneInput] = useState('');
  const [secondaryAdminPasswordInput, setSecondaryAdminPasswordInput] = useState('');
  const [secondaryAdminConfirmPasswordInput, setSecondaryAdminConfirmPasswordInput] = useState('');
  const [showSecondaryAdminPass, setShowSecondaryAdminPass] = useState(false);
  const [showSecondaryAdminConfirmPass, setShowSecondaryAdminConfirmPass] = useState(false);
  const [isCreatingSecondaryAdmin, setIsCreatingSecondaryAdmin] = useState(false);
  const [secondaryAdminFormError, setSecondaryAdminFormError] = useState<string | null>(null);
  const [secondaryAdminFeedback, setSecondaryAdminFeedback] = useState<{
    message: string;
    email?: string;
    tone?: 'success' | 'error';
  } | null>(null);

  // Handle URL Change (Only Principal Admin)
  const handleSaveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    setUrlMessage(null);
    if (!isPrincipal) {
      setUrlError('Seul l’administrateur principal peut modifier l’URL de l’administration.');
      return;
    }

    const raw = editingUrl.trim();
    if (!raw || raw.includes('?') || raw.includes('#') || /\s/.test(raw)) {
      setUrlError('Saisissez un chemin valide sans espaces, paramètres (?) ni ancre (#).');
      return;
    }
    const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
    const formatted = (withSlash.replace(/\/+$/, '') || '/').toLowerCase();
    if (
      formatted === '/' ||
      formatted.includes('//') ||
      formatted.split('/').includes('..') ||
      !/^\/[a-z0-9][a-z0-9/_-]{2,63}$/.test(formatted)
    ) {
      setUrlError('Utilisez un chemin valide de 3 à 64 caractères (lettres, chiffres, tirets ou /).');
      return;
    }
    if (
      formatted === '/admin' ||
      formatted === '/electromeng' ||
      formatted === '/api' ||
      formatted.startsWith('/api/') ||
      formatted.startsWith('/assets/') ||
      formatted.startsWith('/uploads/')
    ) {
      setUrlError('Ce chemin système est réservé et ne peut pas être utilisé.');
      return;
    }
    if (formatted === adminCustomUrl.toLowerCase()) {
      setUrlError('Ce chemin est déjà votre lien actif.');
      return;
    }

    setIsSavingAdminUrl(true);
    try {
      await onChangeAdminCustomUrl(formatted);
      setUrlMessage(`Nouveau lien actif enregistré (${formatted}). L’ancien lien a été définitivement désactivé (404).`);
    } catch (error) {
      setUrlError(error instanceof Error ? error.message : "La mise à jour de l'URL a échoué.");
      return;
    } finally {
      setIsSavingAdminUrl(false);
    }
    onAddAuditLog({
      author: currentAdminName,
      date: new Date().toLocaleString('fr-FR'),
      actionType: 'update_admin_url',
      description: `Modification de l'URL personnalisée d'administration : ${formatted}`,
      entityType: 'role',
      previousState: adminCustomUrl,
      newState: formatted
    });
    setTimeout(() => setUrlMessage(null), 5000);
  };

  const handleSaveMasterPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPrincipal) return;
    setMasterPasswordError(null);
    setMasterPasswordMessage(null);
    if (masterPasswordInput.trim().length < 8 || masterPasswordInput.trim().length > 128) {
      setMasterPasswordError('Le code maître doit comporter entre 8 et 128 caractères.');
      return;
    }
    if (masterPasswordInput !== masterPasswordConfirm) {
      setMasterPasswordError('Les deux saisies du code maître ne correspondent pas.');
      return;
    }
    setIsSavingMasterPassword(true);
    try {
      await onChangeAdminMasterPassword(masterPasswordInput.trim());
      setMasterPasswordInput('');
      setMasterPasswordConfirm('');
      setMasterPasswordMessage('Le code maître a été modifié. Le nouveau code est actif immédiatement.');
    } catch (error) {
      setMasterPasswordError(error instanceof Error ? error.message : 'La mise à jour du code maître a échoué.');
    } finally {
      setIsSavingMasterPassword(false);
    }
  };

  const handleCreateInvestor = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!onCreateInvestor || !hasPerm('manage_investors')) return;
    setInvestorCreateError(null);
    setInvestorCreateMessage(null);
    setNewInvestorPasswordError(null);
    const submittedPassword = newInvestor.password.trim();
    const submittedPasswordConfirm = newInvestor.passwordConfirm.trim();
    const passwordCheck = validateStrongPassword(submittedPassword, {
      email: newInvestor.email,
      firstName: newInvestor.firstName,
      lastName: newInvestor.lastName
    });
    if (!passwordCheck.isValid) {
      setNewInvestorPasswordError(passwordCheck.error || INVESTOR_PASSWORD_ERROR);
      return;
    }
    if (submittedPassword !== submittedPasswordConfirm) {
      setInvestorCreateError('La confirmation du mot de passe ne correspond pas.');
      return;
    }
    const cleanEmail = newInvestor.email.trim().toLowerCase();
    setIsCreatingInvestor(true);
    try {
      const request = investorProvisioningMode === 'new'
        ? {
            email: cleanEmail,
            password: submittedPassword,
            lastName: newInvestor.lastName,
            firstName: newInvestor.firstName,
            phone: newInvestor.phone,
            totalInvested: Number(newInvestor.totalInvested),
            sharesCount: Number(newInvestor.sharesCount),
            dividendsEarned: Number(newInvestor.dividendsEarned),
            ...(newInvestorAllocations.length > 0 ? { shareAllocations: newInvestorAllocations } : {})
          }
        : { email: cleanEmail, password: submittedPassword };
      await onCreateInvestor(request);
      setSessionTemporaryPasswords((prev) => ({
        ...prev,
        [cleanEmail]: {
          password: submittedPassword,
          updatedAt: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
        }
      }));
      setRevealedTempPasswordKeys((prev) => ({ ...prev, [cleanEmail]: true }));
      setNewInvestor({
        email: '',
        password: '',
        passwordConfirm: '',
        lastName: '',
        firstName: '',
        phone: '',
        totalInvested: '0',
        sharesCount: '0',
        dividendsEarned: '0'
      });
      setNewInvestorAllocations([]);
      setShowNewInvestorPassword(false);
      setInvestorCreateMessage(investorProvisioningMode === 'new'
        ? `Compte investisseur créé pour ${cleanEmail}. Le mot de passe provisoire est disponible ci-dessous pour cette session uniquement.`
        : `Accès activé pour ${cleanEmail}. Le mot de passe provisoire est disponible ci-dessous pour cette session uniquement.`);
    } catch (error) {
      setInvestorCreateError(error instanceof Error ? error.message : 'La création du compte investisseur a échoué.');
    } finally {
      setIsCreatingInvestor(false);
    }
  };

  const handleToggleInvestorDetails = async (investorId: string) => {
    if (expandedInvestorId === investorId) {
      setExpandedInvestorId(null);
      setInvestorDetail(null);
      setInvestorEdit(null);
      setEditingInvestorSubscription(null);
      setAllocationsTouched(false);
      return;
    }
    setExpandedInvestorId(investorId);
    setInvestorDetail(null);
    setEditingInvestorSubscription(null);
    setInvestorEditError(null);
    setInvestorEditMessage(null);
    setInvestorDetailError(null);
    setInvestorPasswordError(null);
    setInvestorPasswordMessage(null);
    setShowResetInvestorPassword(false);
    setAllocationsTouched(false);
    setInvestorDossierTab('identity');
    setDossierHistoryQuery('');
    setInvestorDetailLoading(true);
    if (hasPerm('manage_investors_password')) {
      setInvestorDossierPasswords((prev) => ({
        ...prev,
        [investorId]: {
          currentPassword: prev[investorId]?.currentPassword ?? null,
          loading: true
        }
      }));
    }
    try {
      const response = await fetch(`/api/admin/investors/${encodeURIComponent(investorId)}`, {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await response.json();
      if (!response.ok || !data.success || !data.investor || !Array.isArray(data.subscriptions)) {
        throw new Error(data.error || 'Impossible de charger le dossier investisseur.');
      }
      setInvestorDetail({ investor: data.investor, subscriptions: data.subscriptions });
      setInvestorEdit(data.investor);

      if (hasPerm('manage_investors_password')) {
        try {
          const pwdResponse = await fetch(`/api/admin/investors/${encodeURIComponent(investorId)}/password`, {
            credentials: 'same-origin',
            cache: 'no-store'
          });
          const pwdData = await pwdResponse.json();
          if (pwdResponse.ok && pwdData.success) {
            setInvestorDossierPasswords((prev) => ({
              ...prev,
              [investorId]: {
                currentPassword: typeof pwdData.currentPassword === 'string' ? pwdData.currentPassword : null,
                loading: false
              }
            }));
          } else {
            setInvestorDossierPasswords((prev) => ({
              ...prev,
              [investorId]: {
                currentPassword: prev[investorId]?.currentPassword ?? null,
                loading: false,
                error: pwdData.error || 'Impossible de récupérer le mot de passe actuel.'
              }
            }));
          }
        } catch {
          setInvestorDossierPasswords((prev) => ({
            ...prev,
            [investorId]: {
              currentPassword: prev[investorId]?.currentPassword ?? null,
              loading: false,
              error: 'Erreur réseau lors de la lecture du mot de passe.'
            }
          }));
        }
      }
    } catch (error) {
      setInvestorDetailError(error instanceof Error ? error.message : 'Impossible de charger le dossier investisseur.');
    } finally {
      setInvestorDetailLoading(false);
    }
  };

  const handleSaveInvestor = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!investorDetail || !investorEdit || !onUpdateInvestor || !hasPerm('manage_investors')) return;
    setInvestorManagementLoading(true);
    setInvestorEditError(null);
    setInvestorEditMessage(null);
    try {
      const hasAllocations = Array.isArray(investorEdit.shareAllocations) && investorEdit.shareAllocations.length > 0;
      const payload: Partial<RegisteredInvestor> = {
        ...investorEdit,
        ...(hasAllocations || allocationsTouched ? { shareAllocations: investorEdit.shareAllocations || [] } : { shareAllocations: undefined })
      };
      await onUpdateInvestor(investorDetail.investor.id, payload);
      const response = await fetch(`/api/admin/investors/${encodeURIComponent(investorDetail.investor.id)}`, {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await response.json();
      if (!response.ok || !data.success || !data.investor || !Array.isArray(data.subscriptions)) {
        throw new Error(data.error || 'Le dossier a été mis à jour mais son actualisation a échoué.');
      }
      setInvestorDetail({ investor: data.investor, subscriptions: data.subscriptions });
      setInvestorEdit(data.investor);
      setAllocationsTouched(false);
      setInvestorEditMessage('Profil et données financières enregistrés.');
    } catch (error) {
      setInvestorEditError(error instanceof Error ? error.message : 'La mise à jour du dossier a échoué.');
    } finally {
      setInvestorManagementLoading(false);
    }
  };

  const saveInvestorPasswordToServer = async (
    targetInvestorId: string,
    emailKey: string,
    rawPassword: string
  ) => {
    const submittedPassword = rawPassword.trim();
    const passwordCheck = validateStrongPassword(submittedPassword, { email: emailKey });
    if (!passwordCheck.isValid) {
      setInvestorPasswordError(passwordCheck.error || INVESTOR_PASSWORD_ERROR);
      return;
    }
    if (!onResetInvestorPassword) return;
    setInvestorManagementLoading(true);
    setInvestorPasswordError(null);
    setInvestorPasswordMessage(null);
    try {
      await onResetInvestorPassword(targetInvestorId, submittedPassword);
      setSessionTemporaryPasswords((prev) => ({
        ...prev,
        [emailKey]: {
          password: submittedPassword,
          updatedAt: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
        }
      }));
      setRevealedTempPasswordKeys((prev) => ({ ...prev, [emailKey]: true }));
      setInvestorDossierPasswords((prev) => ({
        ...prev,
        [targetInvestorId]: { currentPassword: submittedPassword, loading: false }
      }));
      setRevealedDossierPasswordIds((prev) => ({ ...prev, [targetInvestorId]: true }));
      setInvestorResetPassword(submittedPassword);
      setShowResetInvestorPassword(true);
      setInvestorDetail((prev) =>
        prev
          ? {
              ...prev,
              investor: {
                ...prev.investor,
                hasPasswordConfigured: true,
                passwordAlgorithm: 'pbkdf2-sha512-v2',
                passwordUpdatedAt: new Date().toISOString()
              }
            }
          : prev
      );
      setInvestorPasswordMessage('Mot de passe enregistré dans PostgreSQL et actif immédiatement pour la connexion.');
    } catch (error) {
      setInvestorPasswordError(error instanceof Error ? error.message : 'La modification du mot de passe a échoué.');
    } finally {
      setInvestorManagementLoading(false);
    }
  };

  const handleResetInvestorPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!investorDetail || !onResetInvestorPassword || !hasPerm('manage_investors_password')) return;
    await saveInvestorPasswordToServer(
      investorDetail.investor.id,
      investorDetail.investor.email.trim().toLowerCase(),
      investorResetPassword
    );
  };

  const handleInstantGenerateInvestorPassword = async () => {
    if (!investorDetail || !onResetInvestorPassword || !hasPerm('manage_investors_password')) return;
    const generated = generateProvisionalPassword();
    setInvestorResetPassword(generated);
    setShowResetInvestorPassword(true);
    await saveInvestorPasswordToServer(
      investorDetail.investor.id,
      investorDetail.investor.email.trim().toLowerCase(),
      generated
    );
  };

  const handleSaveInvestorSubscription = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!investorDetail || !editingInvestorSubscription || !onUpdateInvestorSubscription) return;
    setInvestorManagementLoading(true);
    setSubscriptionEditError(null);
    setSubscriptionEditMessage(null);
    try {
      await onUpdateInvestorSubscription(
        investorDetail.investor.id,
        editingInvestorSubscription.id,
        editingInvestorSubscription
      );
      const response = await fetch(`/api/admin/investors/${encodeURIComponent(investorDetail.investor.id)}`, {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await response.json();
      if (!response.ok || !data.success || !data.investor || !Array.isArray(data.subscriptions)) {
        throw new Error(data.error || 'La souscription a été modifiée mais son actualisation a échoué.');
      }
      setInvestorDetail({ investor: data.investor, subscriptions: data.subscriptions });
      setEditingInvestorSubscription(null);
      setSubscriptionEditMessage('Historique de souscription actualisé.');
    } catch (error) {
      setSubscriptionEditError(error instanceof Error ? error.message : 'La mise à jour de la souscription a échoué.');
    } finally {
      setInvestorManagementLoading(false);
    }
  };

  const handleRestoreArchive = async (archive: AdminArchive) => {
    setBusyArchiveId(archive.id);
    setArchiveError(null);
    setArchiveNotice(null);
    try {
      const response = await fetch(`/api/admin/archives/${encodeURIComponent(archive.id)}/restore`, {
        method: 'POST',
        credentials: 'same-origin'
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'La restauration a échoué.');
      setArchives((previous) => previous.filter((item) => item.id !== archive.id));
      setArchiveNotice(data.message || `« ${archive.label} » restauré avec succès.`);
      await onArchiveRestored?.(archive.entityType);
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : 'La restauration a échoué.');
    } finally {
      setBusyArchiveId(null);
    }
  };

  const handlePermanentDeleteArchive = async (archive: AdminArchive) => {
    setBusyArchiveId(archive.id);
    setArchiveError(null);
    setArchiveNotice(null);
    try {
      const response = await fetch(`/api/admin/archives/${encodeURIComponent(archive.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin'
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'La suppression définitive a échoué.');
      }
      setArchives((previous) => previous.filter((item) => item.id !== archive.id));
      setPendingTrashConfirm(null);
      setArchiveNotice(data.message || `« ${archive.label} » supprimé définitivement.`);
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : 'La suppression définitive a échoué.');
    } finally {
      setBusyArchiveId(null);
    }
  };

  const handleEmptyTrash = async () => {
    setIsEmptyingTrash(true);
    setArchiveError(null);
    setArchiveNotice(null);
    try {
      const response = await fetch('/api/admin/archives', {
        method: 'DELETE',
        credentials: 'same-origin'
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Impossible de vider la corbeille.');
      }
      setArchives([]);
      setPendingTrashConfirm(null);
      setArchiveNotice(data.message || 'Corbeille vidée définitivement.');
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : 'Impossible de vider la corbeille.');
    } finally {
      setIsEmptyingTrash(false);
    }
  };

  // Handle Official Site Base URL Change (Only Principal Admin)
  const handleSaveBaseUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPrincipal) {
      alert('Seul l’administrateur principal peut configurer le domaine officiel.');
      return;
    }
    let formatted = siteBaseUrlInput.trim();
    if (!formatted.startsWith('http://') && !formatted.startsWith('https://')) {
      formatted = `https://${formatted}`;
    }
    formatted = formatted.replace(/\/+$/, '');
    if (onChangeSiteBaseUrl) {
      onChangeSiteBaseUrl(formatted);
    }
    setSeoMessage(`Domaine officiel enregistré : ${formatted}`);
    onAddAuditLog({
      author: currentAdminName,
      date: new Date().toLocaleString('fr-FR'),
      actionType: 'update_site_domain',
      description: `Mise à jour du domaine officiel pour le SEO : ${formatted}`,
      entityType: 'role',
      previousState: siteBaseUrl,
      newState: formatted
    });
    setTimeout(() => setSeoMessage(null), 3500);
  };

  const handleCopyText = (text: string, key: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const persistHeroVideoUrl = async (rawUrl: string): Promise<void> => {
    const check = validateExternalVideoUrl(rawUrl);
    if (!check.valid || !check.cleanUrl) {
      throw new Error(check.error || 'Lien vidéo invalide.');
    }
    const clean = check.cleanUrl;
    const oldUrl = heroVideoUrl;
    const res = await fetch('/api/admin/hero-video', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoUrl: clean })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Impossible d'enregistrer la vidéo d’accueil (HTTP ${res.status}).`);
    }
    onChangeHeroVideoUrl(data.heroVideoUrl || clean);
    setVideoInput(data.heroVideoUrl || clean);
    setVideoMessage('Vidéo d’accueil mise à jour avec succès dans la base de données.');
    onAddAuditLog({
      author: currentAdminName,
      date: new Date().toLocaleString('fr-FR'),
      actionType: 'update_video',
      description: `Mise à jour de la vidéo d'accueil`,
      entityType: 'video',
      previousState: oldUrl,
      newState: clean
    });
    setTimeout(() => setVideoMessage(null), 4000);
  };

  // Handle Video URL change
  const handleSaveVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    setVideoUploadState((prev) => ({ ...prev, error: null }));
    try {
      await persistHeroVideoUrl(videoInput);
    } catch (error) {
      setVideoUploadState({
        target: 'hero',
        isUploading: false,
        progress: 0,
        message: '',
        error: error instanceof Error ? error.message : 'Erreur lors de la sauvegarde de la vidéo.'
      });
    }
  };

  // Intelligent Auto-detection of Product Category based on Name & Domain
  const handleProductNameChange = (
    name: string,
    domain: 'electronique' | 'electrotechnique' | 'informatique' = newProdDomain,
    forceAutoDetect = false
  ) => {
    setNewProdName(name);
    if (editingProductId && !forceAutoDetect) {
      return;
    }
    const lower = name.toLowerCase();

    if (domain === 'informatique') {
      if (
        lower.includes('laptop') ||
        lower.includes('portable') ||
        lower.includes('dell') ||
        lower.includes('hp') ||
        lower.includes('thinkpad') ||
        lower.includes('macbook') ||
        lower.includes('pc bureau') ||
        lower.includes('desktop') ||
        lower.includes('ordinateur')
      ) {
        setNewProdSubGroup('ordinateurs');
        setNewProdCategoryAutoDetected('Ordinateurs & Postes de Travail');
      } else if (
        lower.includes('ram') ||
        lower.includes('ddr') ||
        lower.includes('ssd') ||
        lower.includes('nvme') ||
        lower.includes('disque') ||
        lower.includes('cpu') ||
        lower.includes('processeur') ||
        lower.includes('core') ||
        lower.includes('ryzen') ||
        lower.includes('graphique') ||
        lower.includes('carte mère')
      ) {
        setNewProdSubGroup('composants_pc');
        setNewProdCategoryAutoDetected('Composants PC & Cartes');
      } else if (
        lower.includes('clavier') ||
        lower.includes('souris') ||
        lower.includes('écran') ||
        lower.includes('ecran') ||
        lower.includes('moniteur') ||
        lower.includes('casque') ||
        lower.includes('webcam') ||
        lower.includes('hub')
      ) {
        setNewProdSubGroup('peripheriques');
        setNewProdCategoryAutoDetected('Périphériques & Affichage');
      } else if (
        lower.includes('switch') ||
        lower.includes('routeur') ||
        lower.includes('wifi') ||
        lower.includes('rj45') ||
        lower.includes('câble réseau') ||
        lower.includes('cable réseau') ||
        lower.includes('patch') ||
        lower.includes('brassage') ||
        lower.includes('ethernet')
      ) {
        setNewProdSubGroup('reseau');
        setNewProdCategoryAutoDetected('Réseau & Câblage Structuré');
      } else if (
        lower.includes('onduleur') ||
        lower.includes('ups') ||
        lower.includes('multiprise') ||
        lower.includes('parasurtenseur') ||
        lower.includes('batterie pc')
      ) {
        setNewProdSubGroup('energie_pc');
        setNewProdCategoryAutoDetected('Onduleurs & Protection Informatique');
      } else {
        setNewProdSubGroup('ordinateurs');
        setNewProdCategoryAutoDetected('Ordinateurs & Équipements');
      }
    } else if (domain === 'electronique') {
      if (
        lower.includes('esp') ||
        lower.includes('stm') ||
        lower.includes('arduino') ||
        lower.includes('carte') ||
        lower.includes('kit') ||
        lower.includes('dev') ||
        lower.includes('raspberry')
      ) {
        setNewProdSubGroup('kits');
        setNewProdCategoryAutoDetected('Microcontrôleurs & Cartes Dev');
      } else if (
        lower.includes('capteur') ||
        lower.includes('sensor') ||
        lower.includes('dht') ||
        lower.includes('ultrason') ||
        lower.includes('iot') ||
        lower.includes('mq')
      ) {
        setNewProdSubGroup('sensors');
        setNewProdCategoryAutoDetected('Capteurs & Modules IoT');
      } else if (
        lower.includes('fer') ||
        lower.includes('soud') ||
        lower.includes('pince') ||
        lower.includes('outil') ||
        lower.includes('station') ||
        lower.includes('multimètre')
      ) {
        setNewProdSubGroup('tools');
        setNewProdCategoryAutoDetected('Outillage & Soudure');
      } else if (
        lower.includes('ic') ||
        lower.includes('ampli') ||
        lower.includes('ne555') ||
        lower.includes('circuit') ||
        lower.includes('régulateur') ||
        lower.includes('7805')
      ) {
        setNewProdSubGroup('ic');
        setNewProdCategoryAutoDetected('Circuits Intégrés & Régulateurs');
      } else {
        setNewProdSubGroup('passifs');
        setNewProdCategoryAutoDetected('Composants Passifs & Discrets');
      }
    } else {
      if (
        lower.includes('disjoncteur') ||
        lower.includes('différentiel') ||
        lower.includes('fusible') ||
        lower.includes('protection') ||
        lower.includes('parafoudre')
      ) {
        setNewProdSubGroup('protection');
        setNewProdCategoryAutoDetected('Protection & Disjoncteurs');
      } else if (
        lower.includes('contacteur') ||
        lower.includes('relais') ||
        lower.includes('bouton') ||
        lower.includes('commutateur')
      ) {
        setNewProdSubGroup('commande');
        setNewProdCategoryAutoDetected('Commande & Contacteurs');
      } else if (
        lower.includes('variateur') ||
        lower.includes('vfd') ||
        lower.includes('moteur') ||
        lower.includes('démarreur')
      ) {
        setNewProdSubGroup('variateurs');
        setNewProdCategoryAutoDetected('Variateurs de Fréquence & Moteurs');
      } else if (
        lower.includes('transfo') ||
        lower.includes('alimentation') ||
        lower.includes('redresseur')
      ) {
        setNewProdSubGroup('alimentation');
        setNewProdCategoryAutoDetected('Alimentations & Transformateurs');
      } else {
        setNewProdSubGroup('cablage');
        setNewProdCategoryAutoDetected('Câblage, Borniers & Coffrets');
      }
    }
  };

  // Strict Server-Backed Upload Helper with automatic WebP Canvas compression (< 75 KB, max 760 px) for images
  const uploadFileToServer = async (
    rawFile: File,
    imageOptions?: {
      maxWidth?: number;
      maxHeight?: number;
      maxSizeBytes?: number;
      target?: 'product' | 'course' | 'academy' | 'boutique' | 'media';
    }
  ): Promise<string> => {
    const target = imageOptions?.target ?? 'media';
    if (uploadClearTimerRef.current !== null) {
      window.clearTimeout(uploadClearTimerRef.current);
      uploadClearTimerRef.current = null;
    }

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const msg = '[OFFLINE] Mode hors ligne : le téléversement de fichiers nécessite une connexion Internet.';
      setUploadStatus({ isUploading: false, isError: true, target, code: 'OFFLINE', message: msg });
      throw new Error(msg);
    }

    setUploadStatus({
      isUploading: true,
      isError: false,
      target,
      message: `Préparation de « ${rawFile.name} »...`
    });

    let succeeded = false;
    try {
      const result = await compressAndUploadProductImage(rawFile, {
        maxWidth: imageOptions?.maxWidth ?? 760,
        maxHeight: imageOptions?.maxHeight ?? 760,
        maxSizeBytes: imageOptions?.maxSizeBytes ?? 75 * 1024,
        onProgress: (message) =>
          setUploadStatus({ isUploading: true, isError: false, target, message })
      });

      const kb = Math.max(1, Math.round(result.sizeBytes / 1024));
      const message =
        result.storage === 'supabase'
          ? `Image WebP (${kb} Ko) enregistrée sur Supabase Storage.`
          : result.storage === 'inline-webp'
          ? `Image compressée en WebP (${kb} Ko) prête à être enregistrée.`
          : `Image optimisée (${kb} Ko) enregistrée sur le serveur.`;

      succeeded = true;
      setUploadStatus({ isUploading: false, isError: false, target, message });
      return result.url;
    } catch (err) {
      const code =
        err instanceof ProductImageUploadError
          ? err.code || (typeof err.status === 'number' ? `HTTP_${err.status}` : undefined)
          : undefined;
      const bucket = err instanceof ProductImageUploadError ? err.bucket : undefined;
      const rawMsg = err instanceof Error ? err.message : 'Échec de transmission vers le serveur.';
      const diagnosticParts = [
        'Action : Upload image',
        bucket ? `Bucket : ${bucket}` : '',
        code ? `Code : ${code}` : '',
        rawMsg
      ].filter(Boolean);
      const diagnosticMsg = diagnosticParts.join(' · ');
      setUploadStatus({
        isUploading: false,
        isError: true,
        target,
        code,
        bucket,
        message: diagnosticMsg
      });
      throw new Error(diagnosticMsg);
    } finally {
      setUploadStatus((prev) => (prev.isUploading ? { ...prev, isUploading: false } : prev));
      if (succeeded) {
        uploadClearTimerRef.current = window.setTimeout(() => {
          setUploadStatus((prev) => (prev.isError || prev.isUploading ? prev : { isUploading: false, message: '' }));
          uploadClearTimerRef.current = null;
        }, 4000);
      }
    }
  };

  // Handle Real Photo File Upload from Admin Phone or Computer
  const handlePhotoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isValidImageFile(file)) {
      setUploadStatus({
        isUploading: false,
        isError: true,
        target: 'product',
        code: 'INVALID_MIME',
        message: 'Veuillez sélectionner un fichier image valide (JPG, PNG, WebP).'
      });
      return;
    }

    try {
      const publicUrl = await uploadFileToServer(file, {
        maxWidth: 760,
        maxHeight: 760,
        maxSizeBytes: 75 * 1024,
        target: 'product'
      });
      setNewProdImage(publicUrl);
      setNewProdHasRealPhoto(true);
    } catch {
      // Diagnostic error banner kept persistently in uploadStatus
    }
  };

  // Batch maintenance optimizer for existing heavy Base64 product images & boutique logos
  const handleOptimizeExistingImages = async () => {
    if (!hasPerm('manage_products')) {
      alert('Action restreinte : droit de gestion des produits requis.');
      return;
    }
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      alert('Connexion Internet requise pour optimiser et enregistrer les images.');
      return;
    }
    if (isOptimizingImages) return;

    setIsOptimizingImages(true);
    setImageOptimizationFeedback('Analyse des images existantes en cours...');

    try {
      const updates: Array<{ id: string; image: string }> = [];
      const boutiqueUpdates: Array<{ id: string; logoUrl?: string }> = [];
      let totalSavedBytes = 0;

      for (const prod of products) {
        if (!prod.image || !isHeavyBase64Image(prod.image, 35 * 1024)) continue;
        const origBytes = estimateDataUrlBytes(prod.image);
        const compressed = await compressImageSourceToFile(prod.image, `prod-${prod.id}`, {
          maxWidth: 760,
          maxHeight: 760,
          quality: 0.72,
          maxSizeBytes: 75 * 1024,
          preferWebP: true
        });
        if (compressed && compressed.sizeBytes > 0 && compressed.sizeBytes < origBytes) {
          updates.push({ id: prod.id, image: compressed.dataUrl });
          totalSavedBytes += origBytes - compressed.sizeBytes;
        }
      }

      for (const b of marketplaceBoutiques) {
        if (!b.logoUrl || !isHeavyBase64Image(b.logoUrl, 25 * 1024)) continue;
        const origBytes = estimateDataUrlBytes(b.logoUrl);
        const compressed = await compressImageSourceToFile(b.logoUrl, `boutique-${b.id}`, {
          maxWidth: 400,
          maxHeight: 400,
          quality: 0.72,
          maxSizeBytes: 55 * 1024,
          preferWebP: true
        });
        if (compressed && compressed.sizeBytes > 0 && compressed.sizeBytes < origBytes) {
          boutiqueUpdates.push({ id: b.id, logoUrl: compressed.dataUrl });
          totalSavedBytes += origBytes - compressed.sizeBytes;
        }
      }

      if (updates.length === 0 && boutiqueUpdates.length === 0) {
        setImageOptimizationFeedback(
          'Toutes les images existantes sont déjà légères (WebP < 35 Ko ou URLs externes).'
        );
        return;
      }

      if (onOptimizeImages) {
        const result = await onOptimizeImages({
          updates,
          boutiques: boutiqueUpdates
        });
        const savedKb = Math.max(1, Math.round(totalSavedBytes / 1024));
        setImageOptimizationFeedback(
          `Optimisation terminée : ${result.updatedProductsCount} produit(s) et ${result.updatedBoutiquesCount} logo(s) convertis en WebP léger (~${savedKb} Ko économisés dans PostgreSQL).`
        );
      } else {
        for (const item of updates) {
          const target = products.find((p) => p.id === item.id);
          if (target) {
            await Promise.resolve(
              onUpdateProduct(
                { ...target, image: item.image, hasRealPhoto: true },
                getProductPublicationDestinations(target)
              )
            );
          }
        }
        const savedKb = Math.max(1, Math.round(totalSavedBytes / 1024));
        setImageOptimizationFeedback(
          `Optimisation terminée : ${updates.length} image(s) compressée(s) (~${savedKb} Ko économisés).`
        );
      }
    } catch (error) {
      setImageOptimizationFeedback(
        error instanceof Error
          ? error.message
          : "Erreur lors de l'optimisation des images."
      );
    } finally {
      setIsOptimizingImages(false);
    }
  };

  // Direct Video Upload to Supabase Storage (bypasses Vercel 4.5MB limit & skips image compressor)
  const handleVideoFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'product' | 'course' | 'hero'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setVideoUploadState({
        target,
        isUploading: false,
        progress: 0,
        message: '',
        error: 'Mode hors ligne : le téléversement vidéo nécessite une connexion Internet.'
      });
      return;
    }

    const validation = validateVideoFile(file);
    if (!validation.valid) {
      setVideoUploadState({
        target,
        isUploading: false,
        progress: 0,
        message: '',
        error: validation.error || 'Fichier vidéo non pris en charge (.mp4, .webm, .mov, max 50 Mo).'
      });
      return;
    }

    setVideoUploadState({
      target,
      isUploading: true,
      progress: 2,
      message: `Préparation de "${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} Mo)…`,
      error: null
    });

    try {
      const result = await uploadVideoDirect(file, (percent, stageLabel) => {
        setVideoUploadState({
          target,
          isUploading: true,
          progress: percent,
          message: stageLabel,
          error: null
        });
      });

      const publicUrl = result.publicUrl;
      if (target === 'product') {
        setNewProdVideoUrl(publicUrl);
      } else if (target === 'course') {
        setNewCourseVideoUrl(publicUrl);
      } else if (target === 'hero') {
        setVideoInput(publicUrl);
        await persistHeroVideoUrl(publicUrl);
      }

      setVideoUploadState({
        target,
        isUploading: false,
        progress: 100,
        message:
          result.storage === 'supabase'
            ? 'Vidéo hébergée sur Supabase Storage et lien enregistré avec succès.'
            : 'Vidéo enregistrée avec succès.',
        error: null
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Échec de l’envoi de la vidéo. Vérifiez votre connexion ou utilisez un lien URL externe.';
      setVideoUploadState({
        target,
        isUploading: false,
        progress: 0,
        message: '',
        error: message
      });
    }
  };

  const renderVideoUploadFeedback = (target: 'product' | 'course' | 'hero') => {
    if (videoUploadState.target !== target) return null;
    if (!videoUploadState.isUploading && !videoUploadState.message && !videoUploadState.error) {
      return null;
    }
    return (
      <div className="mt-2 space-y-1.5">
        {videoUploadState.isUploading && (
          <div className="p-2.5 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] space-y-1.5">
            <div className="flex items-start justify-between gap-2 text-[11px] font-semibold text-[#6E4D02]">
              <span className="min-w-0 flex-1 break-words">{videoUploadState.message}</span>
              <span className="font-mono tabular-nums shrink-0">{videoUploadState.progress}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#EFE2BA] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#D4AF37] via-[#B8860B] to-[#8E6705] transition-all duration-150"
                style={{ width: `${videoUploadState.progress}%` }}
              />
            </div>
          </div>
        )}
        {!videoUploadState.isUploading && videoUploadState.message && !videoUploadState.error && (
          <p className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
            <span className="material-symbols-outlined text-sm shrink-0 mt-0.5">check_circle</span>
            <span className="min-w-0 flex-1 break-words">{videoUploadState.message}</span>
          </p>
        )}
        {videoUploadState.error && (
          <p role="alert" className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
            <span className="material-symbols-outlined text-sm shrink-0 mt-0.5">error</span>
            <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{videoUploadState.error}</span>
          </p>
        )}
      </div>
    );
  };

  // Handle PDF File Upload for Formations
  const handlePdfFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const publicUrl = await uploadFileToServer(file);
      setNewCoursePdfUrl(publicUrl);
      if (!newCoursePdfTitle) setNewCoursePdfTitle(file.name.replace(/\.[^/.]+$/, ''));
    } catch {
      // Handled in helper
    }
  };

  // Handle PDF File Upload for Product Datasheet
  const handleProductDatasheetPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setDatasheetUploadState({
        isUploading: false,
        progress: 0,
        message: '',
        error: 'Mode hors ligne : le téléversement du PDF nécessite une connexion Internet.'
      });
      return;
    }

    setDatasheetUploadState({
      isUploading: true,
      progress: 5,
      message: `Envoi de « ${file.name} »…`,
      error: null
    });

    try {
      const result = await uploadProductDatasheetPdf(file, (percent, stageLabel) => {
        setDatasheetUploadState({
          isUploading: true,
          progress: percent,
          message: stageLabel,
          error: null
        });
      });
      setNewProdDatasheetUrl(result.publicUrl);
      setDatasheetUploadState({
        isUploading: false,
        progress: 100,
        message:
          result.storage === 'supabase'
            ? `Fiche PDF « ${file.name} » hébergée sur Supabase Storage.`
            : `Fiche PDF « ${file.name} » enregistrée.`,
        error: null
      });
    } catch (error) {
      setDatasheetUploadState({
        isUploading: false,
        progress: 0,
        message: '',
        error:
          error instanceof Error
            ? error.message
            : 'Échec du téléversement du fichier PDF.'
      });
    }
  };

  // Handle Product Create or Update
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPerm('manage_products')) {
      alert('Action restreinte : Vous ne disposez pas du droit de gestion des produits.');
      return;
    }
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      alert('Mode hors ligne : la création ou modification de produit nécessite une connexion Internet.');
      return;
    }
    if (!newProdName.trim()) return;
    if (
      newProdPrice === '' ||
      !Number.isFinite(Number(newProdPrice)) ||
      Number(newProdPrice) < 0
    ) {
      alert('Veuillez renseigner un prix de vente réel valide (en FCFA).');
      return;
    }

    const rawDatasheetInput = newProdDatasheetUrl.trim();
    const cleanDatasheetUrl = rawDatasheetInput
      ? sanitizeSafeNavigationUrl(rawDatasheetInput)
      : null;
    if (rawDatasheetInput && !cleanDatasheetUrl) {
      alert('URL de fiche technique invalide. Utilisez un lien https://... ou importez un fichier PDF.');
      return;
    }

    setPublishTargetError(null);
    const selectedPublishTargets: PublishDestinationSelection = {
      mobile: publishToMobile,
      website: publishToWebsite
    };

    let subGroupKey = newProdSubGroup;
    let categoryKey: any = 'kit';
    let catLabel = newProdCategoryAutoDetected || 'Composants';

    const activeDomainGroups =
      domainGroups[newProdDomain] ||
      (newProdDomain === 'informatique'
        ? INFORMATIQUE_GROUPS
        : newProdDomain === 'electronique'
        ? ELECTRONIQUE_GROUPS
        : ELECTROTECHNIQUE_GROUPS);

    if (newProdDomain === 'informatique') {
      categoryKey = 'informatique';
      const found =
        activeDomainGroups.find((g) => g.id === subGroupKey) ||
        INFORMATIQUE_GROUPS.find((g) => g.id === subGroupKey);
      if (found) catLabel = found.label;
    } else if (newProdDomain === 'electronique') {
      const found =
        activeDomainGroups.find((g) => g.id === subGroupKey) ||
        ELECTRONIQUE_GROUPS.find((g) => g.id === subGroupKey);
      if (found) {
        catLabel = found.label;
        categoryKey = found.id;
      }
    } else {
      const found =
        activeDomainGroups.find((g) => g.id === subGroupKey) ||
        ELECTROTECHNIQUE_GROUPS.find((g) => g.id === subGroupKey);
      if (found) {
        catLabel = found.label;
        categoryKey = found.id;
      }
    }

    const techSpecs = serializeProductSpecRows(newProdSpecRows);

    // Availability state logic
    let effectiveStockStatus = newProdStockStatus;
    let effectiveStock = newProdStock === '' ? 0 : Math.max(0, Number(newProdStock) || 0);
    if (effectiveStockStatus === 'in_stock' && effectiveStock <= 0) {
      effectiveStockStatus = 'out_of_stock';
    } else if (effectiveStockStatus === 'out_of_stock') {
      effectiveStock = 0;
    }

    let finalProductImage = newProdHasRealPhoto ? newProdImage.trim() : undefined;
    if (finalProductImage && finalProductImage.startsWith('data:image/')) {
      finalProductImage = await compressImageDataUrl(finalProductImage, {
        maxWidth: 760,
        maxHeight: 760,
        quality: 0.72,
        maxSizeBytes: 75 * 1024,
        preferWebP: true
      });
    }

    const formattedName = formatProductTitle(newProdName) || newProdName.trim();
    const targetId = editingProductId || `prod-${Date.now()}`;
    const productData: Product = {
      id: targetId,
      name: formattedName,
      brand: newProdBrand.trim() || undefined,
      countryCode: newProdCountryCode.trim().toUpperCase() || undefined,
      country: newProdCountry.trim() || undefined,
      flag: newProdFlag.trim() || undefined,
      ref: newProdRef.trim(),
      domain: newProdDomain,
      subGroup: subGroupKey,
      category: categoryKey,
      categoryLabel: catLabel,
      price: Number(newProdPrice) || 0,
      oldPrice: newProdOldPrice !== '' && Number(newProdOldPrice) > 0 ? Number(newProdOldPrice) : undefined,
      stock: effectiveStock,
      stockStatus: effectiveStockStatus,
      inStock: effectiveStockStatus === 'in_stock' && effectiveStock > 0,
      description: newProdDesc.trim(),
      details: techSpecs,
      specs: techSpecs,
      // Strict photo policy: only use real photo if provided, else mark hasRealPhoto: false
      image: newProdHasRealPhoto ? finalProductImage : undefined,
      hasRealPhoto: Boolean(newProdHasRealPhoto && finalProductImage),
      videoUrl: newProdVideoUrl.trim() || undefined,
      datasheetUrl: cleanDatasheetUrl || undefined,
      pdfUrl: cleanDatasheetUrl || undefined,
      isPublished: !newProdIsDraft,
      isDraft: newProdIsDraft,
      isFeaturedOnHome: newProdWebFeatured || newProdAppFeatured || newProdIsFeaturedOnHome,
      isPremium: newProdWebFeatured || newProdAppFeatured || newProdIsFeaturedOnHome,
      isPromo: newProdIsPromo,
      isNew: newProdIsNew,
      isNewArrival: newProdIsNew,
      isFlashSale: newProdIsFlashSale,
      whatsappNumber: newProdWhatsappNumber.trim() || undefined,
      is_carousel: newProdWebCarousel,
      is_seen_section: newProdWebSeenSection,
      is_discover: newProdWebDiscover,
      is_promo: newProdIsPromo,
      is_featured: newProdWebFeatured,
      is_more_choice: newProdWebMoreChoice,
      app_flash: newProdIsFlashSale,
      app_new: newProdIsNew,
      app_featured: newProdAppFeatured,
      show_on_web: selectedPublishTargets.website,
      show_on_app: selectedPublishTargets.mobile,
      publishedOnWebsite: selectedPublishTargets.website,
      publishedOnMobile: selectedPublishTargets.mobile
    };

    try {
      const destLabel =
        selectedPublishTargets.website && selectedPublishTargets.mobile
          ? 'Site + App'
          : selectedPublishTargets.website
          ? 'Site web uniquement'
          : selectedPublishTargets.mobile
          ? 'Application uniquement'
          : 'Masqué';
      if (editingProductId) {
        await Promise.resolve(onUpdateProduct(productData, selectedPublishTargets));
        onAddAuditLog({
          author: currentAdminName,
          date: new Date().toLocaleString('fr-FR'),
          actionType: 'update_product',
          description: `Mise à jour du produit "${productData.name}" (${productData.ref}) [${destLabel}] - Disponibilité: ${getStockStatusLabel(effectiveStockStatus)}`,
          entityType: 'product',
          newState: productData,
          targetId: productData.id
        });
      } else {
        await Promise.resolve(onAddProduct(productData, selectedPublishTargets));
        onAddAuditLog({
          author: currentAdminName,
          date: new Date().toLocaleString('fr-FR'),
          actionType: 'create_product',
          description: `Ajout du produit "${productData.name}" (${productData.ref}) [${destLabel}] - Disponibilité: ${getStockStatusLabel(effectiveStockStatus)}`,
          entityType: 'product',
          newState: productData,
          targetId: productData.id
        });

        // Dispatch WhatsApp-style notification if published to mobile and requested
        if (notifyUsersOnPublish && !newProdIsDraft && selectedPublishTargets.mobile && onAddNotification) {
          onAddNotification({
            type: 'product',
            title: `Nouveau produit : ${productData.name}`,
            message: `Nouveau produit disponible au rayon ${newProdDomain === 'informatique' ? 'Informatique' : newProdDomain === 'electrotechnique' ? 'Électrotechnique' : 'Électronique'} : ${productData.name} (${productData.price.toLocaleString('fr-FR')} FCFA).`,
            actionTab: newProdDomain === 'informatique' ? 'boutique_informatique' : newProdDomain === 'electrotechnique' ? 'boutique_electrotechnique' : 'boutique_electronique',
            actionProductId: productData.id,
            priority: 'high'
          });
        }
      }

      // Reset Form after server save
      setIsAddProdOpen(false);
      setEditingProductId(null);
      setNewProdName('');
      setNewProdBrand('');
      setNewProdCountryCode('');
      setNewProdCountry('');
      setNewProdFlag('');
      setNewProdRef('');
      setNewProdPrice('');
      setNewProdOldPrice('');
      setNewProdStock('');
      setNewProdStockStatus('in_stock');
      setNewProdDesc('');
      setNewProdSpecRows([]);
      setNewProdDatasheetUrl('');
      setDatasheetUploadState({ isUploading: false, progress: 0, message: '', error: null });
      setNewProdImage('');
      setNewProdHasRealPhoto(false);
      setNewProdVideoUrl('');
      setNewProdIsDraft(false);
      setNewProdIsFeaturedOnHome(false);
      setNewProdIsPromo(false);
      setNewProdIsNew(false);
      setNewProdIsFlashSale(false);
      setNewProdWhatsappNumber('');
      setNewProdWebCarousel(false);
      setNewProdWebSeenSection(false);
      setNewProdWebDiscover(false);
      setNewProdWebFeatured(false);
      setNewProdWebMoreChoice(false);
      setNewProdAppFeatured(false);
      setPublishToMobile(true);
      setPublishToWebsite(true);
      userTouchedWebsiteToggleRef.current = false;
      activeEditCheckIdRef.current = null;
      setPublishTargetError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du produit.';
      setPublishTargetError(msg);
    }
  };

  // Quick toggle availability status from table
  const handleQuickChangeStockStatus = (prod: Product, newStatus: ProductStockStatus) => {
    if (!hasPerm('manage_products')) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      alert('Mode hors ligne : la mise à jour du stock nécessite une connexion Internet.');
      return;
    }
    const updatedProd: Product = {
      ...prod,
      stockStatus: newStatus,
      inStock: newStatus === 'in_stock' && (prod.stock > 0),
      stock: newStatus === 'out_of_stock' ? 0 : prod.stock
    };
    const prodVisibility = resolveProductVisibility(prod);
    onUpdateProduct(updatedProd, { mobile: prodVisibility.showOnApp, website: prodVisibility.showOnWeb });
    onAddAuditLog({
      author: currentAdminName,
      date: new Date().toLocaleString('fr-FR'),
      actionType: 'update_stock_status',
      description: `Modification disponibilité "${prod.name}" (${prod.ref}) : ${getStockStatusLabel(newStatus)}`,
      entityType: 'product',
      previousState: getProductStockStatus(prod),
      newState: newStatus,
      targetId: prod.id
    });
  };

  const handleBulkVisibilityApply = async (
    ids: string[],
    patch: { show_on_web?: boolean; show_on_app?: boolean }
  ) => {
    if (!hasPerm('manage_products') || ids.length === 0) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      alert('Mode hors ligne : la mise à jour de la visibilité nécessite une connexion Internet.');
      return;
    }
    setIsBulkUpdatingVisibility(true);
    try {
      if (onBulkUpdateProductVisibility) {
        await Promise.resolve(onBulkUpdateProductVisibility(ids, patch));
      } else {
        for (const id of ids) {
          const prod = products.find((p) => p.id === id);
          if (!prod) continue;
          const currentVis = resolveProductVisibility(prod);
          const nextWeb = typeof patch.show_on_web === 'boolean' ? patch.show_on_web : currentVis.showOnWeb;
          const nextApp = typeof patch.show_on_app === 'boolean' ? patch.show_on_app : currentVis.showOnApp;
          await Promise.resolve(
            onUpdateProduct(
              {
                ...prod,
                show_on_web: nextWeb,
                show_on_app: nextApp,
                publishedOnWebsite: nextWeb,
                publishedOnMobile: nextApp
              },
              { mobile: nextApp, website: nextWeb }
            )
          );
        }
      }
      const labelParts: string[] = [];
      if (typeof patch.show_on_web === 'boolean') labelParts.push(`Site web: ${patch.show_on_web ? 'affiché' : 'masqué'}`);
      if (typeof patch.show_on_app === 'boolean') labelParts.push(`Application: ${patch.show_on_app ? 'affiché' : 'masqué'}`);
      onAddAuditLog({
        author: currentAdminName,
        date: new Date().toLocaleString('fr-FR'),
        actionType: 'update_product',
        description: `Visibilité groupée (${ids.length} produit(s)) — ${labelParts.join(', ')}`,
        entityType: 'product',
        targetId: ids[0]
      });
      setSelectedProductIds([]);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de la mise à jour groupée de la visibilité.');
    } finally {
      setIsBulkUpdatingVisibility(false);
    }
  };

  const handleToggleSingleProductChannel = async (
    prod: Product,
    channel: 'web' | 'app'
  ) => {
    if (!hasPerm('manage_products')) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      alert('Mode hors ligne : la mise à jour de la visibilité nécessite une connexion Internet.');
      return;
    }
    const vis = resolveProductVisibility(prod);
    const nextWeb = channel === 'web' ? !vis.showOnWeb : vis.showOnWeb;
    const nextApp = channel === 'app' ? !vis.showOnApp : vis.showOnApp;
    const updated: Product = {
      ...prod,
      show_on_web: nextWeb,
      show_on_app: nextApp,
      publishedOnWebsite: nextWeb,
      publishedOnMobile: nextApp
    };
    try {
      await Promise.resolve(onUpdateProduct(updated, { mobile: nextApp, website: nextWeb }));
      onAddAuditLog({
        author: currentAdminName,
        date: new Date().toLocaleString('fr-FR'),
        actionType: 'update_product',
        description: `Visibilité ${channel === 'web' ? 'Site web' : 'Application mobile'} ${
          (channel === 'web' ? nextWeb : nextApp) ? 'activée' : 'désactivée'
        } : "${prod.name}"`,
        entityType: 'product',
        targetId: prod.id
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Impossible de mettre à jour la visibilité.');
    }
  };

  // Open edit modal for an existing product
  const handleEditProduct = (prod: Product) => {
    if (!hasPerm('manage_products')) return;
    const prodVis = resolveProductVisibility(prod);
    const initialWebsite = prodVis.showOnWeb;
    const initialMobile = prodVis.showOnApp;
    userTouchedWebsiteToggleRef.current = typeof prod.show_on_web === 'boolean';
    activeEditCheckIdRef.current = prod.id;
    setEditingProductId(prod.id);
    setNewProdName(prod.name);
    setNewProdBrand(prod.brand || '');
    const prodMeta = resolveCountryMeta({
      countryCode: prod.countryCode,
      country: prod.country,
      flag: prod.flag
    });
    setNewProdCountryCode(prodMeta?.code || prod.countryCode || '');
    setNewProdCountry(prodMeta?.name || prod.country || '');
    setNewProdFlag(prodMeta?.flag || prod.flag || '');
    setNewProdRef(prod.ref);
    setNewProdDomain(prod.domain || 'informatique');
    setNewProdSubGroup(prod.subGroup || 'ordinateurs');
    setNewProdCategoryAutoDetected(prod.categoryLabel || '');
    setNewProdPrice(prod.price);
    setNewProdOldPrice(prod.oldPrice !== undefined ? prod.oldPrice : '');
    setNewProdStock(prod.stock ?? 0);
    setNewProdStockStatus(getProductStockStatus(prod));
    setNewProdDesc(prod.description || '');
    setNewProdSpecRows(parseProductSpecsToRows(prod.specs, prod.details));
    setNewProdDatasheetUrl(prod.datasheetUrl || prod.pdfUrl || '');
    setDatasheetUploadState({ isUploading: false, progress: 0, message: '', error: null });
    setNewProdImage(prod.image || '');
    setNewProdHasRealPhoto(Boolean(prod.hasRealPhoto));
    setNewProdVideoUrl(prod.videoUrl || '');
    const prodPlacements = resolveProductPlacements(prod);
    setNewProdIsDraft(Boolean(prod.isDraft));
    setNewProdIsFeaturedOnHome(Boolean(prodPlacements.app.featured || prodPlacements.web.featured));
    setNewProdIsPromo(Boolean(prodPlacements.web.promo || (prod.oldPrice && prod.oldPrice > prod.price)));
    setNewProdIsNew(Boolean(prodPlacements.app.isNew));
    setNewProdIsFlashSale(Boolean(prodPlacements.app.flash));
    setNewProdWhatsappNumber(prod.whatsappNumber || '');
    setNewProdWebCarousel(prodPlacements.web.carousel);
    setNewProdWebSeenSection(prodPlacements.web.seenSection);
    setNewProdWebDiscover(prodPlacements.web.discover);
    setNewProdWebFeatured(prodPlacements.web.featured);
    setNewProdWebMoreChoice(prodPlacements.web.moreChoice);
    setNewProdAppFeatured(prodPlacements.app.featured);
    setPublishToMobile(initialMobile);
    setPublishToWebsite(initialWebsite);
    setPublishTargetError(null);
    setIsAddProdOpen(true);

    if (typeof prod.show_on_web !== 'boolean' && !initialWebsite && effectiveSiteSupabaseConfigured) {
      const targetEditId = prod.id;
      void checkProductExistsOnSiteSupabaseBySku({
        id: prod.id,
        ref: prod.ref
      }).then((existsOnSite) => {
        if (
          existsOnSite &&
          activeEditCheckIdRef.current === targetEditId &&
          !userTouchedWebsiteToggleRef.current
        ) {
          setPublishToWebsite(true);
        }
      });
    }
  };

  // Handle Product Delete with destination selection modal
  const handleRequestDeleteProduct = (prod: Product) => {
    if (!hasPerm('delete_products')) {
      alert('Action restreinte : Vous ne disposez pas du droit de suppression de produits.');
      return;
    }
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      alert('Mode hors ligne : la suppression de produit nécessite une connexion Internet.');
      return;
    }

    const destinations = getProductPublicationDestinations(prod);
    setDeleteProductTargetModal({
      isOpen: true,
      product: prod,
      deleteMobile: destinations.mobile,
      deleteWebsite: destinations.website,
      error: null,
      busy: false
    });
  };

  // Cancel & collapse secondary admin creation form
  const handleCancelSecondaryAdminForm = () => {
    setSecondaryAdminEmailInput('');
    setSecondaryAdminNameInput('');
    setSecondaryAdminPhoneInput('');
    setSecondaryAdminPasswordInput('');
    setSecondaryAdminConfirmPasswordInput('');
    setShowSecondaryAdminPass(false);
    setShowSecondaryAdminConfirmPass(false);
    setSecondaryAdminPermissions([]);
    setSecondaryAdminFormError(null);
    setIsAddSecondaryAdminOpen(false);
  };

  // Handle Secondary Admin creation (strict manual password entry — identical to mobile contract)
  const handleAddSecondaryAdminByEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPrincipal) {
      setSecondaryAdminFormError('Action restreinte : Seul l’administrateur principal peut nommer un administrateur secondaire.');
      return;
    }

    const cleanEmail = secondaryAdminEmailInput.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setSecondaryAdminFormError('Veuillez saisir une adresse email professionnelle valide.');
      return;
    }

    const existing = adminUsers.find((u) => u.email.toLowerCase() === cleanEmail);
    if (existing) {
      setSecondaryAdminFormError(`L'utilisateur ${cleanEmail} est déjà administrateur (${existing.role === 'admin_principal' ? 'Principal' : 'Secondaire'}).`);
      return;
    }

    const investor = registeredInvestors.find((inv) => inv.email.toLowerCase() === cleanEmail);
    const assignedName =
      secondaryAdminNameInput.trim() ||
      investor?.name ||
      cleanEmail.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const assignedPhone = secondaryAdminPhoneInput.trim() || investor?.phone || '+226 -- -- -- --';

    if (!secondaryAdminPasswordInput) {
      setSecondaryAdminFormError('Veuillez saisir manuellement un mot de passe pour cet administrateur secondaire.');
      return;
    }
    const passwordCheck = validateStrongPassword(secondaryAdminPasswordInput, {
      email: cleanEmail,
      firstName: assignedName
    });
    if (!passwordCheck.isValid) {
      setSecondaryAdminFormError(passwordCheck.error || INVESTOR_PASSWORD_ERROR);
      return;
    }
    if (secondaryAdminPasswordInput !== secondaryAdminConfirmPasswordInput) {
      setSecondaryAdminFormError('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setIsCreatingSecondaryAdmin(true);
    setSecondaryAdminFormError(null);

    let result: { success?: boolean; error?: string; admin?: AdminUser };
    try {
      result = await adminApiFetch<{ success?: boolean; error?: string; admin?: AdminUser }>(
        '/api/admin/users',
        {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('adm-create'),
          body: {
            email: cleanEmail,
            name: assignedName,
            phone: assignedPhone,
            role: 'admin_secondaire',
            password: secondaryAdminPasswordInput,
            permissions: secondaryAdminPermissions
          }
        }
      );
    } catch (err) {
      setIsCreatingSecondaryAdmin(false);
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Le serveur est momentanément indisponible. Le compte administrateur n’a pas été créé.';
      setSecondaryAdminFormError(msg);
      return;
    }

    setIsCreatingSecondaryAdmin(false);

    if (!result.success || !result.admin) {
      setSecondaryAdminFormError(result.error || 'La création du compte administrateur a échoué.');
      return;
    }

    const newAdminUser = result.admin;
    const grantedCount = (newAdminUser.permissions || secondaryAdminPermissions).length;
    setAdminUsers((prev) => [...prev, newAdminUser]);
    setSecondaryAdminEmailInput('');
    setSecondaryAdminNameInput('');
    setSecondaryAdminPhoneInput('');
    setSecondaryAdminPasswordInput('');
    setSecondaryAdminConfirmPasswordInput('');
    setShowSecondaryAdminPass(false);
    setShowSecondaryAdminConfirmPass(false);
    setSecondaryAdminPermissions([]);
    setSecondaryAdminFormError(null);
    setIsAddSecondaryAdminOpen(false);
    setSecondaryAdminFeedback({
      message: `${assignedName} (${cleanEmail}) a été nommé administrateur secondaire avec ${grantedCount} droit${grantedCount > 1 ? 's' : ''}. Le mot de passe défini manuellement n’est plus affiché par sécurité.`,
      email: cleanEmail,
      tone: 'success'
    });

    onAddAuditLog({
      author: currentAdminName,
      date: new Date().toLocaleString('fr-FR'),
      actionType: 'add_secondary_admin',
      description: `Nomination de ${assignedName} (${cleanEmail}) comme Administrateur Secondaire (${grantedCount} permission(s))`,
      entityType: 'role',
      newState: newAdminUser
    });
  };

  // Principal Admin updates Secondary Admin granular permissions (including full revocation)
  const handleUpdateAdminPermissions = async (user: AdminUser, nextPermissions: AdminPermission[]) => {
    if (!isPrincipal || user.role !== 'admin_secondaire') return;
    setSavingAdminPermId(user.id);
    setAdminPermFeedback(null);
    try {
      const result = await adminApiFetch<{
        success?: boolean;
        error?: string;
        permissions?: AdminPermission[];
      }>(`/api/admin/users/${encodeURIComponent(user.id)}/permissions`, {
        method: 'PATCH',
        body: { permissions: nextPermissions }
      });
      if (!result.success) {
        alert(result.error || 'La mise à jour des droits a échoué.');
        return;
      }
      const updatedPermissions: AdminPermission[] = Array.isArray(result.permissions) ? result.permissions : nextPermissions;
      setAdminUsers((prev) =>
        prev.map((item) => (item.id === user.id ? { ...item, permissions: updatedPermissions } : item))
      );
      setAdminPermDrafts((prev) => {
        const next = { ...prev };
        delete next[user.id];
        return next;
      });
      setExpandedPermAdminId(null);
      setAdminPermFeedback(
        `Droits de ${user.name} mis à jour (${updatedPermissions.length} droit(s) actif(s)).`
      );
      onAddAuditLog({
        author: currentAdminName,
        date: new Date().toLocaleString('fr-FR'),
        actionType: 'update_secondary_admin_permissions',
        description: `Mise à jour des droits de ${user.email} : ${updatedPermissions.length} permission(s) active(s).`,
        entityType: 'role',
        newState: updatedPermissions
      });
      setTimeout(() => setAdminPermFeedback(null), 5000);
    } catch (err) {
      const message =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Impossible de joindre le serveur pour mettre à jour les droits.';
      alert(message);
    } finally {
      setSavingAdminPermId(null);
    }
  };

  // Principal Admin edits Secondary Admin password
  const handleSaveSecondaryAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPrincipal || !editingSecondaryAdminPass) return;
    const rawPass = editingSecondaryAdminPass.newPass;
    const confirmPass = editingSecondaryAdminPass.confirmPass ?? '';
    const passwordCheck = validateStrongPassword(rawPass, {
      email: editingSecondaryAdminPass.user.email,
      firstName: editingSecondaryAdminPass.user.name
    });
    if (!passwordCheck.isValid) {
      setEditingSecondaryAdminPass({
        ...editingSecondaryAdminPass,
        error: passwordCheck.error || INVESTOR_PASSWORD_ERROR
      });
      return;
    }
    if (rawPass !== confirmPass) {
      setEditingSecondaryAdminPass({
        ...editingSecondaryAdminPass,
        error: 'Les deux mots de passe ne correspondent pas.'
      });
      return;
    }

    setEditingSecondaryAdminPass({
      ...editingSecondaryAdminPass,
      busy: true,
      error: null
    });

    try {
      await adminApiFetch(
        `/api/admin/users/${encodeURIComponent(editingSecondaryAdminPass.user.id)}/password`,
        {
          method: 'PATCH',
          idempotencyKey: createIdempotencyKey('adm-pw'),
          body: { password: rawPass }
        }
      );
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Le serveur est momentanément indisponible. Le mot de passe n’a pas été modifié.';
      setEditingSecondaryAdminPass((prev) => (prev ? { ...prev, busy: false, error: msg } : null));
      return;
    }

    onAddAuditLog({
      author: currentAdminName,
      date: new Date().toLocaleString('fr-FR'),
      actionType: 'update_secondary_admin_password',
      description: `Modification manuelle du mot de passe de l'administrateur secondaire : ${editingSecondaryAdminPass.user.name} (${editingSecondaryAdminPass.user.email})`,
      entityType: 'role'
    });

    setAdminPermFeedback(`Mot de passe de ${editingSecondaryAdminPass.user.name} modifié avec succès.`);
    setTimeout(() => setAdminPermFeedback(null), 5000);
    setEditingSecondaryAdminPass(null);
  };

  // Principal Admin deletes Secondary Admin
  const handleDeleteSecondaryAdmin = (userId: string, userName: string, userEmail: string) => {
    if (!isPrincipal) {
      setSecondaryAdminFeedback({
        message: 'Action refusée : seul l’administrateur principal peut révoquer un compte administrateur.',
        tone: 'error'
      });
      return;
    }
    setConfirmModal({
      isOpen: true,
      title: 'Révoquer cet administrateur secondaire ?',
      message: `Supprimer définitivement le compte "${userName}" (${userEmail}) ? Il perdra immédiatement tout accès à l'administration.`,
      onConfirm: async () => {
        try {
          await adminApiDelete(`/api/admin/users/${encodeURIComponent(userId)}`);
          markEntityDeleted('adminUsers', userId);
          try {
            localStorage.removeItem('electromen_admin_users');
            const normEmail = userEmail.trim().toLowerCase();
            for (const store of [localStorage, sessionStorage]) {
              const keysToRemove: string[] = [];
              for (let i = 0; i < store.length; i += 1) {
                const key = store.key(i);
                if (!key) continue;
                if (key.includes(userId) || (normEmail && key.toLowerCase().includes(normEmail))) {
                  keysToRemove.push(key);
                }
              }
              for (const k of keysToRemove) store.removeItem(k);
            }
          } catch {}

          setAdminUsers((prev) => prev.filter((u) => u.id !== userId));
          if (expandedPermAdminId === userId) {
            setExpandedPermAdminId(null);
          }

          onAddAuditLog({
            author: currentAdminName,
            date: new Date().toLocaleString('fr-FR'),
            actionType: 'delete_secondary_admin',
            description: `Révocation et suppression définitive du compte administrateur secondaire : ${userName} (${userEmail})`,
            entityType: 'role'
          });

          setSecondaryAdminFeedback({
            message: `Le compte administrateur secondaire « ${userName} » (${userEmail}) a été révoqué et supprimé.`,
            tone: 'success'
          });
        } catch (err) {
          const msg =
            err instanceof AdminApiError
              ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
              : 'Le serveur est momentanément indisponible. Le compte administrateur n’a pas été supprimé.';
          setSecondaryAdminFeedback({
            message: msg,
            tone: 'error'
          });
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      }
    });
  };

  const resetCourseForm = () => {
    setEditingCourseId(null);
    setNewCourseTitle('');
    setNewCourseDomain('informatique');
    setNewCourseCategory('');
    setNewCoursePrice('');
    setNewCourseIsFree(false);
    setNewCourseLevel('');
    setNewCourseDuration('');
    setNewCourseCoursesCount('');
    setNewCourseImageUrl('');
    setCourseImageError(null);
    setNewCourseAccessUrl('');
    setNewCourseStatus('published');
    setNewCourseSummary('');
    setNewCourseDesc('');
    setNewCourseCurrency('FCFA');
    setNewCoursePrerequisites([]);
    setNewCourseDeliverables([]);
    setNewCourseDisplayOrder('');
    setNewCourseIsActive(true);
    setNewCourseCta({
      enabled: false,
      label: 'S’inscrire',
      actionType: 'enroll',
      targetUrl: '',
      whatsappNumber: '+22667314605',
      whatsappMessage: ''
    });
    setNewCoursePdfUrl('');
    setNewCoursePdfTitle('');
    setNewCourseVideoUrl('');
    setNewCourseModules([]);
    setCoursePublishMobile(true);
    setCoursePublishWebsite(false);
    setCourseTargetError(null);
    setVideoUploadState((prev) =>
      prev.target === 'course'
        ? { target: null, isUploading: false, progress: 0, message: '', error: null }
        : prev
    );
  };

  const handleEditCourse = (course: Course) => {
    if (!hasPerm('manage_courses')) return;
    const destinations = getPublicationDestinations(course);
    setEditingCourseId(course.id);
    setNewCourseTitle(course.title || '');
    setNewCourseDomain(course.domain || 'informatique');
    setNewCourseCategory(course.category || '');
    setNewCoursePrice(
      typeof course.price === 'number' && Number.isFinite(course.price) ? course.price : ''
    );
    setNewCourseIsFree(Boolean(course.isFree || course.price === 0));
    setNewCourseLevel(course.level || '');
    setNewCourseDuration(course.duration || '');
    const existingCount = course.coursesCount ?? course.modulesCount;
    setNewCourseCoursesCount(
      typeof existingCount === 'number' && Number.isFinite(existingCount) && existingCount >= 1
        ? existingCount
        : ''
    );
    setNewCourseImageUrl(course.imageUrl || '');
    setCourseImageError(null);
    setNewCourseAccessUrl(course.accessUrl || '');
    setNewCourseStatus(
      course.status === 'draft' || course.status === 'suspended' || course.status === 'archived'
        ? course.status
        : 'published'
    );
    setNewCourseSummary(course.summary || '');
    setNewCourseDesc(course.description || '');
    setNewCourseCurrency(course.currency || 'FCFA');
    setNewCoursePrerequisites(Array.isArray(course.prerequisites) ? course.prerequisites : []);
    setNewCourseDeliverables(Array.isArray(course.deliverables) ? course.deliverables : []);
    setNewCourseDisplayOrder(
      typeof course.displayOrder === 'number' && Number.isFinite(course.displayOrder) ? course.displayOrder : ''
    );
    setNewCourseIsActive(course.isActive !== false);
    setNewCourseCta({
      enabled: Boolean(course.cta?.enabled),
      label: course.cta?.label || 'S’inscrire',
      actionType: course.cta?.actionType || 'enroll',
      targetUrl: course.cta?.targetUrl || '',
      whatsappNumber: course.cta?.whatsappNumber || '+22667314605',
      whatsappMessage: course.cta?.whatsappMessage || ''
    });
    setNewCourseModules(Array.isArray(course.syllabus) ? course.syllabus : []);
    setNewCoursePdfUrl(course.pdfUrl || '');
    setNewCoursePdfTitle(course.pdfTitle || '');
    setNewCourseVideoUrl(course.videoUrl || '');
    setCoursePublishMobile(destinations.mobile);
    setCoursePublishWebsite(destinations.website);
    setCourseTargetError(null);
    setAcademySectionTab('courses');
    setCourseFormTab('general');
    setIsAddCourseOpen(true);
  };

  const handleCourseCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isValidImageFile(file)) {
      setCourseImageError('Veuillez sélectionner un fichier image valide (.jpg, .png, .webp).');
      return;
    }
    setCourseImageError(null);
    try {
      const publicUrl = await uploadFileToServer(file, {
        maxWidth: 800,
        maxHeight: 800,
        maxSizeBytes: 75 * 1024,
        target: 'course'
      });
      setNewCourseImageUrl(publicUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec du téléversement de l’affiche.';
      setCourseImageError(msg);
    }
  };

  // Handle Course Create or Update
  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPerm('manage_courses')) {
      alert('Action restreinte : Vous ne disposez pas du droit de gestion des formations.');
      return;
    }
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setCourseTargetError('Mode hors ligne : l’enregistrement d’une formation nécessite une connexion Internet.');
      return;
    }
    const targetError = validatePublishTargets({
      mobile: coursePublishMobile,
      website: coursePublishWebsite
    });
    if (targetError) {
      setCourseTargetError(targetError);
      return;
    }
    setCourseTargetError(null);
    if (!newCourseTitle.trim()) return;

    let finalImageUrl = newCourseImageUrl.trim();
    if (
      finalImageUrl &&
      (extractYouTubeVideoId(finalImageUrl) || /(?:vimeo\.com\/|\.(?:mp4|webm|mov)(?:[?#]|$))/i.test(finalImageUrl))
    ) {
      setCourseImageError(
        'Le champ Affiche accepte uniquement une image fixe (WebP, JPG, PNG ou URL d’image directe). Collez le lien vidéo dans le champ Vidéo.'
      );
      return;
    }
    setCourseImageError(null);
    if (finalImageUrl.startsWith('data:image/')) {
      finalImageUrl = await compressImageDataUrl(finalImageUrl, {
        maxWidth: 800,
        maxHeight: 800,
        quality: 0.72,
        maxSizeBytes: 75 * 1024,
        preferWebP: true
      });
    }

    if (!newCourseIsFree && (newCoursePrice === '' || !Number.isFinite(Number(newCoursePrice)) || Number(newCoursePrice) < 0)) {
      alert('Veuillez indiquer le prix en FCFA ou cocher 100% Gratuit.');
      return;
    }

    const parsedCoursesCount =
      newCourseCoursesCount !== '' && Number.isFinite(Number(newCourseCoursesCount)) && Number(newCourseCoursesCount) >= 1
        ? Math.floor(Number(newCourseCoursesCount))
        : undefined;
    const effectivePrice = newCourseIsFree ? 0 : Math.floor(Number(newCoursePrice));
    const existing = editingCourseId ? courses.find((c) => c.id === editingCourseId) : undefined;
    const finalVideoUrl = normalizeYouTubeUrlIfNeeded(newCourseVideoUrl);

    const selectedTargets: PublishDestinationSelection = {
      mobile: coursePublishMobile,
      website: coursePublishWebsite
    };

    const courseData: Course = {
      ...(existing || {}),
      id: editingCourseId || `crs-${Date.now()}`,
      title: newCourseTitle.trim(),
      category: newCourseCategory.trim(),
      domain: newCourseDomain,
      level: newCourseLevel.trim() || undefined,
      duration: newCourseDuration.trim() || undefined,
      price: effectivePrice,
      currency: newCourseCurrency.trim() || 'FCFA',
      isFree: Boolean(newCourseIsFree || effectivePrice === 0),
      summary: newCourseSummary.trim() || undefined,
      description: newCourseDesc.trim(),
      prerequisites: newCoursePrerequisites.filter((v) => v.trim().length > 0),
      deliverables: newCourseDeliverables.filter((v) => v.trim().length > 0),
      cta: {
        ...newCourseCta,
        label: newCourseCta.label.trim() || 'S’inscrire',
        targetUrl: (newCourseCta.targetUrl || '').trim(),
        whatsappNumber: (newCourseCta.whatsappNumber || '').trim() || '+22667314605',
        whatsappMessage: (newCourseCta.whatsappMessage || '').trim()
      },
      displayOrder: newCourseDisplayOrder === '' ? existing?.displayOrder : Number(newCourseDisplayOrder),
      isActive: newCourseIsActive,
      coursesCount: parsedCoursesCount,
      modulesCount: parsedCoursesCount,
      status: newCourseStatus,
      imageUrl: finalImageUrl || undefined,
      accessUrl: newCourseAccessUrl.trim() || undefined,
      hasAccessUrl: Boolean(newCourseAccessUrl.trim()),
      pdfUrl: newCoursePdfUrl.trim() || undefined,
      pdfTitle: newCoursePdfTitle.trim() || undefined,
      videoUrl: finalVideoUrl || undefined,
      syllabus: newCourseModules,
      publishedOnMobile: selectedTargets.mobile,
      publishedOnWebsite: selectedTargets.website
    };

    setIsSavingCourse(true);
    setAcademyActionFeedback(null);
    try {
      const destLabel = getPublicationBadge(courseData).label;
      if (editingCourseId) {
        await Promise.resolve(onUpdateCourse(courseData, selectedTargets));
        setAcademyActionFeedback({ type: 'success', message: `Formation « ${courseData.title} » mise à jour et synchronisée.` });
        onAddAuditLog({
          author: currentAdminName,
          date: new Date().toLocaleString('fr-FR'),
          actionType: 'update_course',
          description: `Mise à jour de la formation "${courseData.title}" [${destLabel}]`,
          entityType: 'course',
          newState: courseData,
          targetId: courseData.id
        });
      } else {
        await Promise.resolve(onAddCourse(courseData, selectedTargets));
        setAcademyActionFeedback({ type: 'success', message: `Formation « ${courseData.title} » créée et synchronisée.` });
        onAddAuditLog({
          author: currentAdminName,
          date: new Date().toLocaleString('fr-FR'),
          actionType: 'create_course',
          description: `Création du programme de formation "${courseData.title}" (${newCourseDomain}) [${destLabel}]`,
          entityType: 'course',
          newState: courseData,
          targetId: courseData.id
        });

        if (notifyCourseOnPublish && selectedTargets.mobile && onAddNotification) {
          onAddNotification({
            type: 'course',
            title: `Nouvelle Formation : ${courseData.title}`,
            message: `Nouveau programme ${newCourseDomain} : ${courseData.title} (${courseData.isFree ? 'Gratuit' : `${courseData.price} ${courseData.currency || 'FCFA'}`}).`,
            actionTab: 'solutions',
            priority: 'medium'
          });
        }
      }

      setIsAddCourseOpen(false);
      resetCourseForm();
    } catch (err) {
      setCourseTargetError(
        err instanceof Error ? err.message : 'Erreur lors de la sauvegarde de la formation.'
      );
      setAcademyActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde de la formation.'
      });
    } finally {
      setIsSavingCourse(false);
    }
  };

  // Admin writes to Investor Chat (text-only, anti-double-send lock)
  const handleSendAdminChatMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPerm('manage_content') || isSendingAdminChat || !onSendAdminMessage) return;
    if (!adminChatText.trim()) return;

    setIsSendingAdminChat(true);
    setAdminChatError(null);
    setAdminChatStatusMsg(null);
    try {
      const outcome = await Promise.resolve(onSendAdminMessage(adminChatText.trim(), adminChatBroadcastEmail));
      setAdminChatText('');
      if (adminChatBroadcastEmail && outcome && typeof outcome === 'object') {
        if (outcome.emailWarning) {
          setAdminChatStatusMsg(`Message publié dans l’espace, mais alerte e-mail : ${outcome.emailWarning}`);
        } else {
          setAdminChatStatusMsg(
            `Message publié et diffusé par e-mail à ${outcome.emailRecipientCount ?? 0} investisseur(s) inscrit(s).`
          );
        }
      }
      setAdminChatBroadcastEmail(false);
      onAddAuditLog({
        author: currentAdminName,
        date: new Date().toLocaleString('fr-FR'),
        actionType: 'admin_chat_message',
        description: `Message officiel envoyé sur l'espace Investisseurs${adminChatBroadcastEmail ? ' (avec diffusion e-mail)' : ''}`,
        entityType: 'chat'
      });
    } catch (err) {
      setAdminChatError(err instanceof Error ? err.message : 'Envoi du message refusé.');
    } finally {
      setIsSendingAdminChat(false);
    }
  };

  const handlePublishAnnouncementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      (!hasPerm('manage_content') && !hasPerm('manage_operations')) ||
      isPublishingAnnouncement ||
      !onPublishInvestorAnnouncement
    ) {
      return;
    }
    const cleanTitle = announcementTitle.trim();
    const cleanMessage = announcementMessage.trim();
    if (cleanTitle.length < 2 || cleanMessage.length < 5) {
      setAnnouncementFeedback({
        type: 'error',
        text: 'Veuillez saisir un objet (min. 2 caractères) et un message complet (min. 5 caractères).'
      });
      return;
    }

    setIsPublishingAnnouncement(true);
    setAnnouncementFeedback(null);
    try {
      const result = await onPublishInvestorAnnouncement({
        category: announcementCategory,
        title: cleanTitle,
        message: cleanMessage
      });
      setAnnouncementTitle('');
      setAnnouncementMessage('');
      if (result.emailWarning) {
        setAnnouncementFeedback({
          type: 'warning',
          text: `Publication enregistrée dans l’espace investisseur, mais envoi e-mail interrompu : ${result.emailWarning}`
        });
      } else {
        setAnnouncementFeedback({
          type: 'success',
          text: `Communication publiée et notification e-mail lancée pour ${result.recipientCount} investisseur(s) inscrit(s).`
        });
      }
    } catch (err) {
      setAnnouncementFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la publication.'
      });
    } finally {
      setIsPublishingAnnouncement(false);
    }
  };

  const activeTabMeta = allowedAdminTabs.find((tab) => tab.id === activeTab) || allowedAdminTabs[0];
  const pendingFundRequestsCount = syncedFundRequests.filter(
    (req) => req.status === 'En attente' || req.status === 'En cours de traitement'
  ).length;
  const pendingSubscriptionsCount = syncedSubscriptions.filter(
    (sub) => sub.status === 'pending_admin' || sub.status === 'approved_pending_payment'
  ).length;
  const pendingEnrollmentsCount = syncedCourseEnrollments.filter((enr) => enr.status === 'En attente').length;
  const pendingCustomOrdersCount = syncedCustomOrders.filter((ord) => ord.status === 'nouvelle').length;

  const getTabPendingCount = (
    tabId: 'dashboard' | 'realtime' | 'market' | 'academy' | 'content' | 'investors' | 'subscriptions' | 'funds' | 'roles' | 'gestion' | 'archives' | 'audit'
  ): number => {
    if (tabId === 'funds') return pendingFundRequestsCount;
    if (tabId === 'subscriptions') return pendingSubscriptionsCount;
    if (tabId === 'academy') return pendingEnrollmentsCount;
    if (tabId === 'investors') return pendingCustomOrdersCount;
    if (tabId === 'archives') return archives.length;
    if (tabId === 'audit') return auditLogs.length + siteGestionDecisions.length;
    return 0;
  };

  const siteDiagnosticIssues = useMemo(
    () => siteTableDiagnostics.filter((d) => d.status !== 'ok'),
    [siteTableDiagnostics]
  );

  return (
    <div className="admin-command-root pb-16 animate-fadeIn space-y-4">
      {!isOnline && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-semibold flex items-center gap-2.5"
        >
          <span className="material-symbols-outlined text-lg text-amber-700 shrink-0">wifi_off</span>
          <span>
            Mode hors ligne : la consultation du catalogue local reste possible, mais les actions administrateur nécessitant Internet (import CSV, création, édition ou suppression) sont temporairement bloquées.
          </span>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* =========================================================================
            DESKTOP SIDEBAR NAVIGATION
            ========================================================================= */}
        <aside className="hidden lg:flex lg:w-64 shrink-0 sticky top-5 flex-col bg-white border border-[#E6DEC8]/90 rounded-2xl shadow-[0_4px_20px_rgba(17,18,21,0.04)] overflow-hidden">
          <div className="px-4 py-3.5 bg-white border-b border-slate-100 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl border border-[#E6DEC8] bg-white p-0.5 flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/Image_1_397aca35.jpeg"
                alt="Logo officiel ELECTRO-MEN"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover rounded-lg"
              />
            </div>
            <div className="min-w-0">
              <p className="font-syne text-xs font-extrabold tracking-tight text-slate-900 uppercase truncate">
                ELECTRO<span className="text-[#9A6F07]">-MEN</span> · ADMIN
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {isPrincipal ? 'Administrateur principal' : currentAdminName}
              </p>
            </div>
          </div>

          <nav className="p-2.5 space-y-4 max-h-[calc(100vh-11rem)] overflow-y-auto" aria-label="Navigation administrateur">
            {adminNavSections.map((section) => {
              const sectionTabs = allowedAdminTabs.filter((tab) => tab.group === section.id);
              if (sectionTabs.length === 0) return null;
              return (
                <div key={section.id} className="space-y-1">
                  <p className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    {section.title}
                  </p>
                  {sectionTabs.map((tab) => {
                    const isActive = activeTab === tab.id;
                    const badgeCount = getTabPendingCount(tab.id);
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`w-full px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer text-left ${
                          isActive
                            ? 'bg-[#FBF7EC] text-[#7A5403] border border-[#D4AF37]/55 font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]'
                            : 'text-slate-600 hover:bg-[#FAF6EA]/70 hover:text-slate-900 border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className={`material-symbols-outlined text-[18px] shrink-0 ${
                              isActive ? 'text-[#A6790A]' : 'text-stone-400'
                            }`}
                          >
                            {tab.icon}
                          </span>
                          <span className="truncate">{tab.shortLabel}</span>
                        </span>

                        {tab.id === 'realtime' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold tabular-nums shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                            <span>{presenceBreakdown.total}</span>
                          </span>
                        ) : badgeCount > 0 ? (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${
                              tab.id === 'archives'
                                ? 'bg-stone-100 text-stone-600'
                                : 'bg-[#F5E8C3] text-[#7A5403] border border-[#D4AF37]/30'
                            }`}
                          >
                            {badgeCount}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          <div className="p-3 border-t border-slate-200 bg-white space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500 font-medium">Base site web</span>
              <span
                className={`font-semibold inline-flex items-center gap-1 ${
                  siteDiagnosticIssues.length > 0
                    ? 'text-rose-700'
                    : effectiveSiteSupabaseConfigured
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    siteDiagnosticIssues.length > 0
                      ? 'bg-rose-500'
                      : effectiveSiteSupabaseConfigured
                        ? 'bg-emerald-500'
                        : 'bg-amber-500'
                  }`}
                ></span>
                <span>
                  {siteDiagnosticIssues.length > 0
                    ? `${siteDiagnosticIssues.length} alerte(s)`
                    : effectiveSiteSupabaseConfigured
                      ? siteRealtimeStatus === 'subscribed'
                        ? 'Temps réel'
                        : 'Connectée'
                      : 'Non config.'}
                </span>
              </span>
            </div>
          </div>
        </aside>

        {/* =========================================================================
            MAIN WORKSPACE COLUMN
            ========================================================================= */}
        <div className="flex-1 min-w-0 w-full space-y-5">
          {/* En-tête carte blanche minimaliste à fine bordure supérieure dorée */}
          <header className="rounded-3xl bg-white border border-[#E6DEC8]/90 shadow-[0_8px_30px_rgba(17,18,21,0.05)] overflow-hidden">
            {/* Fine bande/bordure supérieure dorée */}
            <div
              aria-hidden="true"
              className="h-[3px] w-full bg-gradient-to-r from-[#DEC064] via-[#C59B27] to-[#E6CA74]"
            />

            <div className="px-5 pt-4 sm:px-6 sm:pt-5 space-y-4">
              {/* Ligne 1 : Identité ELECTRO-MEN · ADMIN + Badge pilule d'état temps réel */}
              <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl border border-[#E6DEC8] bg-white p-0.5 flex items-center justify-center shrink-0">
                    <img
                      src="/assets/aistudio/Image_1_397aca35.jpeg"
                      alt="Logo officiel ELECTRO-MEN"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover rounded-lg"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="font-syne text-sm font-extrabold tracking-tight text-slate-900 uppercase truncate">
                      ELECTRO<span className="text-[#9A6F07]">-MEN</span> · ADMIN
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {isPrincipal ? 'Administrateur principal' : `${currentAdminName} · Administrateur secondaire`}
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap shrink-0 ${
                    siteDiagnosticIssues.length > 0
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : effectiveSiteSupabaseConfigured
                        ? 'bg-emerald-50/80 text-emerald-800 border-[#C9B469]/60'
                        : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      siteDiagnosticIssues.length > 0
                        ? 'bg-rose-500'
                        : effectiveSiteSupabaseConfigured
                          ? 'bg-emerald-500'
                          : 'bg-slate-400'
                    }`}
                  />
                  <span>
                    {siteDiagnosticIssues.length > 0
                      ? `${siteDiagnosticIssues.length} alerte(s)`
                      : siteRealtimeStatus === 'subscribed'
                        ? 'Site Sync ON'
                        : effectiveSiteSupabaseConfigured
                          ? 'Synchronisé'
                          : 'Mobile'}
                  </span>
                </span>
              </div>

              {/* Ligne 2 : Fil d'Ariane + Grand titre en gras + Badge doré léger */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 font-medium">
                  <span>Console d&apos;Administration</span>
                  <span className="text-slate-300">/</span>
                  <span className="text-slate-800 font-semibold">{activeTabMeta?.label || 'Tableau de Bord'}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="font-syne text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                    {activeTabMeta?.label || 'Centre de Commande'}
                  </h1>
                  <span
                    className={`inline-flex items-center px-3 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border whitespace-nowrap ${
                      isPrincipal
                        ? 'bg-[#FBF7EC] text-[#7A5403] border-[#E3C979]'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {isPrincipal
                      ? 'SUPER-ADMIN PRINCIPAL'
                      : `ADMIN SECONDAIRE (${currentAdminPermissions.length} droit${currentAdminPermissions.length > 1 ? 's' : ''})`}
                  </span>
                </div>
              </div>

              {/* Ligne 3 : Actions principales regroupées sur une rangée nette */}
              <div className="flex flex-wrap items-center gap-2">
                {canViewRealtime && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('realtime')}
                    className="px-3.5 py-2 rounded-xl bg-emerald-50/80 hover:bg-emerald-100 border border-emerald-200/90 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 tabular-nums"
                    title="Ouvrir la console temps réel"
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>
                      {presenceBreakdown.total > 0
                        ? `${presenceBreakdown.total} en direct`
                        : 'En direct'}
                    </span>
                  </button>
                )}

                {isPrincipal && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextState = !isMaintenanceMode;
                      if (
                        confirm(
                          nextState
                            ? 'Mettre le site en veille / maintenance technique ? Les visiteurs verront l’écran de maintenance.'
                            : 'Désactiver le mode maintenance et réouvrir le site au public ?'
                        )
                      ) {
                        if (onToggleMaintenanceMode) onToggleMaintenanceMode(nextState);
                      }
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                      isMaintenanceMode
                        ? 'btn-gold-prestige'
                        : 'btn-gold-secondary'
                    }`}
                    title="Mettre le site en veille / maintenance"
                  >
                    <span className={`material-symbols-outlined text-[16px] ${isMaintenanceMode ? 'text-white' : 'text-[#9A6F07]'}`}>
                      {isMaintenanceMode ? 'build_circle' : 'offline_bolt'}
                    </span>
                    <span>{isMaintenanceMode ? 'Site en Maintenance' : 'Mettre en Veille'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onExitAdmin}
                  className="admin-gold-cta px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]">visibility</span>
                  <span>Vue Publique</span>
                </button>
              </div>
            </div>

            {/* Ligne 4 : Onglets alignés avec fine barre dorée uniquement sur l'onglet actif */}
            <nav
              aria-label="Onglets principaux administrateur"
              className="mt-4 px-5 sm:px-6 border-t border-slate-100 flex items-center gap-5 sm:gap-7 overflow-x-auto no-scrollbar"
            >
              {(['dashboard', 'roles', 'archives', 'audit'] as const).map((tabId) => {
                const tab = allowedAdminTabs.find((t) => t.id === tabId);
                if (!tab) return null;
                const isActive = activeTab === tab.id;
                const badgeCount = getTabPendingCount(tab.id);
                const tabLabel =
                  tabId === 'dashboard'
                    ? "Vue d'ensemble"
                    : tabId === 'roles'
                      ? 'Sécurité'
                      : tabId === 'archives'
                        ? 'Archives'
                        : 'Audit général';
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative py-3 text-xs sm:text-[13px] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors cursor-pointer border-b-2 -mb-px ${
                      isActive
                        ? 'border-[#C59B27] text-slate-900 font-bold'
                        : 'border-transparent text-slate-500 hover:text-slate-900 font-medium'
                    }`}
                  >
                    <span
                      className={`material-symbols-outlined text-[17px] ${
                        isActive ? 'text-[#A6790A]' : 'text-slate-400'
                      }`}
                    >
                      {tab.icon}
                    </span>
                    <span>{tabLabel}</span>
                    {badgeCount > 0 && (
                      <span
                        className={`text-[11px] font-semibold tabular-nums ${
                          isActive ? 'text-[#8A6304]' : 'text-slate-400'
                        }`}
                      >
                        ({badgeCount})
                      </span>
                    )}
                  </button>
                );
              })}

              {/* Autres sections accessibles sur mobile (masquées sur desktop car présentes dans le menu latéral) */}
              {allowedAdminTabs
                .filter((t) => !['dashboard', 'roles', 'archives', 'audit'].includes(t.id))
                .map((tab) => {
                  const isActive = activeTab === tab.id;
                  const badgeCount = getTabPendingCount(tab.id);
                  return (
                    <button
                      key={`mob-${tab.id}`}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`lg:hidden relative py-3 text-xs inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors cursor-pointer border-b-2 -mb-px ${
                        isActive
                          ? 'border-[#C59B27] text-slate-900 font-bold'
                          : 'border-transparent text-slate-500 hover:text-slate-900 font-medium'
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-[17px] ${
                          isActive ? 'text-[#A6790A]' : 'text-slate-400'
                        }`}
                      >
                        {tab.icon}
                      </span>
                      <span>{tab.shortLabel}</span>
                      {badgeCount > 0 && (
                        <span
                          className={`text-[11px] font-semibold tabular-nums ${
                            isActive ? 'text-[#8A6304]' : 'text-slate-400'
                          }`}
                        >
                          ({badgeCount})
                        </span>
                      )}
                    </button>
                  );
                })}
            </nav>
          </header>

          {/* Diagnostic global visible si erreur PGRST205 / RLS / API détectée */}
          {(siteDiagnosticIssues.length > 0 || (siteGestionSyncError && activeTab !== 'roles')) && activeTab !== 'audit' && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-lg text-rose-700 shrink-0">warning</span>
                <div className="space-y-0.5 min-w-0">
                  <p className="font-bold">
                    {siteDiagnosticIssues.length > 0
                      ? `${siteDiagnosticIssues.length} table(s) Supabase en erreur (${siteDiagnosticIssues.map((i) => `${i.table}${i.code ? `:${i.code}` : ''}`).join(', ')})`
                      : 'Erreur de synchronisation /gestion'}
                  </p>
                  {siteGestionSyncError && (
                    <p className="text-rose-800 truncate">{siteGestionSyncError}</p>
                  )}
                </div>
              </div>
              {(isPrincipal || hasPerm('view_audit')) && (
                <button
                  type="button"
                  onClick={() => setActiveTab('audit')}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-100 border border-rose-300 text-rose-800 font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Voir le diagnostic
                </button>
              )}
            </div>
          )}

      {/* =========================================================================
          TAB: DASHBOARD OVERVIEW
          ========================================================================= */}
      {activeTab === 'dashboard' && (
        <div className="space-y-5 animate-fadeIn">
          {/* Fast KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-2xl bg-white border border-[#E6DEC8] hover:border-[#C59B27] transition-colors shadow-[0_1px_2px_rgba(17,18,21,0.04)] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500 font-semibold">Catalogue Produits</span>
                <span className="w-8 h-8 rounded-lg bg-[#FBF7EC] border border-[#E8D59C] text-[#9A6F07] flex items-center justify-center">
                  <span className="material-symbols-outlined text-base">inventory_2</span>
                </span>
              </div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">
                {products.length} <span className="text-xs font-semibold text-slate-500">réf.</span>
              </div>
              <span className="text-[11px] text-slate-500">
                Électronique, Électrotech &amp; Informatique
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-[#E6DEC8] hover:border-[#C59B27] transition-colors shadow-[0_1px_2px_rgba(17,18,21,0.04)] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500 font-semibold">Programmes Formations</span>
                <span className="w-8 h-8 rounded-lg bg-[#FBF7EC] border border-[#E8D59C] text-[#9A6F07] flex items-center justify-center">
                  <span className="material-symbols-outlined text-base">school</span>
                </span>
              </div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">
                {courses.length} <span className="text-xs font-semibold text-slate-500">cours</span>
              </div>
              {pendingEnrollmentsCount > 0 && (
                <span className="text-[11px] text-slate-500">
                  <span className="tabular-nums">{pendingEnrollmentsCount}</span> inscription(s) en attente
                </span>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-white border border-[#E6DEC8] hover:border-[#C59B27] transition-colors shadow-[0_1px_2px_rgba(17,18,21,0.04)] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500 font-semibold">Actionnariat Partenaire</span>
                <span className="w-8 h-8 rounded-lg bg-[#FBF7EC] border border-[#E8D59C] text-[#9A6F07] flex items-center justify-center">
                  <span className="material-symbols-outlined text-base">verified_user</span>
                </span>
              </div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">
                {subscriptions.length} <span className="text-xs font-semibold text-slate-500">dossiers</span>
              </div>
              {registeredInvestors.length > 0 && (
                <span className="text-[11px] text-slate-500">
                  <span className="tabular-nums">{registeredInvestors.length}</span> investisseur(s) inscrit(s)
                </span>
              )}
            </div>

            {canViewRealtime ? (
              <button
                type="button"
                onClick={() => setActiveTab('realtime')}
                className="p-4 rounded-2xl bg-white border border-[#E6DEC8] hover:border-[#C59B27] shadow-[0_1px_2px_rgba(17,18,21,0.04)] text-left cursor-pointer transition-colors flex flex-col justify-between gap-2 group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-semibold">Activité en Direct</span>
                  <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span>EN DIRECT</span>
                  </span>
                </div>
                <div className="text-2xl font-bold text-emerald-700 tabular-nums">
                  {presenceBreakdown.total}{' '}
                  <span className="text-xs text-slate-500 font-semibold">
                    connecté{presenceBreakdown.total > 1 ? 's' : ''}
                  </span>
                </div>
                <span className="text-[11px] text-[#8A6304] font-semibold group-hover:underline">
                  Ouvrir la console temps réel →
                </span>
              </button>
            ) : (
              <div className="p-4 rounded-2xl bg-white border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)] text-left flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-semibold">Profil Administrateur</span>
                  <span className="w-8 h-8 rounded-lg bg-[#FBF7EC] border border-[#E8D59C] text-[#9A6F07] flex items-center justify-center">
                    <span className="material-symbols-outlined text-base">verified</span>
                  </span>
                </div>
                <div className="text-xl font-bold text-slate-900 tabular-nums">
                  {currentAdminPermissions.length} droit{currentAdminPermissions.length > 1 ? 's' : ''}
                </div>
                <span className="text-[11px] text-slate-500">
                  Accès délégué par l’admin principal
                </span>
              </div>
            )}
          </div>

          {/* Pending Operational Queue Summary */}
          {(pendingFundRequestsCount > 0 || pendingSubscriptionsCount > 0 || pendingEnrollmentsCount > 0 || pendingCustomOrdersCount > 0) && (
            <div className="p-4 rounded-2xl bg-white border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)] space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#9A6F07] text-lg">notifications_active</span>
                  <span>Éléments en attente de validation</span>
                </h2>
                <span className="text-[11px] text-slate-500 font-medium">Accès direct en 1 clic</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 text-xs">
                {pendingFundRequestsCount > 0 &&
                  (hasPerm('manage_funds') ||
                    hasPerm('manage_wallet_adjust') ||
                    hasPerm('approve_investments_payments')) && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('funds')}
                    className="p-3 rounded-xl bg-[#FBF7EC]/80 hover:bg-[#F5EBD0] border border-[#E5D29A] text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <div>
                      <span className="block font-bold text-slate-900">Dépôts &amp; Retraits</span>
                      <span className="text-[11px] text-slate-600 tabular-nums">{pendingFundRequestsCount} demande(s)</span>
                    </div>
                    <span className="material-symbols-outlined text-[#9A6F07] text-lg">arrow_forward</span>
                  </button>
                )}
                {pendingSubscriptionsCount > 0 &&
                  (hasPerm('manage_subscriptions') || hasPerm('approve_investments_payments')) && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('subscriptions')}
                    className="p-3 rounded-xl bg-[#FBF7EC]/80 hover:bg-[#F5EBD0] border border-[#E5D29A] text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <div>
                      <span className="block font-bold text-slate-900">Souscriptions parts</span>
                      <span className="text-[11px] text-slate-600 tabular-nums">{pendingSubscriptionsCount} dossier(s)</span>
                    </div>
                    <span className="material-symbols-outlined text-[#9A6F07] text-lg">arrow_forward</span>
                  </button>
                )}
                {pendingEnrollmentsCount > 0 && hasPerm('manage_courses') && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('academy')}
                    className="p-3 rounded-xl bg-[#FBF7EC]/80 hover:bg-[#F5EBD0] border border-[#E5D29A] text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <div>
                      <span className="block font-bold text-slate-900">Inscriptions cours</span>
                      <span className="text-[11px] text-slate-600 tabular-nums">{pendingEnrollmentsCount} paiement(s)</span>
                    </div>
                    <span className="material-symbols-outlined text-[#9A6F07] text-lg">arrow_forward</span>
                  </button>
                )}
                {pendingCustomOrdersCount > 0 && (hasPerm('manage_content') || hasPerm('manage_investors')) && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('investors')}
                    className="p-3 rounded-xl bg-[#FBF7EC]/80 hover:bg-[#F5EBD0] border border-[#E5D29A] text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <div>
                      <span className="block font-bold text-slate-900">Commandes sur devis</span>
                      <span className="text-[11px] text-slate-600 tabular-nums">{pendingCustomOrdersCount} demande(s)</span>
                    </div>
                    <span className="material-symbols-outlined text-[#9A6F07] text-lg">arrow_forward</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Quick Shortcuts */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)] space-y-3">
            <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-[#9A6F07] text-lg">rocket_launch</span>
              <span>Actions Rapides de Gestion</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              {hasPerm('manage_products') && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('market');
                    setIsAddProdOpen(true);
                    setNewProdDomain('informatique');
                  }}
                  className="p-3.5 rounded-xl bg-[#FAF7EF] hover:bg-[#FBF7EC] border border-[#E6DEC8] hover:border-[#C59B27] text-left font-bold text-slate-800 flex items-center justify-between cursor-pointer transition-colors"
                >
                  <span>+ Ajouter Matériel Informatique</span>
                  <span className="material-symbols-outlined text-base text-[#9A6F07]">laptop_mac</span>
                </button>
              )}

              {(hasPerm('manage_subscriptions') || hasPerm('manage_profit_distributions')) && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('subscriptions');
                    openProfitDistributionModal();
                  }}
                  className="p-3.5 rounded-xl bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-200 text-left font-bold text-emerald-900 flex items-center justify-between cursor-pointer transition-colors"
                >
                  <span>+ Distribuer des Dividendes</span>
                  <span className="material-symbols-outlined text-base text-emerald-700">account_balance_wallet</span>
                </button>
              )}

              {(hasPerm('manage_content') || hasPerm('manage_investors')) && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('investors');
                  }}
                  className="p-3.5 rounded-xl bg-[#FAF7EF] hover:bg-[#FBF7EC] border border-[#E6DEC8] hover:border-[#C59B27] text-left font-bold text-slate-800 flex items-center justify-between cursor-pointer transition-colors"
                >
                  <span className="tabular-nums">Modérer la Messagerie ({investorMessages.length})</span>
                  <span className="material-symbols-outlined text-base text-[#9A6F07]">forum</span>
                </button>
              )}
            </div>
          </div>

          {/* CENTRE OFFICIEL DE NETTOYAGE & PURGE DES DONNÉES DE TEST */}
          {isPrincipal && (
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-rose-200 shadow-2xs space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-xl">delete_sweep</span>
                  </span>
                  <div>
                    <h3 className="font-syne text-sm font-bold text-slate-900">
                      Purge des Données de Test
                    </h3>
                  </div>
                </div>
                <span className="text-[10px] bg-rose-50 text-rose-700 border border-rose-200 font-bold px-2.5 py-1 rounded-full uppercase self-start sm:self-center whitespace-nowrap">
                  Direction Générale
                </span>
              </div>

              {adminPurgeFeedback && (
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
                  <span>{adminPurgeFeedback}</span>
                  <button
                    type="button"
                    onClick={() => setAdminPurgeFeedback(null)}
                    className="text-emerald-700 hover:text-emerald-950 font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 pt-1 text-xs">
                {/* 1. Purger demandes */}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmModal({
                      isOpen: true,
                      title: 'Purger toutes les demandes ?',
                      message:
                        'Purger TOUTES les demandes de souscription et les demandes de dépôt/retrait enregistrées en base de données ? Cette action remettra les compteurs de demandes à zéro.',
                      onConfirm: async () => {
                        const ok = await Promise.resolve(onPurgeTestData?.('requests'));
                        if (ok !== false) {
                          onAddAuditLog({
                            author: currentAdminName,
                            date: new Date().toLocaleString('fr-FR'),
                            actionType: 'purge_requests',
                            description: 'Purge complète des demandes utilisateurs (Souscriptions, Dépôts, Retraits)',
                            entityType: 'wallet'
                          });
                          setAdminPurgeFeedback('Toutes les demandes de souscription et de trésorerie ont été purgées en base de données.');
                        }
                        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                      }
                    });
                  }}
                  className="p-3.5 rounded-xl bg-slate-50/70 hover:bg-rose-50/70 border border-slate-200 hover:border-rose-300 text-slate-800 flex flex-col justify-between gap-2 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-1.5 font-bold text-rose-700">
                    <span className="material-symbols-outlined text-base">receipt_long</span>
                    <span>Purger les Demandes</span>
                  </div>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Efface les {subscriptions.length} souscription(s) et {fundRequests.length} demande(s) de fonds.
                  </span>
                </button>

                {/* 2. Purger investisseurs */}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmModal({
                      isOpen: true,
                      title: 'Purger tous les comptes investisseurs ?',
                      message:
                        'Purger TOUS les comptes investisseurs enregistrés en base de données ? Seuls les futurs comptes créés officiellement par les utilisateurs apparaîtront.',
                      onConfirm: async () => {
                        const ok = await Promise.resolve(onPurgeTestData?.('investors'));
                        if (ok !== false) {
                          onAddAuditLog({
                            author: currentAdminName,
                            date: new Date().toLocaleString('fr-FR'),
                            actionType: 'purge_investors',
                            description: 'Purge complète des comptes investisseurs de test',
                            entityType: 'investor'
                          });
                          setAdminPurgeFeedback('Tous les comptes investisseurs ont été purgés en base de données.');
                        }
                        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                      }
                    });
                  }}
                  className="p-3.5 rounded-xl bg-slate-50/70 hover:bg-amber-50/70 border border-slate-200 hover:border-amber-300 text-slate-800 flex flex-col justify-between gap-2 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-1.5 font-bold text-amber-800">
                    <span className="material-symbols-outlined text-base">group_remove</span>
                    <span>Purger les Investisseurs</span>
                  </div>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Efface les {registeredInvestors.length} compte(s) investisseur(s) de test.
                  </span>
                </button>

                {/* 3. Purger portefeuilles */}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmModal({
                      isOpen: true,
                      title: 'Purger les portefeuilles et transactions ?',
                      message:
                        'Purger l’historique des transactions financières, les distributions de bénéfices et réinitialiser les soldes des portefeuilles à zéro en base de données ?',
                      onConfirm: async () => {
                        const ok = await Promise.resolve(onPurgeTestData?.('wallets'));
                        if (ok !== false) {
                          onAddAuditLog({
                            author: currentAdminName,
                            date: new Date().toLocaleString('fr-FR'),
                            actionType: 'purge_wallets',
                            description: 'Purge des transactions et réinitialisation des portefeuilles financiers',
                            entityType: 'wallet'
                          });
                          setAdminPurgeFeedback('Historique des transactions et soldes des portefeuilles remis à zéro en base de données.');
                        }
                        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                      }
                    });
                  }}
                  className="p-3.5 rounded-xl bg-[#FAF7EF] hover:bg-[#FBF7EC] border border-[#E6DEC8] hover:border-[#C59B27] text-slate-800 flex flex-col justify-between gap-2 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-1.5 font-bold text-[#8A6304]">
                    <span className="material-symbols-outlined text-base">account_balance</span>
                    <span>Purger les Portefeuilles</span>
                  </div>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Efface les {transactions.length} transaction(s) et remet les soldes à 0 F.
                  </span>
                </button>

                {/* 4. Remise à zéro intégrale */}
                <button
                  type="button"
                  onClick={() => {
                    setResetConfirmedCheckbox(false);
                    setResetError(null);
                    setResetSuccessMessage(null);
                    setIsTotalResetModalOpen(true);
                  }}
                  className="p-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white flex flex-col justify-between gap-2 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-1.5 font-bold text-white">
                    <span className="material-symbols-outlined text-base">restart_alt</span>
                    <span>Remise à Zéro Totale</span>
                  </div>
                  <span className="text-[11px] text-rose-100">
                    Procédure sécurisée avec sauvegarde JSON &amp; Code Maître.
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB: UTILISATEURS CONNECTÉS EN TEMPS RÉEL (FLUX SERVEUR SSE & SESSIONS)
          ========================================================================= */}
      {activeTab === 'realtime' && (
        <div className="space-y-4 animate-fadeIn">
          {/* Header */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)]">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold uppercase">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span>{realtimeConnected ? 'Flux SSE Temps Réel Actif' : 'Reconnexion SSE...'}</span>
                </span>
                <span className="text-xs text-slate-400 font-mono">Ping 10s • Émission directe</span>
              </div>
              <h2 className="font-syne text-base sm:text-lg font-bold text-slate-900">
                Utilisateurs Connectés
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold whitespace-nowrap shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Flux temps réel</span>
              </span>
            </div>
          </div>

          {/* Breakdown KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-2xl bg-white border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)]">
              <span className="text-[11px] text-slate-500 font-semibold block">Total Connectés</span>
              <div className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">{presenceBreakdown.total}</div>
              <span className="text-[10px] text-slate-400">Sessions ouvertes</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)]">
              <span className="text-[11px] text-slate-500 font-semibold block">Investisseurs</span>
              <div className="text-2xl font-bold text-[#8A6304] mt-1 tabular-nums">{presenceBreakdown.investors}</div>
              <span className="text-[10px] text-slate-500 font-medium">Comptes partenaires</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)]">
              <span className="text-[11px] text-slate-500 font-semibold block">Clients Connectés</span>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{presenceBreakdown.clients}</div>
              <span className="text-[10px] text-slate-500 font-medium">Acheteurs boutiques</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)]">
              <span className="text-[11px] text-slate-500 font-semibold block">Visiteurs Publics</span>
              <div className="text-2xl font-bold text-slate-700 mt-1 tabular-nums">{presenceBreakdown.visitors}</div>
              <span className="text-[10px] text-slate-400">Non authentifiés</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)]">
              <span className="text-[11px] text-slate-500 font-semibold block">Administrateurs</span>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{presenceBreakdown.admins}</div>
              <span className="text-[10px] text-slate-500 font-medium">Console de gestion</span>
            </div>
          </div>

          {/* Active Sessions Table */}
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-[0_1px_2px_rgba(17,18,21,0.04)] overflow-hidden">
            <div className="p-3.5 bg-[#FAF7EF] border-b border-[#ECE6D6] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#9A6F07] text-lg">radar</span>
                <span className="font-syne text-xs font-bold text-slate-800 tabular-nums">
                  Sessions Utilisateurs en Ligne ({liveUsers.length})
                </span>
              </div>
              <span className="text-[10px] text-slate-400">
                Expiration automatique après 35s d&apos;inactivité
              </span>
            </div>

            {liveUsers.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-[#FBF7EC] border border-[#E5D29A] text-[#9A6F07] flex items-center justify-center mx-auto">
                  <span className="material-symbols-outlined text-2xl">sensors_off</span>
                </div>
                <h4 className="font-syne text-xs font-bold text-slate-800">Aucun utilisateur connecté pour le moment</h4>
                <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                  Dès qu&apos;un client, investisseur ou visiteur ouvrira l&apos;application, sa session s&apos;affichera ici en direct avec son statut et sa navigation.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 overflow-x-auto">
                <div className="grid grid-cols-12 gap-2 p-2.5 bg-[#FAF7EF] text-[10px] font-bold text-slate-500 uppercase tracking-wider min-w-[700px]">
                  <div className="col-span-3">Utilisateur / Session</div>
                  <div className="col-span-2">Rôle</div>
                  <div className="col-span-2">Page Consultée</div>
                  <div className="col-span-2">Appareil &amp; OS</div>
                  <div className="col-span-2">Activité</div>
                  <div className="col-span-1 text-right">Action</div>
                </div>

                {liveUsers.map((session) => {
                  const roleBadgeClass =
                    session.userRole === 'admin'
                      ? 'bg-[#FCEAA7]/75 text-[#4A3100] border border-[#D4AF37]'
                      : session.userRole === 'investor'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : session.userRole === 'client'
                      ? 'bg-[#FBF7EC] text-[#7D5903] border border-[#E5D29A]'
                      : 'bg-slate-50 text-slate-600 border border-slate-200';

                  const roleLabel =
                    session.userRole === 'admin'
                      ? 'Admin'
                      : session.userRole === 'investor'
                      ? 'Investisseur'
                      : session.userRole === 'client'
                      ? 'Client'
                      : 'Visiteur';

                  return (
                    <div
                      key={session.sessionId}
                      className="grid grid-cols-12 gap-2 p-3 items-center hover:bg-[#FAF7EF]/70 transition-colors text-xs text-slate-800 min-w-[700px]"
                    >
                      {/* Utilisateur */}
                      <div className="col-span-3 flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-[#FBF7EC] border border-[#E5D29A] flex items-center justify-center font-bold text-[#8A6304] text-xs shrink-0">
                          {session.userName ? session.userName.charAt(0).toUpperCase() : 'U'}
                        </div>
                        <div className="truncate">
                          <span className="font-bold text-slate-900 block truncate">{session.userName}</span>
                          <span className="text-[10px] text-slate-400 font-mono truncate block">
                            {session.userEmail || session.sessionId.slice(0, 14)}
                          </span>
                        </div>
                      </div>

                      {/* Rôle */}
                      <div className="col-span-2">
                        <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${roleBadgeClass}`}>
                          {roleLabel}
                        </span>
                      </div>

                      {/* Page */}
                      <div className="col-span-2 flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-xs text-slate-400">arrow_forward</span>
                        <span className="font-semibold text-slate-800 capitalize truncate">
                          {session.currentTab || 'Accueil'}
                        </span>
                      </div>

                      {/* Appareil */}
                      <div className="col-span-2 text-[11px] text-slate-600">
                        <div className="flex items-center gap-1 font-semibold truncate">
                          <span className="material-symbols-outlined text-xs text-slate-400">
                            {session.deviceType === 'Mobile' ? 'smartphone' : session.deviceType === 'Tablette' ? 'tablet' : 'laptop'}
                          </span>
                          <span>{session.deviceType}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 truncate block">{session.browser}</span>
                      </div>

                      {/* Activité */}
                      <div className="col-span-2 text-[11px] tabular-nums">
                        <span className="font-semibold text-emerald-700 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                          <span>Il y a {session.secondsAgo || 0}s</span>
                        </span>
                        <span className="text-[10px] text-slate-400 block">
                          Durée : {session.durationMinutes || 1} min
                        </span>
                      </div>

                      {/* Action */}
                      <div className="col-span-1 text-right">
                        {isPrincipal && (
                          <button
                            type="button"
                            disabled={disconnectingSid === session.sessionId}
                            onClick={() => handleDisconnectSession(session.sessionId)}
                            className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[10px] cursor-pointer transition-colors"
                            title="Forcer la déconnexion de cette session"
                          >
                            {disconnectingSid === session.sessionId ? '...' : 'Éjecter'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB: GESTION DES PRODUITS (3 RAYONS AVEC IMPORT PHOTO REELLE)
          ========================================================================= */}
      {activeTab === 'market' && (
        <div className="space-y-4 animate-fadeIn">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-syne text-base sm:text-lg font-bold text-slate-900">
                Produits &amp; Catalogues
              </h2>
            </div>
            {hasPerm('manage_products') && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddGroupModalOpen(true)}
                  className="py-2 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-sm text-[#8A6304]">category</span>
                  <span>+ Nouveau Groupe / Famille</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const nextOpen = !isAddProdOpen;
                    setEditingProductId(null);
                    if (nextOpen) {
                      setNewProdName('');
                      setNewProdBrand('');
                      setNewProdRef('');
                      setNewProdPrice('');
                      setNewProdOldPrice('');
                      setNewProdStock('');
                      setNewProdStockStatus('in_stock');
                      setNewProdDesc('');
                      setNewProdSpecRows([]);
                      setNewProdDatasheetUrl('');
                      setDatasheetUploadState({ isUploading: false, progress: 0, message: '', error: null });
                      setNewProdImage('');
                      setNewProdHasRealPhoto(false);
                      setNewProdVideoUrl('');
                      setNewProdIsDraft(false);
                      setNewProdIsFeaturedOnHome(false);
                      setNewProdIsPromo(false);
                      setNewProdIsNew(false);
                      setNewProdIsFlashSale(false);
                      setNewProdWhatsappNumber('');
                      setNewProdWebCarousel(false);
                      setNewProdWebSeenSection(false);
                      setNewProdWebDiscover(false);
                      setNewProdWebFeatured(false);
                      setNewProdWebMoreChoice(false);
                      setNewProdAppFeatured(false);
                      setPublishToMobile(true);
                      setPublishToWebsite(true);
                      userTouchedWebsiteToggleRef.current = false;
                      activeEditCheckIdRef.current = null;
                      setPublishTargetError(null);
                    }
                    setIsAddProdOpen(nextOpen);
                  }}
                  className="py-2 px-3.5 rounded-xl admin-gold-cta text-[#3B2600] font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-sm">
                    {isAddProdOpen ? 'close' : 'add'}
                  </span>
                  <span>{isAddProdOpen ? 'Fermer' : 'Nouveau Produit'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Formulaire d'ajout / modification */}
          {isAddProdOpen && hasPerm('manage_products') && (
            <form
              onSubmit={handleSaveProduct}
              className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs space-y-4 text-xs text-slate-800"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span className="material-symbols-outlined text-lg text-[#8A6304]">
                    {editingProductId ? 'edit_note' : 'add_box'}
                  </span>
                  <span>{editingProductId ? 'Modifier le Produit' : 'Ajouter un Produit au Catalogue'}</span>
                </h3>
                <span className="px-2.5 py-0.5 rounded-full bg-[#FBF7EC] border border-[#E5D29A] text-[11px] text-[#8A6304] font-semibold">
                  Rayon : {newProdDomain.toUpperCase()}
                </span>
              </div>

              {/* Carte 1 : Infos & Prix */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-white border border-[#E6DEC8] space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-[#FCEAA7] text-[#3B2600] text-[10px] font-black inline-flex items-center justify-center">1</span>
                    <span>Infos &amp; Prix</span>
                  </h4>
                  <span className="text-[10px] font-semibold text-slate-500">Champs essentiels du produit</span>
                </div>
              {/* 1. Rayon & Nom */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] text-slate-700 font-semibold block mb-1">Rayon / Domaine *</label>
                  <select
                    value={newProdDomain}
                    onChange={(e) => {
                      const nextDomain = e.target.value as any;
                      setNewProdDomain(nextDomain);
                      handleProductNameChange(newProdName, nextDomain, true);
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 outline-none focus:border-[#B8860B] font-semibold"
                  >
                    <option value="informatique">Équipements Informatiques</option>
                    <option value="electronique">Électronique Haute Précision</option>
                    <option value="electrotechnique">Électrotechnique &amp; Puissance</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-slate-700 font-semibold block mb-1">Nom du Produit *</label>
                  <input
                    type="text"
                    required
                    value={newProdName}
                    onChange={(e) => handleProductNameChange(e.target.value)}
                    placeholder="Ex: Dell Latitude 5420 i7 16GB"
                    className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 outline-none focus:border-[#B8860B]"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-slate-700 font-semibold block mb-1">Marque / Fabricant</label>
                  <input
                    type="text"
                    value={newProdBrand}
                    onChange={(e) => setNewProdBrand(e.target.value)}
                    placeholder="Ex: Dell, Cisco, Schneider, ESPRESSIF..."
                    className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 outline-none focus:border-[#B8860B]"
                  />
                </div>
              </div>

              {/* Drapeau / Pays d'origine du produit (affiché en haut à gauche sur la carte) */}
              <div>
                <CountryFlagSelect
                  label="Pays / Drapeau du produit (badge discret en haut à gauche)"
                  value={newProdCountryCode}
                  onChange={(code, name, flag) => {
                    setNewProdCountryCode(code);
                    setNewProdCountry(name);
                    setNewProdFlag(flag);
                  }}
                />
              </div>

              {/* 2. Catégorie automatique & Référence */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] text-slate-700 font-semibold block mb-1">
                    Sous-Catégorie ({newProdCategoryAutoDetected})
                  </label>
                  <select
                    value={newProdSubGroup}
                    onChange={(e) => {
                      setNewProdSubGroup(e.target.value);
                      const currentGroups = domainGroups?.[newProdDomain as 'electronique' | 'electrotechnique' | 'informatique'] || [];
                      const found = currentGroups.find((g) => g.id === e.target.value);
                      if (found) setNewProdCategoryAutoDetected(found.label);
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 outline-none focus:border-[#B8860B] font-semibold"
                  >
                    {(domainGroups?.[newProdDomain as 'electronique' | 'electrotechnique' | 'informatique'] || []).map((grp) => (
                      <option key={grp.id} value={grp.id}>
                        {grp.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-slate-700 font-semibold block mb-1">Référence Article</label>
                  <input
                    type="text"
                    value={newProdRef}
                    onChange={(e) => setNewProdRef(e.target.value)}
                    placeholder="Ex: DELL-LAT-5420"
                    className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 outline-none focus:border-[#B8860B] font-mono"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-700 font-semibold block mb-1">Prix réel de vente (FCFA) *</label>
                    <input
                      type="number"
                      required
                      min={0}
                      value={newProdPrice}
                      onChange={(e) => setNewProdPrice(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder="Ex: 150000"
                      className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 outline-none focus:border-[#B8860B] font-bold font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-700 font-semibold block mb-1">
                      Prix barré (FCFA) <span className="text-slate-400 font-normal">(Optionnel)</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={newProdOldPrice}
                      onChange={(e) => setNewProdOldPrice(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder="Ex: 180000"
                      className="w-full bg-white border border-slate-200 rounded-xl p-2.5 outline-none focus:border-[#B8860B] line-through text-slate-500 font-mono tabular-nums"
                    />
                  </div>
                </div>

                {/* État de disponibilité du produit (3 états) */}
                <div className="col-span-1 sm:col-span-3 p-3.5 rounded-xl bg-slate-50/70 border border-slate-200 space-y-3">
                  <div>
                    <label className="text-xs text-slate-900 font-bold flex items-center gap-1.5 mb-1">
                      <span className="material-symbols-outlined text-[#8A6304] text-sm">inventory_2</span>
                      <span>État de Disponibilité du Produit *</span>
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Définissez si le composant est en stock, temporairement épuisé ou proposé sur commande avec délai d’approvisionnement.
                    </p>
                  </div>

                  {/* 3 options de sélection claires */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNewProdStockStatus('in_stock');
                      }}
                      className={`p-3 rounded-xl border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                        newProdStockStatus === 'in_stock'
                          ? 'bg-emerald-50/80 border-emerald-500 ring-1 ring-emerald-500/20'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800">
                          <span className="material-symbols-outlined text-sm text-emerald-600">check_circle</span>
                          <span>1. En Stock</span>
                        </span>
                        {newProdStockStatus === 'in_stock' && <span className="w-2 h-2 rounded-full bg-emerald-600"></span>}
                      </div>
                      <p className="text-[10px] text-slate-600 leading-snug">
                        Disponible immédiatement à la vente. Bouton « Acheter » actif.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setNewProdStockStatus('out_of_stock');
                        setNewProdStock(0);
                      }}
                      className={`p-3 rounded-xl border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                        newProdStockStatus === 'out_of_stock'
                          ? 'bg-rose-50/80 border-rose-500 ring-1 ring-rose-500/20'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-800">
                          <span className="material-symbols-outlined text-sm text-rose-600">do_not_disturb_on</span>
                          <span>2. En Rupture</span>
                        </span>
                        {newProdStockStatus === 'out_of_stock' && <span className="w-2 h-2 rounded-full bg-rose-600"></span>}
                      </div>
                      <p className="text-[10px] text-slate-600 leading-snug">
                        Temporairement indisponible. Bouton d&apos;achat direct désactivé.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setNewProdStockStatus('on_order');
                      }}
                      className={`p-3 rounded-xl border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                        newProdStockStatus === 'on_order'
                          ? 'bg-amber-50/80 border-amber-500 ring-1 ring-amber-500/20'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800">
                          <span className="material-symbols-outlined text-sm text-amber-600">pending_actions</span>
                          <span>3. Sur Commande</span>
                        </span>
                        {newProdStockStatus === 'on_order' && <span className="w-2 h-2 rounded-full bg-amber-600"></span>}
                      </div>
                      <p className="text-[10px] text-slate-600 leading-snug">
                        Approvisionnement sur demande avec délai à confirmer.
                      </p>
                    </button>
                  </div>

                  {/* Gestion de la quantité selon l'état */}
                  {newProdStockStatus === 'in_stock' ? (
                    <div className="pt-2 border-t border-slate-200/80 space-y-2">
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                        <label className="text-[11px] text-slate-700 font-semibold">
                          Quantité disponible en stock physique *
                        </label>
                        <div className="w-full sm:w-48">
                          <input
                            type="number"
                            required
                            min={0}
                            value={newProdStock}
                            onChange={(e) => setNewProdStock(e.target.value === '' ? '' : Number(e.target.value))}
                            placeholder="0"
                            className="w-full bg-white border border-slate-200 rounded-xl p-2 text-slate-900 outline-none focus:border-[#B8860B] font-bold text-center tabular-nums"
                          />
                        </div>
                      </div>

                      {(Number(newProdStock) || 0) <= 0 && (
                        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 text-rose-800 font-semibold">
                            <span className="material-symbols-outlined text-sm">warning</span>
                            <span>Quantité épuisée (0) : saisissez la quantité réelle ou passez en Rupture de Stock.</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setNewProdStockStatus('out_of_stock');
                              setNewProdStock(0);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px] cursor-pointer shrink-0"
                          >
                            Passer en Rupture de Stock
                          </button>
                        </div>
                      )}
                    </div>
                  ) : newProdStockStatus === 'out_of_stock' ? (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-center justify-between">
                      <span className="font-semibold">
                        Le produit sera affiché comme « Rupture de stock » et l’achat immédiat sera bloqué.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setNewProdStockStatus('in_stock');
                        }}
                        className="text-rose-700 font-bold underline hover:text-rose-900 ml-2 shrink-0 cursor-pointer"
                      >
                        Remettre en stock
                      </button>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        Le produit sera affiché comme « Disponible sur commande ». Le client pourra commander avec confirmation du délai.
                      </span>
                      <span className="text-[10px] font-bold bg-amber-100 px-2 py-0.5 rounded border border-amber-300 shrink-0">
                        Délai à convenir
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Description (Optionnelle) & Caractéristiques Techniques Clé / Valeur */}
              <div className="space-y-3">
                <div>
                  <label className="text-[11px] text-slate-700 font-semibold block mb-1">
                    Description Détaillée <span className="text-slate-400 font-normal">(Optionnelle — aucun texte inventé si vide)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={newProdDesc}
                    onChange={(e) => setNewProdDesc(e.target.value)}
                    placeholder="Description technique et commerciale réelle du produit..."
                    className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 outline-none focus:border-[#B8860B]"
                  />
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[#8A6304] text-sm">tune</span>
                        <span>Caractéristiques Techniques Réelles (Clé / Valeur)</span>
                      </span>
                      <p className="text-[10px] text-slate-500">
                        Ajoutez uniquement les spécifications réelles de ce produit (laisser vide si non renseigné).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setNewProdSpecRows((prev) => [...prev, { key: '', value: '' }])
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#FBF7EC] hover:bg-[#EFE0B4] border border-[#E5D29A] text-[#8A6304] font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <span className="material-symbols-outlined text-sm">add</span>
                      <span>Ajouter une caractéristique</span>
                    </button>
                  </div>

                  {newProdSpecRows.length === 0 ? (
                    <div className="p-2.5 rounded-lg bg-white border border-dashed border-slate-200 text-[11px] text-slate-500 text-center">
                      Aucune caractéristique saisie. Aucune donnée ne sera générée automatiquement.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {newProdSpecRows.map((row, idx) => (
                        <div key={idx} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <input
                            type="text"
                            value={row.key}
                            onChange={(e) => {
                              const nextKey = e.target.value;
                              setNewProdSpecRows((prev) =>
                                prev.map((item, rIdx) => (rIdx === idx ? { ...item, key: nextKey } : item))
                              );
                            }}
                            placeholder="Critère (ex: Tension, Processeur, Puissance)"
                            className="sm:w-2/5 bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-[#B8860B]"
                          />
                          <input
                            type="text"
                            value={row.value}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setNewProdSpecRows((prev) =>
                                prev.map((item, rIdx) => (rIdx === idx ? { ...item, value: nextVal } : item))
                              );
                            }}
                            placeholder="Valeur réelle (ex: 220V AC, Core i7, 5 kW)"
                            className="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setNewProdSpecRows((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                            }
                            title="Supprimer cette caractéristique"
                            aria-label="Supprimer cette caractéristique"
                            className="px-2.5 py-2 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-rose-600 inline-flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <span className="material-symbols-outlined text-sm">delete</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* 4. Gestion de la Photo Réelle */}
              <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[#8A6304] text-sm">photo_camera</span>
                    <span>Image Produit (URL Externe Légère ou Upload WebP &lt; 80 Ko)</span>
                  </span>
                  {newProdHasRealPhoto && newProdImage ? (
                    <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold tabular-nums">
                      ✓ Photo prête
                      {newProdImage.startsWith('data:image/')
                        ? ` (${Math.max(1, Math.round(estimateDataUrlBytes(newProdImage) / 1024))} Ko)`
                        : ' (URL/Cloud)'}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                      Image à ajouter (Pas d&apos;image artificielle)
                    </span>
                  )}
                </div>

                <div>
                  <label className="text-[11px] text-slate-700 font-semibold block mb-1">
                    URL d&apos;image externe légère (HTTPS / CDN / Supabase Storage)
                  </label>
                  <input
                    type="text"
                    value={newProdImage}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewProdImage(val);
                      setNewProdHasRealPhoto(Boolean(val.trim()));
                    }}
                    placeholder="https://cdn.exemple.com/produit.webp ou laissez vide pour importer un fichier..."
                    className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-3">
                  <label
                    className={`w-full sm:w-auto px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 font-semibold cursor-pointer border border-slate-200 text-center flex items-center justify-center gap-1.5 ${
                      uploadStatus.isUploading && uploadStatus.target === 'product' ? 'opacity-60 pointer-events-none' : ''
                    }`}
                  >
                    <span
                      className={`material-symbols-outlined text-sm text-[#8A6304] ${
                        uploadStatus.isUploading && uploadStatus.target === 'product' ? 'animate-spin' : ''
                      }`}
                    >
                      {uploadStatus.isUploading && uploadStatus.target === 'product' ? 'progress_activity' : 'upload'}
                    </span>
                    <span>
                      {uploadStatus.isUploading && uploadStatus.target === 'product'
                        ? 'Envoi en cours…'
                        : 'Importer & Compresser (WebP < 80 Ko)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadStatus.isUploading && uploadStatus.target === 'product'}
                      className="hidden"
                      onChange={handlePhotoFileUpload}
                    />
                  </label>

                  {newProdHasRealPhoto && newProdImage && (
                    <div className="flex items-center gap-2">
                      <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 bg-white shrink-0">
                        <ProductImage
                          src={newProdImage}
                          alt="Aperçu"
                          domain={newProdDomain}
                          compact
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setNewProdImage('');
                          setNewProdHasRealPhoto(false);
                        }}
                        className="text-[11px] text-rose-600 font-semibold hover:underline cursor-pointer"
                      >
                        Retirer la photo
                      </button>
                    </div>
                  )}

                  <p className="text-[10px] text-slate-500">
                    Compression automatique en WebP léger (&lt; 75 Ko) ou stockage cloud.
                  </p>
                </div>

                {uploadStatus.target === 'product' && uploadStatus.message && (
                  <div
                    role={uploadStatus.isError ? 'alert' : 'status'}
                    className={`p-2.5 rounded-xl border text-[11px] font-semibold flex items-start gap-2 ${
                      uploadStatus.isError
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : uploadStatus.isUploading
                        ? 'bg-[#FBF7EC] border-[#E5D29A] text-[#7A5403]'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    <span className={`material-symbols-outlined text-sm shrink-0 mt-0.5 ${uploadStatus.isUploading ? 'animate-spin' : ''}`}>
                      {uploadStatus.isError ? 'error' : uploadStatus.isUploading ? 'progress_activity' : 'check_circle'}
                    </span>
                    <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{uploadStatus.message}</span>
                    {!uploadStatus.isUploading && (
                      <button
                        type="button"
                        onClick={() => setUploadStatus({ isUploading: false, message: '' })}
                        aria-label="Fermer le message"
                        className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-sm">close</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* 5. Fiche Technique Officielle (URL ou fichier PDF réel) */}
              <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[#8A6304] text-sm">picture_as_pdf</span>
                    <span>Fiche Technique Officielle (URL ou PDF réel — Optionnel)</span>
                  </span>
                  {sanitizeSafeNavigationUrl(newProdDatasheetUrl) ? (
                    <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                      ✓ Fiche technique liée
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-semibold">
                      Aucune fiche jointe (masquée côté client)
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newProdDatasheetUrl}
                    onChange={(e) => {
                      setNewProdDatasheetUrl(e.target.value);
                      setDatasheetUploadState({ isUploading: false, progress: 0, message: '', error: null });
                    }}
                    placeholder="https://.../fiche-technique.pdf (ou importez un fichier .pdf ci-contre)"
                    className="flex-1 bg-white border border-slate-200 rounded-xl p-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                  />
                  <label
                    className={`px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 font-semibold cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 ${
                      datasheetUploadState.isUploading ? 'opacity-60 pointer-events-none' : ''
                    }`}
                    title="Importer une fiche technique PDF (.pdf, max 25 Mo)"
                  >
                    <span className="material-symbols-outlined text-sm text-[#8A6304]">upload_file</span>
                    <span>{datasheetUploadState.isUploading ? 'Envoi PDF…' : 'Importer un PDF'}</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={handleProductDatasheetPdfUpload}
                    />
                  </label>
                </div>

                {(datasheetUploadState.isUploading || datasheetUploadState.message || datasheetUploadState.error) && (
                  <div className="space-y-1.5">
                    {datasheetUploadState.isUploading && (
                      <div className="p-2 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] space-y-1">
                        <div className="flex items-start justify-between gap-2 text-[11px] font-semibold text-[#6E4D02]">
                          <span className="min-w-0 flex-1 break-words">{datasheetUploadState.message}</span>
                          <span className="font-mono tabular-nums shrink-0">{datasheetUploadState.progress}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-[#EFE2BA] overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#D4AF37] via-[#B8860B] to-[#8E6705] transition-all duration-150"
                            style={{ width: `${datasheetUploadState.progress}%` }}
                          />
                        </div>
                      </div>
                    )}
                    {!datasheetUploadState.isUploading && datasheetUploadState.message && !datasheetUploadState.error && (
                      <p className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                        <span className="material-symbols-outlined text-sm shrink-0 mt-0.5">check_circle</span>
                        <span className="min-w-0 flex-1 break-words">{datasheetUploadState.message}</span>
                      </p>
                    )}
                    {datasheetUploadState.error && (
                      <p role="alert" className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                        <span className="material-symbols-outlined text-sm shrink-0 mt-0.5">error</span>
                        <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{datasheetUploadState.error}</span>
                      </p>
                    )}
                  </div>
                )}

                {sanitizeSafeNavigationUrl(newProdDatasheetUrl) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <a
                      href={sanitizeSafeNavigationUrl(newProdDatasheetUrl) || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold text-[#8A6304] hover:underline inline-flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-sm">open_in_new</span>
                      <span>Vérifier / ouvrir la fiche technique</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setNewProdDatasheetUrl('');
                        setDatasheetUploadState({ isUploading: false, progress: 0, message: '', error: null });
                      }}
                      className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Retirer la fiche technique
                    </button>
                  </div>
                )}
              </div>

              {/* 6. Vidéo Démo Produit & Options de publication */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-700 font-semibold block mb-1">
                    Lien Vidéo de Démonstration (YouTube ou MP4)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newProdVideoUrl}
                      onChange={(e) => setNewProdVideoUrl(e.target.value)}
                      placeholder="https://... (MP4 Supabase ou lien YouTube)"
                      className="flex-1 bg-white border border-slate-200 rounded-xl p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                    />
                    <label
                      className="px-2.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold cursor-pointer shrink-0 inline-flex items-center gap-1"
                      title="Importer une vidéo (.mp4, .webm, .mov, max 50 Mo)"
                    >
                      <span className="material-symbols-outlined text-sm text-[#8A6304]">video_file</span>
                      <span className="text-[11px] hidden sm:inline">MP4/WebM</span>
                      <input
                        type="file"
                        accept=".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime"
                        className="hidden"
                        onChange={(e) => handleVideoFileUpload(e, 'product')}
                      />
                    </label>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Formats .mp4, .webm, .mov jusqu’à 50 Mo ou lien externe.
                  </p>
                  {renderVideoUploadFeedback('product')}
                </div>

                {/* Carte 2 : Boutique & Numéro WhatsApp manuel */}
                {(() => {
                  const matchedShop = marketplaceBoutiques.find((b) => b.category === newProdDomain);
                  const defaultShopPhone = matchedShop?.whatsapp || matchedShop?.phone || '';
                  return (
                    <div className="p-3.5 rounded-xl bg-[#FBF7EC]/70 border border-[#E5D29A] space-y-2.5 flex flex-col justify-between">
                      <div>
                        <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-[#FCEAA7] text-[#3B2600] text-[10px] font-black inline-flex items-center justify-center">2</span>
                          <span>Boutique &amp; Numéro WhatsApp manuel</span>
                        </h4>
                        <p className="text-[10px] text-slate-600 mt-1">
                          Boutique rattachée : <strong className="text-slate-900">{matchedShop?.name || newProdDomain}</strong>
                          {defaultShopPhone ? ` (${defaultShopPhone})` : ''}.
                        </p>
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-700 font-semibold block mb-1">
                          Numéro WhatsApp spécifique à ce produit <span className="text-slate-400 font-normal">(optionnel)</span>
                        </label>
                        <input
                          type="tel"
                          value={newProdWhatsappNumber}
                          onChange={(e) => setNewProdWhatsappNumber(e.target.value)}
                          placeholder={defaultShopPhone || '+226 65 48 47 38'}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs text-slate-900 font-mono outline-none focus:border-[#B8860B]"
                        />
                        <p className="text-[10px] text-slate-500 mt-1">
                          Si vide, le numéro WhatsApp de la boutique est utilisé automatiquement.
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </div>
              </div>

              {/* Carte 3 : Où publier : Site web / Application mobile */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-[#FCEAA7] text-[#3B2600] text-[10px] font-black inline-flex items-center justify-center">3</span>
                      <span>Où publier : Site web / Application mobile</span>
                    </h4>
                    <p className="text-[11px] text-slate-600">
                      Choisissez si ce produit est visible sur le site web, dans l&apos;application mobile (APK/PWA), ou sur les deux.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-white border border-[#E5D29A] text-[#7A5403] whitespace-nowrap">
                    {publishToWebsite && publishToMobile
                      ? 'Site + App'
                      : publishToWebsite
                      ? 'Site web uniquement'
                      : publishToMobile
                      ? 'Application uniquement'
                      : 'Masqué partout'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                      publishToWebsite
                        ? 'bg-white border-[#D4AF37] shadow-xs'
                        : 'bg-white/60 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={publishToWebsite}
                      onChange={(e) => {
                        userTouchedWebsiteToggleRef.current = true;
                        setPublishToWebsite(e.target.checked);
                        setPublishTargetError(null);
                      }}
                      className="mt-0.5 w-4 h-4 accent-[#B8860B] cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1">
                        <span className="material-symbols-outlined text-[14px] text-[#8A6304]">language</span>
                        <span>Afficher sur le site web</span>
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Publie ce produit sur le site web ELECTRO-MEN.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                      publishToMobile
                        ? 'bg-white border-[#D4AF37] shadow-xs'
                        : 'bg-white/60 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={publishToMobile}
                      onChange={(e) => {
                        setPublishToMobile(e.target.checked);
                        setPublishTargetError(null);
                      }}
                      className="mt-0.5 w-4 h-4 accent-[#B8860B] cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1">
                        <span className="material-symbols-outlined text-[14px] text-[#8A6304]">smartphone</span>
                        <span>Afficher dans l&apos;application mobile</span>
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Publie ce produit dans l&apos;application mobile (APK/PWA).
                      </p>
                    </div>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-[#E5D29A]/60">
                  <label className="flex items-center gap-2 text-slate-700 font-semibold cursor-pointer text-[11px]">
                    <input
                      type="checkbox"
                      checked={newProdIsDraft}
                      onChange={(e) => setNewProdIsDraft(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#9E7308]"
                    />
                    <span>Conserver comme Brouillon (masqué du public)</span>
                  </label>
                  <label className="flex items-center gap-2 text-slate-700 font-semibold cursor-pointer text-[11px]">
                    <input
                      type="checkbox"
                      checked={notifyUsersOnPublish}
                      onChange={(e) => setNotifyUsersOnPublish(e.target.checked)}
                      className="w-3.5 h-3.5 accent-emerald-600"
                    />
                    <span>Diffuser une notification WhatsApp aux utilisateurs</span>
                  </label>
                </div>

                {publishTargetError && (
                  <p className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                    {publishTargetError}
                  </p>
                )}
              </div>

              {/* Carte 4 : Emplacements sur le site web */}
              {publishToWebsite && (
                <div className="p-3.5 sm:p-4 rounded-xl bg-white border border-[#E6DEC8] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-[#FCEAA7] text-[#3B2600] text-[10px] font-black inline-flex items-center justify-center">4</span>
                      <span>Emplacements sur le site web</span>
                    </h4>
                    <span className="text-[10px] font-semibold text-[#7A5403] bg-[#FBF7EC] border border-[#E5D29A] px-2 py-0.5 rounded-md">
                      Catalogue complet garanti
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[#D4AF37] bg-[#FBF7EC] text-slate-900 font-bold cursor-not-allowed">
                      <input type="checkbox" checked disabled className="w-4 h-4 accent-[#B8860B]" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">check_circle</span>
                        <span className="truncate">Catalogue complet</span>
                      </span>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${newProdWebCarousel ? 'bg-[#FBF7EC]/90 border-[#D4AF37] text-slate-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                      <input type="checkbox" checked={newProdWebCarousel} onChange={(e) => setNewProdWebCarousel(e.target.checked)} className="w-4 h-4 accent-[#B8860B] cursor-pointer" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">view_carousel</span>
                        <span className="truncate">Carrousels</span>
                      </span>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${newProdWebSeenSection ? 'bg-[#FBF7EC]/90 border-[#D4AF37] text-slate-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                      <input type="checkbox" checked={newProdWebSeenSection} onChange={(e) => setNewProdWebSeenSection(e.target.checked)} className="w-4 h-4 accent-[#B8860B] cursor-pointer" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">visibility</span>
                        <span className="truncate">Tu as vu ça ?</span>
                      </span>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${newProdWebDiscover ? 'bg-[#FBF7EC]/90 border-[#D4AF37] text-slate-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                      <input type="checkbox" checked={newProdWebDiscover} onChange={(e) => setNewProdWebDiscover(e.target.checked)} className="w-4 h-4 accent-[#B8860B] cursor-pointer" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">explore</span>
                        <span className="truncate">À découvrir aujourd&apos;hui</span>
                      </span>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${newProdIsPromo ? 'bg-amber-50/90 border-amber-300 text-amber-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                      <input type="checkbox" checked={newProdIsPromo} onChange={(e) => setNewProdIsPromo(e.target.checked)} className="w-4 h-4 accent-amber-600 cursor-pointer" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-amber-600">sell</span>
                        <span className="truncate">Les bonnes affaires</span>
                      </span>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${newProdWebFeatured ? 'bg-[#FBF7EC]/90 border-[#D4AF37] text-slate-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                      <input type="checkbox" checked={newProdWebFeatured} onChange={(e) => { const checked = e.target.checked; setNewProdWebFeatured(checked); setNewProdIsFeaturedOnHome(checked || newProdAppFeatured); }} className="w-4 h-4 accent-[#B8860B] cursor-pointer" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">star</span>
                        <span className="truncate">Produit phare / Modèle vedette</span>
                      </span>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors sm:col-span-2 lg:col-span-3 ${newProdWebMoreChoice ? 'bg-[#FBF7EC]/90 border-[#D4AF37] text-slate-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                      <input type="checkbox" checked={newProdWebMoreChoice} onChange={(e) => setNewProdWebMoreChoice(e.target.checked)} className="w-4 h-4 accent-[#B8860B] cursor-pointer" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">grid_view</span>
                        <span className="truncate">Autres sections / Encore plus de choix</span>
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* Carte 5 : Emplacements dans l'application mobile */}
              {publishToMobile && (
                <div className="p-3.5 sm:p-4 rounded-xl bg-white border border-[#E6DEC8] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-[#FCEAA7] text-[#3B2600] text-[10px] font-black inline-flex items-center justify-center">5</span>
                      <span>Emplacements dans l&apos;application mobile</span>
                    </h4>
                    <span className="text-[10px] font-semibold text-[#7A5403] bg-[#FBF7EC] border border-[#E5D29A] px-2 py-0.5 rounded-md">
                      Synchronisé avec l&apos;APK/PWA
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[#D4AF37] bg-[#FBF7EC] text-slate-900 font-bold cursor-not-allowed">
                      <input type="checkbox" checked disabled className="w-4 h-4 accent-[#B8860B]" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">check_circle</span>
                        <span className="truncate">Catalogue mobile</span>
                      </span>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${newProdIsFlashSale ? 'bg-rose-50/90 border-rose-300 text-rose-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                      <input type="checkbox" checked={newProdIsFlashSale} onChange={(e) => setNewProdIsFlashSale(e.target.checked)} className="w-4 h-4 accent-rose-600 cursor-pointer" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-rose-600">bolt</span>
                        <span className="truncate">Vente Flash / Flash</span>
                      </span>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${newProdIsNew ? 'bg-[#FBF7EC]/90 border-[#D4AF37] text-slate-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                      <input type="checkbox" checked={newProdIsNew} onChange={(e) => setNewProdIsNew(e.target.checked)} className="w-4 h-4 accent-[#B8860B] cursor-pointer" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">new_releases</span>
                        <span className="truncate">Nouveau produit / Nouveautés</span>
                      </span>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${newProdAppFeatured ? 'bg-[#FBF7EC]/90 border-[#D4AF37] text-slate-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                      <input type="checkbox" checked={newProdAppFeatured} onChange={(e) => { const checked = e.target.checked; setNewProdAppFeatured(checked); setNewProdIsFeaturedOnHome(checked || newProdWebFeatured); }} className="w-4 h-4 accent-[#B8860B] cursor-pointer" />
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">star</span>
                        <span className="truncate">Produit phare / Vedette</span>
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* Buttons */}
              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddProdOpen(false);
                    setEditingProductId(null);
                    userTouchedWebsiteToggleRef.current = false;
                    activeEditCheckIdRef.current = null;
                    setPublishTargetError(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Annuler
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const previewSpecs = serializeProductSpecRows(newProdSpecRows);
                    const previewDatasheet = sanitizeSafeNavigationUrl(newProdDatasheetUrl) || undefined;
                    const numericStock = newProdStock === '' ? 0 : Math.max(0, Number(newProdStock) || 0);
                    setPreviewProduct({
                      id: editingProductId || 'preview-temp',
                      name: formatProductTitle(newProdName) || 'Produit sans nom',
                      brand: newProdBrand.trim() || undefined,
                      ref: newProdRef.trim() || '—',
                      domain: newProdDomain,
                      category: 'informatique',
                      categoryLabel: newProdCategoryAutoDetected || '',
                      price: Number(newProdPrice) || 0,
                      stock: newProdStockStatus === 'out_of_stock' ? 0 : numericStock,
                      stockStatus: newProdStockStatus,
                      inStock: newProdStockStatus === 'in_stock' && numericStock > 0,
                      description: newProdDesc.trim(),
                      specs: previewSpecs,
                      details: previewSpecs,
                      hasRealPhoto: newProdHasRealPhoto,
                      image: newProdHasRealPhoto ? newProdImage : undefined,
                      videoUrl: newProdVideoUrl.trim() || undefined,
                      datasheetUrl: previewDatasheet,
                      pdfUrl: previewDatasheet
                    });
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold cursor-pointer flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-sm">visibility</span>
                  <span>Prévisualiser</span>
                </button>

                <button
                  type="submit"
                  disabled={datasheetUploadState.isUploading}
                  className="px-4 py-2 rounded-xl admin-gold-cta font-semibold text-[#3B2600] cursor-pointer transition-colors disabled:opacity-50"
                >
                  {editingProductId ? 'Enregistrer les Modifications' : 'Publier le Produit'}
                </button>
              </div>
            </form>
          )}

          {csvImportFeedback && (
            <div className="mb-3 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 font-semibold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-base text-emerald-600">check_circle</span>
                <span>{csvImportFeedback}</span>
              </div>
              <button
                type="button"
                onClick={() => setCsvImportFeedback(null)}
                className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
                aria-label="Fermer la notification d'import CSV"
              >
                <span className="material-symbols-outlined text-sm">close</span>
              </button>
            </div>
          )}

          {imageOptimizationFeedback && (
            <div className="mb-3 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] px-3.5 py-2.5 text-xs text-[#6E4D02] font-semibold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-base text-[#8A6304]">compress</span>
                <span>{imageOptimizationFeedback}</span>
              </div>
              <button
                type="button"
                onClick={() => setImageOptimizationFeedback(null)}
                className="text-[#8A6304] hover:text-[#5C3D02] cursor-pointer"
                aria-label="Fermer la notification d'optimisation d'images"
              >
                <span className="material-symbols-outlined text-sm">close</span>
              </button>
            </div>
          )}

          {/* Table des Produits du Catalogue */}
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs overflow-hidden">
            <div className="p-3.5 bg-slate-50/70 border-b border-slate-200 space-y-3 text-xs">
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900 tabular-nums">
                    Catalogue : {filteredCatalogProducts.length} / {products.length} référence(s)
                  </span>
                  <div className="flex items-center gap-1 text-[11px] tabular-nums">
                    <button
                      type="button"
                      onClick={() => setProductDomainFilter('all')}
                      className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer border ${
                        productDomainFilter === 'all'
                          ? 'admin-gold-cta'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Tous
                    </button>
                    <button
                      type="button"
                      onClick={() => setProductDomainFilter('informatique')}
                      className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer border ${
                        productDomainFilter === 'informatique'
                          ? 'admin-gold-cta'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Info ({catalogDomainCounts.informatique})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProductDomainFilter('electronique')}
                      className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer border ${
                        productDomainFilter === 'electronique'
                          ? 'admin-gold-cta'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Électro ({catalogDomainCounts.electronique})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProductDomainFilter('electrotechnique')}
                      className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer border ${
                        productDomainFilter === 'electrotechnique'
                          ? 'admin-gold-cta'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Électrotech ({catalogDomainCounts.electrotechnique})
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {isLoadingProducts && (
                    <span className="px-2.5 py-1.5 rounded-full bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] font-semibold text-[11px] inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                      <span className="material-symbols-outlined text-sm animate-spin">sync</span>
                      <span>Sync…</span>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const today = new Date().toISOString().slice(0, 10);
                      const isFiltered =
                        productStockFilter !== 'all' ||
                        productDomainFilter !== 'all' ||
                        productChannelFilter !== 'all' ||
                        productSearchQuery.trim().length > 0;
                      const target = isFiltered ? filteredCatalogProducts : products;
                      if (target.length === 0 || isExportingCatalogPdf) return;
                      setIsExportingCatalogPdf(true);
                      try {
                        await exportProductCatalogPdf(target, {
                          title: 'Catalogue Produits ELECTRO-MEN',
                          scopeLabel: isFiltered ? 'Sélection filtrée (Admin)' : 'Catalogue complet (Admin)',
                          filename: `catalogue-produits-electromen-${isFiltered ? 'filtre-' : ''}${today}.pdf`
                        });
                      } finally {
                        setIsExportingCatalogPdf(false);
                      }
                    }}
                    disabled={isExportingCatalogPdf || filteredCatalogProducts.length === 0}
                    className="px-3 py-1.5 rounded-lg admin-gold-cta disabled:opacity-50 text-[#3B2600] font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    title="Télécharger le catalogue produits actif en document PDF officiel ELECTRO-MEN"
                  >
                    <span className={`material-symbols-outlined text-sm ${isExportingCatalogPdf ? 'animate-spin' : ''}`}>
                      {isExportingCatalogPdf ? 'sync' : 'picture_as_pdf'}
                    </span>
                    <span>{isExportingCatalogPdf ? 'Génération PDF...' : 'Exporter PDF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const today = new Date().toISOString().slice(0, 10);
                      const isFiltered =
                        productStockFilter !== 'all' ||
                        productDomainFilter !== 'all' ||
                        productChannelFilter !== 'all' ||
                        productSearchQuery.trim().length > 0;
                      const target = isFiltered ? filteredCatalogProducts : products;
                      if (target.length === 0) return;
                      exportProductsToCsv(
                        target,
                        `ELECTRO-MEN_Catalogue_${isFiltered ? 'Filtre_' : ''}${today}.csv`
                      );
                    }}
                    disabled={filteredCatalogProducts.length === 0}
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 disabled:opacity-50 text-slate-700 font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    title="Exporter les produits en fichier CSV UTF-8 avec BOM (séparateur ;)"
                  >
                    <span className="material-symbols-outlined text-sm text-[#8A6304]">csv</span>
                    <span>Exporter CSV</span>
                  </button>
                  {hasPerm('manage_products') && (
                    <button
                      type="button"
                      disabled={isOptimizingImages || products.length === 0}
                      onClick={() => void handleOptimizeExistingImages()}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 disabled:opacity-50 text-slate-700 font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                      title="Compresser toutes les images Base64 existantes en WebP léger (< 75 Ko)"
                    >
                      <span className={`material-symbols-outlined text-sm text-[#8A6304] ${isOptimizingImages ? 'animate-spin' : ''}`}>
                        {isOptimizingImages ? 'sync' : 'compress'}
                      </span>
                      <span>{isOptimizingImages ? 'Optimisation...' : 'Optimiser images'}</span>
                    </button>
                  )}
                  {hasPerm('manage_products') && onImportProducts && (
                    <button
                      type="button"
                      onClick={() => setIsImportCsvOpen(true)}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                      title="Importer des produits : CSV, ajout unitaire ou import multiple"
                    >
                      <span className="material-symbols-outlined text-sm text-[#8A6304]">upload_file</span>
                      <span>Importer</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsExportProductsOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#FBF7EC] hover:bg-[#EFE0B4] text-[#8A6304] font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-colors border border-[#E5D29A] whitespace-nowrap shrink-0"
                    title="Exporter les produits du catalogue pour envoyer à un client"
                  >
                    <span className="material-symbols-outlined text-sm">ios_share</span>
                    <span>Exporter pour Client</span>
                  </button>
                </div>
              </div>

              {/* Search & Stock Filters */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-1">
                <div className="relative flex-1 max-w-md">
                  <span className="material-symbols-outlined text-base text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    search
                  </span>
                  <input
                    type="search"
                    value={productSearchQuery}
                    onChange={(e) => setProductSearchQuery(e.target.value)}
                    placeholder="Rechercher par nom, référence, marque, catégorie..."
                    className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#B8860B]"
                  />
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 tabular-nums">
                  <span className="text-[11px] text-slate-500 font-semibold mr-1 shrink-0">État :</span>
                  <button
                    type="button"
                    onClick={() => setProductStockFilter('all')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      productStockFilter === 'all'
                        ? 'admin-gold-cta'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Tous ({products.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductStockFilter('in_stock')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      productStockFilter === 'in_stock'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                    }`}
                  >
                    <span>En stock</span>
                    <span>({products.filter((p) => getProductStockStatus(p) === 'in_stock').length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductStockFilter('out_of_stock')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      productStockFilter === 'out_of_stock'
                        ? 'bg-rose-600 text-white'
                        : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <span>En rupture</span>
                    <span>({products.filter((p) => getProductStockStatus(p) === 'out_of_stock').length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductStockFilter('on_order')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      productStockFilter === 'on_order'
                        ? 'bg-amber-600 text-white'
                        : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    <span>Sur commande</span>
                    <span>({products.filter((p) => getProductStockStatus(p) === 'on_order').length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductStockFilter('featured' as any)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      productStockFilter === ('featured' as any)
                        ? 'admin-gold-cta'
                        : 'bg-[#FBF7EC] text-[#8A6304] border border-[#E5D29A] hover:bg-[#EFE0B4]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[13px]">star</span>
                    <span>Vedette ({products.filter((p) => p.isFeaturedOnHome).length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductStockFilter('flash' as any)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      productStockFilter === ('flash' as any)
                        ? 'bg-rose-600 text-white'
                        : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[13px]">bolt</span>
                    <span>Vente Flash ({products.filter((p) => p.isFlashSale).length})</span>
                  </button>
                </div>
              </div>

              {/* Channel Visibility Filters & Bulk Actions */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 tabular-nums">
                  <span className="text-[11px] text-slate-500 font-semibold mr-1 shrink-0">Canal :</span>
                  {[
                    { id: 'all' as const, label: 'Tous', count: catalogChannelCounts.all, icon: 'layers' },
                    { id: 'web_only' as const, label: 'Site web uniquement', count: catalogChannelCounts.web_only, icon: 'language' },
                    { id: 'app_only' as const, label: 'Application uniquement', count: catalogChannelCounts.app_only, icon: 'smartphone' },
                    { id: 'both' as const, label: 'Site + App', count: catalogChannelCounts.both, icon: 'devices' }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setProductChannelFilter(opt.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 border ${
                        productChannelFilter === opt.id
                          ? 'admin-gold-cta border-[#D4AF37] text-[#3B2600]'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[13px]">{opt.icon}</span>
                      <span>{opt.label} ({opt.count})</span>
                    </button>
                  ))}
                </div>

                {hasPerm('manage_products') && filteredCatalogProducts.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={
                          filteredCatalogProducts.length > 0 &&
                          filteredCatalogProducts.every((p) => selectedProductIds.includes(p.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedProductIds(
                              Array.from(
                                new Set([
                                  ...selectedProductIds,
                                  ...filteredCatalogProducts.map((p) => p.id)
                                ])
                              )
                            );
                          } else {
                            const visibleSet = new Set(filteredCatalogProducts.map((p) => p.id));
                            setSelectedProductIds((prev) => prev.filter((id) => !visibleSet.has(id)));
                          }
                        }}
                        className="w-3.5 h-3.5 accent-[#B8860B] cursor-pointer"
                      />
                      <span>Tout sélectionner</span>
                    </label>
                    {selectedProductIds.length > 0 && (
                      <>
                        <span className="text-[11px] font-bold text-[#7A5403] bg-[#FBF7EC] border border-[#E5D29A] px-2 py-1 rounded-lg tabular-nums">
                          {selectedProductIds.length} sélectionné(s)
                        </span>
                        <button
                          type="button"
                          disabled={isBulkUpdatingVisibility}
                          onClick={() => void handleBulkVisibilityApply(selectedProductIds, { show_on_web: true })}
                          className="px-2 py-1 rounded-lg bg-white hover:bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          + Site web
                        </button>
                        <button
                          type="button"
                          disabled={isBulkUpdatingVisibility}
                          onClick={() => void handleBulkVisibilityApply(selectedProductIds, { show_on_web: false })}
                          className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          − Site web
                        </button>
                        <button
                          type="button"
                          disabled={isBulkUpdatingVisibility}
                          onClick={() => void handleBulkVisibilityApply(selectedProductIds, { show_on_app: true })}
                          className="px-2 py-1 rounded-lg bg-white hover:bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          + App mobile
                        </button>
                        <button
                          type="button"
                          disabled={isBulkUpdatingVisibility}
                          onClick={() => void handleBulkVisibilityApply(selectedProductIds, { show_on_app: false })}
                          className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          − App mobile
                        </button>
                        <button
                          type="button"
                          disabled={isBulkUpdatingVisibility}
                          onClick={() => setSelectedProductIds([])}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Effacer
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {isLoadingProducts && filteredCatalogProducts.length === 0 ? (
                <div className="p-4 space-y-3" role="status" aria-live="polite">
                  {[0, 1, 2, 3].map((row) => (
                    <div key={row} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 animate-pulse">
                      <div className="w-12 h-12 rounded-xl bg-slate-200 shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 bg-slate-200 rounded w-1/3" />
                        <div className="h-3 bg-slate-100 rounded w-1/2" />
                      </div>
                      <div className="w-28 h-7 bg-slate-100 rounded-lg" />
                    </div>
                  ))}
                </div>
              ) : filteredCatalogProducts.length === 0 ? (
                <div className="p-10 text-center space-y-2 text-slate-500">
                  <span className="material-symbols-outlined text-3xl text-slate-300">inventory_2</span>
                  <p className="text-xs font-bold text-slate-700">Aucun produit dans cette sélection.</p>
                  {(productSearchQuery || productDomainFilter !== 'all' || productStockFilter !== 'all' || productChannelFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setProductSearchQuery('');
                        setProductDomainFilter('all');
                        setProductStockFilter('all');
                        setProductChannelFilter('all');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#FBF7EC] hover:bg-[#EFE0B4] text-[#8A6304] text-xs font-semibold cursor-pointer"
                    >
                      Réinitialiser les filtres
                    </button>
                  )}
                </div>
              ) : (
                filteredCatalogProducts.map((prod) => {
                  const status = getProductStockStatus(prod);
                  const displayTitle = formatProductTitle(prod.name);
                  const { showOnWeb, showOnApp } = resolveProductVisibility(prod);
                  const isSelected = selectedProductIds.includes(prod.id);
                  const channelLabel =
                    showOnWeb && showOnApp
                      ? 'Site + App'
                      : showOnWeb
                      ? 'Site web'
                      : showOnApp
                      ? 'Application'
                      : 'Masqué';
                  return (
                    <div
                      key={prod.id}
                      className={`p-3 sm:p-4 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 transition-colors ${
                        isSelected ? 'bg-[#FBF7EC]/70' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {hasPerm('manage_products') && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              setSelectedProductIds((prev) =>
                                e.target.checked
                                  ? Array.from(new Set([...prev, prod.id]))
                                  : prev.filter((id) => id !== prod.id)
                              );
                            }}
                            aria-label={`Sélectionner ${displayTitle}`}
                            className="w-4 h-4 accent-[#B8860B] shrink-0 cursor-pointer"
                          />
                        )}
                        {/* Thumbnail */}
                        <div className="w-12 h-12 rounded-xl border border-slate-200 overflow-hidden bg-slate-100 shrink-0 flex items-center justify-center">
                          <ProductImage
                            product={prod}
                            alt={displayTitle}
                            compact
                            className="w-full h-full object-cover"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {(prod.countryCode || prod.flag || prod.country) && (
                              <CountryFlagBadge
                                countryCode={prod.countryCode}
                                country={prod.country}
                                flag={prod.flag}
                              />
                            )}
                            <span className="text-xs font-bold text-slate-900 truncate">{displayTitle}</span>
                            {prod.brand && (
                              <span className="text-[10px] text-slate-600 font-medium bg-slate-100 px-1.5 py-0.5 rounded">
                                {prod.brand}
                              </span>
                            )}
                            <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#FBF7EC] text-[#8A6304] border border-[#E5D29A]">
                              {prod.domain || 'Électro'}
                            </span>
                            {hasPerm('manage_products') ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleSingleProductChannel(prod, 'web')}
                                  title={showOnWeb ? 'Masquer du site web' : 'Afficher sur le site web'}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap cursor-pointer transition-colors ${
                                    showOnWeb
                                      ? 'bg-[#FCEAA7]/70 text-[#4A3100] border-[#D4AF37]'
                                      : 'bg-white text-slate-400 border-slate-200 hover:text-slate-600'
                                  }`}
                                >
                                  <span className="material-symbols-outlined text-[11px]">language</span>
                                  <span>Site</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleSingleProductChannel(prod, 'app')}
                                  title={showOnApp ? "Masquer de l'application mobile" : "Afficher dans l'application mobile"}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap cursor-pointer transition-colors ${
                                    showOnApp
                                      ? 'bg-[#FCEAA7]/70 text-[#4A3100] border-[#D4AF37]'
                                      : 'bg-white text-slate-400 border-slate-200 hover:text-slate-600'
                                  }`}
                                >
                                  <span className="material-symbols-outlined text-[11px]">smartphone</span>
                                  <span>App</span>
                                </button>
                              </div>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${
                                  showOnWeb && showOnApp
                                    ? 'bg-[#FCEAA7]/70 text-[#4A3100] border-[#D4AF37]'
                                    : showOnWeb
                                    ? 'bg-[#FBF7EC] text-[#7A5403] border-[#E5D29A]'
                                    : showOnApp
                                    ? 'bg-slate-100 text-slate-700 border-slate-200'
                                    : 'bg-rose-50 text-rose-700 border-rose-200'
                                }`}
                                title={`Visibilité : ${channelLabel}`}
                              >
                                <span className="material-symbols-outlined text-[11px]">
                                  {showOnWeb && showOnApp
                                    ? 'devices'
                                    : showOnWeb
                                    ? 'language'
                                    : showOnApp
                                    ? 'smartphone'
                                    : 'visibility_off'}
                                </span>
                                <span>{channelLabel}</span>
                              </span>
                            )}
                            {prod.isDraft && (
                              <span className="text-[9px] bg-slate-200 text-slate-700 font-bold px-1.5 py-0.5 rounded">
                                Brouillon
                              </span>
                            )}

                            {/* Badge État de Disponibilité */}
                            {status === 'in_stock' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-200 tabular-nums">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                <span>En stock ({prod.stock})</span>
                              </span>
                            ) : status === 'out_of_stock' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10px] font-bold border border-rose-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                <span>Rupture de stock</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[10px] font-bold border border-amber-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                <span>Disponible sur commande</span>
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                            {prod.ref?.trim() && (
                              <>
                                <span className="font-mono text-slate-700 font-semibold">{prod.ref.trim()}</span>
                                <span>•</span>
                              </>
                            )}
                            <span className="font-bold text-[#8A6304] tabular-nums">
                              {Number(prod.price || 0).toLocaleString('fr-FR')} FCFA
                            </span>
                            <span>•</span>
                            <span className="text-slate-600 font-medium">Rayon : {prod.categoryLabel}</span>
                            {resolveProductDatasheetUrl(prod) && (
                              <>
                                <span>•</span>
                                <a
                                  href={resolveProductDatasheetUrl(prod) || '#'}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#8A6304] hover:underline"
                                >
                                  <span className="material-symbols-outlined text-[12px]">picture_as_pdf</span>
                                  <span>Fiche PDF</span>
                                </a>
                              </>
                            )}
                          </div>
                          {(() => {
                            const { webLabels, appLabels } = getProductPlacementBadges(prod);
                            if (webLabels.length === 0 && appLabels.length === 0) return null;
                            return (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                {webLabels.length > 0 && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-[10px] font-semibold">
                                    <span className="material-symbols-outlined text-[11px]">language</span>
                                    <span>Site : {webLabels.join(', ')}</span>
                                  </span>
                                )}
                                {appLabels.length > 0 && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-700 text-[10px] font-semibold">
                                    <span className="material-symbols-outlined text-[11px]">smartphone</span>
                                    <span>App : {appLabels.join(', ')}</span>
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Contrôle Rapide de l'État & Actions d'Édition */}
                      <div className="flex flex-wrap items-center gap-2 self-stretch lg:self-center shrink-0 justify-between lg:justify-end border-t lg:border-t-0 pt-2 lg:pt-0 border-slate-100">
                        {hasPerm('manage_products') && (
                          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                            <button
                              type="button"
                              onClick={() => handleQuickChangeStockStatus(prod, 'in_stock')}
                              title="Basculer en stock"
                              className={`px-2 py-1 rounded text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                                status === 'in_stock' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[12px]">check</span>
                              <span>En Stock</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickChangeStockStatus(prod, 'out_of_stock')}
                              title="Basculer en rupture"
                              className={`px-2 py-1 rounded text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                                status === 'out_of_stock' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[12px]">block</span>
                              <span>Rupture</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickChangeStockStatus(prod, 'on_order')}
                              title="Basculer sur commande"
                              className={`px-2 py-1 rounded text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                                status === 'on_order' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[12px]">schedule</span>
                              <span>Sur Commande</span>
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-1.5">
                          {hasPerm('manage_products') && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextFeatured = !(prod.isFeaturedOnHome || prod.is_featured || prod.app_featured);
                                  const updated: Product = {
                                    ...prod,
                                    isFeaturedOnHome: nextFeatured,
                                    isPremium: nextFeatured,
                                    is_featured: nextFeatured,
                                    app_featured: nextFeatured
                                  };
                                  const vis = resolveProductVisibility(prod);
                                  onUpdateProduct(updated, { mobile: vis.showOnApp, website: vis.showOnWeb });
                                  onAddAuditLog({
                                    author: currentAdminName,
                                    date: new Date().toLocaleString('fr-FR'),
                                    actionType: 'update_featured_status',
                                    description: `${updated.isFeaturedOnHome ? 'Mise en avant' : 'Retrait de la mise en avant'} sur l'accueil : "${prod.name}"`,
                                    entityType: 'product',
                                    targetId: prod.id
                                  });
                                }}
                                title={prod.isFeaturedOnHome ? "Retirer de la vitrine d'accueil" : "Mettre en avant sur la page d'accueil"}
                                className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-colors border ${
                                  prod.isFeaturedOnHome
                                    ? 'bg-[#FBF7EC] text-[#7A5403] border-[#E5D29A] font-bold'
                                    : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
                                }`}
                              >
                                <span className="material-symbols-outlined text-xs">
                                  {prod.isFeaturedOnHome ? 'star' : 'star_border'}
                                </span>
                                <span>{prod.isFeaturedOnHome ? 'En Vedette' : 'Vedette'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  const nextFlash = !(typeof prod.app_flash === 'boolean' ? prod.app_flash : prod.isFlashSale);
                                  const updated: Product = {
                                    ...prod,
                                    isFlashSale: nextFlash,
                                    app_flash: nextFlash
                                  };
                                  const vis = resolveProductVisibility(prod);
                                  onUpdateProduct(updated, { mobile: vis.showOnApp, website: vis.showOnWeb });
                                  onAddAuditLog({
                                    author: currentAdminName,
                                    date: new Date().toLocaleString('fr-FR'),
                                    actionType: 'update_flash_status',
                                    description: `${updated.isFlashSale ? 'Ajout à la Vente Flash' : 'Retrait de la Vente Flash'} sur l'accueil : "${prod.name}"`,
                                    entityType: 'product',
                                    targetId: prod.id
                                  });
                                }}
                                title={prod.isFlashSale ? "Retirer de la Vente Flash" : "Ajouter à la Vente Flash"}
                                className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-colors border ${
                                  prod.isFlashSale
                                    ? 'bg-rose-50 text-rose-700 border-rose-200 font-bold'
                                    : 'bg-white hover:bg-rose-50 text-slate-600 border-slate-200 hover:text-rose-700'
                                }`}
                              >
                                <span className="material-symbols-outlined text-xs">bolt</span>
                                <span>Flash</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleEditProduct(prod)}
                                className="px-2.5 py-1 rounded-lg bg-[#FBF7EC] hover:bg-[#EFE0B4] border border-[#E5D29A] text-[#8A6304] font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-xs">edit</span>
                                <span>Modifier</span>
                              </button>
                            </>
                          )}

                          {hasPerm('delete_products') && (
                            <button
                              type="button"
                              onClick={() => handleRequestDeleteProduct(prod)}
                              className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                              title="Supprimer définitivement"
                            >
                              <span className="material-symbols-outlined text-xs">delete</span>
                              <span>Supprimer</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB: GESTION DES FORMATIONS & VALIDATION DES INSCRIPTIONS
          ========================================================================= */}
      {activeTab === 'academy' && (
        <div className="space-y-3 animate-fadeIn">
          {/* Compact Sticky Action Bar & Academy Sub-tabs */}
          <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm rounded-2xl border border-[#E6DEC8] shadow-xs px-3.5 py-2.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-[#2C1C00] tracking-tight leading-tight">
                  Académie &amp; Formations
                </h2>
                <p className="text-[11px] text-[#6B5A34] truncate">
                  3 domaines, formations, modules, bouton d’action et animation Hero.
                </p>
              </div>
              {hasPerm('manage_courses') && (
                <button
                  type="button"
                  onClick={() => {
                    if (isAddCourseOpen) {
                      setIsAddCourseOpen(false);
                      resetCourseForm();
                    } else {
                      resetCourseForm();
                      setAcademySectionTab('courses');
                      setCourseFormTab('general');
                      setIsAddCourseOpen(true);
                    }
                  }}
                  className="py-1.5 px-3 rounded-lg admin-gold-cta text-[#3B2600] font-semibold text-[11px] flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap shrink-0 transition-colors"
                >
                  <span className="material-symbols-outlined text-[15px]">
                    {isAddCourseOpen ? 'close' : 'add'}
                  </span>
                  <span>{isAddCourseOpen ? 'Fermer' : 'Nouvelle Formation'}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-t border-[#F0E8D2] pt-2">
              <button
                type="button"
                onClick={() => setAcademySectionTab('courses')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  academySectionTab === 'courses'
                    ? 'bg-[#FBF7EC] text-[#7A5403] border-[#D4AF37]'
                    : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                }`}
              >
                <span className="material-symbols-outlined text-[14px]">school</span>
                <span className="tabular-nums">Formations ({courses.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setAcademySectionTab('enrollments')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  academySectionTab === 'enrollments'
                    ? 'bg-[#FBF7EC] text-[#7A5403] border-[#D4AF37]'
                    : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                }`}
              >
                <span className="material-symbols-outlined text-[14px]">fact_check</span>
                <span className="tabular-nums">Inscriptions ({syncedCourseEnrollments.length})</span>
              </button>
              {onSaveAcademyConfig && (
                <button
                  type="button"
                  onClick={() => setAcademySectionTab('hero')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer flex items-center gap-1.5 ${
                    academySectionTab === 'hero'
                      ? 'bg-[#FBF7EC] text-[#7A5403] border-[#D4AF37]'
                      : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                  }`}
                >
                  <span className="material-symbols-outlined text-[14px]">auto_awesome</span>
                  <span>Animation Hero &amp; Config</span>
                </button>
              )}
            </div>
          </div>

          {academyActionFeedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-2.5 text-xs font-semibold border flex items-center justify-between gap-2 ${
                academyActionFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <span className="material-symbols-outlined text-base">
                  {academyActionFeedback.type === 'success' ? 'check_circle' : 'error'}
                </span>
                <span>{academyActionFeedback.message}</span>
              </span>
              <button
                type="button"
                onClick={() => setAcademyActionFeedback(null)}
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
                aria-label="Fermer le message"
              >
                <span className="material-symbols-outlined text-sm">close</span>
              </button>
            </div>
          )}

          {academySectionTab === 'hero' && onSaveAcademyConfig && (
            <AcademyHeroAdminPanel
              academyConfig={academyConfig}
              canManage={hasPerm('manage_courses')}
              isOnline={isOnline}
              onSaveAcademyConfig={onSaveAcademyConfig}
              onUploadImage={(file) =>
                uploadFileToServer(file, {
                  maxWidth: 1200,
                  maxHeight: 800,
                  maxSizeBytes: 120 * 1024,
                  target: 'academy'
                })
              }
            />
          )}

          {/* Barre de recherche & filtres domaine formations */}
          {academySectionTab === 'courses' && (
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-3 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-0">
              <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-slate-400">
                search
              </span>
              <input
                type="search"
                value={courseSearchQuery}
                onChange={(e) => setCourseSearchQuery(e.target.value)}
                placeholder="Rechercher une formation par titre, description ou durée..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#B8860B] outline-none transition-colors"
              />
              {courseSearchQuery && (
                <button
                  type="button"
                  onClick={() => setCourseSearchQuery('')}
                  aria-label="Effacer la recherche"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-sm">close</span>
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Tous domaines' },
                  { id: 'electronique', label: 'Électronique' },
                  { id: 'electrotechnique', label: 'Électrotechnique' },
                  { id: 'informatique', label: 'Informatique' }
                ] as const
              ).map((dom) => {
                const count =
                  dom.id === 'all' ? courses.length : courses.filter((c) => c.domain === dom.id).length;
                const active = courseDomainFilter === dom.id;
                return (
                  <button
                    key={dom.id}
                    type="button"
                    onClick={() => setCourseDomainFilter(dom.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors tabular-nums ${
                      active
                        ? 'admin-gold-cta shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {dom.label} ({count})
                  </button>
                );
              })}
            </div>
          </div>
          )}

          {/* Formulaire Création / Édition Formation */}
          {academySectionTab === 'courses' && hasPerm('manage_courses') && isAddCourseOpen && (
            <form
              onSubmit={handleSaveCourse}
              className="rounded-2xl bg-white border border-[#E5D29A] text-xs text-slate-800 shadow-xs overflow-hidden"
            >
              <div className="px-4 py-3 bg-[#FFFEFA] border-b border-[#EFE6C9] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center">
                      <span className="material-symbols-outlined text-base">school</span>
                    </span>
                    <span>{editingCourseId ? 'Modifier la Formation' : 'Nouvelle Formation'}</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddCourseOpen(false);
                      resetCourseForm();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer"
                  >
                    Fermer
                  </button>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'general', label: 'Général & Médias', icon: 'tune' },
                      { id: 'modules', label: `Modules & Contenu (${newCourseModules.length})`, icon: 'menu_book' },
                      { id: 'cta', label: 'Bouton d’action & Accès', icon: 'touch_app' },
                      { id: 'publish', label: 'Destination de publication', icon: 'publish' }
                    ] as const
                  ).map((tab) => {
                    const active = courseFormTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setCourseFormTab(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer flex items-center gap-1.5 ${
                          active
                            ? 'bg-white text-[#7A5403] border-[#D4AF37] shadow-2xs'
                            : 'bg-transparent text-slate-600 hover:bg-white/70 border-transparent'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[14px]">{tab.icon}</span>
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 space-y-3.5">
              <div className={courseFormTab === 'general' ? 'space-y-3.5' : 'hidden'}>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[11px] text-slate-700 font-bold block mb-1">Domaine *</label>
                  <select
                    value={newCourseDomain}
                    onChange={(e) => setNewCourseDomain(e.target.value as any)}
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B] font-bold"
                  >
                    <option value="informatique">
                      {academyConfig.domains?.find((d) => d.id === 'informatique')?.label || 'Informatique'}
                    </option>
                    <option value="electronique">
                      {academyConfig.domains?.find((d) => d.id === 'electronique')?.label || 'Électronique'}
                    </option>
                    <option value="electrotechnique">
                      {academyConfig.domains?.find((d) => d.id === 'electrotechnique')?.label || 'Électrotechnique'}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-slate-700 font-bold block mb-1">Catégorie</label>
                  <input
                    type="text"
                    list={`academy-cats-${newCourseDomain}`}
                    value={newCourseCategory}
                    onChange={(e) => setNewCourseCategory(e.target.value)}
                    placeholder="Ex: Réseaux & Télécoms"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                  />
                  <datalist id={`academy-cats-${newCourseDomain}`}>
                    {(academyConfig.domains?.find((d) => d.id === newCourseDomain)?.categories || []).map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="text-[11px] text-slate-700 font-bold block mb-1">Titre de la formation *</label>
                  <input
                    type="text"
                    required
                    value={newCourseTitle}
                    onChange={(e) => setNewCourseTitle(e.target.value)}
                    placeholder="Titre de la formation"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B] font-semibold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-slate-700 font-bold block mb-1">Statut</label>
                  <select
                    value={newCourseStatus}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewCourseStatus(
                        val === 'draft' || val === 'suspended' || val === 'archived' ? val : 'published'
                      );
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B] font-semibold"
                  >
                    <option value="published">Publiée</option>
                    <option value="draft">Brouillon</option>
                    <option value="suspended">Suspendue</option>
                    <option value="archived">Archivée (masquée)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[11px] text-slate-700 font-bold block mb-1">Durée</label>
                  <input
                    type="text"
                    value={newCourseDuration}
                    onChange={(e) => setNewCourseDuration(e.target.value)}
                    placeholder="Durée (optionnel)"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-slate-700 font-bold block mb-1">Nombre de cours</label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={newCourseCoursesCount}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNewCourseCoursesCount(raw === '' ? '' : Math.max(1, Number(raw) || 1));
                    }}
                    placeholder="Nombre de cours"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B] font-bold tabular-nums"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-slate-700 font-bold block mb-1">Tarification</label>
                  <label className="flex items-center gap-1.5 cursor-pointer font-bold pt-2">
                    <input
                      type="checkbox"
                      checked={newCourseIsFree}
                      onChange={(e) => setNewCourseIsFree(e.target.checked)}
                      className="rounded text-emerald-600 focus:ring-0"
                    />
                    <span className="text-emerald-700">100% Gratuit</span>
                  </label>
                </div>

                {!newCourseIsFree && (
                  <div>
                    <label className="text-[11px] text-slate-700 font-bold block mb-1">Prix (FCFA) *</label>
                    <input
                      type="number"
                      min={0}
                      required={!newCourseIsFree}
                      value={newCoursePrice}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNewCoursePrice(raw === '' ? '' : Math.max(0, Number(raw)));
                      }}
                      placeholder="Prix en FCFA"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B] font-bold tabular-nums"
                    />
                  </div>
                )}
              </div>

              {/* Affiche de présentation (image fixe à gauche) & Vidéo de présentation (lecteur horizontal 16:9 à droite) */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start p-3.5 rounded-xl bg-white border border-slate-200">
                <div className="md:col-span-4 space-y-2">
                  <label className="text-[11px] text-slate-700 font-bold block">
                    Affiche de présentation (image WebP, JPG ou PNG uniquement)
                  </label>
                  <div className="flex gap-2 items-center">
                    <input
                      type="text"
                      value={newCourseImageUrl}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setNewCourseImageUrl(nextVal);
                        if (extractYouTubeVideoId(nextVal) || /(?:vimeo\.com\/|\.(?:mp4|webm|mov)(?:[?#]|$))/i.test(nextVal)) {
                          setCourseImageError(
                            'Utilisez le champ Vidéo ci-contre pour les liens YouTube. Le champ Affiche accepte uniquement une image.'
                          );
                        } else if (courseImageError) {
                          setCourseImageError(null);
                        }
                      }}
                      placeholder="URL d’image directe ou importer..."
                      className={`flex-1 min-w-0 bg-white border rounded-lg p-1.5 text-slate-900 outline-none ${
                        courseImageError ? 'border-red-400 focus:border-red-500' : 'border-slate-300'
                      }`}
                    />
                    <label
                      className={`px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold cursor-pointer shrink-0 inline-flex items-center gap-1 ${
                        uploadStatus.isUploading && uploadStatus.target === 'course' ? 'opacity-60 pointer-events-none' : ''
                      }`}
                      title="Importer et compresser l'affiche en WebP (< 75 Ko)"
                    >
                      <span
                        className={`material-symbols-outlined text-sm ${
                          uploadStatus.isUploading && uploadStatus.target === 'course' ? 'animate-spin text-[#8A6304]' : ''
                        }`}
                      >
                        {uploadStatus.isUploading && uploadStatus.target === 'course' ? 'progress_activity' : 'image'}
                      </span>
                      <span className="text-[11px] hidden sm:inline">
                        {uploadStatus.isUploading && uploadStatus.target === 'course' ? 'Import…' : 'Image'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={uploadStatus.isUploading && uploadStatus.target === 'course'}
                        className="hidden"
                        onChange={handleCourseCoverUpload}
                      />
                    </label>
                  </div>
                  {uploadStatus.target === 'course' && uploadStatus.isUploading && (
                    <div role="status" className="p-2 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-[11px] font-semibold flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-sm animate-spin shrink-0">progress_activity</span>
                      <span className="min-w-0 flex-1 break-words">{uploadStatus.message || 'Téléversement en cours…'}</span>
                    </div>
                  )}
                  {uploadStatus.target === 'course' && !uploadStatus.isUploading && !uploadStatus.isError && uploadStatus.message && (
                    <div role="status" className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-sm shrink-0">check_circle</span>
                      <span className="min-w-0 flex-1 break-words">{uploadStatus.message}</span>
                    </div>
                  )}
                  {courseImageError && (
                    <div role="alert" className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-semibold flex items-start gap-1.5 leading-snug">
                      <span className="material-symbols-outlined text-sm shrink-0 mt-0.5">error</span>
                      <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{courseImageError}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCourseImageError(null);
                          if (uploadStatus.target === 'course' && uploadStatus.isError) {
                            setUploadStatus({ isUploading: false, message: '' });
                          }
                        }}
                        aria-label="Fermer l’erreur d’image"
                        className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-sm">close</span>
                      </button>
                    </div>
                  )}
                  <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                    {newCourseImageUrl.trim() && !extractYouTubeVideoId(newCourseImageUrl) ? (
                      <img
                        src={newCourseImageUrl}
                        alt="Affiche de présentation"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 p-3 text-center">
                        <span className="material-symbols-outlined text-2xl">image</span>
                        <span className="text-[10px] mt-1">Aperçu de l’affiche fixe</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="md:col-span-8 space-y-2">
                  <label className="text-[11px] text-slate-700 font-bold block">
                    Vidéo de présentation (YouTube ou fichier .mp4, .webm, .mov max 50 Mo)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newCourseVideoUrl}
                      onChange={(e) => setNewCourseVideoUrl(e.target.value)}
                      placeholder="Lien YouTube (watch, shorts, youtu.be) ou MP4 Supabase"
                      className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg p-1.5 text-slate-900 outline-none"
                    />
                    <label
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold cursor-pointer shrink-0 inline-flex items-center gap-1"
                      title="Importer une vidéo (.mp4, .webm, .mov, max 50 Mo)"
                    >
                      <span className="material-symbols-outlined text-sm">video_file</span>
                      <span className="text-[11px] hidden sm:inline">Vidéo</span>
                      <input
                        type="file"
                        accept=".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime"
                        className="hidden"
                        onChange={(e) => handleVideoFileUpload(e, 'course')}
                      />
                    </label>
                  </div>
                  {renderVideoUploadFeedback('course')}
                  {(() => {
                    const trimmedVideo = newCourseVideoUrl.trim();
                    const videoYtId = extractYouTubeVideoId(trimmedVideo);
                    if (videoYtId) {
                      const videoIsShorts = isYouTubeShortsUrl(trimmedVideo);
                      return (
                        <div className="relative aspect-video w-full rounded-xl overflow-hidden border border-[#E6DEC8] bg-[#FAF6EA]">
                          <YouTubeCleanPlayer
                            videoId={videoYtId}
                            title={newCourseTitle.trim() || 'Vidéo de présentation'}
                            mode="admin"
                            isShorts={videoIsShorts}
                            fitMode="cover-shorts-in-landscape"
                          />
                        </div>
                      );
                    }
                    if (trimmedVideo) {
                      return (
                        <div className="relative aspect-video w-full rounded-xl overflow-hidden border border-[#E6DEC8] bg-[#FAF6EA]">
                          <video
                            src={trimmedVideo}
                            controls
                            playsInline
                            className="w-full h-full object-cover"
                          />
                        </div>
                      );
                    }
                    return null;
                  })()}
                </div>

                <div className="md:col-span-12 hidden">
                </div>
              </div>

              <div>
                <label className="text-[11px] text-slate-700 font-bold block mb-1">Description complète (optionnel)</label>
                <textarea
                  rows={2}
                  value={newCourseDesc}
                  onChange={(e) => setNewCourseDesc(e.target.value)}
                  placeholder="Présentation détaillée de la formation..."
                  className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                />
              </div>
              </div>

              {/* Onglet 2 : Modules & Contenu */}
              <div className={courseFormTab === 'modules' ? 'space-y-3' : 'hidden'}>
                <CourseAdvancedFields
                  section="details"
                  summary={newCourseSummary}
                  onChangeSummary={setNewCourseSummary}
                  currency={newCourseCurrency}
                  onChangeCurrency={setNewCourseCurrency}
                  level={newCourseLevel}
                  onChangeLevel={setNewCourseLevel}
                  displayOrder={newCourseDisplayOrder}
                  onChangeDisplayOrder={setNewCourseDisplayOrder}
                  isActive={newCourseIsActive}
                  onChangeIsActive={setNewCourseIsActive}
                  prerequisites={newCoursePrerequisites}
                  onChangePrerequisites={setNewCoursePrerequisites}
                  deliverables={newCourseDeliverables}
                  onChangeDeliverables={setNewCourseDeliverables}
                  modules={newCourseModules}
                  onChangeModules={setNewCourseModules}
                  cta={newCourseCta}
                  onChangeCta={setNewCourseCta}
                />
                <CourseAdvancedFields
                  section="modules"
                  summary={newCourseSummary}
                  onChangeSummary={setNewCourseSummary}
                  currency={newCourseCurrency}
                  onChangeCurrency={setNewCourseCurrency}
                  level={newCourseLevel}
                  onChangeLevel={setNewCourseLevel}
                  displayOrder={newCourseDisplayOrder}
                  onChangeDisplayOrder={setNewCourseDisplayOrder}
                  isActive={newCourseIsActive}
                  onChangeIsActive={setNewCourseIsActive}
                  prerequisites={newCoursePrerequisites}
                  onChangePrerequisites={setNewCoursePrerequisites}
                  deliverables={newCourseDeliverables}
                  onChangeDeliverables={setNewCourseDeliverables}
                  modules={newCourseModules}
                  onChangeModules={setNewCourseModules}
                  cta={newCourseCta}
                  onChangeCta={setNewCourseCta}
                />
              </div>

              {/* Onglet 3 : Bouton d'action & Accès final */}
              <div className={courseFormTab === 'cta' ? 'space-y-3' : 'hidden'}>
                <div className="p-3 rounded-xl bg-white border border-[#E6DEC8] space-y-1">
                  <label className="text-[11px] text-slate-800 font-bold block">
                    Lien d’accès final de la formation (débloqué uniquement après paiement validé)
                  </label>
                  <input
                    type="url"
                    value={newCourseAccessUrl}
                    onChange={(e) => setNewCourseAccessUrl(e.target.value)}
                    placeholder="https://... (Google Drive, Notion, YouTube privé, plateforme cours)"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B] font-mono text-[11px]"
                  />
                  <p className="text-[10px] text-slate-500">
                    Ce lien reste masqué publiquement et ne s’affiche pour l’apprenant qu’après confirmation de son paiement.
                  </p>
                </div>
                <CourseAdvancedFields
                  section="cta"
                  summary={newCourseSummary}
                  onChangeSummary={setNewCourseSummary}
                  currency={newCourseCurrency}
                  onChangeCurrency={setNewCourseCurrency}
                  level={newCourseLevel}
                  onChangeLevel={setNewCourseLevel}
                  displayOrder={newCourseDisplayOrder}
                  onChangeDisplayOrder={setNewCourseDisplayOrder}
                  isActive={newCourseIsActive}
                  onChangeIsActive={setNewCourseIsActive}
                  prerequisites={newCoursePrerequisites}
                  onChangePrerequisites={setNewCoursePrerequisites}
                  deliverables={newCourseDeliverables}
                  onChangeDeliverables={setNewCourseDeliverables}
                  modules={newCourseModules}
                  onChangeModules={setNewCourseModules}
                  cta={newCourseCta}
                  onChangeCta={setNewCourseCta}
                />
              </div>

              {/* Onglet 4 : Destination de publication & notification */}
              <div className={courseFormTab === 'publish' ? 'space-y-3' : 'hidden'}>
              {renderDestinationSelector({
                mobile: coursePublishMobile,
                website: coursePublishWebsite,
                onChangeMobile: (checked) => {
                  setCoursePublishMobile(checked);
                  if (checked || coursePublishWebsite) setCourseTargetError(null);
                },
                onChangeWebsite: (checked) => {
                  setCoursePublishWebsite(checked);
                  if (checked || coursePublishMobile) setCourseTargetError(null);
                },
                error: courseTargetError,
                subtitle: 'Sélectionnez sur quelle(s) base(s) publier cette formation académique.'
              })}
              <label className="inline-flex items-center gap-2 text-slate-800 font-semibold cursor-pointer px-1">
                <input
                  type="checkbox"
                  checked={notifyCourseOnPublish}
                  onChange={(e) => setNotifyCourseOnPublish(e.target.checked)}
                  className="rounded text-[#8A6304] focus:ring-0"
                />
                <span>Notifier à la publication</span>
              </label>
              </div>
              </div>

              {/* Sticky Save Action Bar */}
              <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-white/95 backdrop-blur-sm border-t border-[#E5D29A]">
                <span className="text-[11px] text-slate-500">
                  {editingCourseId ? 'Édition en cours — brouillon conservé en cas de reconnexion' : 'Nouveau brouillon de formation'}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isSavingCourse}
                    onClick={() => {
                      setIsAddCourseOpen(false);
                      resetCourseForm();
                    }}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCourse || (videoUploadState.isUploading && videoUploadState.target === 'course')}
                    className="px-4 py-2 rounded-xl admin-gold-cta disabled:opacity-60 text-[#3B2600] font-semibold cursor-pointer shadow-2xs"
                  >
                    {videoUploadState.isUploading && videoUploadState.target === 'course'
                      ? 'Envoi vidéo en cours…'
                      : isSavingCourse
                      ? 'Enregistrement…'
                      : editingCourseId
                      ? 'Mettre à jour'
                      : 'Enregistrer la Formation'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Liste des Formations */}
          {academySectionTab === 'courses' && (
          <div className="grid grid-cols-1 gap-4">
            {(['electronique', 'electrotechnique', 'informatique'] as const)
              .filter((domainKey) => courseDomainFilter === 'all' || courseDomainFilter === domainKey)
              .map((domainKey) => {
              const qCourse = courseSearchQuery.trim().toLowerCase();
              const domainCourses = courses
                .filter((c) => {
                  if (c.domain !== domainKey) return false;
                  if (!qCourse) return true;
                  return [c.title, c.summary, c.description, c.duration]
                    .filter(Boolean)
                    .some((val) => String(val).toLowerCase().includes(qCourse));
                })
                .sort((a, b) => {
                  const oa = typeof a.displayOrder === 'number' && Number.isFinite(a.displayOrder) ? a.displayOrder : 9999;
                  const ob = typeof b.displayOrder === 'number' && Number.isFinite(b.displayOrder) ? b.displayOrder : 9999;
                  return oa - ob;
                });
              const domainTitle =
                domainKey === 'electronique'
                  ? 'Électronique'
                  : domainKey === 'electrotechnique'
                  ? 'Électrotechnique'
                  : 'Informatique';

              return (
                <div key={domainKey} className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <h3 className="text-sm font-bold text-slate-900">{domainTitle}</h3>
                    <span className="text-[11px] text-slate-500 font-semibold tabular-nums">{domainCourses.length} formation(s)</span>
                  </div>

                  {domainCourses.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">
                      {qCourse
                        ? 'Aucune formation dans cette catégorie ne correspond à votre recherche.'
                        : 'Aucune formation dans cette catégorie.'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {domainCourses.map((c, idxInDomain) => {
                        const rawCount = c.coursesCount ?? c.modulesCount;
                        const countLabel =
                          typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount >= 1
                            ? `${Math.floor(rawCount)} cours`
                            : null;
                        const hasPrice = typeof c.price === 'number' && Number.isFinite(c.price);
                        const hasLink = Boolean(c.accessUrl || c.hasAccessUrl);
                        const metaParts = [
                          c.level?.trim() || null,
                          c.duration?.trim() || null,
                          countLabel,
                          Array.isArray(c.syllabus) && c.syllabus.length > 0 ? `${c.syllabus.length} module(s)` : null,
                          c.videoUrl ? 'Extrait vidéo OK' : null
                        ].filter(Boolean);
                        const isArchived = c.status === 'archived';
                        const isPublished = (!c.status || c.status === 'published') && c.isActive !== false;

                        const handleMoveCourse = async (delta: -1 | 1) => {
                          if (!onReorderCourses || isReorderingCourses) return;
                          const targetIdx = idxInDomain + delta;
                          if (targetIdx < 0 || targetIdx >= domainCourses.length) return;
                          const reorderedDomain = [...domainCourses];
                          const [moved] = reorderedDomain.splice(idxInDomain, 1);
                          reorderedDomain.splice(targetIdx, 0, moved);
                          const domainIdSet = new Set(reorderedDomain.map((item) => item.id));
                          const orderedIds = [
                            ...reorderedDomain.map((item) => item.id),
                            ...courses.filter((item) => !domainIdSet.has(item.id)).map((item) => item.id)
                          ];
                          setIsReorderingCourses(true);
                          setAcademyActionFeedback(null);
                          try {
                            await onReorderCourses(orderedIds);
                            setAcademyActionFeedback({ type: 'success', message: `Ordre mis à jour pour « ${c.title} ».` });
                          } catch (err) {
                            setAcademyActionFeedback({
                              type: 'error',
                              message: err instanceof Error ? err.message : 'Erreur lors du changement d’ordre.'
                            });
                          } finally {
                            setIsReorderingCourses(false);
                          }
                        };

                        return (
                          <div
                            key={c.id}
                            className={`p-3 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                              isArchived ? 'bg-[#FAF7EE] border-[#E6DEC8] opacity-80' : 'bg-[#FFFDF7] border-[#E6DEC8]'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {c.imageUrl && !extractYouTubeVideoId(c.imageUrl) ? (
                                <img
                                  src={c.imageUrl}
                                  alt={c.title}
                                  className="w-12 h-9 rounded-lg object-contain bg-white border border-[#E6DEC8] shrink-0"
                                />
                              ) : (
                                <div className="w-12 h-9 rounded-lg bg-[#FFF6D6] text-[#9A6F07] flex items-center justify-center shrink-0">
                                  <span className="material-symbols-outlined text-base">school</span>
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-bold text-[#2C1C00] truncate">{c.title}</span>
                                  {renderPublicationBadge(c)}
                                  {c.status === 'draft' && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                      Brouillon
                                    </span>
                                  )}
                                  {c.status === 'suspended' && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-900 text-[10px] font-bold">
                                      Suspendue
                                    </span>
                                  )}
                                  {isArchived && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#EFE7D0] text-[#5E4E2B] text-[10px] font-bold">
                                      Archivée
                                    </span>
                                  )}
                                  {c.isActive === false && (
                                    <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 text-[10px] font-bold">
                                      Inactive
                                    </span>
                                  )}
                                  {c.isFree || c.price === 0 ? (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                      Gratuit
                                    </span>
                                  ) : hasPrice ? (
                                    <span className="px-1.5 py-0.5 rounded bg-[#FFF4CC] text-[#7A5403] text-[10px] font-bold tabular-nums">
                                      {Number(c.price || 0).toLocaleString('fr-FR')} {c.currency || 'FCFA'}
                                    </span>
                                  ) : null}
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                      hasLink
                                        ? 'bg-[#F5E8C3] text-[#7A5403]'
                                        : 'bg-red-50 text-red-700'
                                    }`}
                                  >
                                    {hasLink ? 'Lien d’accès configuré' : 'Lien d’accès manquant'}
                                  </span>
                                </div>
                                {metaParts.length > 0 && (
                                  <span className="text-[11px] text-[#6B5A34] block">
                                    {metaParts.join(' · ')}
                                  </span>
                                )}
                                {(c.updatedBy || c.updatedAt) && (
                                  <span className="text-[10px] text-[#8A733E] block">
                                    Modifié{c.updatedBy ? ` par ${c.updatedBy}` : ''}
                                    {c.updatedAt ? ` · ${new Date(c.updatedAt).toLocaleDateString('fr-FR')}` : ''}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              {hasPerm('manage_courses') && onReorderCourses && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isReorderingCourses || idxInDomain === 0}
                                    onClick={() => handleMoveCourse(-1)}
                                    title="Monter dans la liste"
                                    aria-label="Monter la formation"
                                    className="p-1 rounded bg-white border border-[#E6DEC8] text-[#7A5403] hover:bg-[#FFF5D6] disabled:opacity-30 cursor-pointer"
                                  >
                                    <span className="material-symbols-outlined text-sm">arrow_upward</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isReorderingCourses || idxInDomain === domainCourses.length - 1}
                                    onClick={() => handleMoveCourse(1)}
                                    title="Descendre dans la liste"
                                    aria-label="Descendre la formation"
                                    className="p-1 rounded bg-white border border-[#E6DEC8] text-[#7A5403] hover:bg-[#FFF5D6] disabled:opacity-30 cursor-pointer"
                                  >
                                    <span className="material-symbols-outlined text-sm">arrow_downward</span>
                                  </button>
                                </>
                              )}
                              {hasPerm('manage_courses') && onUpdateCourseStatus && (
                                <>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      setAcademyActionFeedback(null);
                                      try {
                                        const nextStatus = isPublished ? 'draft' : 'published';
                                        await onUpdateCourseStatus(c.id, { status: nextStatus, isActive: nextStatus === 'published' });
                                        setAcademyActionFeedback({
                                          type: 'success',
                                          message: nextStatus === 'published' ? `« ${c.title} » est publiée.` : `« ${c.title} » passée en brouillon.`
                                        });
                                      } catch (err) {
                                        setAcademyActionFeedback({
                                          type: 'error',
                                          message: err instanceof Error ? err.message : 'Erreur changement de statut.'
                                        });
                                      }
                                    }}
                                    className={`px-2 py-1 rounded text-[11px] font-bold border cursor-pointer ${
                                      isPublished
                                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                        : 'bg-[#FFF8E1] border-[#E5D29A] text-[#7A5403] hover:bg-[#FFF0BD]'
                                    }`}
                                  >
                                    {isPublished ? 'Masquer' : 'Publier'}
                                  </button>
                                  {!isArchived && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        setAcademyActionFeedback(null);
                                        try {
                                          await onUpdateCourseStatus(c.id, { status: 'archived', isActive: false });
                                          setAcademyActionFeedback({
                                            type: 'success',
                                            message: `« ${c.title} » archivée (données conservées).`
                                          });
                                        } catch (err) {
                                          setAcademyActionFeedback({
                                            type: 'error',
                                            message: err instanceof Error ? err.message : 'Erreur lors de l’archivage.'
                                          });
                                        }
                                      }}
                                      className="px-2 py-1 rounded bg-white border border-[#E6DEC8] text-[#6B5A34] hover:bg-[#FAF6E8] font-bold text-[11px] cursor-pointer"
                                    >
                                      Archiver
                                    </button>
                                  )}
                                </>
                              )}
                              {hasPerm('manage_courses') && (
                                <button
                                  type="button"
                                  onClick={() => handleEditCourse(c)}
                                  className="px-2.5 py-1 rounded bg-white border border-[#DFC98A] text-[#3B2600] font-bold text-[11px] hover:bg-[#FFF5D6] cursor-pointer"
                                >
                                  Modifier
                                </button>
                              )}
                              {hasPerm('delete_courses') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                                      alert('Mode hors ligne : la suppression d’une formation nécessite une connexion Internet.');
                                      return;
                                    }
                                    const dest = getPublicationDestinations(c);
                                    setDeleteEntityModal({
                                      isOpen: true,
                                      title: 'Supprimer cette formation ?',
                                      itemName: c.title,
                                      itemMeta: domainTitle,
                                      badgeLabel: getPublicationBadge(c).label,
                                      deleteMobile: dest.mobile,
                                      deleteWebsite: dest.website,
                                      error: null,
                                      busy: false,
                                      onConfirm: async (targets) => {
                                        const ok = await Promise.resolve(onDeleteCourse(c.id, targets));
                                        if (ok !== false) {
                                          const targetLabel = getPublicationBadge({
                                            publishedOnMobile: targets.mobile,
                                            publishedOnWebsite: targets.website
                                          }).label;
                                          onAddAuditLog({
                                            author: currentAdminName,
                                            date: new Date().toLocaleString('fr-FR'),
                                            actionType: 'delete_course',
                                            description: `Suppression du cours "${c.title}" [${targetLabel}]`,
                                            entityType: 'course',
                                            previousState: c
                                          });
                                        }
                                      }
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded bg-red-50 text-red-600 font-bold text-[11px] hover:bg-red-100 cursor-pointer"
                                >
                                  Supprimer
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}

          {/* =================================================================
              VALIDATION DES PAIEMENTS & INSCRIPTIONS FORMATIONS
              ================================================================= */}
          {academySectionTab === 'enrollments' && (
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Inscriptions Formations
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <a
                  href={siteGestionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded-lg admin-gold-cta text-[#3B2600] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-xs">open_in_new</span>
                  <span>Ouvrir /gestion</span>
                </a>
                {(['all', 'En attente', 'Confirmé', 'Refusé'] as const).map((statusFilter) => {
                  const count =
                    statusFilter === 'all'
                      ? syncedCourseEnrollments.length
                      : syncedCourseEnrollments.filter((e) => e.status === statusFilter).length;
                  return (
                    <button
                      key={statusFilter}
                      type="button"
                      onClick={() => setCourseEnrollFilter(statusFilter)}
                      className={`px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer tabular-nums whitespace-nowrap transition-colors ${
                        courseEnrollFilter === statusFilter
                          ? 'admin-gold-cta shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {statusFilter === 'all' ? 'Toutes' : statusFilter} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {(() => {
              const filteredEnrollments = syncedCourseEnrollments.filter((e) =>
                courseEnrollFilter === 'all' ? true : e.status === courseEnrollFilter
              );
              if (filteredEnrollments.length === 0) {
                return (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Aucune inscription formation dans cette catégorie pour le moment.
                  </p>
                );
              }
              return (
                <div className="space-y-2.5">
                  {filteredEnrollments.map((enr) => {
                    const isBusy = Boolean(processingCourseEnrollIds[enr.id]);
                    const phoneDigits = (enr.studentPhone || '').replace(/[^\d]/g, '');
                    const waUrl = phoneDigits
                      ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(
                          `Bonjour ${enr.studentName}, concernant votre inscription ELECTRO-MEN (${enr.reference}) pour "${enr.courseTitle}" :`
                        )}`
                      : undefined;

                    return (
                      <div
                        key={enr.id}
                        className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                              {enr.reference}
                            </span>
                            <span className="font-bold text-slate-950">{enr.studentName}</span>
                            <span className="text-slate-600">{enr.studentPhone}</span>
                            {enr.studentEmail && (
                              <span className="text-slate-500">{enr.studentEmail}</span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                                enr.status === 'Confirmé'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : enr.status === 'Refusé'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {enr.status}
                            </span>
                            {isProcessedViaGestionWeb(enr) && (
                              <span className="px-2 py-0.5 rounded bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-[10px] font-bold font-mono">
                                source : gestion_web
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-800">{enr.courseTitle}</span>
                            <span>·</span>
                            <span className="font-bold text-slate-900 tabular-nums">
                              {Number(enr.amount || 0) === 0 ? 'Gratuit' : `${Number(enr.amount || 0).toLocaleString('fr-FR')} FCFA`}
                            </span>
                            <span>·</span>
                            <span>{enr.paymentMethod}</span>
                            <span>·</span>
                            <span>{enr.requestedAt}</span>
                          </div>
                          {enr.validatedBy && isProcessedViaGestionWeb(enr) && (
                            <p className="text-[11px] text-[#7A5403]">
                              Traité depuis /gestion par <strong>{enr.validatedBy}</strong>
                              {enr.validatedAt ? ` le ${enr.validatedAt}` : ''}
                            </p>
                          )}
                          {enr.rejectionReason && (
                            <p className="text-[11px] text-red-700">Motif : {enr.rejectionReason}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!isProcessedViaGestionWeb(enr) && enr.status === 'En attente' && onConfirmCourseEnrollment && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setProcessingCourseEnrollIds((prev) => ({ ...prev, [enr.id]: true }));
                                try {
                                  await Promise.resolve(onConfirmCourseEnrollment(enr.id));
                                } finally {
                                  setProcessingCourseEnrollIds((prev) => ({ ...prev, [enr.id]: false }));
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
                            >
                              {isBusy ? 'Validation...' : 'Valider le paiement'}
                            </button>
                          )}

                          {!isProcessedViaGestionWeb(enr) && enr.status === 'En attente' && onRejectCourseEnrollment && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectingEnrollment(enr);
                                setRejectEnrollmentReason('');
                              }}
                              className="px-3 py-1.5 rounded-lg bg-white hover:bg-red-50 border border-red-200 text-red-700 font-bold cursor-pointer"
                            >
                              Refuser
                            </button>
                          )}

                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#20ba59] text-white font-semibold"
                            >
                              WhatsApp
                            </a>
                          )}

                          {onDeleteCourseEnrollment && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setConfirmModal({
                                  isOpen: true,
                                  title: 'Supprimer cette inscription ?',
                                  message: `Supprimer définitivement l’inscription ${enr.reference} de ${enr.studentName} ?`,
                                  onConfirm: async () => {
                                    setProcessingCourseEnrollIds((prev) => ({ ...prev, [enr.id]: true }));
                                    try {
                                      await Promise.resolve(onDeleteCourseEnrollment(enr.id));
                                    } finally {
                                      setProcessingCourseEnrollIds((prev) => ({ ...prev, [enr.id]: false }));
                                      setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                                    }
                                  }
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 font-bold text-[11px] cursor-pointer disabled:opacity-60"
                            >
                              Supprimer
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
          )}

          {rejectingEnrollment && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2C2410]/25 backdrop-blur-xs">
              <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 space-y-4 shadow-xl text-xs">
                <h4 className="font-syne text-sm font-bold text-slate-900">
                  Refuser l’inscription {rejectingEnrollment.reference}
                </h4>
                <p className="text-slate-600">
                  Apprenant : <strong>{rejectingEnrollment.studentName}</strong> ({rejectingEnrollment.courseTitle})
                </p>
                <input
                  type="text"
                  value={rejectEnrollmentReason}
                  onChange={(e) => setRejectEnrollmentReason(e.target.value)}
                  placeholder="Motif du refus (ex: paiement non reçu)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-red-500"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRejectingEnrollment(null)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const target = rejectingEnrollment;
                      const reason = rejectEnrollmentReason.trim() || 'Paiement non reçu';
                      setRejectingEnrollment(null);
                      if (onRejectCourseEnrollment) {
                        await Promise.resolve(onRejectCourseEnrollment(target.id, reason));
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
                  >
                    Confirmer le refus
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}


      {/* =========================================================================
          TAB: GESTION DES VIDÉOS & MÉDIAS PUBLICITAIRES
          ========================================================================= */}
      {activeTab === 'content' && (
        <div className="space-y-5 animate-fadeIn">
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Boutiques, Vidéos &amp; Campagnes
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Gérez les boutiques officielles (Multi-destination) et la vidéo promotionnelle de l&apos;espace Formations.
            </p>
          </div>

          {videoMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              {videoMessage}
            </div>
          )}

          {uploadStatus.message && (
            <div
              role={uploadStatus.isError ? 'alert' : 'status'}
              className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                uploadStatus.isError
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : uploadStatus.isUploading
                  ? 'bg-[#FBF7EC] border-[#E5D29A] text-[#7A5403]'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span className={`material-symbols-outlined text-sm shrink-0 mt-0.5 ${uploadStatus.isUploading ? 'animate-spin' : ''}`}>
                {uploadStatus.isError ? 'error' : uploadStatus.isUploading ? 'progress_activity' : 'check_circle'}
              </span>
              <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{uploadStatus.message}</span>
              {!uploadStatus.isUploading && (
                <button
                  type="button"
                  onClick={() => setUploadStatus({ isUploading: false, message: '' })}
                  aria-label="Fermer le message"
                  className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-sm">close</span>
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            {/* 1. Boutiques Officielles (Multi-destination : Mobile / Site officiel / Les deux) */}
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-base">storefront</span>
                  </span>
                  <span className="tabular-nums">Gestion des Boutiques ({marketplaceBoutiques.length})</span>
                </h3>
                {(hasPerm('manage_delivery') || hasPerm('manage_content')) && onSaveBoutique && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextOpen = !isBoutiqueFormOpen;
                      setEditingBoutiqueId(null);
                      if (nextOpen) {
                        setBoutiqueNameInput('');
                        setBoutiqueCategoryInput('electronique');
                        setBoutiqueLocationInput('Ouagadougou');
                        setBoutiqueFlagInput('🇧🇫');
                        setBoutiqueCountryInput('Burkina Faso');
                        setBoutiqueActivitiesInput('');
                        setBoutiquePhoneInput('');
                        setBoutiqueLogoInput('/assets/aistudio/Image_1_397aca35.jpeg');
                        setBoutiqueStatusInput('Actif');
                        setBoutiquePublishMobile(true);
                        setBoutiquePublishWebsite(false);
                        setBoutiqueFormError(null);
                      }
                      setIsBoutiqueFormOpen(nextOpen);
                    }}
                    className="px-3 py-1.5 rounded-xl admin-gold-cta text-[#3B2600] font-semibold text-xs flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap transition-colors"
                  >
                    <span className="material-symbols-outlined text-sm">
                      {isBoutiqueFormOpen ? 'close' : 'add'}
                    </span>
                    <span>{isBoutiqueFormOpen ? 'Fermer' : 'Nouvelle Boutique'}</span>
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Gérez les boutiques (drapeau, logo, activité, statut) et choisissez manuellement où chaque boutique est publiée.
              </p>

              {/* Recherche instantanée boutiques */}
              <div className="relative">
                <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-slate-400">
                  search
                </span>
                <input
                  type="search"
                  value={boutiqueSearchQuery}
                  onChange={(e) => setBoutiqueSearchQuery(e.target.value)}
                  placeholder="Filtrer les boutiques par nom, pays, ville ou activité..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#B8860B] outline-none transition-colors"
                />
                {boutiqueSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setBoutiqueSearchQuery('')}
                    aria-label="Effacer le filtre"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-sm">close</span>
                  </button>
                )}
              </div>

              {isBoutiqueFormOpen && (hasPerm('manage_delivery') || hasPerm('manage_content')) && onSaveBoutique && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                      setBoutiqueFormError('Mode hors ligne : la modification d’une boutique nécessite une connexion Internet.');
                      return;
                    }
                    const targetErr = validatePublishTargets({
                      mobile: boutiquePublishMobile,
                      website: boutiquePublishWebsite
                    });
                    if (targetErr) {
                      setBoutiqueFormError(targetErr);
                      return;
                    }
                    if (!boutiqueNameInput.trim()) {
                      setBoutiqueFormError('Veuillez saisir le nom de la boutique.');
                      return;
                    }
                    setBoutiqueFormError(null);

                    const existing = editingBoutiqueId
                      ? marketplaceBoutiques.find((item) => item.id === editingBoutiqueId)
                      : undefined;
                    const categoryLabel: MarketplaceBoutique['categoryLabel'] =
                      boutiqueCategoryInput === 'electrotechnique'
                        ? 'Électrotechnique'
                        : boutiqueCategoryInput === 'informatique'
                        ? 'Informatique'
                        : 'Électronique';
                    const tabId: MarketplaceBoutique['tabId'] =
                      boutiqueCategoryInput === 'electrotechnique'
                        ? 'boutique_electrotechnique'
                        : boutiqueCategoryInput === 'informatique'
                        ? 'boutique_informatique'
                        : 'boutique_electronique';

                    const selectedTargets: PublishDestinationSelection = {
                      mobile: boutiquePublishMobile,
                      website: boutiquePublishWebsite
                    };

                    const isUuid = (val: string) =>
                      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
                    const generateUuidV4 = () =>
                      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                        ? crypto.randomUUID()
                        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
                            const r = (Math.random() * 16) | 0;
                            const v = c === 'x' ? r : (r & 0x3) | 0x8;
                            return v.toString(16);
                          });
                    const safeBoutiqueId =
                      editingBoutiqueId && isUuid(editingBoutiqueId)
                        ? editingBoutiqueId
                        : generateUuidV4();
                    const preservedSlug =
                      editingBoutiqueId && !isUuid(editingBoutiqueId)
                        ? editingBoutiqueId
                        : existing?.slug;

                    const boutiquePayload: MarketplaceBoutique = {
                      ...(existing || {}),
                      id: safeBoutiqueId,
                      ...(preservedSlug ? { slug: preservedSlug } : {}),
                      name: boutiqueNameInput.trim(),
                      category: boutiqueCategoryInput,
                      categoryLabel,
                      location: boutiqueLocationInput.trim(),
                      country: boutiqueCountryInput.trim(),
                      countryCode:
                        boutiqueCountryCodeInput.trim().toUpperCase() ||
                        resolveCountryMeta({ flag: boutiqueFlagInput, country: boutiqueCountryInput })?.code ||
                        existing?.countryCode ||
                        '',
                      flag: boutiqueFlagInput.trim(),
                      activities: boutiqueActivitiesInput.trim(),
                      tabId,
                      status: boutiqueStatusInput,
                      logoUrl: boutiqueLogoInput.trim(),
                      phone: boutiquePhoneInput.trim(),
                      whatsapp: boutiquePhoneInput.trim(),
                      publishedOnMobile: selectedTargets.mobile,
                      publishedOnWebsite: selectedTargets.website
                    };

                    setIsSavingBoutique(true);
                    try {
                      await Promise.resolve(onSaveBoutique(boutiquePayload, selectedTargets));
                      const destLabel = getPublicationBadge(boutiquePayload).label;
                      onAddAuditLog({
                        author: currentAdminName,
                        date: new Date().toLocaleString('fr-FR'),
                        actionType: editingBoutiqueId ? 'update_boutique' : 'create_boutique',
                        description: `${editingBoutiqueId ? 'Mise à jour' : 'Ajout'} de la boutique "${boutiquePayload.name}" [${destLabel}]`,
                        entityType: 'system',
                        targetId: boutiquePayload.id
                      });
                      setIsBoutiqueFormOpen(false);
                      setEditingBoutiqueId(null);
                      setBoutiqueFormError(null);
                    } catch (err) {
                      setBoutiqueFormError(
                        err instanceof Error ? err.message : 'Erreur lors de la sauvegarde de la boutique.'
                      );
                    } finally {
                      setIsSavingBoutique(false);
                    }
                  }}
                  className="p-3.5 rounded-xl bg-slate-50/70 border border-[#E5D29A] space-y-2.5 text-xs"
                >
                  <div className="font-bold text-slate-900">
                    {editingBoutiqueId ? 'Modifier la Boutique' : 'Nouvelle Boutique'}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-slate-700 block mb-1">Nom de la boutique *</label>
                      <input
                        type="text"
                        required
                        value={boutiqueNameInput}
                        onChange={(e) => setBoutiqueNameInput(e.target.value)}
                        placeholder="Ex: Électronique & IoT"
                        className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-slate-900 font-semibold outline-none focus:border-[#B8860B]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-700 block mb-1">Rayon / Catégorie *</label>
                      <select
                        value={boutiqueCategoryInput}
                        onChange={(e) =>
                          setBoutiqueCategoryInput(
                            e.target.value as 'electronique' | 'electrotechnique' | 'informatique'
                          )
                        }
                        className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-slate-900 font-semibold outline-none focus:border-[#B8860B]"
                      >
                        <option value="electronique">Électronique</option>
                        <option value="electrotechnique">Électrotechnique</option>
                        <option value="informatique">Informatique</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-slate-700 block mb-1">Ville / Localisation</label>
                      <input
                        type="text"
                        value={boutiqueLocationInput}
                        onChange={(e) => setBoutiqueLocationInput(e.target.value)}
                        placeholder="Ouagadougou"
                        className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-slate-900 outline-none focus:border-[#B8860B]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-700 block mb-1">Téléphone / WhatsApp</label>
                      <input
                        type="text"
                        value={boutiquePhoneInput}
                        onChange={(e) => setBoutiquePhoneInput(e.target.value)}
                        placeholder="+226 ..."
                        className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-slate-900 outline-none tabular-nums focus:border-[#B8860B]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-700 block mb-1">Statut</label>
                      <select
                        value={boutiqueStatusInput}
                        onChange={(e) =>
                          setBoutiqueStatusInput(e.target.value === 'Inactif' ? 'Inactif' : 'Actif')
                        }
                        className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-slate-900 font-semibold outline-none focus:border-[#B8860B]"
                      >
                        <option value="Actif">Actif</option>
                        <option value="Inactif">Inactif</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-700 block mb-1">Activités affichées</label>
                    <input
                      type="text"
                      value={boutiqueActivitiesInput}
                      onChange={(e) => setBoutiqueActivitiesInput(e.target.value)}
                      placeholder="Composants, IoT, Prototypage & Capteurs"
                      className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-slate-900 outline-none focus:border-[#B8860B]"
                    />
                  </div>

                  <div>
                    <CountryFlagSelect
                      label="Pays / Drapeau de la boutique (affiché en haut à gauche)"
                      value={
                        boutiqueCountryCodeInput ||
                        resolveCountryMeta({ flag: boutiqueFlagInput, country: boutiqueCountryInput })?.code ||
                        ''
                      }
                      onChange={(code, name, flag) => {
                        setBoutiqueCountryCodeInput(code);
                        setBoutiqueCountryInput(name);
                        setBoutiqueFlagInput(flag);
                      }}
                    />
                  </div>

                  {renderDestinationSelector({
                    mobile: boutiquePublishMobile,
                    website: boutiquePublishWebsite,
                    onChangeMobile: (checked) => {
                      setBoutiquePublishMobile(checked);
                      if (checked || boutiquePublishWebsite) setBoutiqueFormError(null);
                    },
                    onChangeWebsite: (checked) => {
                      setBoutiquePublishWebsite(checked);
                      if (checked || boutiquePublishMobile) setBoutiqueFormError(null);
                    },
                    error: boutiqueFormError,
                    subtitle: 'Choisissez sur quelle(s) base(s) enregistrer cette boutique.'
                  })}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSavingBoutique}
                      onClick={() => {
                        setIsBoutiqueFormOpen(false);
                        setEditingBoutiqueId(null);
                        setBoutiqueFormError(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingBoutique}
                      className="px-3.5 py-1.5 rounded-lg admin-gold-cta text-[#3B2600] font-semibold cursor-pointer shadow-2xs disabled:opacity-60"
                    >
                      {isSavingBoutique
                        ? 'Enregistrement…'
                        : editingBoutiqueId
                        ? 'Enregistrer'
                        : 'Publier la Boutique'}
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                {(() => {
                  const qBoutique = boutiqueSearchQuery.trim().toLowerCase();
                  const filteredBoutiques = marketplaceBoutiques.filter((b) => {
                    if (!qBoutique) return true;
                    return [b.name, b.country, b.location, b.activities, b.categoryLabel]
                      .filter(Boolean)
                      .some((v) => String(v).toLowerCase().includes(qBoutique));
                  });
                  if (filteredBoutiques.length === 0) {
                    return (
                      <div className="p-6 text-center rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                        Aucune boutique ne correspond à votre recherche.
                      </div>
                    );
                  }
                  return filteredBoutiques.map((b) => (
                  <div key={b.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <CountryFlagSvg
                          code={resolveCountryMeta({ countryCode: b.countryCode, country: b.country, flag: b.flag || '🇧🇫' })?.code || 'BF'}
                          className="w-7 h-5"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-syne font-bold text-xs text-slate-900 truncate">{b.name}</span>
                            {renderPublicationBadge(b)}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">{b.country || 'Burkina Faso'} • {b.location || 'Ouagadougou'}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          value={
                            resolveCountryMeta({
                              countryCode: b.countryCode,
                              country: b.country,
                              flag: b.flag
                            })?.flag || b.flag || '🇧🇫'
                          }
                          disabled={!hasPerm('manage_delivery') && !hasPerm('manage_content')}
                          onChange={(e) => {
                            const selectedOption = e.target.selectedOptions[0];
                            const cName = selectedOption?.getAttribute('data-country') || 'Burkina Faso';
                            if (onUpdateBoutiqueFlag) {
                              onUpdateBoutiqueFlag(
                                b.id,
                                e.target.value,
                                cName,
                                getPublicationDestinations(b)
                              );
                            }
                          }}
                          className="text-xs bg-white border border-slate-300 rounded-lg px-2 py-1 outline-none font-medium cursor-pointer disabled:opacity-50"
                        >
                          {COUNTRY_OPTIONS.map((opt) => (
                            <option key={opt.code} value={opt.flag} data-country={opt.name}>
                              {opt.flag} {opt.name}
                            </option>
                          ))}
                        </select>

                        {(hasPerm('manage_delivery') || hasPerm('manage_content')) && onSaveBoutique && (
                          <button
                            type="button"
                            onClick={() => {
                              const dest = getPublicationDestinations(b);
                              const bMeta = resolveCountryMeta({
                                countryCode: b.countryCode,
                                country: b.country,
                                flag: b.flag
                              });
                              setEditingBoutiqueId(b.id);
                              setBoutiqueNameInput(b.name);
                              setBoutiqueCategoryInput(b.category);
                              setBoutiqueLocationInput(b.location || 'Ouagadougou');
                              setBoutiqueFlagInput(bMeta?.flag || b.flag || '🇧🇫');
                              setBoutiqueCountryInput(bMeta?.name || b.country || 'Burkina Faso');
                              setBoutiqueCountryCodeInput(bMeta?.code || b.countryCode || '');
                              setBoutiqueActivitiesInput(b.activities || '');
                              setBoutiquePhoneInput(b.whatsapp || b.phone || '');
                              setBoutiqueLogoInput(b.logoUrl || '/assets/aistudio/Image_1_397aca35.jpeg');
                              setBoutiqueStatusInput(b.status === 'Inactif' ? 'Inactif' : 'Actif');
                              setBoutiquePublishMobile(dest.mobile);
                              setBoutiquePublishWebsite(dest.website);
                              setBoutiqueFormError(null);
                              setIsBoutiqueFormOpen(true);
                            }}
                            className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[10px] font-bold cursor-pointer"
                            title="Modifier et choisir la destination de publication"
                          >
                            Modifier
                          </button>
                        )}

                        {(hasPerm('manage_delivery') || hasPerm('manage_content')) && onDeleteBoutique && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                                alert('Mode hors ligne : la suppression d’une boutique nécessite une connexion Internet.');
                                return;
                              }
                              const dest = getPublicationDestinations(b);
                              setDeleteEntityModal({
                                isOpen: true,
                                title: 'Supprimer cette boutique ?',
                                itemName: b.name,
                                itemMeta: b.location || 'Ouagadougou',
                                badgeLabel: getPublicationBadge(b).label,
                                deleteMobile: dest.mobile,
                                deleteWebsite: dest.website,
                                error: null,
                                busy: false,
                                onConfirm: async (targets) => {
                                  const ok = await Promise.resolve(onDeleteBoutique(b.id, targets));
                                  if (ok !== false) {
                                    const targetLabel = getPublicationBadge({
                                      publishedOnMobile: targets.mobile,
                                      publishedOnWebsite: targets.website
                                    }).label;
                                    onAddAuditLog({
                                      author: currentAdminName,
                                      date: new Date().toLocaleString('fr-FR'),
                                      actionType: 'delete_boutique',
                                      description: `Suppression de la boutique "${b.name}" [${targetLabel}]`,
                                      entityType: 'system',
                                      targetId: b.id
                                    });
                                  }
                                }
                              });
                            }}
                            className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-[10px] font-bold cursor-pointer"
                            title="Supprimer par destination"
                          >
                            Supprimer
                          </button>
                        )}
                      </div>
                    </div>

                    {onUpdateBoutiqueLogo && (
                      <div className="flex items-center gap-2 pt-1.5 border-t border-slate-200/70">
                        <img
                          src={b.logoUrl || '/assets/aistudio/Image_1_397aca35.jpeg'}
                          alt={`Logo ${b.name}`}
                          className="w-7 h-7 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                        />
                        <input
                          type="text"
                          value={b.logoUrl || ''}
                          disabled={!hasPerm('manage_delivery') && !hasPerm('manage_content')}
                          onChange={(e) =>
                            onUpdateBoutiqueLogo(b.id, e.target.value, getPublicationDestinations(b))
                          }
                          placeholder="URL externe du logo boutique..."
                          className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] text-slate-800 outline-none focus:border-amber-500 disabled:opacity-50"
                        />
                        <label
                          className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[10px] font-bold cursor-pointer shrink-0 inline-flex items-center gap-1"
                          title="Importer & compresser le logo en WebP (< 55 Ko)"
                        >
                          <span className="material-symbols-outlined text-xs">image</span>
                          <span>Logo WebP</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={!hasPerm('manage_delivery') && !hasPerm('manage_content')}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              try {
                                const url = await uploadFileToServer(file, {
                                  maxWidth: 400,
                                  maxHeight: 400,
                                  maxSizeBytes: 55 * 1024
                                });
                                onUpdateBoutiqueLogo(b.id, url, getPublicationDestinations(b));
                              } catch {
                                // Handled in helper
                              }
                            }}
                          />
                        </label>
                      </div>
                    )}
                  </div>
                  ));
                })()}
              </div>
            </div>
          </div>

          {/* 2. Informations professionnelles & Réseaux sociaux (100% manuel, vide par défaut) */}
          {hasPerm('manage_content') && onSaveBusinessProfile && (
            <div className="rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs overflow-hidden">
              <button
                type="button"
                onClick={() => setIsBizProfileOpen((prev) => !prev)}
                aria-expanded={isBizProfileOpen}
                className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#FBF7EC]/50 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-base">contact_page</span>
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900">
                      Informations professionnelles &amp; Réseaux sociaux
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Saisie manuelle uniquement (vide par défaut). Seuls les champs renseignés et enregistrés apparaissent sur le site web et l&apos;application mobile.
                    </p>
                  </div>
                </div>
                <span className={`material-symbols-outlined text-slate-500 transition-transform ${isBizProfileOpen ? 'rotate-180' : ''}`}>
                  expand_more
                </span>
              </button>

              {isBizProfileOpen && (
                <form onSubmit={handleSaveBizProfile} className="px-4 sm:px-5 pb-5 pt-2 border-t border-slate-100 space-y-5">
                  {bizProfileError && (
                    <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                      {bizProfileError}
                    </div>
                  )}
                  {bizProfileMessage && (
                    <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                      {bizProfileMessage}
                    </div>
                  )}

                  {/* Bloc A : Réseaux sociaux */}
                  <div className="space-y-3 rounded-xl bg-slate-50/70 border border-slate-200 p-3.5">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-sm text-[#8A6304]">share</span>
                      <h4 className="text-xs font-bold text-slate-900">Réseaux sociaux (URLs manuelles)</h4>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {([
                        { key: 'youtubeUrl', label: 'YouTube' },
                        { key: 'facebookUrl', label: 'Facebook' },
                        { key: 'tiktokUrl', label: 'TikTok' }
                      ] as const).map((item) => (
                        <div key={item.key} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label htmlFor={`biz-${item.key}`} className="text-[11px] font-semibold text-slate-700">
                              {item.label}
                            </label>
                            {bizProfileDraft[item.key] && (
                              <button
                                type="button"
                                onClick={() => updateBizField(item.key, '')}
                                className="text-[10px] font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                              >
                                Vider
                              </button>
                            )}
                          </div>
                          <input
                            id={`biz-${item.key}`}
                            type="url"
                            value={bizProfileDraft[item.key]}
                            onChange={(e) => updateBizField(item.key, e.target.value)}
                            placeholder="Vide (masqué tant que non renseigné)"
                            className="w-full rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Bloc B : Contact & localisation */}
                  <div className="space-y-3 rounded-xl bg-slate-50/70 border border-slate-200 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-sm text-[#8A6304]">location_on</span>
                        <h4 className="text-xs font-bold text-slate-900">Contact &amp; localisation (global)</h4>
                      </div>
                      <span className="text-[10px] text-slate-500">
                        Les numéros WhatsApp par boutique se règlent dans « Gestion des Boutiques » ci-dessus.
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="biz-whatsappNumber" className="text-[11px] font-semibold text-slate-700">
                            Numéro WhatsApp / téléphone
                          </label>
                          {bizProfileDraft.whatsappNumber && (
                            <button
                              type="button"
                              onClick={() => updateBizField('whatsappNumber', '')}
                              className="text-[10px] font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              Vider
                            </button>
                          )}
                        </div>
                        <input
                          id="biz-whatsappNumber"
                          type="tel"
                          value={bizProfileDraft.whatsappNumber}
                          onChange={(e) => updateBizField('whatsappNumber', e.target.value)}
                          placeholder="Vide (masqué)"
                          className="w-full rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="biz-zone" className="text-[11px] font-semibold text-slate-700">
                            Zone / quartier
                          </label>
                          {bizProfileDraft.zone && (
                            <button
                              type="button"
                              onClick={() => updateBizField('zone', '')}
                              className="text-[10px] font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              Vider
                            </button>
                          )}
                        </div>
                        <input
                          id="biz-zone"
                          type="text"
                          value={bizProfileDraft.zone}
                          onChange={(e) => updateBizField('zone', e.target.value)}
                          placeholder="Vide (masqué)"
                          className="w-full rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="biz-openingHours" className="text-[11px] font-semibold text-slate-700">
                            Horaires d&apos;ouverture
                          </label>
                          {bizProfileDraft.openingHours && (
                            <button
                              type="button"
                              onClick={() => updateBizField('openingHours', '')}
                              className="text-[10px] font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              Vider
                            </button>
                          )}
                        </div>
                        <textarea
                          id="biz-openingHours"
                          rows={2}
                          value={bizProfileDraft.openingHours}
                          onChange={(e) => updateBizField('openingHours', e.target.value)}
                          placeholder="Vide (masqué)"
                          className="w-full rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Bloc C : Informations normales du site */}
                  <div className="space-y-3 rounded-xl bg-slate-50/70 border border-slate-200 p-3.5">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-sm text-[#8A6304]">description</span>
                      <h4 className="text-xs font-bold text-slate-900">Informations du site (textes manuels, aucun texte par défaut)</h4>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      {([
                        { key: 'about', label: 'À propos', rows: 3 },
                        { key: 'howToOrder', label: 'Comment commander / Livraison & retrait', rows: 3 },
                        { key: 'warrantyReturns', label: 'Garantie / Retours & SAV', rows: 3 },
                        { key: 'faq', label: 'FAQ', rows: 4 },
                        { key: 'legalNotice', label: 'Mentions légales / Confidentialité', rows: 4 }
                      ] as const).map((item) => (
                        <div key={item.key} className={`space-y-1 ${item.key === 'legalNotice' ? 'lg:col-span-2' : ''}`}>
                          <div className="flex items-center justify-between gap-2">
                            <label htmlFor={`biz-${item.key}`} className="text-[11px] font-semibold text-slate-700">
                              {item.label}
                            </label>
                            {bizProfileDraft[item.key] && (
                              <button
                                type="button"
                                onClick={() => updateBizField(item.key, '')}
                                className="text-[10px] font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                              >
                                Vider
                              </button>
                            )}
                          </div>
                          <textarea
                            id={`biz-${item.key}`}
                            rows={item.rows}
                            value={bizProfileDraft[item.key]}
                            onChange={(e) => updateBizField(item.key, e.target.value)}
                            placeholder="Vide (masqué tant que non renseigné)"
                            className="w-full rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleClearAllBizProfile}
                      disabled={isSavingBizProfile}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:border-red-300 hover:text-red-700 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      Tout vider
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingBizProfile}
                      className="px-5 py-2 rounded-lg admin-gold-cta font-bold text-xs text-[#3B2600] cursor-pointer disabled:opacity-50 shadow-2xs transition-colors inline-flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-sm">save</span>
                      <span>{isSavingBizProfile ? 'Enregistrement…' : 'Enregistrer les informations'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB: INVESTISSEURS & MODÉRATION MESSAGERIE
          ========================================================================= */}
      {activeTab === 'investors' && (
        <div className="space-y-3 animate-fadeIn">
          {/* Compact Sticky Action Bar & Sub-tabs */}
          <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm rounded-2xl border border-[#E6DEC8] shadow-xs px-3.5 py-2.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight leading-tight">
                  Investisseurs &amp; Messagerie Partenaire
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  Comptes, dossiers complets, créations et communications officielles.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {hasPerm('manage_investors') && onCreateInvestor && (
                  <button
                    type="button"
                    onClick={() => {
                      setInvestorSectionTab('accounts');
                      setIsCreateInvestorOpen((open) => !open);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                      isCreateInvestorOpen
                        ? 'bg-slate-100 text-slate-800 border border-slate-300 hover:bg-slate-200'
                        : 'admin-gold-cta text-[#3B2600] shadow-2xs'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">
                      {isCreateInvestorOpen ? 'expand_less' : 'person_add'}
                    </span>
                    <span>{isCreateInvestorOpen ? 'Fermer création' : 'Créer / Activer'}</span>
                  </button>
                )}
                {hasPerm('manage_content') && onToggleInvestorChat && (
                  <button
                    type="button"
                    onClick={onToggleInvestorChat}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                      isInvestorChatOpen
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                        : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[14px]">
                      {isInvestorChatOpen ? 'lock_open' : 'lock'}
                    </span>
                    <span>Chat {isInvestorChatOpen ? 'ouvert' : 'fermé'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-t border-[#F0E8D2] pt-2">
              <button
                type="button"
                onClick={() => setInvestorSectionTab('accounts')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  investorSectionTab === 'accounts'
                    ? 'bg-[#FBF7EC] text-[#7A5403] border-[#D4AF37]'
                    : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                }`}
              >
                <span className="material-symbols-outlined text-[14px]">group</span>
                <span className="tabular-nums">Comptes &amp; Dossiers ({registeredInvestors.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setInvestorSectionTab('communications')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  investorSectionTab === 'communications'
                    ? 'bg-[#FBF7EC] text-[#7A5403] border-[#D4AF37]'
                    : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                }`}
              >
                <span className="material-symbols-outlined text-[14px]">mark_email_read</span>
                <span className="tabular-nums">Annonces &amp; Messagerie ({investorMessages.length})</span>
              </button>
              {(hasPerm('manage_content') || hasPerm('manage_products') || hasPerm('manage_investors')) && (
                <button
                  type="button"
                  onClick={() => setInvestorSectionTab('custom_orders')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer flex items-center gap-1.5 ${
                    investorSectionTab === 'custom_orders'
                      ? 'bg-[#FBF7EC] text-[#7A5403] border-[#D4AF37]'
                      : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                  }`}
                >
                  <span className="material-symbols-outlined text-[14px]">edit_note</span>
                  <span className="tabular-nums">Commandes écrites ({customOrders.length})</span>
                </button>
              )}
            </div>
          </div>

          {/* Diffusion Officielle E-mail : Annonces, Conditions Générales & Clauses */}
          {investorSectionTab === 'communications' && (hasPerm('manage_content') || hasPerm('manage_operations')) && onPublishInvestorAnnouncement && (
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-base">mark_email_read</span>
                  </span>
                  <span>Diffusion Officielle : Annonces, Conditions Générales &amp; Clauses (E-mail + Espace)</span>
                </h3>
                <span className="text-[11px] font-semibold text-[#7A5403] bg-[#FBF7EC] border border-[#E5D29A] rounded-md px-2.5 py-0.5">
                  Envoi automatique Gmail SMTP aux investisseurs inscrits
                </span>
              </div>

              {announcementFeedback && (
                <p
                  role="status"
                  className={`text-xs font-semibold rounded-lg px-3 py-2 border ${
                    announcementFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : announcementFeedback.type === 'warning'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {announcementFeedback.text}
                </p>
              )}

              <form onSubmit={handlePublishAnnouncementSubmit} className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={announcementCategory}
                    onChange={(e) =>
                      setAnnouncementCategory(
                        e.target.value as 'annonce' | 'conditions_generales' | 'clauses_investisseurs'
                      )
                    }
                    disabled={isPublishingAnnouncement}
                    aria-label="Type de publication"
                    className="bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-[#B8860B] disabled:opacity-60"
                  >
                    <option value="annonce">Annonce importante</option>
                    <option value="conditions_generales">Modification des Conditions Générales</option>
                    <option value="clauses_investisseurs">Mise à jour des Clauses Investisseurs</option>
                  </select>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    value={announcementTitle}
                    onChange={(e) => setAnnouncementTitle(e.target.value)}
                    disabled={isPublishingAnnouncement}
                    placeholder="Objet officiel (ex. Mise à jour des clauses T2)"
                    className="bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B] disabled:opacity-60"
                  />
                </div>
                <textarea
                  required
                  minLength={5}
                  maxLength={4000}
                  rows={3}
                  value={announcementMessage}
                  onChange={(e) => setAnnouncementMessage(e.target.value)}
                  disabled={isPublishingAnnouncement}
                  placeholder="Rédigez le contenu complet de l’annonce ou des conditions à notifier par e-mail à tous les investisseurs inscrits..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-xs text-slate-900 outline-none focus:border-[#B8860B] disabled:opacity-60"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={
                      isPublishingAnnouncement ||
                      announcementTitle.trim().length < 2 ||
                      announcementMessage.trim().length < 5
                    }
                    className="px-4 py-2 rounded-xl admin-gold-cta text-[#3B2600] font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    <span className="material-symbols-outlined text-sm">mail</span>
                    <span>{isPublishingAnnouncement ? 'Diffusion…' : 'Publier & Notifier par E-mail'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Admin Chat Broadcast Box (Texte uniquement) */}
          {investorSectionTab === 'communications' && hasPerm('manage_content') && (
            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-emerald-600 text-base">campaign</span>
                <span>Publier un Message Officiel aux Investisseurs</span>
              </h3>

              {adminChatError && (
                <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {adminChatError}
                </p>
              )}

              {adminChatStatusMsg && (
                <p role="status" className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  {adminChatStatusMsg}
                </p>
              )}

              <form onSubmit={handleSendAdminChatMessage} className="space-y-2">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    required
                    value={adminChatText}
                    onChange={(e) => setAdminChatText(e.target.value)}
                    disabled={isSendingAdminChat}
                    placeholder="Rédigez un communiqué officiel ou une réponse collective..."
                    className="flex-1 bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs text-slate-900 outline-none focus:border-emerald-500 disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={isSendingAdminChat || !adminChatText.trim()}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <span className="material-symbols-outlined text-sm">send</span>
                    <span>{isSendingAdminChat ? 'Envoi…' : 'Envoyer'}</span>
                  </button>
                </div>
                <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={adminChatBroadcastEmail}
                    onChange={(e) => setAdminChatBroadcastEmail(e.target.checked)}
                    disabled={isSendingAdminChat}
                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                  />
                  <span>Diffuser également par e-mail aux investisseurs inscrits</span>
                </label>
              </form>
            </div>
          )}

          {/* Message Thread History */}
          {investorSectionTab === 'communications' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-800">
                Discussions en Cours ({investorMessages.length} message(s))
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400">Synchronisé en temps réel</span>
                {hasPerm('manage_content') && investorMessages.length > 0 && onClearInvestorMessages && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmModal({
                        isOpen: true,
                        title: 'Vider la messagerie investisseurs ?',
                        message: 'Supprimer définitivement tous les messages de la messagerie investisseurs en base de données ?',
                        onConfirm: async () => {
                          await Promise.resolve(onClearInvestorMessages());
                          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                        }
                      });
                    }}
                    className="text-[10px] text-red-600 hover:underline font-bold cursor-pointer"
                  >
                    Vider les messages
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {investorMessages.length === 0 ? (
                <p className="text-xs text-slate-400 italic text-center py-4">
                  Aucun message d'investisseur pour l'instant.
                </p>
              ) : (
                investorMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-xl text-xs space-y-1 ${
                      msg.isOfficial
                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-950'
                        : 'bg-slate-50 border border-slate-200 text-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold">{msg.senderName}</span>
                        {msg.isOfficial && (
                          <span className="text-[9px] bg-emerald-600 text-white font-extrabold px-1.5 py-0.2 rounded">
                            OFFICIEL
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-400 font-mono">{msg.timestamp}</span>
                        {hasPerm('manage_content') && onDeleteInvestorMessage && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmModal({
                                isOpen: true,
                                title: 'Supprimer ce message ?',
                                message: `Supprimer définitivement le message de ${msg.senderName} ?`,
                                onConfirm: async () => {
                                  await Promise.resolve(onDeleteInvestorMessage(msg.id));
                                  setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                                }
                              });
                            }}
                            className="text-red-500 hover:text-red-700 p-0.5 rounded cursor-pointer"
                            title="Supprimer ce message"
                          >
                            <span className="material-symbols-outlined text-xs">delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                    {msg.text && <p className="text-slate-700">{msg.text}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
          )}

          {/* Commandes Personnalisées par Écrit (Articles non listés) */}
          {investorSectionTab === 'custom_orders' && (hasPerm('manage_content') || hasPerm('manage_products') || hasPerm('manage_investors')) && (() => {
            const filteredOrders =
              customOrderFilter === 'all'
                ? syncedCustomOrders
                : syncedCustomOrders.filter((order) => order.status === customOrderFilter);
            const domainLabels: Record<CustomOrderRecord['domain'], string> = {
              electronique: 'Électronique',
              electrotechnique: 'Électrotechnique',
              informatique: 'Informatique',
              autre: 'Autre / Spécial'
            };
            const statusLabels: Record<CustomOrderRecord['status'], string> = {
              nouvelle: 'Nouvelle',
              en_cours: 'En cours',
              traitee: 'Traitée',
              annulee: 'Annulée'
            };
            const statusClasses: Record<CustomOrderRecord['status'], string> = {
              nouvelle: 'bg-amber-100 text-amber-900 border-amber-300',
              en_cours: 'bg-[#FBF7EC] text-[#7A5403] border-[#E5D29A]',
              traitee: 'bg-emerald-100 text-emerald-900 border-emerald-300',
              annulee: 'bg-red-100 text-red-900 border-red-300'
            };

            return (
              <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <span className="w-7 h-7 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-base">edit_note</span>
                      </span>
                      <span className="tabular-nums">Commandes Personnalisées ({syncedCustomOrders.length})</span>
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <a
                      href={siteGestionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 rounded-lg admin-gold-cta text-[#3B2600] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-xs">open_in_new</span>
                      <span>Ouvrir /gestion</span>
                    </a>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {(['all', 'nouvelle', 'en_cours', 'traitee', 'annulee'] as const).map((statusKey) => (
                      <button
                        key={statusKey}
                        type="button"
                        onClick={() => setCustomOrderFilter(statusKey)}
                        className={`px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                          customOrderFilter === statusKey
                            ? 'admin-gold-cta shadow-2xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {statusKey === 'all' ? 'Toutes' : statusLabels[statusKey]}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredOrders.length === 0 ? (
                  <p className="text-xs text-slate-400 italic text-center py-4">
                    Aucune commande personnalisée enregistrée pour ce filtre.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                    {filteredOrders.map((order) => {
                      const cleanPhone = order.customerPhone.replace(/\D/g, '');
                      const whatsappReply = cleanPhone
                        ? `https://wa.me/${cleanPhone.startsWith('226') ? cleanPhone : `226${cleanPhone}`}?text=${encodeURIComponent(
                            `Bonjour ${order.customerName}, suite à votre demande écrite ELECTRO-MEN (${order.reference}) pour "${order.articleTitle}", voici notre retour : `
                          )}`
                        : null;
                      return (
                        <div
                          key={order.id}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2 text-xs"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-[11px] text-slate-700">
                                  {order.reference}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-[#F5E8C3] text-[#7A5403] text-[10px] font-bold">
                                  {domainLabels[order.domain]}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-semibold">
                                  Source : {order.source === 'messagerie' ? 'Messagerie' : 'Boutique'}
                                </span>
                                <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${statusClasses[order.status]}`}>
                                  {statusLabels[order.status]}
                                </span>
                                {isProcessedViaGestionWeb(order) && (
                                  <span className="px-2 py-0.5 rounded bg-[#FBF7EC] border border-[#D4AF37] text-[#7A5403] text-[10px] font-bold inline-flex items-center gap-1">
                                    <span className="material-symbols-outlined text-[12px]">verified</span>
                                    <span>
                                      Traité via gestion_web{order.validatedBy ? ` · ${order.validatedBy}` : ''}{order.validatedAt ? ` · ${order.validatedAt}` : ''}
                                    </span>
                                  </span>
                                )}
                              </div>
                              <h4 className="font-bold text-slate-900 text-sm">{order.articleTitle}</h4>
                              <p className="text-[11px] text-slate-600">
                                Client : <strong>{order.customerName}</strong> • {order.customerPhone}
                                {order.customerEmail ? ` • ${order.customerEmail}` : ''} • Qté : <strong>{order.quantity}</strong>
                                {order.budgetFcfa ? ` • Budget : ${order.budgetFcfa.toLocaleString('fr-FR')} FCFA` : ''}
                              </p>
                            </div>
                            <span className="text-[10px] text-slate-400 font-mono">
                              {new Date(order.createdAt).toLocaleString('fr-FR')}
                            </span>
                          </div>

                          <p className="p-2.5 rounded-lg bg-white border border-slate-200 text-slate-700 leading-relaxed whitespace-pre-wrap">
                            {order.description}
                          </p>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isProcessedViaGestionWeb(order) ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                                  <span className="material-symbols-outlined text-xs">lock</span>
                                  <span>Décision synchronisée (aucune double validation)</span>
                                </span>
                              ) : onUpdateCustomOrderStatus && (
                                <select
                                  value={order.status}
                                  disabled={updatingCustomOrderId === order.id}
                                  onChange={async (e) => {
                                    const nextStatus = e.target.value as CustomOrderRecord['status'];
                                    setUpdatingCustomOrderId(order.id);
                                    try {
                                      await onUpdateCustomOrderStatus(order.id, nextStatus);
                                    } finally {
                                      setUpdatingCustomOrderId(null);
                                    }
                                  }}
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
                                >
                                  <option value="nouvelle">Statut : Nouvelle</option>
                                  <option value="en_cours">Statut : En cours</option>
                                  <option value="traitee">Statut : Traitée</option>
                                  <option value="annulee">Statut : Annulée</option>
                                </select>
                              )}
                              {whatsappReply && (
                                <a
                                  href={whatsappReply}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] inline-flex items-center gap-1"
                                >
                                  <span className="material-symbols-outlined text-xs">chat</span>
                                  <span>Répondre WhatsApp</span>
                                </a>
                              )}
                            </div>
                            {onDeleteCustomOrder && (
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmModal({
                                    isOpen: true,
                                    title: 'Supprimer cette commande écrite ?',
                                    message: `Supprimer définitivement la commande personnalisée ${order.reference} ?`,
                                    onConfirm: async () => {
                                      await Promise.resolve(onDeleteCustomOrder(order.id));
                                      setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                                    }
                                  });
                                }}
                                className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-bold text-[11px] cursor-pointer"
                              >
                                Supprimer
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {investorSectionTab === 'accounts' && hasPerm('manage_investors') && onCreateInvestor && (
            <div className="rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs overflow-hidden">
              <button
                type="button"
                onClick={() => setIsCreateInvestorOpen((open) => !open)}
                aria-expanded={isCreateInvestorOpen}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-[#FFFEFA] hover:bg-[#FAF6E8] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[15px]">person_add</span>
                  </span>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-900 block">
                      Créer ou activer un compte investisseur
                    </span>
                    {!isCreateInvestorOpen && (
                      <span className="text-[10px] text-slate-500 truncate block">
                        Cliquer pour ouvrir le formulaire (activation d’un dossier existant ou création complète)
                      </span>
                    )}
                  </div>
                </div>
                <span className="material-symbols-outlined text-slate-500 text-base shrink-0">
                  {isCreateInvestorOpen ? 'expand_less' : 'expand_more'}
                </span>
              </button>
              {isCreateInvestorOpen && (
            <form onSubmit={handleCreateInvestor} className="p-3.5 sm:p-4 border-t border-[#EFE6C9] space-y-2.5">
              <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 border border-slate-200 gap-1">
                <button
                  type="button"
                  onClick={() => setInvestorProvisioningMode('existing')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    investorProvisioningMode === 'existing'
                      ? 'admin-gold-cta shadow-2xs'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  Activer un investisseur existant
                </button>
                <button
                  type="button"
                  onClick={() => setInvestorProvisioningMode('new')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    investorProvisioningMode === 'new'
                      ? 'admin-gold-cta shadow-2xs'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  Créer un nouveau dossier investisseur
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {investorProvisioningMode === 'new' && (
                  <>
                    <input required type="text" maxLength={60} value={newInvestor.firstName} onChange={(event) => setNewInvestor({ ...newInvestor, firstName: event.target.value })} placeholder="Prénom" className="rounded-lg border border-slate-300 p-2 text-xs focus:border-[#B8860B] outline-none" />
                    <input required type="text" maxLength={60} value={newInvestor.lastName} onChange={(event) => setNewInvestor({ ...newInvestor, lastName: event.target.value })} placeholder="Nom" className="rounded-lg border border-slate-300 p-2 text-xs focus:border-[#B8860B] outline-none" />
                    <input required type="tel" value={newInvestor.phone} onChange={(event) => setNewInvestor({ ...newInvestor, phone: event.target.value })} placeholder="Téléphone" className="rounded-lg border border-slate-300 p-2 text-xs focus:border-[#B8860B] outline-none tabular-nums" />
                  </>
                )}
                <input required type="email" autoComplete="email" value={newInvestor.email} onChange={(event) => setNewInvestor({ ...newInvestor, email: event.target.value })} placeholder={investorProvisioningMode === 'existing' ? 'Adresse e-mail déjà enregistrée' : 'Adresse e-mail'} className="rounded-lg border border-slate-300 p-2 text-xs focus:border-[#B8860B] outline-none" />
                <div>
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <input
                        required
                        type={showNewInvestorPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        maxLength={128}
                        value={newInvestor.password}
                        onChange={(event) => {
                          setNewInvestor({ ...newInvestor, password: event.target.value });
                          if (newInvestorPasswordError) setNewInvestorPasswordError(null);
                        }}
                        placeholder="Mot de passe provisoire"
                        aria-invalid={Boolean(newInvestorPasswordError)}
                        className={`w-full rounded-lg border p-2 pr-9 text-xs font-mono ${
                          newInvestorPasswordError ? 'border-red-400 focus:border-red-500' : 'border-slate-300'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewInvestorPassword((v) => !v)}
                        aria-label={showNewInvestorPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer flex items-center justify-center p-0.5"
                      >
                        <span className="material-symbols-outlined text-[18px]">{showNewInvestorPassword ? 'visibility_off' : 'visibility'}</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const generated = generateProvisionalPassword();
                        setNewInvestor((prev) => ({ ...prev, password: generated, passwordConfirm: generated }));
                        setNewInvestorPasswordError(null);
                        setShowNewInvestorPassword(true);
                      }}
                      className="px-2.5 py-2 rounded-lg bg-[#FBF7EC] hover:bg-[#EFE0B4] border border-[#E5D29A] text-[#7A5403] font-semibold text-[11px] shrink-0 cursor-pointer"
                      title="Générer un mot de passe fort"
                    >
                      Générer
                    </button>
                    {newInvestor.password && (
                      <button
                        type="button"
                        onClick={() => handleCopyText(newInvestor.password, 'new_inv_pwd')}
                        className="px-2 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold shrink-0 cursor-pointer"
                        title="Copier le mot de passe"
                      >
                        <span className="material-symbols-outlined text-sm">{copiedKey === 'new_inv_pwd' ? 'done' : 'content_copy'}</span>
                      </button>
                    )}
                  </div>
                  {newInvestorPasswordError ? (
                    <p role="alert" className="mt-1 text-[11px] font-medium text-red-600 leading-snug">
                      {newInvestorPasswordError}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-500 leading-snug">
                      {INVESTOR_PASSWORD_HINT}
                    </p>
                  )}
                </div>
                <div className="relative self-start">
                  <input
                    required
                    type={showNewInvestorPasswordConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    maxLength={128}
                    value={newInvestor.passwordConfirm}
                    onChange={(event) => setNewInvestor({ ...newInvestor, passwordConfirm: event.target.value })}
                    placeholder="Confirmer le mot de passe"
                    className="w-full rounded-lg border border-slate-300 p-2 pr-9 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewInvestorPasswordConfirm((v) => !v)}
                    aria-label={showNewInvestorPasswordConfirm ? 'Masquer la confirmation' : 'Afficher la confirmation'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer flex items-center justify-center p-0.5"
                  >
                    <span className="material-symbols-outlined text-[18px]">{showNewInvestorPasswordConfirm ? 'visibility_off' : 'visibility'}</span>
                  </button>
                </div>
                {investorProvisioningMode === 'new' && (
                  <>
                    <label className="text-[11px] text-slate-600">Montant déjà investi (FCFA)<input type="number" min="0" step="1" value={newInvestor.totalInvested} onChange={(event) => setNewInvestor({ ...newInvestor, totalInvested: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                    <label className="text-[11px] text-slate-600">Parts déjà détenues<input type="number" min="0" step="1" value={newInvestor.sharesCount} onChange={(event) => setNewInvestor({ ...newInvestor, sharesCount: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                    <label className="text-[11px] text-slate-600">Dividendes déjà perçus (FCFA)<input type="number" min="0" step="1" value={newInvestor.dividendsEarned} onChange={(event) => setNewInvestor({ ...newInvestor, dividendsEarned: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                  </>
                )}
              </div>
              {investorProvisioningMode === 'new' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-800">
                      Répartition détaillée des parts par Boutique &amp; Opération (optionnel)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const defaultSector: BoutiqueSector = 'Électronique';
                        const matchingOp = projects.find((p) => (p.sector || p.category) === defaultSector) || projects[0];
                        const opSector = (matchingOp?.sector || matchingOp?.category || defaultSector) as BoutiqueSector;
                        const unitPrice = matchingOp?.sharePrice || matchingOp?.offers?.[0]?.sharePrice || 0;
                        const nextList: ShareAllocation[] = [
                          ...newInvestorAllocations,
                          {
                            id: `alloc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            sector: ['Électronique', 'Électrotechnique', 'Informatique'].includes(opSector) ? opSector : defaultSector,
                            operationId: matchingOp?.id || '',
                            operationTitle: matchingOp?.title || '',
                            shares: 1,
                            amount: unitPrice
                          }
                        ];
                        setNewInvestorAllocations(nextList);
                        const sumShares = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.shares) || 0), 0);
                        const sumAmount = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.amount) || 0), 0);
                        setNewInvestor((prev) => ({ ...prev, sharesCount: String(sumShares), totalInvested: String(sumAmount) }));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#F5E8C3] hover:bg-[#EFE0B4] text-[#7A5403] font-bold text-[11px] cursor-pointer"
                    >
                      + Ajouter une ligne boutique/opération
                    </button>
                  </div>
                  {newInvestorAllocations.length > 0 && (
                    <div className="space-y-2">
                      {newInvestorAllocations.map((alloc, idx) => {
                        const sectorOps = projects.filter((p) => (p.sector || p.category) === alloc.sector);
                        return (
                          <div key={alloc.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-white p-2 rounded-lg border border-slate-200">
                            <label className="sm:col-span-3 text-[10px] text-slate-600 font-semibold">
                              Boutique
                              <select
                                value={alloc.sector}
                                onChange={(e) => {
                                  const nextSector = e.target.value as BoutiqueSector;
                                  const firstOp = projects.find((p) => (p.sector || p.category) === nextSector);
                                  const unitPrice = firstOp?.sharePrice || firstOp?.offers?.[0]?.sharePrice || 0;
                                  const nextList = newInvestorAllocations.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          sector: nextSector,
                                          operationId: firstOp?.id || '',
                                          operationTitle: firstOp?.title || '',
                                          amount: unitPrice > 0 ? unitPrice * item.shares : item.amount
                                        }
                                      : item
                                  );
                                  setNewInvestorAllocations(nextList);
                                  const sumAmount = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.amount) || 0), 0);
                                  setNewInvestor((prev) => ({ ...prev, totalInvested: String(sumAmount) }));
                                }}
                                className="mt-0.5 w-full rounded border border-slate-300 p-1.5 text-xs"
                              >
                                <option value="Électronique">Électronique</option>
                                <option value="Électrotechnique">Électrotechnique</option>
                                <option value="Informatique">Informatique</option>
                              </select>
                            </label>
                            <label className="sm:col-span-4 text-[10px] text-slate-600 font-semibold">
                              Opération ciblée
                              <select
                                value={alloc.operationId}
                                onChange={(e) => {
                                  const op = projects.find((p) => p.id === e.target.value);
                                  const unitPrice = op?.sharePrice || op?.offers?.[0]?.sharePrice || 0;
                                  const nextList = newInvestorAllocations.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          operationId: e.target.value,
                                          operationTitle: op?.title || '',
                                          amount: unitPrice > 0 ? unitPrice * item.shares : item.amount
                                        }
                                      : item
                                  );
                                  setNewInvestorAllocations(nextList);
                                  const sumAmount = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.amount) || 0), 0);
                                  setNewInvestor((prev) => ({ ...prev, totalInvested: String(sumAmount) }));
                                }}
                                className="mt-0.5 w-full rounded border border-slate-300 p-1.5 text-xs"
                              >
                                <option value="">-- Choisir une opération --</option>
                                {sectorOps.map((op) => (
                                  <option key={op.id} value={op.id}>{op.title}</option>
                                ))}
                              </select>
                            </label>
                            <label className="sm:col-span-2 text-[10px] text-slate-600 font-semibold">
                              Parts
                              <input
                                type="number"
                                min={1}
                                step={1}
                                value={alloc.shares}
                                onChange={(e) => {
                                  const nextShares = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                  const op = projects.find((p) => p.id === alloc.operationId);
                                  const unitPrice = op?.sharePrice || op?.offers?.[0]?.sharePrice || 0;
                                  const nextList = newInvestorAllocations.map((item, i) =>
                                    i === idx
                                      ? { ...item, shares: nextShares, amount: unitPrice > 0 ? unitPrice * nextShares : item.amount }
                                      : item
                                  );
                                  setNewInvestorAllocations(nextList);
                                  const sumShares = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.shares) || 0), 0);
                                  const sumAmount = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.amount) || 0), 0);
                                  setNewInvestor((prev) => ({ ...prev, sharesCount: String(sumShares), totalInvested: String(sumAmount) }));
                                }}
                                className="mt-0.5 w-full rounded border border-slate-300 p-1.5 text-xs"
                              />
                            </label>
                            <label className="sm:col-span-2 text-[10px] text-slate-600 font-semibold">
                              Montant (FCFA)
                              <input
                                type="number"
                                min={0}
                                step={1}
                                value={alloc.amount}
                                onChange={(e) => {
                                  const nextAmount = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                  const nextList = newInvestorAllocations.map((item, i) =>
                                    i === idx ? { ...item, amount: nextAmount } : item
                                  );
                                  setNewInvestorAllocations(nextList);
                                  const sumAmount = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.amount) || 0), 0);
                                  setNewInvestor((prev) => ({ ...prev, totalInvested: String(sumAmount) }));
                                }}
                                className="mt-0.5 w-full rounded border border-slate-300 p-1.5 text-xs"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                const nextList = newInvestorAllocations.filter((_, i) => i !== idx);
                                setNewInvestorAllocations(nextList);
                                if (nextList.length > 0) {
                                  const sumShares = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.shares) || 0), 0);
                                  const sumAmount = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.amount) || 0), 0);
                                  setNewInvestor((prev) => ({ ...prev, sharesCount: String(sumShares), totalInvested: String(sumAmount) }));
                                }
                              }}
                              className="sm:col-span-1 py-1.5 px-2 rounded bg-red-50 hover:bg-red-100 text-red-700 font-bold text-xs cursor-pointer"
                              title="Retirer cette ligne"
                            >
                              ✕
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              {investorCreateError && <p role="alert" className="text-xs font-semibold text-red-700">{investorCreateError}</p>}
              {investorCreateMessage && <p role="status" className="text-xs font-semibold text-emerald-700">{investorCreateMessage}</p>}
              <button type="submit" disabled={isCreatingInvestor} className="rounded-xl admin-gold-cta px-4 py-2 text-xs font-semibold text-[#3B2600] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer transition-colors">
                {isCreatingInvestor ? 'Enregistrement…' : investorProvisioningMode === 'new' ? 'Créer le compte' : 'Activer l’accès'}
              </button>
            </form>
              )}
            </div>
          )}

          {/* Registered Investors List */}
          {investorSectionTab === 'accounts' && (
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs overflow-hidden">
            <div className="p-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs font-bold text-slate-800">
              <span className="tabular-nums">Investisseurs Enregistrés &amp; Portefeuilles ({registeredInvestors.length})</span>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[220px] sm:min-w-[260px]">
                  <span className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">
                    search
                  </span>
                  <input
                    type="search"
                    value={investorSearchQuery}
                    onChange={(e) => setInvestorSearchQuery(e.target.value)}
                    placeholder="Rechercher nom, e-mail, téléphone..."
                    className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-7 py-1.5 text-xs font-normal text-slate-900 placeholder:text-slate-400 focus:border-[#B8860B] outline-none"
                  />
                  {investorSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setInvestorSearchQuery('')}
                      aria-label="Effacer la recherche"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-xs">close</span>
                    </button>
                  )}
                </div>
                {isPrincipal && registeredInvestors.length > 0 && onPurgeTestData && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmModal({
                        isOpen: true,
                        title: 'Purger tous les comptes investisseurs ?',
                        message: 'Supprimer définitivement tous les comptes investisseurs enregistrés en base de données ?',
                        onConfirm: async () => {
                          const ok = await Promise.resolve(onPurgeTestData('investors'));
                          if (ok !== false) {
                            onAddAuditLog({
                              author: currentAdminName,
                              date: new Date().toLocaleString('fr-FR'),
                              actionType: 'purge_investors',
                              description: 'Purge complète des comptes investisseurs enregistrés',
                              entityType: 'investor'
                            });
                          }
                          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                        }
                      });
                    }}
                    className="text-[11px] text-red-600 hover:underline font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Purger tous les comptes
                  </button>
                )}
              </div>
            </div>
            <div className="divide-y divide-slate-100">
              {(() => {
                const qInv = investorSearchQuery.trim().toLowerCase();
                const filteredInvestors = registeredInvestors.filter((inv) => {
                  if (!qInv) return true;
                  return [inv.name, inv.email, inv.phone, inv.id, formatInvestorShortCode(inv.id, inv.shortCode)]
                    .filter(Boolean)
                    .some((v) => String(v).toLowerCase().includes(qInv));
                });
                if (filteredInvestors.length === 0) {
                  return (
                    <div className="p-8 text-center text-xs text-slate-400">
                      {registeredInvestors.length === 0
                        ? "Aucun compte investisseur enregistré pour l'instant."
                        : 'Aucun investisseur ne correspond à votre recherche.'}
                    </div>
                  );
                }
                return filteredInvestors.map((inv) => {
                  const emailKey = inv.email.trim().toLowerCase();
                  const sessionTemp = sessionTemporaryPasswords[emailKey];
                  const isTempRevealed = Boolean(revealedTempPasswordKeys[emailKey]);
                  const shortCode = formatInvestorShortCode(inv.id, inv.shortCode);
                  return (
                  <div key={inv.id}>
                  <div className="px-3.5 py-2.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 hover:bg-[#FAF8F2]/60 transition-colors">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {inv.avatarUrl ? (
                        <img
                          src={inv.avatarUrl}
                          alt={inv.name}
                          className="w-9 h-9 rounded-lg object-cover border border-[#E5D29A] shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-[#FBF6E6] border border-[#E5D29A] text-[#8A6508] font-bold text-[11px] flex items-center justify-center shrink-0">
                          {getInvestorInitials(inv.name)}
                        </div>
                      )}
                      <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-xs">{inv.name}</span>
                        <span className="text-[10px] font-mono font-bold text-[#8A6508] bg-[#FBF6E6] border border-[#E5D29A] px-1.5 py-0.5 rounded tabular-nums">
                          {shortCode}
                        </span>
                        <span className="text-[10px] text-[#7A5403] font-bold bg-[#FBF7EC] border border-[#E5D29A] px-1.5 py-0.5 rounded tabular-nums">
                          {inv.sharesCount} actions
                        </span>
                        <span
                          className={`text-[9px] font-bold px-2 py-0.5 rounded-full uppercase border ${
                            inv.status === 'approuve'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : inv.status === 'refuse'
                              ? 'bg-red-100 text-red-800 border-red-300'
                              : inv.status === 'suspendu'
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : inv.status === 'bloque'
                              ? 'bg-rose-100 text-rose-800 border-rose-300'
                              : 'bg-slate-100 text-slate-700 border-slate-300'
                          }`}
                        >
                          {inv.status === 'approuve'
                            ? 'Approuvé'
                            : inv.status === 'refuse'
                            ? 'Refusé'
                            : inv.status === 'suspendu'
                            ? 'Suspendu'
                            : inv.status === 'bloque'
                            ? 'Bloqué'
                            : 'En Attente'}
                        </span>
                        <span
                          className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${
                            inv.hasPasswordConfigured
                              ? 'bg-[#FBF7EC] text-[#7A5403] border-[#E5D29A]'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {inv.hasPasswordConfigured ? 'Mot de passe actif' : 'Mot de passe non défini'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{inv.email} • {inv.phone}</span>
                        {inv.hasPasswordConfigured ? (
                          <span className="text-[#7A5403] font-medium">
                            ({inv.passwordAlgorithm || 'scrypt'}{inv.passwordUpdatedAt ? ` · maj ${inv.passwordUpdatedAt}` : ''})
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">(Aucun mot de passe défini)</span>
                        )}
                      </div>
                      {sessionTemp && (
                        <div className="mt-1 inline-flex flex-wrap items-center gap-1.5 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-[10px] text-amber-950">
                          <span className="font-bold">Provisoire (session {sessionTemp.updatedAt}) :</span>
                          <code className="font-mono font-bold">
                            {isTempRevealed ? sessionTemp.password : '••••••••••••'}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedTempPasswordKeys((prev) => ({ ...prev, [emailKey]: !prev[emailKey] }))
                            }
                            className="font-bold text-[#7A5403] hover:underline cursor-pointer"
                          >
                            {isTempRevealed ? 'Masquer' : 'Afficher'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyText(sessionTemp.password, `tmp_row_${inv.id}`)}
                            className="font-bold text-emerald-800 hover:underline cursor-pointer"
                          >
                            {copiedKey === `tmp_row_${inv.id}` ? 'Copié' : 'Copier'}
                          </button>
                        </div>
                      )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleToggleInvestorDetails(inv.id)}
                      className="px-2 py-1 rounded bg-[#FBF7EC] hover:bg-[#F5E8C3] text-[#7A5403] font-bold text-[10px] cursor-pointer"
                    >
                      {expandedInvestorId === inv.id ? 'Fermer le dossier' : 'Dossier complet'}
                    </button>

                    {(hasPerm('manage_investors') || isPrincipal) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {hasPerm('manage_investors') && inv.status !== 'approuve' && (
                          <button
                            type="button"
                            onClick={() => onUpdateInvestorStatus?.(inv.id, 'approuve')}
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] cursor-pointer shadow-2xs"
                            title="Approuver la candidature de cet investisseur"
                          >
                            Approuver
                          </button>
                        )}
                        {hasPerm('manage_investors') && inv.status !== 'refuse' && (
                          <button
                            type="button"
                            onClick={() => {
                              const reason = prompt('Motif officiel du refus (optionnel) :');
                              onUpdateInvestorStatus?.(inv.id, 'refuse', reason || undefined);
                            }}
                            className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 font-bold text-[10px] cursor-pointer"
                            title="Refuser la candidature"
                          >
                            Refuser
                          </button>
                        )}
                        {hasPerm('manage_investors') && inv.status === 'approuve' && (
                          <button
                            type="button"
                            onClick={() => onUpdateInvestorStatus?.(inv.id, 'suspendu')}
                            className="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[10px] cursor-pointer"
                            title="Suspendre temporairement ce compte"
                          >
                            Suspendre
                          </button>
                        )}
                        {hasPerm('manage_investors') && inv.status !== 'bloque' && (
                          <button
                            type="button"
                            onClick={() => onUpdateInvestorStatus?.(inv.id, 'bloque')}
                            className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold text-[10px] cursor-pointer"
                            title="Bloquer pour motif de sécurité"
                          >
                            Bloquer
                          </button>
                        )}
                        {hasPerm('manage_investors') && inv.status === 'bloque' && (
                          <button
                            type="button"
                            onClick={() => onUpdateInvestorStatus?.(inv.id, 'approuve')}
                            className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[10px] cursor-pointer"
                            title="Débloquer l'accès"
                          >
                            Débloquer
                          </button>
                        )}
                        {isPrincipal && onDeleteInvestor && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmModal({
                                isOpen: true,
                                title: 'Placer cet investisseur dans la corbeille ?',
                                message: `Placer le compte de ${inv.name} (${inv.id}) dans la corbeille et le supprimer de la liste active ?`,
                                onConfirm: async () => {
                                  const ok = await Promise.resolve(onDeleteInvestor(inv.id));
                                  if (ok !== false) {
                                    onAddAuditLog({
                                      author: currentAdminName,
                                      date: new Date().toLocaleString('fr-FR'),
                                      actionType: 'delete_investor',
                                      description: `Suppression du compte investisseur "${inv.name}" (${inv.id})`,
                                      entityType: 'investor'
                                    });
                                  }
                                  setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                                }
                              });
                            }}
                            className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 font-bold text-[10px] cursor-pointer flex items-center gap-0.5"
                            title="Placer ce compte dans la corbeille"
                          >
                            <span className="material-symbols-outlined text-xs">delete</span>
                            <span>Supprimer</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {expandedInvestorId === inv.id && (
                    <div className="px-4 pb-4">
                      {investorDetailLoading ? (
                        <p className="text-xs text-slate-500 py-3">Chargement du dossier et de l’historique…</p>
                      ) : investorDetailError ? (
                        <p role="alert" className="text-xs font-semibold text-red-700 py-3">{investorDetailError}</p>
                      ) : investorDetail && investorDetail.investor.id === inv.id ? (() => {
                        const dossierShortCode = formatInvestorShortCode(
                          investorDetail.investor.id,
                          investorDetail.investor.shortCode
                        );
                        const cleanHistoryQuery = dossierHistoryQuery.trim().toLowerCase();
                        const filteredDossierSubscriptions = cleanHistoryQuery
                          ? investorDetail.subscriptions.filter((sub) =>
                              [
                                sub.operationTitle,
                                sub.offerTitle,
                                sub.id,
                                sub.status,
                                sub.paymentMethod,
                                sub.requestedAt
                              ]
                                .filter(Boolean)
                                .join(' ')
                                .toLowerCase()
                                .includes(cleanHistoryQuery)
                            )
                          : investorDetail.subscriptions;
                        const dossierTabs: Array<{
                          id: 'identity' | 'kyc' | 'operations' | 'history';
                          label: string;
                        }> = [
                          { id: 'identity', label: 'Identité & Code court' },
                          { id: 'kyc', label: 'Coordonnées & KYC' },
                          { id: 'operations', label: 'Opérations & Clauses' },
                          { id: 'history', label: `Mouvements & Historique (${investorDetail.subscriptions.length})` }
                        ];
                        return (
                          <div className="rounded-2xl border border-[#E6D59D] bg-white shadow-[0_8px_24px_rgba(15,23,42,0.05)] overflow-hidden">
                            {/* Sticky top bar + compact tabs */}
                            <div className="sticky top-0 z-10 bg-gradient-to-b from-[#FFFEFA] to-[#FAF7EE] border-b border-[#EFE6C9] px-4 py-3 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2.5">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="font-mono text-xs font-bold text-[#8A6508] bg-white border border-[#E5D29A] px-2.5 py-1 rounded-lg tabular-nums shrink-0">
                                    {dossierShortCode}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyText(dossierShortCode, `dossier_code_${inv.id}`)}
                                    className="text-[11px] font-semibold text-[#7A5403] hover:underline cursor-pointer shrink-0"
                                  >
                                    {copiedKey === `dossier_code_${inv.id}` ? 'Copié' : 'Copier'}
                                  </button>
                                  <span className="text-xs font-bold text-slate-900 truncate">
                                    {investorDetail.investor.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                                    {investorDetail.investor.status}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleInvestorDetails(inv.id)}
                                    className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 cursor-pointer"
                                  >
                                    Fermer
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                                {dossierTabs.map((tab) => {
                                  const active = investorDossierTab === tab.id;
                                  return (
                                    <button
                                      key={tab.id}
                                      type="button"
                                      onClick={() => setInvestorDossierTab(tab.id)}
                                      className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                                        active
                                          ? 'bg-white text-[#7A5403] border-[#D4AF37] shadow-2xs'
                                          : 'bg-transparent text-slate-600 hover:bg-white/70 border-transparent'
                                      }`}
                                    >
                                      {tab.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="p-4 space-y-4 bg-[#FAF9F6]">
                              {investorDossierTab === 'identity' && (
                                <>
                                  <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-[11px]">
                                    <div>
                                      <span className="text-slate-500">Code / Identifiant</span>
                                      <strong className="block font-mono text-[#8A6508] text-xs tabular-nums">
                                        {dossierShortCode}
                                      </strong>
                                      <span className="block break-all font-mono text-[9px] text-slate-400">{investorDetail.investor.id}</span>
                                    </div>
                                    <div><span className="text-slate-500">Profil</span><strong className="block text-slate-900">{investorDetail.investor.firstName || ''} {investorDetail.investor.lastName || ''} · {investorDetail.investor.email}</strong></div>
                                    <div><span className="text-slate-500">Téléphone / création</span><strong className="block text-slate-900">{investorDetail.investor.phone} · {investorDetail.investor.createdAt}</strong></div>
                                    <div><span className="text-slate-500">Statut</span><strong className="block text-slate-900">{investorDetail.investor.status} · {investorDetail.investor.statusReason || 'Aucun motif enregistré'}</strong></div>
                                    <div><span className="text-slate-500">Montant investi</span><strong className="block text-slate-900 tabular-nums">{(investorDetail.investor.totalInvested || 0).toLocaleString('fr-FR')} FCFA</strong></div>
                                    <div><span className="text-slate-500">Parts détenues</span><strong className="block text-slate-900 tabular-nums">{investorDetail.investor.sharesCount || 0}</strong></div>
                                    <div><span className="text-slate-500">Dividendes perçus</span><strong className="block text-slate-900 tabular-nums">{(investorDetail.investor.dividendsEarned || 0).toLocaleString('fr-FR')} FCFA</strong></div>
                                    <div>
                                      <span className="text-slate-500">Sécurité mot de passe</span>
                                      <strong className="block text-slate-900">
                                        {investorDetail.investor.hasPasswordConfigured
                                          ? `Configuré (${investorDetail.investor.passwordAlgorithm || 'pbkdf2-sha512-v2'}${investorDetail.investor.passwordUpdatedAt ? ` · ${investorDetail.investor.passwordUpdatedAt}` : ''})`
                                          : 'Aucun mot de passe défini'}
                                      </strong>
                                    </div>
                                  </section>

                                  {hasPerm('manage_investors_password') && (() => {
                                    const dossierPwdState = investorDossierPasswords[inv.id];
                                    const effectiveDossierPassword = dossierPwdState?.currentPassword ?? sessionTemp?.password ?? null;
                                    const isDossierPwdRevealed = Boolean(revealedDossierPasswordIds[inv.id] ?? true);
                                    return (
                                      <section className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 text-xs text-slate-900">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div>
                                            <h4 className="font-bold text-slate-900">Mot de passe du compte investisseur</h4>
                                            <p className="text-[10px] text-slate-500">
                                              Consultez le mot de passe actuel ou définissez-en un nouveau directement enregistré en base de données.
                                            </p>
                                          </div>
                                          {effectiveDossierPassword && (
                                            <div className="flex items-center gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setRevealedDossierPasswordIds((prev) => ({
                                                    ...prev,
                                                    [inv.id]: !(prev[inv.id] ?? true)
                                                  }))
                                                }
                                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-800 font-semibold text-[11px] cursor-pointer"
                                              >
                                                {isDossierPwdRevealed ? 'Masquer' : 'Afficher'}
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => handleCopyText(effectiveDossierPassword, `dossier_pwd_${inv.id}`)}
                                                className="px-2.5 py-1 rounded-lg admin-gold-cta text-[#3B2600] font-semibold text-[11px] cursor-pointer"
                                              >
                                                {copiedKey === `dossier_pwd_${inv.id}` ? 'Copié !' : 'Copier'}
                                              </button>
                                            </div>
                                          )}
                                        </div>

                                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                          <span className="text-[11px] font-semibold text-slate-600">Mot de passe actuel :</span>
                                          {dossierPwdState?.loading ? (
                                            <span className="text-[11px] text-slate-500">Chargement…</span>
                                          ) : effectiveDossierPassword ? (
                                            <code className="font-mono text-sm font-bold text-slate-950 select-all">
                                              {isDossierPwdRevealed ? effectiveDossierPassword : '••••••••••••••••'}
                                            </code>
                                          ) : dossierPwdState?.error ? (
                                            <span className="text-[11px] font-semibold text-red-700">{dossierPwdState.error}</span>
                                          ) : investorDetail.investor.hasPasswordConfigured ? (
                                            <span className="text-[11px] text-slate-700 font-medium">
                                              Protégé par hachage irréversible (définissez un nouveau mot de passe ci-dessous pour le rendre consultable et actif).
                                            </span>
                                          ) : (
                                            <span className="text-[11px] text-slate-500">Aucun mot de passe défini pour ce compte.</span>
                                          )}
                                        </div>

                                        {onResetInvestorPassword && (
                                          <form onSubmit={handleResetInvestorPassword} className="space-y-2 pt-1">
                                            <label className="block text-[11px] font-bold text-slate-800">
                                              Modifier le mot de passe
                                            </label>
                                            <div className="flex flex-col sm:flex-row gap-2">
                                              <div className="flex flex-1 items-center gap-1.5">
                                                <div className="relative flex-1">
                                                  <input
                                                    required
                                                    type={showResetInvestorPassword ? 'text' : 'password'}
                                                    autoComplete="new-password"
                                                    maxLength={128}
                                                    value={investorResetPassword}
                                                    onChange={(event) => {
                                                      setInvestorResetPassword(event.target.value);
                                                      if (investorPasswordError) setInvestorPasswordError(null);
                                                    }}
                                                    placeholder="Nouveau mot de passe"
                                                    aria-invalid={Boolean(investorPasswordError)}
                                                    className={`w-full rounded-lg border bg-white p-2 pr-9 text-xs font-mono text-slate-900 ${
                                                      investorPasswordError ? 'border-red-400 focus:border-red-500' : 'border-slate-300'
                                                    }`}
                                                  />
                                                  <button
                                                    type="button"
                                                    onClick={() => setShowResetInvestorPassword((v) => !v)}
                                                    aria-label={showResetInvestorPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer flex items-center justify-center p-0.5"
                                                  >
                                                    <span className="material-symbols-outlined text-[18px]">{showResetInvestorPassword ? 'visibility_off' : 'visibility'}</span>
                                                  </button>
                                                </div>
                                                <button
                                                  type="button"
                                                  disabled={investorManagementLoading}
                                                  onClick={() => void handleInstantGenerateInvestorPassword()}
                                                  className="px-2.5 py-2 rounded-lg bg-[#FBF7EC] hover:bg-[#EFE0B4] border border-[#E5D29A] text-[#7A5403] font-semibold text-[11px] shrink-0 cursor-pointer disabled:opacity-50"
                                                  title="Générer et enregistrer immédiatement ce mot de passe en base"
                                                >
                                                  Générer &amp; Activer
                                                </button>
                                              </div>
                                              <button
                                                type="submit"
                                                disabled={investorManagementLoading}
                                                className="rounded-lg admin-gold-cta px-3 py-2 text-[11px] font-semibold text-[#3B2600] disabled:opacity-50 cursor-pointer"
                                              >
                                                Enregistrer le mot de passe
                                              </button>
                                            </div>
                                            {investorPasswordError ? (
                                              <p role="alert" className="text-[11px] font-medium text-red-600 leading-snug">{investorPasswordError}</p>
                                            ) : (
                                              <p className="text-[11px] text-slate-500 leading-snug">{INVESTOR_PASSWORD_HINT}</p>
                                            )}
                                            {investorPasswordMessage && <p role="status" className="text-xs font-semibold text-emerald-700">{investorPasswordMessage}</p>}
                                          </form>
                                        )}
                                      </section>
                                    );
                                  })()}
                                </>
                              )}

                              {investorDossierTab === 'kyc' && (
                                hasPerm('manage_investors') && investorEdit ? (
                                  <form onSubmit={handleSaveInvestor} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                                    <h4 className="text-xs font-bold text-slate-900">Coordonnées, statut &amp; portefeuille</h4>
                                    <p className="text-[10px] text-slate-500">Les totaux de portefeuille sont conservés indépendamment des lignes d’historique.</p>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                      <label className="text-[10px] font-semibold text-slate-600">Prénom<input required value={investorEdit.firstName || ''} onChange={(event) => setInvestorEdit({ ...investorEdit, firstName: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                                      <label className="text-[10px] font-semibold text-slate-600">Nom<input required value={investorEdit.lastName || ''} onChange={(event) => setInvestorEdit({ ...investorEdit, lastName: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                                      <label className="text-[10px] font-semibold text-slate-600">Email<input required type="email" value={investorEdit.email} onChange={(event) => setInvestorEdit({ ...investorEdit, email: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                                      <label className="text-[10px] font-semibold text-slate-600">Téléphone<input required type="tel" value={investorEdit.phone} onChange={(event) => setInvestorEdit({ ...investorEdit, phone: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                                      <label className="text-[10px] font-semibold text-slate-600">Montant investi (FCFA)<input required type="number" min="0" step="1" value={investorEdit.totalInvested} onChange={(event) => setInvestorEdit({ ...investorEdit, totalInvested: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                                      <label className="text-[10px] font-semibold text-slate-600">Parts détenues<input required type="number" min="0" step="1" value={investorEdit.sharesCount} onChange={(event) => setInvestorEdit({ ...investorEdit, sharesCount: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                                      <label className="text-[10px] font-semibold text-slate-600">Dividendes (FCFA)<input required type="number" min="0" step="1" value={investorEdit.dividendsEarned} onChange={(event) => setInvestorEdit({ ...investorEdit, dividendsEarned: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                                      <label className="text-[10px] font-semibold text-slate-600">Statut
                                        <select value={investorEdit.status} onChange={(event) => setInvestorEdit({ ...investorEdit, status: event.target.value as RegisteredInvestor['status'] })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs bg-white">
                                          <option value="demande_non_soumise">Non soumis</option>
                                          <option value="en_attente">En attente</option>
                                          <option value="approuve">Approuvé</option>
                                          <option value="refuse">Refusé</option>
                                          <option value="suspendu">Suspendu</option>
                                          <option value="bloque">Bloqué</option>
                                        </select>
                                      </label>
                                      <label className="text-[10px] font-semibold text-slate-600 sm:col-span-2 lg:col-span-4">Motif du statut<input value={investorEdit.statusReason || ''} onChange={(event) => setInvestorEdit({ ...investorEdit, statusReason: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" /></label>
                                    </div>
                                    {investorEditError && <p role="alert" className="text-xs font-semibold text-red-700">{investorEditError}</p>}
                                    {investorEditMessage && <p role="status" className="text-xs font-semibold text-emerald-700">{investorEditMessage}</p>}
                                    <button type="submit" disabled={investorManagementLoading} className="rounded-lg admin-gold-cta px-4 py-2 text-xs font-bold text-[#3B2600] disabled:opacity-50 cursor-pointer">
                                      Enregistrer les modifications
                                    </button>
                                  </form>
                                ) : (
                                  <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 space-y-1.5">
                                    <p><strong>Email :</strong> {investorDetail.investor.email}</p>
                                    <p><strong>Téléphone :</strong> {investorDetail.investor.phone || 'Non renseigné'}</p>
                                    <p><strong>Statut :</strong> {investorDetail.investor.status} · {investorDetail.investor.statusReason || 'Aucun motif'}</p>
                                  </div>
                                )
                              )}

                              {investorDossierTab === 'operations' && (
                                <div className="space-y-3">
                                  {Array.isArray(investorDetail.investor.shareAllocations) && investorDetail.investor.shareAllocations.length > 0 && (
                                    <section className="rounded-xl border border-[#E5D29A] bg-[#FBF7EC]/75 p-3.5 space-y-2 text-[11px]">
                                      <h4 className="font-bold text-slate-900">Répartition par Boutique &amp; Opération</h4>
                                      <div className="flex flex-wrap gap-2">
                                        {investorDetail.investor.shareAllocations.map((alloc) => (
                                          <span key={alloc.id} className="px-2.5 py-1 rounded-lg bg-white border border-[#E5D29A] text-slate-800 font-medium tabular-nums">
                                            <strong>{alloc.sector}</strong> · {alloc.operationTitle || alloc.operationId} :{' '}
                                            <strong className="text-[#8A6304]">{alloc.shares} parts</strong> ({(alloc.amount || 0).toLocaleString('fr-FR')} FCFA)
                                          </span>
                                        ))}
                                      </div>
                                    </section>
                                  )}

                                  {hasPerm('manage_investors') && investorEdit && (
                                    <form onSubmit={handleSaveInvestor} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-slate-800">
                                          Lignes de parts par Boutique &amp; Opération ({(investorEdit.shareAllocations || []).length})
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const defaultSector: BoutiqueSector = 'Électronique';
                                            const matchingOp = projects.find((p) => (p.sector || p.category) === defaultSector) || projects[0];
                                            const opSector = (matchingOp?.sector || matchingOp?.category || defaultSector) as BoutiqueSector;
                                            const unitPrice = matchingOp?.sharePrice || matchingOp?.offers?.[0]?.sharePrice || 0;
                                            const currentList = investorEdit.shareAllocations || [];
                                            const nextList: ShareAllocation[] = [
                                              ...currentList,
                                              {
                                                id: `alloc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                                sector: ['Électronique', 'Électrotechnique', 'Informatique'].includes(opSector) ? opSector : defaultSector,
                                                operationId: matchingOp?.id || '',
                                                operationTitle: matchingOp?.title || '',
                                                shares: 1,
                                                amount: unitPrice
                                              }
                                            ];
                                            const sumShares = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.shares) || 0), 0);
                                            setAllocationsTouched(true);
                                            setInvestorEdit({ ...investorEdit, shareAllocations: nextList, sharesCount: sumShares });
                                          }}
                                          className="px-2.5 py-1 rounded-lg bg-[#F5E8C3] hover:bg-[#EFE0B4] text-[#7A5403] font-bold text-[11px] cursor-pointer"
                                        >
                                          + Ajouter une ligne
                                        </button>
                                      </div>

                                      {(investorEdit.shareAllocations || []).length === 0 ? (
                                        <p className="text-xs text-slate-500">Aucune ligne d’opération enregistrée.</p>
                                      ) : (
                                        (investorEdit.shareAllocations || []).map((alloc, idx) => {
                                          const sectorOps = projects.filter((p) => (p.sector || p.category) === alloc.sector);
                                          return (
                                            <div key={alloc.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-lg border border-slate-100 bg-slate-50">
                                              <label className="sm:col-span-3 text-[10px] font-semibold text-slate-600">
                                                Boutique
                                                <select
                                                  value={alloc.sector}
                                                  onChange={(e) => {
                                                    const nextSector = e.target.value as BoutiqueSector;
                                                    const firstOp = projects.find((p) => (p.sector || p.category) === nextSector);
                                                    const unitPrice = firstOp?.sharePrice || firstOp?.offers?.[0]?.sharePrice || 0;
                                                    const nextList = (investorEdit.shareAllocations || []).map((item, i) =>
                                                      i === idx
                                                        ? {
                                                            ...item,
                                                            sector: nextSector,
                                                            operationId: firstOp?.id || '',
                                                            operationTitle: firstOp?.title || '',
                                                            amount: unitPrice > 0 ? unitPrice * item.shares : item.amount
                                                          }
                                                        : item
                                                    );
                                                    setAllocationsTouched(true);
                                                    setInvestorEdit({ ...investorEdit, shareAllocations: nextList });
                                                  }}
                                                  className="mt-0.5 w-full rounded border border-slate-300 bg-white p-1.5 text-xs"
                                                >
                                                  <option value="Électronique">Électronique</option>
                                                  <option value="Électrotechnique">Électrotechnique</option>
                                                  <option value="Informatique">Informatique</option>
                                                </select>
                                              </label>
                                              <label className="sm:col-span-4 text-[10px] font-semibold text-slate-600">
                                                Opération
                                                <select
                                                  value={alloc.operationId}
                                                  onChange={(e) => {
                                                    const op = projects.find((p) => p.id === e.target.value);
                                                    const unitPrice = op?.sharePrice || op?.offers?.[0]?.sharePrice || 0;
                                                    const nextList = (investorEdit.shareAllocations || []).map((item, i) =>
                                                      i === idx
                                                        ? {
                                                            ...item,
                                                            operationId: e.target.value,
                                                            operationTitle: op?.title || '',
                                                            amount: unitPrice > 0 ? unitPrice * item.shares : item.amount
                                                          }
                                                        : item
                                                    );
                                                    setAllocationsTouched(true);
                                                    setInvestorEdit({ ...investorEdit, shareAllocations: nextList });
                                                  }}
                                                  className="mt-0.5 w-full rounded border border-slate-300 bg-white p-1.5 text-xs"
                                                >
                                                  <option value="">-- Choisir --</option>
                                                  {sectorOps.map((op) => (
                                                    <option key={op.id} value={op.id}>{op.title}</option>
                                                  ))}
                                                </select>
                                              </label>
                                              <label className="sm:col-span-2 text-[10px] font-semibold text-slate-600">
                                                Parts
                                                <input
                                                  type="number"
                                                  min={0}
                                                  step={1}
                                                  value={alloc.shares}
                                                  onChange={(e) => {
                                                    const nextShares = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                                    const op = projects.find((p) => p.id === alloc.operationId);
                                                    const unitPrice = op?.sharePrice || op?.offers?.[0]?.sharePrice || 0;
                                                    const nextList = (investorEdit.shareAllocations || []).map((item, i) =>
                                                      i === idx
                                                        ? { ...item, shares: nextShares, amount: unitPrice > 0 ? unitPrice * nextShares : item.amount }
                                                        : item
                                                    );
                                                    const sumShares = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.shares) || 0), 0);
                                                    setAllocationsTouched(true);
                                                    setInvestorEdit({ ...investorEdit, shareAllocations: nextList, sharesCount: sumShares });
                                                  }}
                                                  className="mt-0.5 w-full rounded border border-slate-300 bg-white p-1.5 text-xs"
                                                />
                                              </label>
                                              <label className="sm:col-span-2 text-[10px] font-semibold text-slate-600">
                                                Montant (FCFA)
                                                <input
                                                  type="number"
                                                  min={0}
                                                  step={1}
                                                  value={alloc.amount}
                                                  onChange={(e) => {
                                                    const nextAmount = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                                    const nextList = (investorEdit.shareAllocations || []).map((item, i) =>
                                                      i === idx ? { ...item, amount: nextAmount } : item
                                                    );
                                                    setAllocationsTouched(true);
                                                    setInvestorEdit({ ...investorEdit, shareAllocations: nextList });
                                                  }}
                                                  className="mt-0.5 w-full rounded border border-slate-300 bg-white p-1.5 text-xs"
                                                />
                                              </label>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  const nextList = (investorEdit.shareAllocations || []).filter((_, i) => i !== idx);
                                                  const sumShares = nextList.reduce((acc, a) => acc + Math.max(0, Number(a.shares) || 0), 0);
                                                  setAllocationsTouched(true);
                                                  setInvestorEdit({
                                                    ...investorEdit,
                                                    shareAllocations: nextList,
                                                    ...(nextList.length > 0 ? { sharesCount: sumShares } : {})
                                                  });
                                                }}
                                                className="sm:col-span-1 py-1.5 px-2 rounded bg-red-50 hover:bg-red-100 text-red-700 font-bold text-xs cursor-pointer"
                                                title="Retirer cette ligne"
                                              >
                                                ✕
                                              </button>
                                            </div>
                                          );
                                        })
                                      )}

                                      {investorEditError && <p role="alert" className="text-xs font-semibold text-red-700">{investorEditError}</p>}
                                      {investorEditMessage && <p role="status" className="text-xs font-semibold text-emerald-700">{investorEditMessage}</p>}
                                      <button type="submit" disabled={investorManagementLoading} className="rounded-lg admin-gold-cta px-4 py-2 text-xs font-bold text-[#3B2600] disabled:opacity-50 cursor-pointer">
                                        Enregistrer la répartition
                                      </button>
                                    </form>
                                  )}
                                </div>
                              )}

                              {investorDossierTab === 'history' && (
                                <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h4 className="text-xs font-bold text-slate-900">
                                      Historique complet des souscriptions ({filteredDossierSubscriptions.length})
                                    </h4>
                                    {investorDetail.subscriptions.length > 0 && (
                                      <input
                                        type="search"
                                        value={dossierHistoryQuery}
                                        onChange={(e) => setDossierHistoryQuery(e.target.value)}
                                        placeholder="Filtrer (opération, statut, date...)"
                                        className="w-full sm:w-64 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#D4AF37]"
                                      />
                                    )}
                                  </div>
                                  {filteredDossierSubscriptions.length === 0 ? (
                                    <p className="text-xs text-slate-500">
                                      {investorDetail.subscriptions.length === 0
                                        ? 'Aucune souscription reliée à ce compte.'
                                        : 'Aucune ligne ne correspond à ce filtre.'}
                                    </p>
                                  ) : (
                                    <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                                      <table className="w-full min-w-[620px] text-left text-[11px]">
                                        <thead className="sticky top-0 bg-white z-[1]"><tr className="border-b text-slate-500"><th className="p-2">Opération / offre</th><th className="p-2">Parts</th><th className="p-2">Prix unitaire</th><th className="p-2">Montant</th><th className="p-2">Statut / paiement</th><th className="p-2">Dates</th>{hasPerm('manage_subscriptions') && onUpdateInvestorSubscription && <th className="p-2">Action</th>}</tr></thead>
                                        <tbody>{filteredDossierSubscriptions.map((subscription) => (
                                          <tr key={subscription.id} className="border-b border-slate-100">
                                            <td className="p-2 font-medium text-slate-900">{subscription.operationTitle || subscription.offerTitle || subscription.id}</td>
                                            <td className="p-2 tabular-nums">{subscription.shares}</td>
                                            <td className="p-2 tabular-nums">{(subscription.sharePrice || 0).toLocaleString('fr-FR')} FCFA</td>
                                            <td className="p-2 tabular-nums font-semibold">{(subscription.totalAmount || 0).toLocaleString('fr-FR')} FCFA</td>
                                            <td className="p-2">{subscription.status}{subscription.paymentMethod ? ` · ${subscription.paymentMethod}` : ''}</td>
                                            <td className="p-2">Demandée : {subscription.requestedAt}{subscription.approvedAt ? ` · Validée : ${subscription.approvedAt}` : ''}{subscription.paidAt ? ` · Payée : ${subscription.paidAt}` : ''}</td>
                                            {hasPerm('manage_subscriptions') && onUpdateInvestorSubscription && <td className="p-2"><button type="button" onClick={() => { setEditingInvestorSubscription(subscription); setSubscriptionEditError(null); setSubscriptionEditMessage(null); }} className="rounded bg-[#FBF7EC] hover:bg-[#F5E8C3] border border-[#E5D29A] px-2 py-1 font-bold text-[#7A5403] cursor-pointer transition-colors">Modifier</button></td>}
                                          </tr>
                                        ))}</tbody>
                                      </table>
                                    </div>
                                  )}
                                  {subscriptionEditMessage && <p role="status" className="text-xs font-semibold text-emerald-700">{subscriptionEditMessage}</p>}
                                  {hasPerm('manage_subscriptions') && onUpdateInvestorSubscription && editingInvestorSubscription && (
                                    <form onSubmit={handleSaveInvestorSubscription} className="mt-3 rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2">
                                      <h5 className="text-[11px] font-bold text-slate-800">Modifier la souscription {editingInvestorSubscription.id}</h5>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                                        <label className="text-[10px] text-slate-600">Parts<input required type="number" min="1" step="1" value={editingInvestorSubscription.shares} onChange={(event) => setEditingInvestorSubscription({ ...editingInvestorSubscription, shares: Number(event.target.value) })} className="mt-1 w-full rounded border border-slate-300 p-2 text-xs" /></label>
                                        <label className="text-[10px] text-slate-600">Prix unitaire (FCFA)<input required type="number" min="1" step="1" value={editingInvestorSubscription.sharePrice} onChange={(event) => setEditingInvestorSubscription({ ...editingInvestorSubscription, sharePrice: Number(event.target.value) })} className="mt-1 w-full rounded border border-slate-300 p-2 text-xs" /></label>
                                        <label className="text-[10px] text-slate-600">Montant total (FCFA)<input required type="number" min="0" step="1" value={editingInvestorSubscription.totalAmount} onChange={(event) => setEditingInvestorSubscription({ ...editingInvestorSubscription, totalAmount: Number(event.target.value) })} className="mt-1 w-full rounded border border-slate-300 p-2 text-xs" /></label>
                                        <label className="text-[10px] text-slate-600">Statut
                                          <select value={editingInvestorSubscription.status} onChange={(event) => setEditingInvestorSubscription({ ...editingInvestorSubscription, status: event.target.value as ShareSubscription['status'] })} className="mt-1 w-full rounded border border-slate-300 p-2 text-xs">
                                            <option value="pending_admin">pending_admin</option>
                                            <option value="approved_pending_payment">approved_pending_payment</option>
                                            <option value="paid_and_issued">paid_and_issued</option>
                                            <option value="rejected">rejected</option>
                                          </select>
                                        </label>
                                        <label className="text-[10px] text-slate-600">Date de validation<input value={editingInvestorSubscription.approvedAt || ''} onChange={(event) => setEditingInvestorSubscription({ ...editingInvestorSubscription, approvedAt: event.target.value })} className="mt-1 w-full rounded border border-slate-300 p-2 text-xs" /></label>
                                        <label className="text-[10px] text-slate-600">Date de paiement<input value={editingInvestorSubscription.paidAt || ''} onChange={(event) => setEditingInvestorSubscription({ ...editingInvestorSubscription, paidAt: event.target.value })} className="mt-1 w-full rounded border border-slate-300 p-2 text-xs" /></label>
                                        <label className="text-[10px] text-slate-600">Moyen de paiement<input value={editingInvestorSubscription.paymentMethod || ''} onChange={(event) => setEditingInvestorSubscription({ ...editingInvestorSubscription, paymentMethod: event.target.value })} className="mt-1 w-full rounded border border-slate-300 p-2 text-xs" /></label>
                                      </div>
                                      {subscriptionEditError && <p role="alert" className="text-xs font-semibold text-red-700">{subscriptionEditError}</p>}
                                      <div className="flex gap-2">
                                        <button type="submit" disabled={investorManagementLoading} className="rounded admin-gold-cta px-3 py-2 text-[10px] font-bold text-[#3B2600] disabled:opacity-50">Enregistrer l’historique</button>
                                        <button type="button" onClick={() => setEditingInvestorSubscription(null)} className="rounded bg-slate-200 px-3 py-2 text-[10px] font-bold text-slate-800">Annuler</button>
                                      </div>
                                    </form>
                                  )}
                                </section>
                              )}
                            </div>
                          </div>
                        );
                      })() : null}
                    </div>
                  )}
                  </div>
                  );
                });
              })()}
            </div>
          </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB: PROJETS D'INVESTISSEMENT, PARTS & PARTAGE DE GAIN
          ========================================================================= */}
      {activeTab === 'subscriptions' && (
        <div className="space-y-5 animate-fadeIn">
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                Projets &amp; Souscriptions
              </h2>
            </div>

            {(hasPerm('manage_operations') ||
              hasPerm('manage_subscriptions') ||
              hasPerm('manage_profit_distributions')) && (
              <div className="flex flex-wrap items-center gap-2">
                {hasPerm('manage_operations') && onToggleInvestmentsOpen && (
                  <button
                    type="button"
                    onClick={onToggleInvestmentsOpen}
                    className={`py-2 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap transition-colors ${
                      isInvestmentsOpen
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                        : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <span className="material-symbols-outlined text-sm">
                      {isInvestmentsOpen ? 'lock_open' : 'lock'}
                    </span>
                    <span>Investissements : {isInvestmentsOpen ? 'Ouverts' : 'Fermés'}</span>
                  </button>
                )}

                {hasPerm('manage_operations') && (
                  <button
                    type="button"
                    onClick={() => setIsAddProjectOpen(!isAddProjectOpen)}
                    className="py-2 px-3.5 rounded-xl admin-gold-cta text-[#3B2600] font-semibold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap transition-colors"
                  >
                    <span className="material-symbols-outlined text-sm">{isAddProjectOpen ? 'close' : 'add_circle'}</span>
                    <span>{isAddProjectOpen ? 'Fermer le Formulaire' : 'Nouvelle Opération de Financement'}</span>
                  </button>
                )}

                {(hasPerm('manage_subscriptions') || hasPerm('manage_profit_distributions')) && (
                  <button
                    type="button"
                    onClick={openProfitDistributionModal}
                    className="py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap transition-colors"
                  >
                    <span className="material-symbols-outlined text-sm">payments</span>
                    <span>Partager les Bénéfices / Gains</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Formulaire de Saisie et Publication d'une Opération de Financement */}
          {hasPerm('manage_operations') && isAddProjectOpen && (
            <form
              onSubmit={handleCreateAndPublishOperation}
              className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5D29A] shadow-xs space-y-4 text-xs animate-fadeIn"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-lg">campaign</span>
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Saisir une Nouvelle Opération de Financement &amp; Publier
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Définissez l&apos;opération industrielle, le montant cible, le rendement et l&apos;offre d&apos;actions.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddProjectOpen(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 font-semibold cursor-pointer"
                >
                  ✕ Fermer
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
                    Titre de l'Opération de Financement *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={OPERATION_FIELD_LIMITS.title}
                    value={newProjTitle}
                    onChange={(e) => setNewProjTitle(e.target.value)}
                    placeholder="Ex: Acquisition Ligne CMS & Bancs de Test IoT Industriels"
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-bold outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
                    Secteur d'Activité *
                  </label>
                  <select
                    value={newProjCategory}
                    onChange={(e) => setNewProjCategory(e.target.value as any)}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-bold outline-none focus:border-amber-500"
                  >
                    <option value="Électronique">Électronique &amp; IoT</option>
                    <option value="Électrotechnique">Électrotechnique &amp; Puissance</option>
                    <option value="Informatique">Informatique &amp; Réseaux</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
                    Montant Cible à Mobiliser (FCFA) *
                  </label>
                  <input
                    type="number"
                    min="50000"
                    step="50000"
                    required
                    value={newProjTarget}
                    onChange={(e) => setNewProjTarget(Number(e.target.value))}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono font-bold text-slate-900 outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
                    Durée du Cycle *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={OPERATION_FIELD_LIMITS.duration}
                    value={newProjDuration}
                    onChange={(e) => setNewProjDuration(e.target.value)}
                    placeholder="Ex: 12 Mois, 6 Mois"
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-medium outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
                    Rendement Annuel Estimé *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={OPERATION_FIELD_LIMITS.yield}
                    value={newProjYield}
                    onChange={(e) => setNewProjYield(e.target.value)}
                    placeholder="Ex: 15% à 18%"
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-emerald-800 font-bold outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
                    Distribution des Dividendes
                  </label>
                  <select
                    value={newProjDistribution}
                    onChange={(e) => setNewProjDistribution(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-bold outline-none focus:border-amber-500"
                  >
                    <option value="Trimestrielle">Trimestrielle (Tous les 3 mois)</option>
                    <option value="Semestrielle">Semestrielle (Tous les 6 mois)</option>
                    <option value="Annuelle">Annuelle (Clôture d'exercice)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
                    Objectif Industriel &amp; Description du Projet *
                  </label>
                  <textarea
                    required
                    rows={2}
                    maxLength={OPERATION_FIELD_LIMITS.objective}
                    value={newProjObjective}
                    onChange={(e) => setNewProjObjective(e.target.value)}
                    placeholder="Décrivez l'utilisation concrète des fonds levés (achat d'équipements, constitution de stocks, contrats clients...)"
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
                    Conditions Particulières de Souscription
                  </label>
                  <textarea
                    rows={2}
                    maxLength={OPERATION_FIELD_LIMITS.conditions}
                    value={newProjConditions}
                    onChange={(e) => setNewProjConditions(e.target.value)}
                    placeholder="Conditions minimales, règles d'éligibilité, etc."
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {/* Clause du contrat d'investissement (Obligatoire) */}
              <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-900 uppercase flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-sm text-[#8A6304]">gavel</span>
                    <span>Clause du contrat d&apos;investissement *</span>
                  </label>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403]">
                    Obligatoire avant publication
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Rédigez ci-dessous l&apos;intégralité de la clause contractuelle à lire et accepter par chaque investisseur, et/ou importez un document PDF officiel de la clause.
                </p>
                <textarea
                  rows={5}
                  maxLength={OPERATION_FIELD_LIMITS.contractClauseText}
                  value={newProjClauseText}
                  onChange={(e) => {
                    setNewProjClauseText(e.target.value);
                    if (newProjClauseError) setNewProjClauseError(null);
                  }}
                  placeholder="Ex : Article 1 - Objet du financement... Article 2 - Modalités de répartition des bénéfices... Article 3 - Engagements et durée..."
                  className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="px-3 py-1.5 rounded-lg border border-[#E5D29A] bg-[#FBF7EC] hover:bg-[#EFE0B4] text-[#7A5403] text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-sm">upload_file</span>
                      <span>
                        {newProjClauseUploading
                          ? 'Téléversement PDF...'
                          : newProjClausePdfUrl
                            ? 'Remplacer le PDF de la clause'
                            : 'Importer un document PDF'}
                      </span>
                      <input
                        type="file"
                        accept="application/pdf,.pdf"
                        disabled={newProjClauseUploading}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setNewProjClauseError(null);
                          setNewProjClauseUploading(true);
                          try {
                            const uploaded = await uploadClausePdfFile(file);
                            setNewProjClausePdfUrl(uploaded.url);
                            setNewProjClausePdfName(uploaded.name);
                          } catch (err) {
                            setNewProjClauseError(err instanceof Error ? err.message : 'Échec de l’import PDF.');
                          } finally {
                            setNewProjClauseUploading(false);
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                    {newProjClausePdfUrl && (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                        <span className="material-symbols-outlined text-xs">picture_as_pdf</span>
                        <span className="max-w-[200px] truncate">{newProjClausePdfName || 'clause-contrat.pdf'}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setNewProjClausePdfUrl('');
                            setNewProjClausePdfName('');
                          }}
                          className="text-red-600 hover:text-red-800 font-bold ml-1 cursor-pointer"
                          title="Retirer le PDF"
                        >
                          ×
                        </button>
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-500">
                    Un PDF téléchargeable sera automatiquement disponible côté investisseur.
                  </span>
                </div>
                {newProjClauseError && (
                  <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {newProjClauseError}
                  </p>
                )}
              </div>

              {/* Paramètres de l'Offre de Parts Associée */}
              <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200 space-y-2.5">
                <span className="text-[11px] font-bold text-slate-900 uppercase flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-sm text-[#8A6304]">tune</span>
                  <span>Tarification et quota de parts</span>
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-1">Titre de l&apos;Offre</label>
                    <input
                      type="text"
                      value={newProjOfferTitle}
                      onChange={(e) => setNewProjOfferTitle(e.target.value)}
                      placeholder="Ex: Parts Ordinaires Standard"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-semibold text-slate-900 outline-none focus:border-[#B8860B]"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-1">Prix Unitaire par Part</label>
                    <div className="flex items-center">
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={newProjSharePrice}
                        onChange={(e) => setNewProjSharePrice(Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-[#7A5403] tabular-nums outline-none focus:border-[#B8860B]"
                      />
                      <span className="ml-2 font-mono text-xs text-slate-600 font-bold">FCFA</span>
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-1">Nombre total de parts *</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={newProjAvailableShares || ''}
                      onChange={(e) => setNewProjAvailableShares(Number(e.target.value))}
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-slate-900 tabular-nums outline-none focus:border-[#B8860B]"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block mb-1">Statut Initial de Publication *</label>
                    <select
                      value={newProjStatus}
                      onChange={(e) => setNewProjStatus(e.target.value as any)}
                      className={`w-full border rounded-lg p-2 text-xs font-bold outline-none ${
                        newProjStatus === 'Ouvert'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                          : 'bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      <option value="Ouvert">● Publier Immédiatement (Ouvert aux Investisseurs)</option>
                      <option value="Brouillon">○ Garder en Brouillon (Masqué pour le moment)</option>
                    </select>
                  </div>
                </div>
              </div>

              {renderDestinationSelector({
                mobile: projPublishMobile,
                website: projPublishWebsite,
                onChangeMobile: (checked) => {
                  setProjPublishMobile(checked);
                  if (checked || projPublishWebsite) setProjTargetError(null);
                },
                onChangeWebsite: (checked) => {
                  setProjPublishWebsite(checked);
                  if (checked || projPublishMobile) setProjTargetError(null);
                },
                error: projTargetError,
                subtitle: 'Choisissez sur quelle(s) base(s) publier cette opération et ses offres d’investissement.'
              })}

              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <span className="text-[11px] text-slate-600 font-medium">
                  {newProjStatus === 'Ouvert'
                    ? "✓ Cette opération sera immédiatement visible et accessible sur la/les destination(s) sélectionnée(s)."
                    : "ℹ Cette opération restera en brouillon. Vous pourrez la publier d'un clic ultérieurement."}
                </span>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={isSavingProject}
                    onClick={() => {
                      setIsAddProjectOpen(false);
                      setProjTargetError(null);
                    }}
                    className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold text-xs cursor-pointer disabled:opacity-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingProject}
                    className="flex-1 sm:flex-none px-5 py-2 rounded-xl admin-gold-cta font-semibold text-xs text-[#3B2600] shadow-2xs cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-sm">publish</span>
                    <span>
                      {isSavingProject
                        ? 'Enregistrement…'
                        : newProjStatus === 'Ouvert'
                        ? "Publier l'Opération Officielle"
                        : "Enregistrer l'Opération"}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* SECTION 1: PROJETS D'INVESTISSEMENT & GESTION DE PUBLICATION */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-base">campaign</span>
                </span>
                <span className="tabular-nums">Opérations de Financement Actives ({projects.length})</span>
              </h3>
              <div className="flex items-center gap-2">
                {hasPerm('manage_operations') && (
                  <button
                    type="button"
                    onClick={() => setIsAddProjectOpen(!isAddProjectOpen)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#FBF7EC] hover:bg-[#EFE0B4] border border-[#E5D29A] text-[#7A5403] font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-xs">add</span>
                    <span>Saisir &amp; Publier</span>
                  </button>
                )}
                <span className="text-[10px] text-slate-400">Visibilité Investisseurs</span>
              </div>
            </div>

            {projects.length > 0 && (
              <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-slate-400">
                    search
                  </span>
                  <input
                    type="search"
                    value={projectSearchQuery}
                    onChange={(e) => setProjectSearchQuery(e.target.value)}
                    placeholder="Rechercher une opération par titre, référence ou secteur..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#B8860B] outline-none"
                  />
                  {projectSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setProjectSearchQuery('')}
                      aria-label="Effacer la recherche"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm">close</span>
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'Ouvert', 'Brouillon', 'Fermé'] as const).map((stFilter) => (
                    <button
                      key={stFilter}
                      type="button"
                      onClick={() => setProjectStatusFilter(stFilter)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                        projectStatusFilter === stFilter
                          ? 'admin-gold-cta shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {stFilter === 'all' ? 'Toutes' : stFilter}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {projects.length === 0 ? (
              <div className="p-8 sm:p-12 text-center bg-slate-50 border border-dashed border-slate-300 rounded-2xl space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center mx-auto">
                  <span className="material-symbols-outlined text-3xl">campaign</span>
                </div>
                <h4 className="text-sm font-bold text-slate-800">
                  Aucune opération de financement n&apos;est actuellement créée
                </h4>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Cliquez sur « Nouvelle Opération de Financement » ci-dessus pour saisir et publier un projet avec ses conditions de participation.
                </p>
                {hasPerm('manage_operations') && (
                  <button
                    type="button"
                    onClick={() => setIsAddProjectOpen(true)}
                    className="px-4 py-2 rounded-xl admin-gold-cta text-[#3B2600] font-semibold text-xs cursor-pointer shadow-2xs"
                  >
                    + Saisir et Publier la Première Opération
                  </button>
                )}
              </div>
            ) : (() => {
              const qProj = projectSearchQuery.trim().toLowerCase();
              const filteredProjects = projects.filter((proj) => {
                const isPub = proj.isPublished !== false;
                const currentStatus = proj.offerStatus || (isPub ? 'Ouvert' : 'Brouillon');
                if (projectStatusFilter !== 'all' && currentStatus !== projectStatusFilter) return false;
                if (!qProj) return true;
                return [proj.title, proj.ref, proj.category, proj.sector]
                  .filter(Boolean)
                  .some((v) => String(v).toLowerCase().includes(qProj));
              });
              if (filteredProjects.length === 0) {
                return (
                  <div className="p-8 text-center rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 space-y-2">
                    <p>Aucune opération ne correspond aux filtres sélectionnés.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setProjectSearchQuery('');
                        setProjectStatusFilter('all');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-[#8A6304] font-semibold cursor-pointer"
                    >
                      Réinitialiser les filtres
                    </button>
                  </div>
                );
              }
              return (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {filteredProjects.map((proj) => {
                const isPub = proj.isPublished !== false;
                const percent = Math.min(100, Math.round((proj.collectedAmount / proj.targetAmount) * 100));
                const currentStatus = proj.offerStatus || (isPub ? 'Ouvert' : 'Brouillon');
                return (
                  <div
                    key={proj.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between space-y-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 flex-wrap mb-1">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="text-[10px] font-bold text-[#7A5403] bg-[#F5E8C3] px-1.5 py-0.2 rounded">
                            {proj.category}
                          </span>
                          {renderPublicationBadge(proj)}
                        </div>
                        <span
                          className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                            currentStatus === 'Ouvert'
                              ? 'bg-emerald-100 text-emerald-800'
                              : currentStatus === 'Suspendu'
                              ? 'bg-amber-100 text-amber-800'
                              : currentStatus === 'Fermé'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          ● {currentStatus.toUpperCase()}
                        </span>
                      </div>
                      <h4 className="font-syne text-xs font-bold text-slate-900 line-clamp-2">
                        {proj.title}
                      </h4>

                      {/* Données financières confidentielles (visibles uniquement par l'admin) */}
                      <div className="mt-2 p-2 bg-white rounded-lg border border-slate-200 space-y-1">
                        <div className="flex justify-between text-[11px] text-slate-600 tabular-nums">
                          <span>Objectif total :</span>
                          <strong className="text-slate-900">{Number(proj.targetAmount || 0).toLocaleString('fr-FR')} FCFA</strong>
                        </div>
                        <div className="flex justify-between text-[11px] text-emerald-700 font-bold tabular-nums">
                          <span>Total collecté :</span>
                          <span>{Number(proj.collectedAmount || 0).toLocaleString('fr-FR')} FCFA ({percent}%)</span>
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-400 tabular-nums">
                          <span>Restant à collecter :</span>
                          <span>{Math.max(0, Number(proj.targetAmount || 0) - Number(proj.collectedAmount || 0)).toLocaleString('fr-FR')} FCFA</span>
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-600 tabular-nums">
                          <span>Prix / part :</span>
                          <strong>{(proj.sharePrice || proj.offers?.[0]?.sharePrice || 0).toLocaleString('fr-FR')} FCFA</strong>
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-600 tabular-nums">
                          <span>Parts restantes :</span>
                          <strong>{Math.max(0, (proj.availableShares || 0) - (proj.subscribedShares || 0)).toLocaleString('fr-FR')}</strong>
                        </div>
                        <div className="flex items-center justify-between pt-1 text-[10px]">
                          <span className="text-slate-600">Clause contrat :</span>
                          {proj.contractClauseText?.trim() || proj.contractClausePdfUrl?.trim() ? (
                            <span className="font-bold text-emerald-700">✓ Clause définie</span>
                          ) : (
                            <span className="font-bold text-red-700">⚠ Clause manquante</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {hasPerm('manage_operations') && (
                      <div className="pt-2 border-t border-slate-200 space-y-1.5">
                        {editingOperation?.id === proj.id ? (
                          <form
                            className="space-y-2"
                            onSubmit={async (event) => {
                              event.preventDefault();
                              if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                                setEditingOperation({
                                  ...editingOperation,
                                  error: 'Mode hors ligne : la mise à jour d’une opération nécessite une connexion Internet.'
                                });
                                return;
                              }
                              const targetErr = validatePublishTargets({
                                mobile: editingOperation.publishMobile,
                                website: editingOperation.publishWebsite
                              });
                              if (targetErr) {
                                setEditingOperation({ ...editingOperation, error: targetErr });
                                return;
                              }
                              const price = Number(editingOperation.sharePrice);
                              const availableShares = Number(editingOperation.availableShares);
                              if (!Number.isSafeInteger(price) || price < 1 || !Number.isSafeInteger(availableShares) || availableShares < 1) {
                                setEditingOperation({
                                  ...editingOperation,
                                  error: 'Le prix et le nombre de parts doivent être des entiers positifs.'
                                });
                                return;
                              }
                              const clauseText = editingOperation.contractClauseText.trim();
                              const clausePdfUrl = editingOperation.contractClausePdfUrl.trim();
                              if (!clauseText && !clausePdfUrl) {
                                setEditingOperation({
                                  ...editingOperation,
                                  error: "La clause du contrat d'investissement (texte ou PDF) est obligatoire."
                                });
                                return;
                              }
                              const editLengthCheck = validateOperationFieldLengths({
                                title: proj.title,
                                description: proj.description,
                                objective: proj.objective,
                                yield: proj.yield,
                                duration: proj.duration,
                                distribution: proj.distribution,
                                contractClauseText: clauseText,
                                contractClausePdfName: editingOperation.contractClausePdfName.trim()
                              });
                              if (!editLengthCheck.isValid) {
                                setEditingOperation({
                                  ...editingOperation,
                                  error: editLengthCheck.error || "Certains champs de l'opération dépassent la longueur autorisée."
                                });
                                return;
                              }
                              const selectedTargets: PublishDestinationSelection = {
                                mobile: editingOperation.publishMobile,
                                website: editingOperation.publishWebsite
                              };
                              setEditingOperation((prev) => (prev ? { ...prev, saving: true, error: null } : prev));
                              try {
                                await Promise.resolve(
                                  onUpdateProject(
                                    {
                                      ...proj,
                                      sharePrice: price,
                                      availableShares,
                                      contractClauseText: clauseText,
                                      contractClausePdfUrl: clausePdfUrl,
                                      contractClausePdfName: editingOperation.contractClausePdfName.trim(),
                                      contractClauseUpdatedAt: new Date().toISOString(),
                                      publishedOnMobile: selectedTargets.mobile,
                                      publishedOnWebsite: selectedTargets.website,
                                      offers: proj.offers?.map((offer) => ({
                                        ...offer,
                                        sharePrice: price,
                                        contractClauseText: clauseText,
                                        contractClausePdfUrl: clausePdfUrl,
                                        contractClausePdfName: editingOperation.contractClausePdfName.trim()
                                      }))
                                    },
                                    selectedTargets
                                  )
                                );
                                setEditingOperation(null);
                              } catch (err) {
                                setEditingOperation((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        saving: false,
                                        error:
                                          err instanceof Error
                                            ? err.message
                                            : "Erreur lors de la mise à jour de l'opération."
                                      }
                                    : prev
                                );
                              }
                            }}
                          >
                            <div className="grid grid-cols-2 gap-2">
                              <label className="text-[10px] font-bold text-slate-600">
                                Prix unitaire (FCFA)
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  required
                                  value={editingOperation.sharePrice}
                                  onChange={(event) => setEditingOperation({ ...editingOperation, sharePrice: event.target.value, error: null })}
                                  className="mt-1 w-full rounded border border-slate-300 p-1.5 text-xs bg-white tabular-nums"
                                />
                              </label>
                              <label className="text-[10px] font-bold text-slate-600">
                                Parts totales
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  required
                                  value={editingOperation.availableShares}
                                  onChange={(event) => setEditingOperation({ ...editingOperation, availableShares: event.target.value, error: null })}
                                  className="mt-1 w-full rounded border border-slate-300 p-1.5 text-xs bg-white tabular-nums"
                                />
                              </label>
                            </div>
                            <label className="text-[10px] font-bold text-slate-600 block">
                              Clause du contrat d&apos;investissement *
                              <textarea
                                rows={3}
                                maxLength={OPERATION_FIELD_LIMITS.contractClauseText}
                                value={editingOperation.contractClauseText}
                                onChange={(event) => setEditingOperation({ ...editingOperation, contractClauseText: event.target.value, error: null })}
                                placeholder="Texte intégral de la clause d'investissement..."
                                className="mt-1 w-full rounded border border-slate-300 p-1.5 text-xs bg-white font-normal"
                              />
                            </label>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <label className="px-2 py-1 rounded border border-[#E5D29A] bg-[#FBF7EC] hover:bg-[#EFE0B4] text-[#7A5403] text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1">
                                <span className="material-symbols-outlined text-xs">upload_file</span>
                                <span>{editingOperation.uploadingPdf ? 'Import...' : editingOperation.contractClausePdfUrl ? 'Remplacer PDF' : 'Joindre PDF'}</span>
                                <input
                                  type="file"
                                  accept="application/pdf,.pdf"
                                  disabled={editingOperation.uploadingPdf}
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (!file) return;
                                    setEditingOperation((prev) => (prev ? { ...prev, uploadingPdf: true, error: null } : prev));
                                    try {
                                      const uploaded = await uploadClausePdfFile(file);
                                      setEditingOperation((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              uploadingPdf: false,
                                              contractClausePdfUrl: uploaded.url,
                                              contractClausePdfName: uploaded.name
                                            }
                                          : prev
                                      );
                                    } catch (err) {
                                      setEditingOperation((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              uploadingPdf: false,
                                              error: err instanceof Error ? err.message : 'Échec du téléversement PDF.'
                                            }
                                          : prev
                                      );
                                    }
                                  }}
                                  className="hidden"
                                />
                              </label>
                              {editingOperation.contractClausePdfUrl && (
                                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                  <span className="max-w-[120px] truncate">{editingOperation.contractClausePdfName || 'clause.pdf'}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingOperation((prev) =>
                                        prev ? { ...prev, contractClausePdfUrl: '', contractClausePdfName: '' } : prev
                                      )
                                    }
                                    className="text-red-600 font-bold cursor-pointer"
                                  >
                                    ×
                                  </button>
                                </span>
                              )}
                            </div>

                            <div className="p-2.5 rounded-lg bg-white border border-[#E5D29A] space-y-1.5">
                              <span className="text-[10px] font-bold text-slate-800 block">
                                Destination de publication *
                              </span>
                              <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-800 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editingOperation.publishMobile}
                                  onChange={(event) =>
                                    setEditingOperation((prev) =>
                                      prev ? { ...prev, publishMobile: event.target.checked, error: null } : prev
                                    )
                                  }
                                  className="rounded text-[#8A6304] focus:ring-0"
                                />
                                <span>Application mobile</span>
                              </label>
                              <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-800 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editingOperation.publishWebsite}
                                  onChange={(event) =>
                                    setEditingOperation((prev) =>
                                      prev ? { ...prev, publishWebsite: event.target.checked, error: null } : prev
                                    )
                                  }
                                  className="rounded text-[#8A6304] focus:ring-0"
                                />
                                <span>Site officiel (siteSupabase)</span>
                              </label>
                            </div>

                            {editingOperation.error && (
                              <p role="alert" className="text-[10px] font-semibold text-red-700">
                                {editingOperation.error}
                              </p>
                            )}
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="submit"
                                disabled={editingOperation.uploadingPdf || editingOperation.saving}
                                className="rounded-lg admin-gold-cta px-2 py-1.5 text-[10px] font-semibold text-[#3B2600] cursor-pointer disabled:opacity-50"
                              >
                                {editingOperation.saving ? 'Enregistrement…' : 'Enregistrer'}
                              </button>
                              <button
                                type="button"
                                disabled={editingOperation.saving}
                                onClick={() => setEditingOperation(null)}
                                className="rounded-lg border border-slate-300 px-2 py-1.5 text-[10px] font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                              >
                                Annuler
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const dest = getPublicationDestinations(proj);
                              setEditingOperation({
                                id: proj.id,
                                sharePrice: String(proj.sharePrice || proj.offers?.[0]?.sharePrice || ''),
                                availableShares: String(proj.availableShares || ''),
                                contractClauseText: proj.contractClauseText || '',
                                contractClausePdfUrl: proj.contractClausePdfUrl || '',
                                contractClausePdfName: proj.contractClausePdfName || '',
                                publishMobile: dest.mobile,
                                publishWebsite: dest.website,
                                error: null
                              });
                            }}
                            className="w-full rounded-lg border border-[#E5D29A] bg-[#FBF7EC] px-2 py-1.5 text-[10px] font-semibold text-[#7A5403] hover:bg-[#EFE0B4] cursor-pointer"
                          >
                            Modifier offre &amp; clause
                          </button>
                        )}
                        <span className="text-[10px] font-bold text-slate-600 block">Changer l&apos;état de l&apos;offre :</span>
                        <div className="grid grid-cols-4 gap-1 text-[10px]">
                          {(['Brouillon', 'Ouvert', 'Suspendu', 'Fermé'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={async () => {
                                if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                                  alert('Mode hors ligne : la mise à jour du statut nécessite une connexion Internet.');
                                  return;
                                }
                                if (st === 'Ouvert' && !proj.contractClauseText?.trim() && !proj.contractClausePdfUrl?.trim()) {
                                  alert("Impossible d'ouvrir cette opération aux investisseurs sans clause du contrat d'investissement (texte ou PDF). Cliquez sur « Modifier offre & clause » pour l'ajouter.");
                                  return;
                                }
                                if (st === 'Fermé') {
                                  if (!confirm(`Confirmez-vous la fermeture définitive de l'offre "${proj.title}" ?\nAucune nouvelle souscription ne sera acceptée.`)) {
                                    return;
                                  }
                                }
                                const updated = {
                                  ...proj,
                                  offerStatus: st,
                                  isPublished: st === 'Ouvert' || st === 'Suspendu' || st === 'Fermé'
                                };
                                try {
                                  await Promise.resolve(onUpdateProject(updated, getPublicationDestinations(proj)));
                                  onAddAuditLog({
                                    author: currentAdminName,
                                    date: new Date().toLocaleString('fr-FR'),
                                    actionType: 'update_offer_status',
                                    description: `Passage de l'offre "${proj.title}" au statut ${st} [${getPublicationBadge(proj).label}]`,
                                    entityType: 'subscription'
                                  });
                                } catch (err) {
                                  alert(
                                    err instanceof Error
                                      ? err.message
                                      : "Erreur réseau lors du changement de statut de l'opération."
                                  );
                                }
                              }}
                              className={`py-1 rounded font-semibold cursor-pointer transition-colors ${
                                currentStatus === st
                                  ? 'admin-gold-cta'
                                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                        {onDeleteProject && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                                alert('Mode hors ligne : la suppression d’une opération nécessite une connexion Internet.');
                                return;
                              }
                              const dest = getPublicationDestinations(proj);
                              setDeleteEntityModal({
                                isOpen: true,
                                title: 'Supprimer cette opération d’investissement ?',
                                itemName: proj.title,
                                itemMeta: proj.ref,
                                badgeLabel: getPublicationBadge(proj).label,
                                deleteMobile: dest.mobile,
                                deleteWebsite: dest.website,
                                error: null,
                                busy: false,
                                onConfirm: async (targets) => {
                                  const ok = await Promise.resolve(onDeleteProject(proj.id, targets));
                                  if (ok !== false) {
                                    const targetLabel = getPublicationBadge({
                                      publishedOnMobile: targets.mobile,
                                      publishedOnWebsite: targets.website
                                    }).label;
                                    onAddAuditLog({
                                      author: currentAdminName,
                                      date: new Date().toLocaleString('fr-FR'),
                                      actionType: 'delete_project',
                                      description: `Suppression du projet d'investissement "${proj.title}" (${proj.id}) [${targetLabel}]`,
                                      entityType: 'subscription'
                                    });
                                  }
                                }
                              });
                            }}
                            className="w-full mt-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-600 font-bold text-[10px] cursor-pointer flex items-center justify-center gap-1 transition-colors"
                            title="Supprimer ce projet"
                          >
                            <span className="material-symbols-outlined text-xs">delete</span>
                            <span>Supprimer cette Opération</span>
                          </button>
                        )}
                      </div>
                    )}
                    {!hasPerm('manage_operations') &&
                      hasPerm('manage_profit_distributions') &&
                      currentStatus !== 'Fermé' && (
                        <div className="pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            disabled={Boolean(closingOperationIds[proj.id])}
                            onClick={async () => {
                              if (closingOperationIds[proj.id]) return;
                              if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                                alert('Mode hors ligne : la clôture d’une opération nécessite une connexion Internet.');
                                return;
                              }
                              if (
                                !confirm(
                                  `Confirmez-vous la clôture définitive de l'opération "${proj.title}" ?\nAucune nouvelle souscription ne sera acceptée.`
                                )
                              ) {
                                return;
                              }
                              setClosingOperationIds((prev) => ({ ...prev, [proj.id]: true }));
                              try {
                                await adminApiFetch(
                                  `/api/admin/operations/${encodeURIComponent(proj.id)}/status`,
                                  {
                                    method: 'PATCH',
                                    body: { offerStatus: 'Fermé', isPublished: true }
                                  }
                                );
                                onAddAuditLog({
                                  author: currentAdminName,
                                  date: new Date().toLocaleString('fr-FR'),
                                  actionType: 'update_offer_status',
                                  description: `Clôture de l'opération "${proj.title}" (${proj.id})`,
                                  entityType: 'subscription'
                                });
                              } catch (err) {
                                alert(
                                  err instanceof AdminApiError
                                    ? err.message
                                    : "Erreur réseau lors de la clôture de l'opération."
                                );
                              } finally {
                                setClosingOperationIds((prev) => ({ ...prev, [proj.id]: false }));
                              }
                            }}
                            className="w-full py-1.5 rounded-lg border border-[#E5D29A] bg-[#FBF7EC] hover:bg-[#EFE0B4] text-[#7A5403] font-semibold text-[11px] cursor-pointer flex items-center justify-center gap-1 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <span className="material-symbols-outlined text-xs">lock</span>
                            <span>
                              {closingOperationIds[proj.id] ? 'Clôture…' : "Clôturer l'opération"}
                            </span>
                          </button>
                        </div>
                      )}
                  </div>
                );
              })}
            </div>
              );
            })()}
        </div>

        {/* SECTION 2: LISTE DES DEMANDES DE SOUSCRIPTION */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-800">
              <span>Demandes de Souscriptions Enregistrées ({syncedSubscriptions.length})</span>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={siteGestionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-1 rounded-lg admin-gold-cta text-[#3B2600] text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-xs">open_in_new</span>
                  <span>Ouvrir /gestion</span>
                </a>
                {isPrincipal && subscriptions.length > 0 && onPurgeTestData && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmModal({
                        isOpen: true,
                        title: 'Purger toutes les souscriptions ?',
                        message: 'Purger toutes les demandes de souscription et de trésorerie enregistrées en base de données ?',
                        onConfirm: async () => {
                          const ok = await Promise.resolve(onPurgeTestData('requests'));
                          if (ok !== false) {
                            onAddAuditLog({
                              author: currentAdminName,
                              date: new Date().toLocaleString('fr-FR'),
                              actionType: 'purge_requests',
                              description: 'Purge complète des demandes de souscription',
                              entityType: 'subscription'
                            });
                          }
                          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                        }
                      });
                    }}
                    className="text-[10px] text-red-600 hover:underline font-bold cursor-pointer"
                  >
                    Purger
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {syncedSubscriptions.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Aucune souscription enregistrée pour le moment.
                </div>
              ) : (
                syncedSubscriptions.map((sub) => {
                  const processedOnGestionWeb = isProcessedViaGestionWeb(sub);
                  return (
                  <div key={sub.id} className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-xs">{sub.investorName}</span>
                        <span className="text-[10px] font-mono text-slate-500">{sub.id}</span>
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                            sub.status === 'paid_and_issued' || sub.status === 'approved_pending_payment'
                              ? 'bg-emerald-100 text-emerald-800'
                              : sub.status === 'rejected'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {sub.status === 'paid_and_issued'
                            ? 'PAYÉE & ENREGISTRÉE'
                            : sub.status === 'approved_pending_payment'
                            ? 'ACCORD MAÎTRE DONNÉ'
                            : sub.status === 'rejected'
                            ? 'REJETÉE'
                            : 'EN ATTENTE VALIDATION'}
                        </span>
                        {processedOnGestionWeb && (
                          <span className="px-2 py-0.5 rounded bg-[#FBF7EC] border border-[#D4AF37] text-[#7A5403] text-[10px] font-bold inline-flex items-center gap-1">
                            <span className="material-symbols-outlined text-[12px]">verified</span>
                            <span>
                              Source : gestion_web{sub.validatedBy ? ` · ${sub.validatedBy}` : ''}{sub.validatedAt ? ` · ${sub.validatedAt}` : ''}
                            </span>
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {sub.shares} actions • Total : {Number(sub.totalAmount || 0).toLocaleString('fr-FR')} FCFA • {sub.investorEmail} • {sub.investorPhone}
                      </div>
                    </div>

                    {(hasPerm('manage_subscriptions') || hasPerm('approve_investments_payments')) && (
                      <div className="flex flex-wrap items-center gap-2">
                        {processedOnGestionWeb && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
                            <span className="material-symbols-outlined text-xs">lock</span>
                            <span>Validé sur /gestion</span>
                          </span>
                        )}
                        {!processedOnGestionWeb && sub.status === 'pending_admin' && (
                          <>
                            <button
                              type="button"
                              disabled={Boolean(processingSubIds[sub.id])}
                              onClick={async () => {
                                if (processingSubIds[sub.id]) return;
                                setProcessingSubIds((prev) => ({ ...prev, [sub.id]: true }));
                                try {
                                  await Promise.resolve(onApproveSubscription(sub.id));
                                } finally {
                                  setProcessingSubIds((prev) => ({ ...prev, [sub.id]: false }));
                                }
                              }}
                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {processingSubIds[sub.id] ? 'Traitement…' : 'Approuver'}
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(processingSubIds[sub.id])}
                              onClick={async () => {
                                if (processingSubIds[sub.id]) return;
                                setProcessingSubIds((prev) => ({ ...prev, [sub.id]: true }));
                                try {
                                  await Promise.resolve(onRejectSubscription(sub.id));
                                } finally {
                                  setProcessingSubIds((prev) => ({ ...prev, [sub.id]: false }));
                                }
                              }}
                              className="px-2 py-1 rounded bg-red-50 text-red-600 font-semibold text-[11px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              Rejeter
                            </button>
                          </>
                        )}
                        {!processedOnGestionWeb && sub.status === 'approved_pending_payment' && (
                          <button
                            type="button"
                            disabled={Boolean(processingSubIds[sub.id])}
                            onClick={async () => {
                              if (processingSubIds[sub.id]) return;
                              setProcessingSubIds((prev) => ({ ...prev, [sub.id]: true }));
                              try {
                                await Promise.resolve(onForceValidateSubscription(sub.id));
                              } finally {
                                setProcessingSubIds((prev) => ({ ...prev, [sub.id]: false }));
                              }
                            }}
                            className="px-2.5 py-1 rounded admin-gold-cta text-[#3B2600] font-semibold text-[11px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            title="Confirmer la réception effective des fonds et valider officiellement"
                          >
                            {processingSubIds[sub.id] ? 'Validation…' : 'Valider le Paiement Reçu'}
                          </button>
                        )}
                        {hasPerm('manage_subscriptions') && onDeleteSubscription && (
                          <button
                            type="button"
                            disabled={Boolean(processingSubIds[sub.id])}
                            onClick={() => {
                              if (processingSubIds[sub.id]) return;
                              setConfirmModal({
                                isOpen: true,
                                title: 'Supprimer cette souscription ?',
                                message: `Confirmez-vous la suppression de la souscription ${sub.id} pour ${sub.investorName} ?`,
                                onConfirm: async () => {
                                  setProcessingSubIds((prev) => ({ ...prev, [sub.id]: true }));
                                  try {
                                    const ok = await Promise.resolve(onDeleteSubscription(sub.id));
                                    if (ok !== false) {
                                      onAddAuditLog({
                                        author: currentAdminName,
                                        date: new Date().toLocaleString('fr-FR'),
                                        actionType: 'delete_subscription',
                                        description: `Suppression de la souscription ${sub.id} pour ${sub.investorName}`,
                                        entityType: 'subscription'
                                      });
                                    }
                                  } finally {
                                    setProcessingSubIds((prev) => ({ ...prev, [sub.id]: false }));
                                    setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                                  }
                                }
                              });
                            }}
                            className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 font-bold text-[11px] cursor-pointer flex items-center gap-0.5 disabled:opacity-50"
                            title="Supprimer définitivement cette demande"
                          >
                            <span className="material-symbols-outlined text-xs">delete</span>
                            <span>Supprimer</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  );
                })
              )}
            </div>
          </div>

          {/* SECTION 3: HISTORIQUE DES PARTAGES DE BÉNÉFICES */}
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs overflow-hidden">
            <div className="p-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-800">
              <span className="flex items-center gap-1.5 tabular-nums">
                <span className="material-symbols-outlined text-emerald-700 text-sm">receipt_long</span>
                <span>Historique des Partages de Bénéfices Effectués ({profitDistributions.length})</span>
              </span>
              <span className="text-[11px] text-slate-500 font-normal">
                Montants versés directement aux associés admissibles
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {profitDistributions.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Aucun partage de bénéfice enregistré.
                </div>
              ) : (
                profitDistributions.map((dist) => (
                  <div
                    key={dist.id}
                    className="p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-xs">{dist.reference}</span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403]">
                          {dist.sector}
                        </span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#FBF7EC] border border-[#D4AF37]/60 text-[#6E4D02]">
                          {dist.distributionMode === 'egalitaire_manuel' ? 'Égalitaire manuel' : 'Prorata parts'}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">{dist.period}</span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          {dist.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1 flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                        <span>
                          Associés :{' '}
                          <strong className="text-emerald-700">
                            {Number(dist.investorsShareTotal || 0).toLocaleString('fr-FR')} FCFA
                          </strong>
                          {typeof dist.investorsPercent === 'number' ? ` (${dist.investorsPercent}%)` : ''}
                        </span>
                        <span>•</span>
                        <span>
                          Gestion :{' '}
                          <strong>{Number(dist.companyShare || 0).toLocaleString('fr-FR')} FCFA</strong>
                          {typeof dist.companyPercent === 'number' ? ` (${dist.companyPercent}%)` : ''}
                        </span>
                        {(dist.promoBonusAmount || 0) > 0 && (
                          <>
                            <span>•</span>
                            <span>
                              Prime promo :{' '}
                              <strong>{Number(dist.promoBonusAmount || 0).toLocaleString('fr-FR')} FCFA</strong>
                              {typeof dist.promoBonusPercent === 'number' ? ` (${dist.promoBonusPercent}%)` : ''}
                            </span>
                          </>
                        )}
                        <span>•</span>
                        <span>
                          {dist.eligibleCount} associés{typeof dist.totalShares === 'number' && dist.totalShares > 0 ? ` / ${dist.totalShares} parts` : ''} :{' '}
                          <strong className="text-emerald-800">
                            {dist.distributionMode === 'egalitaire_manuel'
                              ? `${Number(dist.individualAmount || 0).toLocaleString('fr-FR')} FCFA/personne`
                              : `moy. ${Number(dist.individualAmount || 0).toLocaleString('fr-FR')} FCFA`}
                          </strong>
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Publié le {dist.publishedAt} par {dist.validatedBy || 'Super-Admin'} • Note : {dist.notes}
                      </div>
                    </div>

                    {(hasPerm('manage_subscriptions') || hasPerm('manage_profit_distributions')) && onDeleteProfitDistribution && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmModal({
                            isOpen: true,
                            title: 'Supprimer ce partage de dividende ?',
                            message: `Confirmez-vous la suppression du partage de dividende ${dist.reference} (${dist.period}) ?`,
                            onConfirm: async () => {
                              const ok = await Promise.resolve(onDeleteProfitDistribution(dist.id));
                              if (ok !== false) {
                                onAddAuditLog({
                                  author: currentAdminName,
                                  date: new Date().toLocaleString('fr-FR'),
                                  actionType: 'delete_profit_distribution',
                                  description: `Suppression de la distribution de dividende ${dist.reference} (${dist.period})`,
                                  entityType: 'wallet'
                                });
                              }
                              setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                            }
                          });
                        }}
                        className="px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-600 font-bold text-[11px] cursor-pointer flex items-center gap-1 shrink-0"
                        title="Supprimer cette opération de dividende"
                      >
                        <span className="material-symbols-outlined text-xs">delete</span>
                        <span>Supprimer</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* SECTION 4: ACTIVITÉS & RÉALISATIONS DES INVESTISSEURS */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-base">verified</span>
                  </span>
                  <span className="tabular-nums">Activités de l&apos;Entreprise &amp; Photos de Réussite ({investorActivities.length})</span>
                </h3>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Affiché dans l&apos;onglet &quot;Activités&quot; de l&apos;espace investisseur. L&apos;administrateur gère et peut tout supprimer.
                </span>
              </div>
              {hasPerm('manage_content') && (
                <button
                  type="button"
                  onClick={() => setIsAddActivityOpen(!isAddActivityOpen)}
                  className="px-3.5 py-1.5 rounded-xl admin-gold-cta text-[#3B2600] font-semibold text-xs flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap transition-colors"
                >
                  <span className="material-symbols-outlined text-sm">{isAddActivityOpen ? 'close' : 'add'}</span>
                  <span>{isAddActivityOpen ? 'Fermer' : 'Nouvelle Activité'}</span>
                </button>
              )}
            </div>

            {/* Formulaire ajout activité */}
            {hasPerm('manage_content') && isAddActivityOpen && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                    setActivityFormError('Mode hors ligne : la publication d’une activité nécessite une connexion Internet.');
                    return;
                  }
                  const targetErr = validatePublishTargets({
                    mobile: activityPublishMobile,
                    website: activityPublishWebsite
                  });
                  if (targetErr) {
                    setActivityFormError(targetErr);
                    return;
                  }
                  if (!newActivityTitle.trim() || !newActivityDesc.trim()) return;
                  setActivityFormError(null);
                  const selectedTargets: PublishDestinationSelection = {
                    mobile: activityPublishMobile,
                    website: activityPublishWebsite
                  };
                  const newAct: InvestorActivity = {
                    id: `act-${Date.now()}`,
                    title: newActivityTitle.trim(),
                    description: newActivityDesc.trim(),
                    sector: newActivitySector,
                    badge: newActivityBadge,
                    imageUrl: newActivityImage.trim() || undefined,
                    date: newActivityDate.trim() || 'Octobre 2026',
                    publishedOnMobile: selectedTargets.mobile,
                    publishedOnWebsite: selectedTargets.website
                  };
                  setIsSavingActivity(true);
                  try {
                    if (onAddInvestorActivity) {
                      await Promise.resolve(onAddInvestorActivity(newAct, selectedTargets));
                    }
                    onAddAuditLog({
                      author: currentAdminName,
                      date: new Date().toLocaleString('fr-FR'),
                      actionType: 'create_course',
                      description: `Ajout de l'activité investisseur "${newActivityTitle.trim()}" [${getPublicationBadge(newAct).label}]`,
                      entityType: 'subscription'
                    });
                    setNewActivityTitle('');
                    setNewActivityDesc('');
                    setNewActivityImage('');
                    setActivityPublishMobile(true);
                    setActivityPublishWebsite(false);
                    setActivityFormError(null);
                    setIsAddActivityOpen(false);
                  } catch (err) {
                    setActivityFormError(
                      err instanceof Error ? err.message : "Erreur lors de la publication de l'activité."
                    );
                  } finally {
                    setIsSavingActivity(false);
                  }
                }}
                className="p-4 rounded-xl bg-slate-50/70 border border-[#E5D29A] space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Titre de l&apos;Activité *</label>
                    <input
                      type="text"
                      required
                      value={newActivityTitle}
                      onChange={(e) => setNewActivityTitle(e.target.value)}
                      placeholder="Ex: Arrivée de la nouvelle ligne CMS"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 font-semibold outline-none focus:border-[#B8860B]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Secteur / Domaine</label>
                    <input
                      type="text"
                      value={newActivitySector}
                      onChange={(e) => setNewActivitySector(e.target.value)}
                      placeholder="Ex: Électronique & IoT"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Badge d&apos;État</label>
                    <input
                      type="text"
                      value={newActivityBadge}
                      onChange={(e) => setNewActivityBadge(e.target.value)}
                      placeholder="Ex: Production Active"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">URL Photo / Image (Optionnel)</label>
                    <input
                      type="text"
                      value={newActivityImage}
                      onChange={(e) => setNewActivityImage(e.target.value)}
                      placeholder="https://..."
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none font-mono focus:border-[#B8860B]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Période / Date</label>
                    <input
                      type="text"
                      value={newActivityDate}
                      onChange={(e) => setNewActivityDate(e.target.value)}
                      placeholder="Ex: Octobre 2026"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Description Détaillée *</label>
                  <textarea
                    required
                    rows={2}
                    value={newActivityDesc}
                    onChange={(e) => setNewActivityDesc(e.target.value)}
                    placeholder="Description de l'activité, bilan opérationnel..."
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                  />
                </div>

                {renderDestinationSelector({
                  mobile: activityPublishMobile,
                  website: activityPublishWebsite,
                  onChangeMobile: (checked) => {
                    setActivityPublishMobile(checked);
                    if (checked || activityPublishWebsite) setActivityFormError(null);
                  },
                  onChangeWebsite: (checked) => {
                    setActivityPublishWebsite(checked);
                    if (checked || activityPublishMobile) setActivityFormError(null);
                  },
                  error: activityFormError,
                  subtitle: 'Choisissez sur quelle(s) base(s) publier cette activité investisseur.'
                })}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isSavingActivity}
                    onClick={() => {
                      setIsAddActivityOpen(false);
                      setActivityFormError(null);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingActivity}
                    className="px-4 py-1.5 rounded-lg admin-gold-cta font-semibold text-[#3B2600] cursor-pointer shadow-2xs disabled:opacity-60"
                  >
                    {isSavingActivity ? 'Enregistrement…' : "Publier l'Activité"}
                  </button>
                </div>
              </form>
            )}

            {/* Liste des activités */}
            <div className="divide-y divide-slate-100">
              {investorActivities.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Aucune activité publiée. L&apos;espace investisseur reste vierge tant que l&apos;administrateur n&apos;a rien ajouté.
                </div>
              ) : (
                investorActivities.map((act) => (
                  <div key={act.id} className="p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-slate-50 transition-colors">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-xs">{act.title}</span>
                        {renderPublicationBadge(act)}
                        {act.badge && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403]">
                            {act.badge}
                          </span>
                        )}
                        {act.sector && (
                          <span className="text-[10px] font-mono text-slate-500">
                            {act.sector}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{act.description}</p>
                    </div>

                    {hasPerm('manage_content') && onDeleteInvestorActivity && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                            alert('Mode hors ligne : la suppression d’une activité nécessite une connexion Internet.');
                            return;
                          }
                          const dest = getPublicationDestinations(act);
                          setDeleteEntityModal({
                            isOpen: true,
                            title: 'Supprimer cette activité ?',
                            itemName: act.title,
                            itemMeta: act.sector || act.date,
                            badgeLabel: getPublicationBadge(act).label,
                            deleteMobile: dest.mobile,
                            deleteWebsite: dest.website,
                            error: null,
                            busy: false,
                            onConfirm: async (targets) => {
                              const ok = await Promise.resolve(onDeleteInvestorActivity(act.id, targets));
                              if (ok !== false) {
                                const targetLabel = getPublicationBadge({
                                  publishedOnMobile: targets.mobile,
                                  publishedOnWebsite: targets.website
                                }).label;
                                onAddAuditLog({
                                  author: currentAdminName,
                                  date: new Date().toLocaleString('fr-FR'),
                                  actionType: 'delete_course',
                                  description: `Suppression de l'activité investisseur "${act.title}" [${targetLabel}]`,
                                  entityType: 'subscription'
                                });
                              }
                            }
                          });
                        }}
                        className="px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-600 font-bold text-[11px] cursor-pointer flex items-center gap-1 shrink-0"
                      >
                        <span className="material-symbols-outlined text-xs">delete</span>
                        <span>Supprimer</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* SECTION 5: DOCUMENTS JURIDIQUES & FINANCIERS INVESTISSEURS */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-base">description</span>
                  </span>
                  <span className="tabular-nums">Documents &amp; Statuts Investisseurs ({investorDocuments.length})</span>
                </h3>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Documents juridiques et financiers téléchargeables par les investisseurs.
                </span>
              </div>
              {hasPerm('manage_content') && (
                <button
                  type="button"
                  onClick={() => setIsAddDocOpen(!isAddDocOpen)}
                  className="px-3.5 py-1.5 rounded-xl admin-gold-cta text-[#3B2600] font-semibold text-xs flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap transition-colors"
                >
                  <span className="material-symbols-outlined text-sm">{isAddDocOpen ? 'close' : 'add'}</span>
                  <span>{isAddDocOpen ? 'Fermer' : 'Nouveau Document'}</span>
                </button>
              )}
            </div>

            {/* Formulaire ajout document */}
            {hasPerm('manage_content') && isAddDocOpen && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                    setDocFormError('Mode hors ligne : la publication d’un document nécessite une connexion Internet.');
                    return;
                  }
                  const targetErr = validatePublishTargets({
                    mobile: docPublishMobile,
                    website: docPublishWebsite
                  });
                  if (targetErr) {
                    setDocFormError(targetErr);
                    return;
                  }
                  if (!newDocTitle.trim()) return;
                  setDocFormError(null);
                  const selectedTargets: PublishDestinationSelection = {
                    mobile: docPublishMobile,
                    website: docPublishWebsite
                  };
                  const newDoc: InvestorDocument = {
                    id: `doc-${Date.now()}`,
                    title: newDocTitle.trim(),
                    format: newDocFormat,
                    size: newDocSize.trim() || '1.0 Mo',
                    description: newDocDesc.trim() || undefined,
                    url: newDocUrl.trim() || undefined,
                    publishedOnMobile: selectedTargets.mobile,
                    publishedOnWebsite: selectedTargets.website
                  };
                  setIsSavingDoc(true);
                  try {
                    if (onAddInvestorDocument) {
                      await Promise.resolve(onAddInvestorDocument(newDoc, selectedTargets));
                    }
                    onAddAuditLog({
                      author: currentAdminName,
                      date: new Date().toLocaleString('fr-FR'),
                      actionType: 'create_course',
                      description: `Ajout du document investisseur "${newDocTitle.trim()}" [${getPublicationBadge(newDoc).label}]`,
                      entityType: 'subscription'
                    });
                    setNewDocTitle('');
                    setNewDocDesc('');
                    setNewDocUrl('');
                    setDocPublishMobile(true);
                    setDocPublishWebsite(false);
                    setDocFormError(null);
                    setIsAddDocOpen(false);
                  } catch (err) {
                    setDocFormError(
                      err instanceof Error ? err.message : "Erreur lors de l'enregistrement du document."
                    );
                  } finally {
                    setIsSavingDoc(false);
                  }
                }}
                className="p-4 rounded-xl bg-slate-50/70 border border-[#E5D29A] space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Titre du Document *</label>
                    <input
                      type="text"
                      required
                      value={newDocTitle}
                      onChange={(e) => setNewDocTitle(e.target.value)}
                      placeholder="Ex: Statuts Notariés RCCM ELECTRO-MEN SAS"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 font-semibold outline-none focus:border-[#B8860B]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Format</label>
                    <input
                      type="text"
                      value={newDocFormat}
                      onChange={(e) => setNewDocFormat(e.target.value)}
                      placeholder="Ex: PDF Juridique (Certifié)"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Taille du Fichier</label>
                    <input
                      type="text"
                      value={newDocSize}
                      onChange={(e) => setNewDocSize(e.target.value)}
                      placeholder="Ex: 2.4 Mo"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-[#B8860B]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Lien / URL du Fichier (Optionnel)</label>
                    <input
                      type="text"
                      value={newDocUrl}
                      onChange={(e) => setNewDocUrl(e.target.value)}
                      placeholder="https://... ou /assets/..."
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none font-mono focus:border-[#B8860B]"
                    />
                  </div>
                </div>

                {renderDestinationSelector({
                  mobile: docPublishMobile,
                  website: docPublishWebsite,
                  onChangeMobile: (checked) => {
                    setDocPublishMobile(checked);
                    if (checked || docPublishWebsite) setDocFormError(null);
                  },
                  onChangeWebsite: (checked) => {
                    setDocPublishWebsite(checked);
                    if (checked || docPublishMobile) setDocFormError(null);
                  },
                  error: docFormError,
                  subtitle: 'Choisissez sur quelle(s) base(s) publier ce document investisseur.'
                })}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isSavingDoc}
                    onClick={() => {
                      setIsAddDocOpen(false);
                      setDocFormError(null);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingDoc}
                    className="px-4 py-1.5 rounded-lg admin-gold-cta font-semibold text-[#3B2600] cursor-pointer shadow-2xs disabled:opacity-60"
                  >
                    {isSavingDoc ? 'Enregistrement…' : 'Enregistrer le Document'}
                  </button>
                </div>
              </form>
            )}

            {/* Liste des documents */}
            <div className="divide-y divide-slate-100">
              {investorDocuments.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Aucun document publié pour le moment.
                </div>
              ) : (
                investorDocuments.map((doc) => (
                  <div key={doc.id} className="p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-slate-50 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-lg">picture_as_pdf</span>
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-xs">{doc.title}</span>
                          {renderPublicationBadge(doc)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {doc.format} • {doc.size}
                        </div>
                      </div>
                    </div>

                    {hasPerm('manage_content') && onDeleteInvestorDocument && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                            alert('Mode hors ligne : la suppression d’un document nécessite une connexion Internet.');
                            return;
                          }
                          const dest = getPublicationDestinations(doc);
                          setDeleteEntityModal({
                            isOpen: true,
                            title: 'Supprimer ce document ?',
                            itemName: doc.title,
                            itemMeta: `${doc.format || 'PDF'} • ${doc.size || ''}`,
                            badgeLabel: getPublicationBadge(doc).label,
                            deleteMobile: dest.mobile,
                            deleteWebsite: dest.website,
                            error: null,
                            busy: false,
                            onConfirm: async (targets) => {
                              const ok = await Promise.resolve(onDeleteInvestorDocument(doc.id, targets));
                              if (ok !== false) {
                                const targetLabel = getPublicationBadge({
                                  publishedOnMobile: targets.mobile,
                                  publishedOnWebsite: targets.website
                                }).label;
                                onAddAuditLog({
                                  author: currentAdminName,
                                  date: new Date().toLocaleString('fr-FR'),
                                  actionType: 'delete_course',
                                  description: `Suppression du document investisseur "${doc.title}" [${targetLabel}]`,
                                  entityType: 'subscription'
                                });
                              }
                            }
                          });
                        }}
                        className="px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-600 font-bold text-[11px] cursor-pointer flex items-center gap-1 shrink-0"
                      >
                        <span className="material-symbols-outlined text-xs">delete</span>
                        <span>Supprimer</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE DISTRIBUTION DIRECTE DES DIVIDENDES AUX INVESTISSEURS */}
      {isDistributeModalOpen && (hasPerm('manage_subscriptions') || hasPerm('manage_profit_distributions')) && (
        <div className="fixed inset-0 z-50 bg-[#2C2410]/25 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-fadeIn overflow-y-auto">
          <div className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[95vh] flex flex-col">
            {/* Header */}
            <div className="px-5 py-4 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-xl">account_balance_wallet</span>
                </div>
                <div>
                  <h3 className="font-syne font-bold text-sm sm:text-base text-slate-900 leading-tight">
                    Distribution Directe des Dividendes aux Associés
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Ciblage strict par Boutique &amp; Opération (vérification serveur atomique)
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={isDistributingProfit}
                onClick={() => setIsDistributeModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            </div>

            {(() => {
              const sectorOperations = projects.filter((p) => (p.sector || p.category) === distSector);
              const selectedOp = sectorOperations.find((p) => p.id === distOperationId) || sectorOperations[0];
              const resolvedOpId = selectedOp?.id || '';
              const resolvedOpTitle = selectedOp?.title || '';

              const confirmedSubInvestorIds = new Set<string>();
              const confirmedSubInvestorEmails = new Set<string>();
              if (resolvedOpId) {
                for (const s of subscriptions) {
                  if (
                    s.operationId === resolvedOpId &&
                    (s.status === 'paid_and_issued' || s.status === 'approved_pending_payment')
                  ) {
                    if (s.investorId) confirmedSubInvestorIds.add(s.investorId);
                    if (s.investorEmail) confirmedSubInvestorEmails.add(s.investorEmail.trim().toLowerCase());
                  }
                }
              }

              const eligibleInvestors = resolvedOpId
                ? registeredInvestors.filter((inv) => {
                    if (inv.status !== 'approuve') return false;
                    const hasMatchingAllocation =
                      Array.isArray(inv.shareAllocations) &&
                      inv.shareAllocations.some(
                        (alloc) => alloc.sector === distSector && alloc.operationId === resolvedOpId && (alloc.shares || 0) > 0
                      );
                    const hasMatchingSubscription =
                      confirmedSubInvestorIds.has(inv.id) ||
                      confirmedSubInvestorEmails.has(inv.email.trim().toLowerCase());
                    return hasMatchingAllocation || hasMatchingSubscription;
                  })
                : [];

              const eligibleWithShares = eligibleInvestors.map((inv) => {
                const allocShares = Array.isArray(inv.shareAllocations)
                  ? inv.shareAllocations
                      .filter((alloc) => alloc.sector === distSector && alloc.operationId === resolvedOpId && (alloc.shares || 0) > 0)
                      .reduce((sum, alloc) => sum + Math.max(0, Math.trunc(Number(alloc.shares) || 0)), 0)
                  : 0;
                const subShares = allocShares > 0
                  ? allocShares
                  : subscriptions
                      .filter(
                        (s) =>
                          s.operationId === resolvedOpId &&
                          (s.status === 'paid_and_issued' || s.status === 'approved_pending_payment') &&
                          ((s.investorId && s.investorId === inv.id) ||
                            (s.investorEmail && s.investorEmail.trim().toLowerCase() === inv.email.trim().toLowerCase()))
                      )
                      .reduce((sum, s) => sum + Math.max(0, Math.trunc(Number(s.shares) || 0)), 0);
                return { investor: inv, shares: subShares };
              });
              const totalShares = eligibleWithShares.reduce((sum, e) => sum + e.shares, 0);

              const investorsShareTotal = Math.max(0, Math.trunc(distAmount || 0));
              const companyShare = Math.max(0, Math.trunc(distCompanyAmount || 0));
              const promoBonus = Math.max(0, Math.trunc(distPromoBonusAmount || 0));
              const allocatedSum = investorsShareTotal + companyShare + promoBonus;
              const totalOperationAmount = Math.max(allocatedSum, Math.max(0, Math.trunc(distTotalProfit || 0)));
              const percentSum =
                Math.round(((distInvestorsPercent || 0) + (distCompanyPercent || 0) + (distPromoBonusPercent || 0)) * 100) / 100;
              const isPercentInvalid = percentSum > 100.0001;
              const isAmountOverflow = allocatedSum > totalOperationAmount;
              const eligibleCount = eligibleWithShares.length;

              const previewPayoutMap = new Map<string, number>();
              if (eligibleCount > 0 && investorsShareTotal > 0) {
                if (distMode === 'prorata_parts' && totalShares > 0) {
                  const raw = eligibleWithShares.map((entry) => {
                    const exact = (investorsShareTotal * entry.shares) / totalShares;
                    const floored = Math.floor(exact);
                    return { id: entry.investor.id, shares: entry.shares, floored, rem: exact - floored };
                  });
                  let left = investorsShareTotal - raw.reduce((s, r) => s + r.floored, 0);
                  const sorted = [...raw].sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : b.shares - a.shares));
                  for (let i = 0; i < sorted.length && left > 0; i += 1) {
                    sorted[i].floored += 1;
                    left -= 1;
                  }
                  raw.forEach((r) => previewPayoutMap.set(r.id, r.floored));
                } else if (distMode === 'egalitaire_manuel') {
                  const eq = Math.floor(investorsShareTotal / eligibleCount);
                  eligibleWithShares.forEach((e) => previewPayoutMap.set(e.investor.id, eq));
                }
              }

              const individualAmount = eligibleCount > 0 ? Math.floor(investorsShareTotal / eligibleCount) : 0;
              const isProrataBlocked = distMode === 'prorata_parts' && totalShares <= 0;
              const isBlocked =
                !selectedOp ||
                eligibleCount === 0 ||
                investorsShareTotal <= 0 ||
                isPercentInvalid ||
                isAmountOverflow ||
                isProrataBlocked ||
                (distMode === 'egalitaire_manuel' && individualAmount <= 0) ||
                isDistributingProfit;

              const applyPercentToAmounts = (baseTotal: number, invPct: number, compPct: number, promoPct: number) => {
                const safeBase = Math.max(0, Math.trunc(baseTotal || 0));
                setDistTotalProfit(safeBase);
                setDistInvestorsPercent(invPct);
                setDistCompanyPercent(compPct);
                setDistPromoBonusPercent(promoPct);
                setDistAmount(Math.floor((safeBase * invPct) / 100));
                setDistCompanyAmount(Math.floor((safeBase * compPct) / 100));
                setDistPromoBonusAmount(Math.floor((safeBase * promoPct) / 100));
              };

              return (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (isBlocked || !selectedOp || !onDistributeProfits) {
                      setProfitDistError(
                        isPercentInvalid
                          ? `La somme des pourcentages (${percentSum}%) dépasse 100 %.`
                          : isProrataBlocked
                          ? 'Aucune part comptabilisée sur cette opération pour calculer un prorata.'
                          : 'La distribution est bloquée : vérifiez les montants, pourcentages et l’éligibilité des associés.'
                      );
                      return;
                    }
                    setIsDistributingProfit(true);
                    setProfitDistError(null);
                    try {
                      const ok = await Promise.resolve(
                        onDistributeProfits(
                          resolvedOpTitle,
                          investorsShareTotal,
                          distNotes,
                          distSector,
                          distPeriod,
                          companyShare,
                          resolvedOpId,
                          profitDistIdempotencyKey,
                          {
                            distributionMode: distMode,
                            totalProfit: totalOperationAmount,
                            promoBonusAmount: promoBonus,
                            investorsPercent: distInvestorsPercent,
                            companyPercent: distCompanyPercent,
                            promoBonusPercent: distPromoBonusPercent
                          }
                        )
                      );
                      if (ok !== false) {
                        setIsDistributeModalOpen(false);
                      } else {
                        setProfitDistError('La distribution n’a pas pu être validée par le serveur. Vérifiez les paramètres ou réessayez.');
                      }
                    } catch (err) {
                      setProfitDistError(err instanceof Error ? err.message : 'Erreur lors de la distribution des gains.');
                    } finally {
                      setIsDistributingProfit(false);
                    }
                  }}
                  className="p-5 space-y-4 text-xs text-slate-800 overflow-y-auto"
                >
                  {/* Notice de Saisie Directe */}
                  <div className="p-3.5 rounded-xl bg-[#FBF7EC]/90 text-slate-800 border border-[#E5D29A] space-y-1">
                    <div className="flex items-center gap-1.5 text-[#7A5403] font-bold text-[11px] uppercase tracking-wide">
                      <span className="material-symbols-outlined text-sm">verified_user</span>
                      <span>Contrôle Manuel &amp; Ciblage Boutique</span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed tabular-nums">
                      Vous gardez la main sur les pourcentages et montants (somme ≤ 100 %). Seuls les <strong className="text-emerald-700">investisseurs approuvés</strong> de la boutique <strong className="text-slate-900">{distSector}</strong> sont crédités ({eligibleCount} éligible{eligibleCount > 1 ? 's' : ''} • {totalShares} part{totalShares > 1 ? 's' : ''}).
                    </p>
                  </div>

                  {profitDistError && (
                    <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-300 text-red-800 text-xs font-semibold">
                      {profitDistError}
                    </div>
                  )}

                  {/* Ligne 1 : Secteur et Période */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Boutique / Secteur Concerné *
                      </label>
                      <select
                        value={distSector}
                        disabled={isDistributingProfit}
                        onChange={(e) => {
                          const nextSector = e.target.value as BoutiqueSector;
                          setDistSector(nextSector);
                          const firstOp = projects.find((p) => (p.sector || p.category) === nextSector);
                          setDistOperationId(firstOp?.id || '');
                          setDistProjectName(firstOp?.title || '');
                          setProfitDistError(null);
                        }}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-bold outline-none focus:border-emerald-500 focus:bg-white"
                      >
                        <option value="Électronique">Électronique (Composants, IoT &amp; CMS)</option>
                        <option value="Électrotechnique">Électrotechnique (Armoires &amp; Puissance)</option>
                        <option value="Informatique">Informatique (Hardware, Postes &amp; Réseaux)</option>
                      </select>
                      <span className="text-[10px] text-slate-500 block mt-0.5">
                        Ligne WhatsApp : {(() => {
                          const targetCat =
                            distSector === 'Électrotechnique'
                              ? 'electrotechnique'
                              : distSector === 'Informatique'
                              ? 'informatique'
                              : 'electronique';
                          const matched = marketplaceBoutiques.find((b) => b.category === targetCat);
                          return (matched?.whatsapp || matched?.phone || '').trim() || 'Non configuré';
                        })()}
                      </span>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Période de Référence *
                      </label>
                      <input
                        type="text"
                        required
                        disabled={isDistributingProfit}
                        value={distPeriod}
                        onChange={(e) => setDistPeriod(e.target.value)}
                        placeholder="Ex: 3ème Trimestre 2026"
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-semibold outline-none focus:border-emerald-500 focus:bg-white"
                      />
                      <span className="text-[10px] text-slate-500 block mt-0.5">
                        Période comptable certifiée
                      </span>
                    </div>
                  </div>

                  {/* Ligne 2 : Opération et Mode de répartition */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Opération Ciblée (Boutique {distSector}) *
                      </label>
                      {sectorOperations.length === 0 ? (
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-semibold">
                          Aucune opération rattachée à « {distSector} ».
                        </div>
                      ) : (
                        <select
                          required
                          disabled={isDistributingProfit}
                          value={resolvedOpId}
                          onChange={(e) => {
                            const op = sectorOperations.find((p) => p.id === e.target.value);
                            setDistOperationId(e.target.value);
                            setDistProjectName(op?.title || '');
                            setProfitDistError(null);
                          }}
                          className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-semibold outline-none focus:border-emerald-500 focus:bg-white"
                        >
                          {sectorOperations.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title} ({p.offerStatus || p.status || 'Ouvert'})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Mode de Répartition entre Associés *
                      </label>
                      <select
                        value={distMode}
                        disabled={isDistributingProfit}
                        onChange={(e) => setDistMode(e.target.value === 'egalitaire_manuel' ? 'egalitaire_manuel' : 'prorata_parts')}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-bold outline-none focus:border-emerald-500 focus:bg-white"
                      >
                        <option value="prorata_parts">Prorata des parts détenues (Défaut)</option>
                        <option value="egalitaire_manuel">Égalitaire manuel (Exception)</option>
                      </select>
                      <span className="text-[10px] text-slate-500 block mt-0.5">
                        {distMode === 'prorata_parts' ? 'Conforme à la note officielle (art. 12)' : 'Parts égales par investisseur éligible'}
                      </span>
                    </div>
                  </div>

                  {/* Ligne 3 : Bénéfice Net & Pourcentages manuels */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-slate-800">
                        Bénéfice Net Distribuable (FCFA) &amp; Pourcentages Manuels
                      </label>
                      <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${isPercentInvalid ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-800'}`}>
                        Total : {percentSum} % / 100 %
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div>
                        <span className="text-[10px] text-slate-500 font-semibold block mb-0.5">Bénéfice net</span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          disabled={isDistributingProfit}
                          value={distTotalProfit}
                          onChange={(e) =>
                            applyPercentToAmounts(
                              Math.max(0, Number(e.target.value)),
                              distInvestorsPercent,
                              distCompanyPercent,
                              distPromoBonusPercent
                            )
                          }
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-slate-900"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-emerald-700 font-semibold block mb-0.5">% Associés</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={0.5}
                          disabled={isDistributingProfit}
                          value={distInvestorsPercent}
                          onChange={(e) =>
                            applyPercentToAmounts(
                              distTotalProfit,
                              Math.max(0, Math.min(100, Number(e.target.value))),
                              distCompanyPercent,
                              distPromoBonusPercent
                            )
                          }
                          className="w-full bg-white border border-emerald-400 rounded-lg p-2 text-xs font-mono font-bold text-emerald-900"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-[#7A5403] font-semibold block mb-0.5">% Gestion</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={0.5}
                          disabled={isDistributingProfit}
                          value={distCompanyPercent}
                          onChange={(e) =>
                            applyPercentToAmounts(
                              distTotalProfit,
                              distInvestorsPercent,
                              Math.max(0, Math.min(100, Number(e.target.value))),
                              distPromoBonusPercent
                            )
                          }
                          className="w-full bg-white border border-[#D4AF37] rounded-lg p-2 text-xs font-mono font-bold text-[#6E4D02]"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-[#7A5403] font-semibold block mb-0.5">% Prime promo</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={0.5}
                          disabled={isDistributingProfit}
                          value={distPromoBonusPercent}
                          onChange={(e) =>
                            applyPercentToAmounts(
                              distTotalProfit,
                              distInvestorsPercent,
                              distCompanyPercent,
                              Math.max(0, Math.min(100, Number(e.target.value)))
                            )
                          }
                          className="w-full bg-white border border-[#D4AF37] rounded-lg p-2 text-xs font-mono font-bold text-[#6E4D02]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Ligne 4 : Saisie Directe des Montants */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Associés (FCFA) *
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        step={1}
                        disabled={isDistributingProfit}
                        value={distAmount}
                        onChange={(e) => {
                          const val = Math.max(0, Math.trunc(Number(e.target.value)));
                          setDistAmount(val);
                          const nextTotal = Math.max(distTotalProfit, val + distCompanyAmount + distPromoBonusAmount);
                          setDistTotalProfit(nextTotal);
                          if (nextTotal > 0) setDistInvestorsPercent(Math.round((val / nextTotal) * 10000) / 100);
                        }}
                        className="w-full bg-emerald-50/50 border-2 border-emerald-400 rounded-xl p-2 text-sm font-mono font-bold text-emerald-950 outline-none focus:border-emerald-600 focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Gestion ELECTRO-MEN
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        disabled={isDistributingProfit}
                        value={distCompanyAmount}
                        onChange={(e) => {
                          const val = Math.max(0, Math.trunc(Number(e.target.value)));
                          setDistCompanyAmount(val);
                          const nextTotal = Math.max(distTotalProfit, distAmount + val + distPromoBonusAmount);
                          setDistTotalProfit(nextTotal);
                          if (nextTotal > 0) setDistCompanyPercent(Math.round((val / nextTotal) * 10000) / 100);
                        }}
                        className="w-full bg-[#FBF7EC] border-2 border-[#D4AF37] rounded-xl p-2 text-sm font-mono font-bold text-[#6E4D02] outline-none focus:border-[#9A6F07] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Prime Promo (opt.)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        disabled={isDistributingProfit}
                        value={distPromoBonusAmount}
                        onChange={(e) => {
                          const val = Math.max(0, Math.trunc(Number(e.target.value)));
                          setDistPromoBonusAmount(val);
                          const nextTotal = Math.max(distTotalProfit, distAmount + distCompanyAmount + val);
                          setDistTotalProfit(nextTotal);
                          if (nextTotal > 0) setDistPromoBonusPercent(Math.round((val / nextTotal) * 10000) / 100);
                        }}
                        className="w-full bg-[#FAF6EA] border-2 border-[#D4AF37]/70 rounded-xl p-2 text-sm font-mono font-bold text-[#5C3D02] outline-none focus:border-[#B8860B] focus:bg-white"
                      />
                    </div>
                  </div>

                  {/* Live Calculation Preview Card */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 tabular-nums">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                      <span className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[#8A6304] text-sm">payments</span>
                        Récapitulatif Auditable
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] font-bold">
                        Alloué : {allocatedSum.toLocaleString('fr-FR')} / {totalOperationAmount.toLocaleString('fr-FR')} FCFA
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="p-2 rounded-lg bg-white border border-emerald-200">
                        <div className="text-[10px] text-emerald-700 font-bold">Associés ({distInvestorsPercent}%)</div>
                        <div className="font-mono text-sm font-extrabold text-slate-900">{investorsShareTotal.toLocaleString('fr-FR')}</div>
                      </div>
                      <div className="p-2 rounded-lg bg-white border border-[#E5D29A]">
                        <div className="text-[10px] text-[#7A5403] font-bold">Gestion ({distCompanyPercent}%)</div>
                        <div className="font-mono text-sm font-extrabold text-slate-900">{companyShare.toLocaleString('fr-FR')}</div>
                      </div>
                      <div className="p-2 rounded-lg bg-white border border-[#E5D29A]">
                        <div className="text-[10px] text-[#7A5403] font-bold">Prime ({distPromoBonusPercent}%)</div>
                        <div className="font-mono text-sm font-extrabold text-slate-900">{promoBonus.toLocaleString('fr-FR')}</div>
                      </div>
                    </div>
                  </div>

                  {/* Liste des Investisseurs Éligibles */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-slate-500 text-sm">group</span>
                        Investisseurs Admissibles ({eligibleCount} • {totalShares} part{totalShares > 1 ? 's' : ''})
                      </label>
                      <span className="text-[10px] text-slate-500">
                        {distMode === 'prorata_parts' ? 'Prorata parts' : 'Égalitaire manuel'}
                      </span>
                    </div>

                    {eligibleCount === 0 ? (
                      <div className="p-3 rounded-xl bg-red-50 border-2 border-red-300 text-red-700 space-y-1">
                        <div className="font-bold flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-base">block</span>
                          <span>Distribution Bloquée : 0 Investisseur Éligible</span>
                        </div>
                        <p className="text-[11px] text-red-600">
                          Aucun investisseur approuvé ne détient de part ou souscription validée sur cette opération de la boutique « {distSector} ».
                        </p>
                      </div>
                    ) : isProrataBlocked ? (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-semibold">
                        0 part comptabilisée sur cette opération : impossible d&apos;appliquer le prorata. Passez explicitement en mode « Égalitaire manuel » si nécessaire.
                      </div>
                    ) : (
                      <div className="max-h-28 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 divide-y divide-slate-200 p-1">
                        {eligibleWithShares.map(({ investor: inv, shares }) => {
                          const payout = previewPayoutMap.get(inv.id) ?? 0;
                          return (
                            <div key={inv.id} className="p-2 flex items-center justify-between text-[11px] hover:bg-white rounded transition-colors">
                              <div className="flex items-center gap-2">
                                <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center text-[10px]">
                                  {inv.name.slice(0, 1)}
                                </span>
                                <div>
                                  <div className="font-bold text-slate-800">{inv.name}</div>
                                  <div className="text-[10px] text-slate-500">
                                    {shares} part{shares > 1 ? 's' : ''} • {inv.email}
                                  </div>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="font-mono font-bold text-emerald-700">
                                  +{payout.toLocaleString('fr-FR')} FCFA
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Motif / Note pour les Investisseurs */}
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Motif / Note Officielle Destinée aux Investisseurs *
                    </label>
                    <input
                      type="text"
                      required
                      disabled={isDistributingProfit}
                      value={distNotes}
                      onChange={(e) => setDistNotes(e.target.value)}
                      placeholder="Ex: Bénéfices nets validés sur les ventes de microcontrôleurs & matériel IoT (T3)"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 outline-none focus:border-emerald-500 focus:bg-white"
                    />
                    <span className="text-[10px] text-slate-500 block mt-0.5">
                      Cette note apparaîtra sur le relevé individuel de chaque investisseur concerné.
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="pt-2 flex gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isDistributingProfit}
                      onClick={() => setIsDistributeModalOpen(false)}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer transition-colors disabled:opacity-50"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={isBlocked}
                      className={`flex-1 py-2.5 px-3 rounded-xl font-bold text-white shadow-md flex items-center justify-center gap-1.5 transition-all ${
                        isBlocked
                          ? 'bg-slate-400 cursor-not-allowed opacity-60'
                          : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer active:scale-98'
                      }`}
                    >
                      <span className="material-symbols-outlined text-sm">publish</span>
                      <span>{isDistributingProfit ? 'Distribution en cours…' : 'Publier le Partage des Bénéfices'}</span>
                    </button>
                  </div>
                </form>
              );
            })()}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB: GESTION DES DÉPÔTS ET RETRAITS D'ARGENT DES INVESTISSEURS
          Conformité stricte :
          1. Réception et consultation dans le tableau de bord
          2. Identification de l'investisseur, type d'opération et montant
          3. Contact direct sur WhatsApp
          4. Vérification de l'encaissement réel (dépôt) ou du versement (retrait)
          5. Bouton « Admettre / Confirmer l'opération » uniquement après vérification
          6. Bouton « Refuser la demande » avec motif de refus
          7. Enregistrement de l'administrateur validateur, date et heure
          8. Mise à jour de solde uniquement sur confirmation (aucune double confirmation)
          ========================================================================= */}
      {activeTab === 'funds' && (
        <div className="space-y-5 animate-fadeIn">
          {/* Header */}
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5 flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-syne text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Dépôts et Retraits
                </h2>
                <span className="px-2.5 py-0.5 rounded-md bg-[#FBF7EC] text-[#7A5403] border border-[#E5D29A] text-[10px] font-bold uppercase tracking-wide">
                  Trésorerie
                </span>
              </div>
            </div>

            {/* Quick Metrics */}
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums shrink-0">
              <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-bold flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                <span>{syncedFundRequests.filter((r) => r.status === 'En attente').length} En attente</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] font-bold flex items-center gap-1.5 whitespace-nowrap">
                <span>{syncedFundRequests.filter((r) => r.status === 'En cours de traitement').length} En traitement</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center gap-1.5 whitespace-nowrap">
                <span>{syncedFundRequests.filter((r) => r.status === 'Confirmé').length} Confirmés</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold flex items-center gap-1.5 whitespace-nowrap">
                <span>{syncedFundRequests.filter((r) => r.status === 'Refusé').length} Refusés</span>
              </div>
              <a
                href={siteGestionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl admin-gold-cta text-[#3B2600] font-bold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-sm">open_in_new</span>
                <span>Ouvrir /gestion</span>
              </a>
            </div>
          </div>

          {siteGestionSyncError && (
            <div role="alert" className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2">
              <span className="material-symbols-outlined text-base text-rose-700 shrink-0 mt-0.5">warning</span>
              <span>Synchronisation /gestion indisponible : {siteGestionSyncError}</span>
            </div>
          )}

          {/* Search & Filters Bar */}
          <div className="p-3.5 bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
            <div className="relative flex-1 min-w-[220px]">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-base pointer-events-none">
                search
              </span>
              <input
                type="search"
                value={fundSearchQuery}
                onChange={(e) => setFundSearchQuery(e.target.value)}
                placeholder="Rechercher par référence, nom d'investisseur, téléphone ou email..."
                className="w-full bg-slate-50 border border-slate-200 focus:border-[#B8860B] focus:bg-white rounded-xl py-2 pl-9 pr-3 text-xs text-slate-900 outline-none transition-colors"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Filter Status */}
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                <span className="text-[11px] font-bold text-slate-500 mr-1 uppercase">Statut :</span>
                {[
                  { id: 'all', label: 'Toutes' },
                  { id: 'En attente', label: 'En attente' },
                  { id: 'En cours de traitement', label: 'En traitement' },
                  { id: 'Confirmé', label: 'Confirmé' },
                  { id: 'Refusé', label: 'Refusé' }
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setFundFilterStatus(st.id as any)}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      fundFilterStatus === st.id
                        ? 'admin-gold-cta shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              {/* Filter Type */}
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-bold text-slate-500 mr-1 uppercase">Flux :</span>
                {[
                  { id: 'all', label: 'Tous' },
                  { id: 'depot', label: 'Dépôts' },
                  { id: 'retrait', label: 'Retraits' }
                ].map((tp) => (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() => setFundFilterType(tp.id as any)}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      fundFilterType === tp.id
                        ? 'admin-gold-cta shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {tp.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Requests List */}
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs overflow-hidden">
            {(() => {
              const cleanFundSearch = fundSearchQuery.trim().toLowerCase();
              const filtered = syncedFundRequests.filter((r) => {
                const matchStatus = fundFilterStatus === 'all' || r.status === fundFilterStatus;
                const matchType = fundFilterType === 'all' || r.type === fundFilterType;
                if (!matchStatus || !matchType) return false;
                if (!cleanFundSearch) return true;
                const hay = `${r.reference} ${r.investorName} ${r.investorId} ${r.investorPhone} ${r.investorEmail} ${r.paymentMethod || ''}`.toLowerCase();
                return hay.includes(cleanFundSearch);
              });

              if (filtered.length === 0) {
                return (
                  <div className="p-12 text-center text-slate-400 bg-white space-y-2">
                    <span className="material-symbols-outlined text-4xl text-slate-300">
                      account_balance_wallet
                    </span>
                    <p className="text-xs font-bold text-slate-700">
                      Aucune demande de dépôt ou de retrait ne correspond aux filtres sélectionnés.
                    </p>
                    {(cleanFundSearch || fundFilterStatus !== 'all' || fundFilterType !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setFundSearchQuery('');
                          setFundFilterStatus('all');
                          setFundFilterType('all');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                      >
                        Réinitialiser les filtres
                      </button>
                    )}
                  </div>
                );
              }

              return (
                <div className="divide-y divide-slate-100">
                  {filtered.map((req) => {
                    const cleanPhone = (req.investorPhone || '').replace(/\D/g, '');
                    const whatsAppMsg = `Bonjour ${req.investorName}, concernant votre demande ${req.reference} de ${
                      req.type === 'depot' ? 'DÉPÔT' : 'RETRAIT'
                    } d'un montant de ${Number(req.amount || 0).toLocaleString(
                      'fr-FR'
                    )} FCFA sur ELECTRO-MEN. Je suis ${currentAdminName}.`;
                    const whatsAppUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(
                      whatsAppMsg
                    )}`;

                    return (
                      <div
                        key={req.id}
                        className="p-4 sm:p-5 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                      >
                        {/* Left: Info */}
                        <div className="space-y-1.5 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                                req.type === 'depot'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-[#FBF7EC] text-[#7A5403] border-[#E5D29A]'
                              }`}
                            >
                              {req.type === 'depot' ? 'DÉPÔT' : 'RETRAIT'}
                            </span>

                            <span className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                              {req.reference}
                            </span>

                            {/* Status badge */}
                            {req.status === 'En attente' && (
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                <span>En attente de vérification</span>
                              </span>
                            )}

                            {req.status === 'En cours de traitement' && (
                              <span className="px-2.5 py-0.5 rounded-full bg-[#FBF7EC] text-[#7A5403] border border-[#E5D29A] text-[10px] font-bold flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#B8860B]"></span>
                                <span>En cours de traitement</span>
                              </span>
                            )}

                            {req.status === 'Confirmé' && (
                              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold flex items-center gap-1">
                                <span className="material-symbols-outlined text-xs text-emerald-600">
                                  check_circle
                                </span>
                                <span>Confirmé &amp; Solde Ajusté</span>
                              </span>
                            )}

                            {req.status === 'Refusé' && (
                              <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200 text-[10px] font-bold flex items-center gap-1">
                                <span className="material-symbols-outlined text-xs text-rose-600">
                                  cancel
                                </span>
                                <span>Refusé (Solde Intact)</span>
                              </span>
                            )}
                          </div>

                          {/* Investor identity & details */}
                          <div className="text-xs text-slate-700 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="font-bold text-slate-900">
                              {req.investorName}{' '}
                              <span className="text-slate-500 font-mono text-[11px]">
                                ({req.investorId})
                              </span>
                            </span>
                            <span>•</span>
                            <span className="font-mono text-slate-600 tabular-nums">{req.investorPhone}</span>
                            <span>•</span>
                            <span className="text-slate-500">{req.investorEmail}</span>
                            <span>•</span>
                            <span className="text-slate-500 tabular-nums">Demande soumise le {req.requestedAt}</span>
                          </div>

                          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span>
                              Moyen de paiement :{' '}
                              <strong className="text-slate-800">
                                {req.paymentMethod || 'Mobile Money'}
                              </strong>
                            </span>
                            <span>•</span>
                            <span>
                              Ligne WhatsApp ciblée :{' '}
                              <span className="text-[#7A5403] font-semibold tabular-nums">{req.adminWhatsApp}</span>
                            </span>
                          </div>

                          {isProcessedViaGestionWeb(req) && (
                            <div className="p-2 rounded-xl bg-[#FBF7EC] border border-[#D4AF37] text-[11px] text-[#5C3D00] flex items-center gap-1.5 font-semibold">
                              <span className="material-symbols-outlined text-sm text-[#8A6304]">
                                verified
                              </span>
                              <span>
                                Décision synchronisée depuis <strong className="font-mono">gestion_web</strong>
                                {req.validatedBy ? <> par <strong>{req.validatedBy}</strong></> : null}
                                {req.validatedAt ? <> le <strong>{req.validatedAt}</strong></> : null}. Aucune double validation requise.
                              </span>
                            </div>
                          )}

                          {/* Decision history */}
                          {req.status === 'Confirmé' && req.validatedBy && (
                            <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 flex items-center gap-1.5 font-medium">
                              <span className="material-symbols-outlined text-sm text-emerald-600">
                                verified_user
                              </span>
                              <span>
                                Opération admise et confirmée par{' '}
                                <strong>{req.validatedBy}</strong> le{' '}
                                <strong>{req.validatedAt || req.requestedAt}</strong>
                                {isProcessedViaGestionWeb(req) ? ' (source : gestion_web)' : ''}.
                              </span>
                            </div>
                          )}

                          {req.status === 'Refusé' && (
                            <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-900 flex items-center gap-1.5 font-medium">
                              <span className="material-symbols-outlined text-sm text-rose-600">
                                info
                              </span>
                              <span>
                                Demande refusée par <strong>{req.validatedBy || currentAdminName}</strong> le{' '}
                                <strong>{req.validatedAt || req.requestedAt}</strong>
                                {isProcessedViaGestionWeb(req) ? ' (source : gestion_web)' : ''}. Motif :{' '}
                                <strong className="underline">{req.rejectionReason || 'Non spécifié'}</strong>
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Right: Amount & Actions */}
                        <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-3 shrink-0 w-full lg:w-auto pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                          {/* Big amount */}
                          <div className="text-left lg:text-right">
                            <span className="text-[10px] text-slate-500 uppercase font-bold block">
                              Montant à {req.type === 'depot' ? 'créditer' : 'débiter'}
                            </span>
                            <div
                              className={`font-syne text-xl sm:text-2xl font-black tabular-nums ${
                                req.type === 'depot' ? 'text-emerald-700' : 'text-[#7A5403]'
                              }`}
                            >
                              {Number(req.amount || 0).toLocaleString('fr-FR')}{' '}
                              <span className="text-xs font-bold text-slate-600">FCFA</span>
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                            {/* 1. Contacter l'investisseur sur WhatsApp */}
                            <a
                              href={whatsAppUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-bold flex items-center gap-1 shadow-2xs transition-colors"
                              title="Contacter l'investisseur sur WhatsApp"
                            >
                              <span className="material-symbols-outlined text-sm">chat</span>
                              <span>WhatsApp</span>
                            </a>

                            {/* 2. Marquer en traitement si En attente */}
                            {!isProcessedViaGestionWeb(req) && (hasPerm('manage_funds') || hasPerm('approve_investments_payments')) && req.status === 'En attente' && onSetFundRequestProcessing && (
                              <button
                                type="button"
                                disabled={Boolean(processingFundIds[req.id])}
                                onClick={async () => {
                                  if (processingFundIds[req.id]) return;
                                  setProcessingFundIds((prev) => ({ ...prev, [req.id]: true }));
                                  try {
                                    await Promise.resolve(onSetFundRequestProcessing(req.id));
                                  } finally {
                                    setProcessingFundIds((prev) => ({ ...prev, [req.id]: false }));
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-[#F5E8C3] hover:bg-[#EFE0B4] text-[#7A5403] text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Passer en cours de traitement"
                              >
                                <span className="material-symbols-outlined text-sm">pending_actions</span>
                                <span>{processingFundIds[req.id] ? 'Traitement…' : 'En traitement'}</span>
                              </button>
                            )}

                            {/* 3. Admettre / Confirmer l'opération */}
                            {!isProcessedViaGestionWeb(req) && (hasPerm('manage_funds') || hasPerm('approve_investments_payments')) &&
                              (req.status === 'En attente' || req.status === 'En cours de traitement') &&
                              onConfirmFundRequest && (
                                <button
                                  type="button"
                                  disabled={Boolean(processingFundIds[req.id])}
                                  onClick={async () => {
                                    if (processingFundIds[req.id]) return;
                                    if (
                                      confirm(
                                        `Confirmez-vous que vous avez RÉELLEMENT reçu les fonds ou effectué le virement pour la demande ${req.reference} de ${Number(req.amount || 0).toLocaleString(
                                          'fr-FR'
                                        )} FCFA pour ${req.investorName} ?\n\nCette action va modifier immédiatement le solde du portefeuille investisseur.`
                                      )
                                    ) {
                                      setProcessingFundIds((prev) => ({ ...prev, [req.id]: true }));
                                      try {
                                        await Promise.resolve(onConfirmFundRequest(req.id));
                                      } finally {
                                        setProcessingFundIds((prev) => ({ ...prev, [req.id]: false }));
                                      }
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 shadow-sm active:scale-95 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                  title="Admettre et créditer/débiter le solde"
                                >
                                  <span className="material-symbols-outlined text-sm">check_circle</span>
                                  <span>{processingFundIds[req.id] ? 'Confirmation…' : 'Admettre / Confirmer'}</span>
                                </button>
                              )}

                            {/* 4. Refuser la demande avec motif */}
                            {!isProcessedViaGestionWeb(req) && (hasPerm('manage_funds') || hasPerm('approve_investments_payments')) &&
                              (req.status === 'En attente' || req.status === 'En cours de traitement') &&
                              onRejectFundRequest && (
                                <button
                                  type="button"
                                  disabled={Boolean(processingFundIds[req.id])}
                                  onClick={() => {
                                    setRejectingFundReq(req);
                                    setRejectReasonInput('');
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl bg-red-100 hover:bg-red-200 text-red-800 text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                                  title="Refuser la demande"
                                >
                                  <span className="material-symbols-outlined text-sm">close</span>
                                  <span>Refuser</span>
                                </button>
                              )}

                            {/* Inactive badges for finalized status */}
                            {req.status === 'Confirmé' && (
                              <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-bold flex items-center gap-1 border border-emerald-200">
                                <span className="material-symbols-outlined text-sm text-emerald-600">
                                  done_all
                                </span>
                                <span>Opération Validée</span>
                              </span>
                            )}

                            {req.status === 'Refusé' && (
                              <span className="px-2.5 py-1 rounded-xl bg-red-50 text-red-800 text-xs font-bold flex items-center gap-1 border border-red-200">
                                <span className="material-symbols-outlined text-sm text-red-600">
                                  block
                                </span>
                                <span>Demande Rejetée</span>
                              </span>
                            )}

                            {/* 5. Supprimer définitivement la demande */}
                            {isPrincipal && onDeleteFundRequest && (
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmModal({
                                    isOpen: true,
                                    title: 'Supprimer cette demande de fonds ?',
                                    message: `Confirmez-vous la suppression définitive de la demande ${req.reference} (${req.type}) pour ${req.investorName} ?`,
                                    onConfirm: async () => {
                                      const ok = await Promise.resolve(onDeleteFundRequest(req.id));
                                      if (ok !== false) {
                                        onAddAuditLog({
                                          author: currentAdminName,
                                          date: new Date().toLocaleString('fr-FR'),
                                          actionType: 'delete_fund_request',
                                          description: `Suppression de la demande de trésorerie ${req.reference} (${req.type}) pour ${req.investorName}`,
                                          entityType: 'wallet'
                                        });
                                      }
                                      setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                                    }
                                  });
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                title="Supprimer définitivement cette demande"
                              >
                                <span className="material-symbols-outlined text-sm">delete</span>
                                <span>Supprimer</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* REJECTION REASON MODAL */}
      {rejectingFundReq && (hasPerm('manage_funds') || hasPerm('approve_investments_payments')) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2C2410]/25 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl p-5 space-y-4 text-xs text-slate-800">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center font-bold">
                  <span className="material-symbols-outlined text-base">warning</span>
                </span>
                <div>
                  <h3 className="font-syne text-sm font-bold text-slate-900">
                    Refuser la Demande {rejectingFundReq.reference}
                  </h3>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {rejectingFundReq.investorName} • {Number(rejectingFundReq.amount || 0).toLocaleString('fr-FR')} FCFA
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRejectingFundReq(null)}
                className="w-7 h-7 rounded-lg bg-slate-100 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            </div>

            <p className="text-slate-600">
              Conformément aux règles de sécurité, le rejet d'une demande ne modifie aucunement le solde du compte investisseur. Veuillez indiquer le motif officiel pour l'investisseur :
            </p>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!rejectReasonInput.trim()) {
                  alert('Veuillez spécifier le motif du refus.');
                  return;
                }
                const targetId = rejectingFundReq.id;
                if (processingFundIds[targetId]) return;
                setProcessingFundIds((prev) => ({ ...prev, [targetId]: true }));
                try {
                  if (onRejectFundRequest) {
                    await Promise.resolve(onRejectFundRequest(targetId, rejectReasonInput.trim()));
                  }
                  setRejectingFundReq(null);
                } finally {
                  setProcessingFundIds((prev) => ({ ...prev, [targetId]: false }));
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Motif du Refus *
                </label>
                <textarea
                  required
                  rows={3}
                  value={rejectReasonInput}
                  onChange={(e) => setRejectReasonInput(e.target.value)}
                  placeholder="Ex : Règlement non parvenu sur Orange Money après vérification des relevés..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 outline-none focus:border-red-500"
                ></textarea>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectingFundReq(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer shadow-sm flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-sm">cancel</span>
                  <span>Confirmer le Refus</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB: SÉCURITÉ, RÔLES & GESTIONNAIRES (FUSIONNÉ)
          ========================================================================= */}
      {activeTab === 'roles' && (
        <div className="space-y-4 animate-fadeIn">
          <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="font-syne text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Sécurité, Rôles &amp; Gestionnaires
                </h2>
                <p className="text-xs text-slate-500">
                  Gérez les administrateurs secondaires et les gestionnaires au même endroit.
                </p>
              </div>
              {adminUsers.length > 0 && (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] text-xs font-semibold text-[#7A5403] tabular-nums whitespace-nowrap shrink-0">
                  <span>{adminUsers.filter((u) => u.role === 'admin_principal').length} principal</span>
                  {adminUsers.some((u) => u.role === 'admin_secondaire') && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {adminUsers.filter((u) => u.role === 'admin_secondaire').length} secondaire(s)
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>

            {isPrincipal && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  aria-expanded={isAddSecondaryAdminOpen}
                  aria-controls="secondary-admin-form-panel"
                  onClick={() => {
                    const nextOpen = !isAddSecondaryAdminOpen;
                    setIsAddSecondaryAdminOpen(nextOpen);
                    if (nextOpen) setIsAddGestionManagerOpen(false);
                    setSecondaryAdminFormError(null);
                  }}
                  className={`w-full px-4 py-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                    isAddSecondaryAdminOpen
                      ? 'bg-[#FBF7EC] border-[#C59B27] shadow-2xs'
                      : 'bg-white hover:bg-[#FFFDF7] border-[#E6DEC8]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-lg">admin_panel_settings</span>
                    </span>
                    <div className="min-w-0">
                      <span className="font-syne text-sm font-bold text-slate-900 block truncate">
                        Créer un administrateur secondaire
                      </span>
                      <span className="text-[11px] text-slate-500 block truncate">
                        Rôle admin_secondaire avec droits ciblés
                      </span>
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-[#8A6304] shrink-0">
                    {isAddSecondaryAdminOpen ? 'expand_less' : 'add_circle'}
                  </span>
                </button>

                <button
                  type="button"
                  aria-expanded={isAddGestionManagerOpen}
                  aria-controls="gestion-manager-form-panel"
                  onClick={() => {
                    const nextOpen = !isAddGestionManagerOpen;
                    setIsAddGestionManagerOpen(nextOpen);
                    if (nextOpen) setIsAddSecondaryAdminOpen(false);
                  }}
                  className={`w-full px-4 py-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                    isAddGestionManagerOpen
                      ? 'bg-[#FBF7EC] border-[#C59B27] shadow-2xs'
                      : 'bg-white hover:bg-[#FFFDF7] border-[#E6DEC8]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-lg">manage_accounts</span>
                    </span>
                    <div className="min-w-0">
                      <span className="font-syne text-sm font-bold text-slate-900 block truncate">
                        Créer un gestionnaire
                      </span>
                      <span className="text-[11px] text-slate-500 block truncate">
                        Rôle gestion et suivi /gestion
                      </span>
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-[#8A6304] shrink-0">
                    {isAddGestionManagerOpen ? 'expand_less' : 'add_circle'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Feedback global permissions / création / suppression */}
          {adminPermFeedback && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold"
            >
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-base text-emerald-700">check_circle</span>
                <span>{adminPermFeedback}</span>
              </div>
              <button
                type="button"
                onClick={() => setAdminPermFeedback(null)}
                className="text-emerald-700 hover:text-emerald-950 p-1 rounded cursor-pointer"
                aria-label="Fermer le message"
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            </div>
          )}

          {secondaryAdminFeedback && (
            <div
              role={secondaryAdminFeedback.tone === 'error' ? 'alert' : 'status'}
              className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                secondaryAdminFeedback.tone === 'error'
                  ? 'bg-red-50 border-red-200 text-red-950'
                  : 'bg-[#FBF7EC] border-[#D4AF37]/70 text-[#4A3100]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <span
                    className={`material-symbols-outlined text-base mt-0.5 ${
                      secondaryAdminFeedback.tone === 'error' ? 'text-red-700' : 'text-[#9A6F07]'
                    }`}
                  >
                    {secondaryAdminFeedback.tone === 'error' ? 'error' : 'verified_user'}
                  </span>
                  <div className="space-y-1">
                    <p className="font-bold">{secondaryAdminFeedback.message}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSecondaryAdminFeedback(null)}
                  className="text-slate-600 hover:text-slate-900 p-1 rounded cursor-pointer shrink-0"
                  aria-label="Fermer la notification"
                >
                  <span className="material-symbols-outlined text-base">close</span>
                </button>
              </div>
            </div>
          )}

          {/* Panneau dédié : Créer un administrateur secondaire */}
          {isPrincipal && isAddSecondaryAdminOpen && (
            <div className="rounded-2xl bg-white border border-[#E6DEC8] overflow-hidden animate-fadeIn">
              <div className="px-5 py-3.5 bg-[#FFFDF8] border-b border-[#EFE8D5] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#8A6304] text-lg">admin_panel_settings</span>
                  <h3 className="font-syne text-sm font-bold text-slate-900">
                    Créer un administrateur secondaire
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={handleCancelSecondaryAdminForm}
                  className="text-slate-500 hover:text-slate-900 p-1 rounded cursor-pointer"
                  aria-label="Fermer le formulaire"
                >
                  <span className="material-symbols-outlined text-base">close</span>
                </button>
              </div>

              <div id="secondary-admin-form-panel">
                <div>
                  <form
                    onSubmit={handleAddSecondaryAdminByEmail}
                    className="px-4 pb-4 pt-3 border-t border-slate-200 bg-slate-50/40 space-y-4"
                  >
                    {secondaryAdminFormError && (
                      <div
                        role="alert"
                        className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center gap-2"
                      >
                        <span className="material-symbols-outlined text-base text-red-600 shrink-0">error</span>
                        <span>{secondaryAdminFormError}</span>
                      </div>
                    )}

                    {/* Identité & Coordonnées */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="sec-admin-email" className="block text-[11px] font-bold text-slate-700">
                          Adresse email professionnelle *
                        </label>
                        <input
                          id="sec-admin-email"
                          type="email"
                          required
                          disabled={!isAddSecondaryAdminOpen || isCreatingSecondaryAdmin}
                          value={secondaryAdminEmailInput}
                          onChange={(e) => {
                            setSecondaryAdminEmailInput(e.target.value);
                            if (secondaryAdminFormError) setSecondaryAdminFormError(null);
                          }}
                          placeholder="collaborateur@electromen.bf"
                          className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="sec-admin-name" className="block text-[11px] font-bold text-slate-700">
                          Nom complet <span className="font-normal text-slate-400">(optionnel)</span>
                        </label>
                        <input
                          id="sec-admin-name"
                          type="text"
                          maxLength={80}
                          disabled={!isAddSecondaryAdminOpen || isCreatingSecondaryAdmin}
                          value={secondaryAdminNameInput}
                          onChange={(e) => setSecondaryAdminNameInput(e.target.value)}
                          placeholder="Déduit de l'email si vide"
                          className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="sec-admin-phone" className="block text-[11px] font-bold text-slate-700">
                          Téléphone <span className="font-normal text-slate-400">(optionnel)</span>
                        </label>
                        <input
                          id="sec-admin-phone"
                          type="tel"
                          maxLength={30}
                          disabled={!isAddSecondaryAdminOpen || isCreatingSecondaryAdmin}
                          value={secondaryAdminPhoneInput}
                          onChange={(e) => setSecondaryAdminPhoneInput(e.target.value)}
                          placeholder="+226 70 00 00 00"
                          className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B] tabular-nums"
                        />
                      </div>
                    </div>

                    {/* Mot de passe manuel obligatoire (identique au mobile) */}
                    <div className="pt-2 border-t border-[#E6DEC8] space-y-2.5">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label htmlFor="sec-admin-password" className="block text-[11px] font-bold text-slate-700">
                            Mot de passe (saisie manuelle) *
                          </label>
                          <div className="relative">
                            <input
                              id="sec-admin-password"
                              type={showSecondaryAdminPass ? 'text' : 'password'}
                              required
                              minLength={8}
                              maxLength={128}
                              autoComplete="new-password"
                              disabled={!isAddSecondaryAdminOpen || isCreatingSecondaryAdmin}
                              value={secondaryAdminPasswordInput}
                              onChange={(e) => {
                                setSecondaryAdminPasswordInput(e.target.value);
                                if (secondaryAdminFormError) setSecondaryAdminFormError(null);
                              }}
                              placeholder="Définir manuellement un mot de passe fort"
                              className="w-full bg-white border border-[#E6DEC8] rounded-lg px-3 py-2 pr-9 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowSecondaryAdminPass((prev) => !prev)}
                              aria-label={showSecondaryAdminPass ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 p-1 rounded cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-base">
                                {showSecondaryAdminPass ? 'visibility_off' : 'visibility'}
                              </span>
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="sec-admin-password-confirm" className="block text-[11px] font-bold text-slate-700">
                            Confirmer le mot de passe *
                          </label>
                          <div className="relative">
                            <input
                              id="sec-admin-password-confirm"
                              type={showSecondaryAdminConfirmPass ? 'text' : 'password'}
                              required
                              minLength={8}
                              maxLength={128}
                              autoComplete="new-password"
                              disabled={!isAddSecondaryAdminOpen || isCreatingSecondaryAdmin}
                              value={secondaryAdminConfirmPasswordInput}
                              onChange={(e) => {
                                setSecondaryAdminConfirmPasswordInput(e.target.value);
                                if (secondaryAdminFormError) setSecondaryAdminFormError(null);
                              }}
                              placeholder="Retaper le mot de passe"
                              className="w-full bg-white border border-[#E6DEC8] rounded-lg px-3 py-2 pr-9 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowSecondaryAdminConfirmPass((prev) => !prev)}
                              aria-label={showSecondaryAdminConfirmPass ? 'Masquer la confirmation' : 'Afficher la confirmation'}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 p-1 rounded cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-base">
                                {showSecondaryAdminConfirmPass ? 'visibility_off' : 'visibility'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {INVESTOR_PASSWORD_HINT} Aucun mot de passe n’est pré-rempli ni généré automatiquement.
                      </p>
                    </div>

                    {/* Attribution des permissions par domaine */}
                    <div className="pt-2 border-t border-[#E6DEC8] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-slate-900 block">
                            Droits initiaux attribués{' '}
                            <span className="text-slate-500 font-semibold tabular-nums">
                              ({secondaryAdminPermissions.length} / {ALL_ADMIN_PERMISSIONS.length})
                            </span>
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Modifiables ou révocables à tout moment après création.
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!isAddSecondaryAdminOpen || isCreatingSecondaryAdmin}
                            onClick={() => setSecondaryAdminPermissions([...ALL_ADMIN_PERMISSIONS])}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Tout cocher
                          </button>
                          <button
                            type="button"
                            disabled={!isAddSecondaryAdminOpen || isCreatingSecondaryAdmin}
                            onClick={() => setSecondaryAdminPermissions([])}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Tout décocher (0)
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {(
                          [
                            'Catalogue & Académie',
                            'Investisseurs & Opérations',
                            'Trésorerie & Logistique',
                            'Contenu & Supervision'
                          ] as const
                        ).map((categoryName) => {
                          const items = ADMIN_PERMISSION_DEFINITIONS.filter((p) => p.category === categoryName);
                          return (
                            <div
                              key={categoryName}
                              className="p-3 rounded-lg bg-white border border-slate-200 space-y-2"
                            >
                              <div className="text-[11px] font-bold text-slate-800 pb-1 border-b border-slate-100">
                                {categoryName}
                              </div>
                              <div className="space-y-1.5">
                                {items.map((perm) => {
                                  const checked = secondaryAdminPermissions.includes(perm.id);
                                  return (
                                    <label
                                      key={perm.id}
                                      className={`flex items-start gap-2.5 p-2 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                                        checked
                                          ? 'bg-[#FBF7EC]/90 border-[#D4AF37]/70 text-slate-900'
                                          : 'bg-slate-50/60 border-transparent hover:border-slate-200 text-slate-600'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        disabled={!isAddSecondaryAdminOpen || isCreatingSecondaryAdmin}
                                        checked={checked}
                                        onChange={() =>
                                          setSecondaryAdminPermissions((prev) =>
                                            prev.includes(perm.id)
                                              ? prev.filter((id) => id !== perm.id)
                                              : [...prev, perm.id]
                                          )
                                        }
                                        className="mt-0.5 rounded text-[#8A6304] focus:ring-0"
                                      />
                                      <div className="min-w-0">
                                        <span className="font-semibold text-slate-900 block leading-tight">
                                          {perm.label}
                                        </span>
                                        <span className="text-[10px] text-slate-500 block leading-snug mt-0.5">
                                          {perm.description}
                                        </span>
                                      </div>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Barre d'actions distincte */}
                    <div className="pt-2 border-t border-[#E6DEC8] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        Le mot de passe saisi manuellement est transmis de façon sécurisée (sans trace dans l’URL ni les journaux).
                      </span>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isCreatingSecondaryAdmin}
                          onClick={handleCancelSecondaryAdminForm}
                          className="px-4 py-2 rounded-lg bg-white border border-[#E6DEC8] hover:bg-[#FAF6EA] text-slate-700 font-semibold text-xs cursor-pointer whitespace-nowrap"
                        >
                          Annuler
                        </button>
                        <button
                          type="submit"
                          disabled={!isAddSecondaryAdminOpen || isCreatingSecondaryAdmin}
                          className="px-4 py-2 rounded-lg admin-gold-cta font-bold text-xs text-[#3B2600] cursor-pointer whitespace-nowrap shadow-2xs transition-colors"
                        >
                          {isCreatingSecondaryAdmin ? 'Création en cours…' : 'Nommer administrateur'}
                        </button>
                      </div>
                    </div>
                  </form>
                </div>
              </div>
            </div>
          )}

          {/* Liste compacte et lisible des administrateurs */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 tabular-nums">
                Équipe d'administration active ({adminUsers.length})
              </span>
              <span className="text-[11px] text-slate-500 hidden sm:inline">
                Vérification des droits appliquée côté interface et serveur PostgreSQL
              </span>
            </div>

            {adminUsers.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Aucun compte administrateur chargé.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {adminUsers.map((u) => {
                  const savedPerms: AdminPermission[] =
                    u.role === 'admin_principal'
                      ? [...ALL_ADMIN_PERMISSIONS]
                      : Array.isArray(u.permissions)
                      ? u.permissions
                      : DEFAULT_SECONDARY_ADMIN_PERMISSIONS;
                  const draftPerms: AdminPermission[] = adminPermDrafts[u.id] ?? savedPerms;
                  const isDirty =
                    u.role === 'admin_secondaire' &&
                    (draftPerms.length !== savedPerms.length ||
                      draftPerms.some((p) => !savedPerms.includes(p)));
                  const isPermPanelOpen = expandedPermAdminId === u.id;

                  return (
                    <AccountRoleCard
                      key={u.id}
                      name={u.name}
                      email={u.email}
                      roleLabel={u.role === 'admin_principal' ? 'Principal' : 'Gestionnaire / Secondaire'}
                      roleVariant={u.role === 'admin_principal' ? 'principal' : 'secondaire'}
                      permissionsCount={savedPerms.length}
                      permissionsTotal={ALL_ADMIN_PERMISSIONS.length}
                      metadata={[
                        u.phone || null,
                        u.addedDate ? `Ajouté le ${u.addedDate}` : null
                      ]}
                      statusNotice={isDirty ? 'Modifications non enregistrées' : null}
                      statusTone="amber"
                      actions={
                        isPrincipal && !u.isProtected ? (
                          <>
                            {u.role === 'admin_secondaire' && (
                              <button
                                type="button"
                                aria-expanded={isPermPanelOpen}
                                onClick={() =>
                                  setExpandedPermAdminId((prev) => (prev === u.id ? null : u.id))
                                }
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors inline-flex items-center gap-1 ${
                                  isPermPanelOpen || isDirty
                                    ? 'admin-gold-cta'
                                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-800'
                                }`}
                              >
                                <span className="material-symbols-outlined text-sm">tune</span>
                                <span>Droits ({draftPerms.length})</span>
                                <span
                                  className={`material-symbols-outlined text-sm transition-transform duration-200 ${
                                    isPermPanelOpen ? 'rotate-180' : ''
                                  }`}
                                >
                                  expand_more
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setEditingSecondaryAdminPass({
                                  user: u,
                                  newPass: '',
                                  confirmPass: '',
                                  showPass: false,
                                  error: null,
                                  busy: false
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-800 font-semibold text-[11px] cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
                            >
                              <span className="material-symbols-outlined text-sm">key</span>
                              <span>Mot de passe</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSecondaryAdmin(u.id, u.name, u.email)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-50 border border-red-200 hover:bg-red-100 text-red-700 font-semibold text-[11px] cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
                              title="Révoquer et supprimer cet administrateur secondaire"
                            >
                              <span className="material-symbols-outlined text-sm">delete</span>
                              <span>Supprimer</span>
                            </button>
                          </>
                        ) : undefined
                      }
                    >
                      {isPrincipal && u.role === 'admin_secondaire' && isPermPanelOpen && (
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-800 tabular-nums">
                              Permissions de {u.name} ({draftPerms.length} / {ALL_ADMIN_PERMISSIONS.length})
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <button
                                type="button"
                                disabled={savingAdminPermId === u.id}
                                onClick={() =>
                                  setAdminPermDrafts((prev) => ({ ...prev, [u.id]: [...ALL_ADMIN_PERMISSIONS] }))
                                }
                                className="px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Tout accorder
                              </button>
                              <button
                                type="button"
                                disabled={savingAdminPermId === u.id}
                                onClick={() =>
                                  setAdminPermDrafts((prev) => ({ ...prev, [u.id]: [] }))
                                }
                                className="px-2.5 py-1 rounded-md bg-white border border-red-200 hover:bg-red-50 text-red-700 font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Tout révoquer
                              </button>
                              <button
                                type="button"
                                disabled={savingAdminPermId === u.id}
                                onClick={() => {
                                  setAdminPermDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[u.id];
                                    return next;
                                  });
                                  setExpandedPermAdminId(null);
                                }}
                                className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 font-semibold cursor-pointer"
                              >
                                Fermer
                              </button>
                              <button
                                type="button"
                                disabled={!isDirty || savingAdminPermId === u.id}
                                onClick={() => void handleUpdateAdminPermissions(u, draftPerms)}
                                className="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                              >
                                {savingAdminPermId === u.id ? 'Enregistrement…' : 'Enregistrer'}
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {ADMIN_PERMISSION_DEFINITIONS.map((perm) => {
                              const checked = draftPerms.includes(perm.id);
                              return (
                                <label
                                  key={perm.id}
                                  className={`flex items-start gap-2 p-2 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                                    checked
                                      ? 'bg-white border-[#D4AF37]/70 text-slate-900'
                                      : 'bg-slate-100/60 border-slate-200 text-slate-500'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={savingAdminPermId === u.id}
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked
                                        ? draftPerms.filter((id) => id !== perm.id)
                                        : [...draftPerms, perm.id];
                                      setAdminPermDrafts((prev) => ({ ...prev, [u.id]: next }));
                                    }}
                                    className="mt-0.5 rounded text-[#8A6304] focus:ring-0"
                                  />
                                  <div className="min-w-0">
                                    <span className="font-semibold block leading-tight">{perm.label}</span>
                                    <span className="text-[10px] text-slate-500 block leading-snug">
                                      {perm.category}
                                    </span>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </AccountRoleCard>
                  );
                })}
              </div>
            )}
          </div>

          {/* Gestion intégrée des Gestionnaires (/gestion) directement dans Sécurité */}
          {isPrincipal && (
            <GestionManagersSection
              embedded
              isPrincipal={isPrincipal}
              siteDecisions={siteGestionDecisions}
              lastSyncedAt={siteGestionLastSyncedAt}
              syncError={siteGestionSyncError}
              isSyncing={isSyncingSiteGestion}
              onSyncDecisions={syncSiteGestionDecisions}
              onStatusLoaded={handleSiteGestionStatusLoaded}
              isCreateFormOpen={isAddGestionManagerOpen}
              onToggleCreateForm={(open) => {
                setIsAddGestionManagerOpen(open);
                if (open) setIsAddSecondaryAdminOpen(false);
              }}
              onRefreshSession={onRefreshAdminSession}
            />
          )}

          {/* Diagnostic du service e-mail (Mot de passe oublié / OTP) */}
          {isPrincipal && (
            <div className="p-4 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[#8A6304] text-base">mark_email_read</span>
                  <span>Service e-mail (Codes OTP &amp; Notifications)</span>
                </h3>
                {emailDiagLoading && (
                  <span className="text-[11px] font-semibold text-[#7A5403] inline-flex items-center gap-1">
                    <span className="material-symbols-outlined text-sm animate-spin">sync</span>
                    <span>Vérification…</span>
                  </span>
                )}
              </div>
              {emailDiagError && (
                <div role="alert" className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                  {emailDiagError}
                </div>
              )}
              {emailDiagnostic && (
                <div className="space-y-2 text-xs">
                  <div
                    className={`p-3 rounded-xl border ${
                      emailDiagnostic.configured
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-[#FBF7EC] border-[#D4AF37] text-[#6B4A02]'
                    }`}
                  >
                    <p className="font-bold">
                      {emailDiagnostic.configured
                        ? 'Envoi e-mail actif via Gmail SMTP (smtp.gmail.com:465)'
                        : `Configuration e-mail requise (${emailDiagnostic.code})`}
                    </p>
                    {!emailDiagnostic.configured && emailDiagnostic.errorMessage && (
                      <p className="mt-1 leading-relaxed">{emailDiagnostic.errorMessage}</p>
                    )}
                    {emailDiagnostic.missingFields.length > 0 && (
                      <p className="mt-1 font-mono text-[11px]">
                        Variable(s) à vérifier : {emailDiagnostic.missingFields.join(', ')}
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-700">
                    <div className="p-2.5 rounded-lg bg-[#F8F6F1] border border-[#EAE2CF]">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Expéditeur actif
                      </span>
                      <span className="font-semibold text-slate-900 break-all">
                        {emailDiagnostic.senderEmail
                          ? `${emailDiagnostic.senderName} <${emailDiagnostic.senderEmail}>`
                          : 'Non configuré'}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Source : {emailDiagnostic.senderSource === 'env' ? 'Variable serveur (SMTP_USER)' : 'Non définie'}
                      </span>
                      {emailDiagnostic.senderSource !== 'env' && (
                        <span className="block text-[11px] text-amber-800 mt-1">
                          Définissez <code className="font-mono">SMTP_USER</code> et <code className="font-mono">SMTP_PASS</code> (mot de passe d’application Google).
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#F8F6F1] border border-[#EAE2CF]">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Dernière tentative d&apos;envoi
                      </span>
                      {emailDiagnostic.lastDelivery ? (
                        <>
                          <span
                            className={`font-semibold ${
                              emailDiagnostic.lastDelivery.ok ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {emailDiagnostic.lastDelivery.ok ? 'Acceptée' : `Échec (${emailDiagnostic.lastDelivery.code || 'ERREUR'})`}
                            {emailDiagnostic.lastDelivery.context ? ` · ${emailDiagnostic.lastDelivery.context}` : ''}
                          </span>
                          <span className="block text-[11px] text-slate-600 break-words mt-0.5">
                            {emailDiagnostic.lastDelivery.message}
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-500">Aucune tentative depuis le dernier démarrage.</span>
                      )}
                    </div>
                  </div>
                  <form onSubmit={handleSendDiagnosticTestEmail} className="pt-2 border-t border-[#EAE2CF] flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      value={emailTestTo}
                      onChange={(e) => setEmailTestTo(e.target.value)}
                      placeholder="Adresse de test (par défaut : votre e-mail admin)"
                      className="flex-1 rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                    />
                    <button
                      type="submit"
                      disabled={emailTestLoading}
                      className="px-4 py-2 rounded-lg admin-gold-cta font-bold text-xs text-[#3B2600] cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {emailTestLoading ? 'Envoi du test…' : 'Envoyer un e-mail de test'}
                    </button>
                  </form>
                  {emailTestResult && (
                    <div
                      role={emailTestResult.ok ? 'status' : 'alert'}
                      className={`p-2.5 rounded-lg border text-xs font-medium break-words ${
                        emailTestResult.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-red-50 border-red-200 text-red-800'
                      }`}
                    >
                      {emailTestResult.message}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Sécurité & accès administrateur */}
          {isPrincipal && (
            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-red-600 text-base">password</span>
                <span>Code maître</span>
              </h3>
              {masterPasswordMessage && <p role="status" className="text-xs font-semibold text-emerald-700">{masterPasswordMessage}</p>}
              {masterPasswordError && <p role="alert" className="text-xs font-semibold text-red-700">{masterPasswordError}</p>}
              <form onSubmit={handleSaveMasterPassword} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={masterPasswordInput}
                  onChange={(event) => setMasterPasswordInput(event.target.value)}
                  placeholder="Nouveau code (8 caractères min.)"
                  className="rounded-lg border border-slate-300 p-2 text-xs outline-none focus:border-[#B8860B]"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={masterPasswordConfirm}
                  onChange={(event) => setMasterPasswordConfirm(event.target.value)}
                  placeholder="Confirmer le nouveau code"
                  className="rounded-lg border border-slate-300 p-2 text-xs outline-none focus:border-[#B8860B]"
                />
                <button type="submit" disabled={isSavingMasterPassword} className="rounded-xl bg-red-700 hover:bg-red-800 px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 transition-colors">
                  {isSavingMasterPassword ? 'Enregistrement…' : 'Mettre à jour le code'}
                </button>
              </form>
            </div>
          )}

          {/* Modification de l'URL Secrète de l'Administration & Domaine Officiel */}
          {isPrincipal && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[#8A6304] text-base">link</span>
                    <span>Modifier l'URL d'Administration</span>
                  </h3>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-[10px] bg-slate-100 text-slate-700 border border-slate-200 font-bold px-2 py-0.5 rounded font-mono">
                      v{adminUrlVersion}
                    </span>
                    <span className="text-[10px] bg-[#FBF7EC] text-[#7A5403] border border-[#E5D29A] font-bold px-2 py-0.5 rounded font-mono">
                      {adminCustomUrl}
                    </span>
                  </div>
                </div>

                {urlMessage && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-semibold">
                    {urlMessage}
                  </div>
                )}
                {urlError && (
                  <div role="alert" className="p-2.5 rounded-lg bg-red-50 border border-red-300 text-red-700 text-xs font-semibold">
                    {urlError}
                  </div>
                )}

                <form onSubmit={handleSaveUrl} className="space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      disabled={isSavingAdminUrl}
                      value={editingUrl}
                      onChange={(e) => {
                        setEditingUrl(e.target.value);
                        if (urlError) setUrlError(null);
                      }}
                      placeholder="Ex : /espace-gestion-2026"
                      className="flex-1 bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-slate-900 outline-none focus:border-[#B8860B] focus:bg-white disabled:opacity-60"
                    />
                    <button
                      type="submit"
                      disabled={isSavingAdminUrl}
                      className="px-4 py-2 rounded-lg admin-gold-cta font-bold text-xs text-[#3B2600] cursor-pointer shrink-0 disabled:opacity-50 shadow-2xs transition-colors"
                    >
                      {isSavingAdminUrl ? 'Enregistrement…' : "Enregistrer l'URL"}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Un seul lien d’administration est actif à la fois en base Neon. Dès la validation, l’ancien lien est immédiatement révoqué (HTTP 404) et ne pourra plus jamais être réutilisé.
                  </p>
                </form>
              </div>

              <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[#8A6304] text-base">public</span>
                    <span>Nom de Domaine Officiel (Base URL / HTTPS)</span>
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                    HTTPS Activé
                  </span>
                </div>

                {seoMessage && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-semibold">
                    {seoMessage}
                  </div>
                )}

                <form onSubmit={handleSaveBaseUrl} className="space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      value={siteBaseUrlInput}
                      onChange={(e) => setSiteBaseUrlInput(e.target.value)}
                      placeholder="https://electromen.bf"
                      className="flex-1 bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-slate-900 outline-none focus:border-[#B8860B] focus:bg-white"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg admin-gold-cta font-bold text-xs text-[#3B2600] cursor-pointer shrink-0 shadow-2xs transition-colors"
                    >
                      Enregistrer le Domaine
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    URL officielle utilisée pour les liens partagés et les balises canoniques de la plateforme.
                  </p>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB: CORBEILLE / ARCHIVES
          ========================================================================= */}
      {activeTab === 'archives' && (() => {
        const entityLabels: Record<string, string> = {
          operation: 'Opération',
          offer: 'Offre',
          product: 'Produit',
          course: 'Formation',
          'course-category': 'Catégorie de formation',
          activity: 'Activité',
          document: 'Document',
          investor: 'Compte investisseur',
          'admin-user': 'Compte administrateur',
          subscription: 'Souscription',
          'audit-log': 'Journal d’audit',
          'audit-log-batch': 'Lot de journaux d’audit'
        };
        const availableTypes = Array.from(new Set(archives.map((item) => item.entityType)));
        const q = archiveSearch.trim().toLowerCase();
        const filteredArchives = archives.filter((item) => {
          if (archiveTypeFilter !== 'all' && item.entityType !== archiveTypeFilter) return false;
          if (!q) return true;
          const typeLabel = (entityLabels[item.entityType] || item.entityType).toLowerCase();
          return (
            item.label.toLowerCase().includes(q) ||
            item.entityId.toLowerCase().includes(q) ||
            typeLabel.includes(q)
          );
        });
        const isActionBusy = Boolean(busyArchiveId) || isEmptyingTrash;

        return (
          <section className="space-y-4 animate-fadeIn">
            <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-syne text-base sm:text-lg font-bold text-slate-900 tracking-tight">Corbeille / Archives</h2>
                  <span className="rounded-md bg-[#FBF7EC] border border-[#E5D29A] px-2.5 py-0.5 text-[11px] font-bold text-[#7A5403] tabular-nums">
                    {archives.length} élément{archives.length > 1 ? 's' : ''}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5D29A] bg-[#FBF7EC] px-3 py-1.5 text-[11px] font-semibold text-[#7A5403] whitespace-nowrap">
                  <span className={`material-symbols-outlined text-[14px] ${archivesLoading ? 'animate-spin' : ''}`}>
                    {archivesLoading ? 'sync' : 'bolt'}
                  </span>
                  <span>{archivesLoading ? 'Sync…' : 'Sync auto'}</span>
                </span>
                <button
                  type="button"
                  disabled={archives.length === 0 || isActionBusy}
                  onClick={() => setPendingTrashConfirm({ mode: 'empty', count: archives.length })}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-red-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-sm">delete_forever</span>
                  {isEmptyingTrash ? 'Vidage en cours...' : 'Vider la corbeille'}
                </button>
              </div>
            </div>

            {archives.length > 0 && (
              <div className="bg-white p-3 rounded-2xl border border-[#E6DEC8] shadow-2xs flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-slate-400">
                    search
                  </span>
                  <input
                    type="text"
                    value={archiveSearch}
                    onChange={(e) => setArchiveSearch(e.target.value)}
                    placeholder="Rechercher dans la corbeille (nom, type, référence)..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#B8860B] focus:bg-white focus:outline-none transition-colors"
                  />
                </div>
                <select
                  aria-label="Filtrer par type d’élément"
                  value={archiveTypeFilter}
                  onChange={(e) => setArchiveTypeFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-[#B8860B] focus:bg-white focus:outline-none tabular-nums"
                >
                  <option value="all">Tous les types ({archives.length})</option>
                  {availableTypes.map((type) => (
                    <option key={type} value={type}>
                      {entityLabels[type] || type} ({archives.filter((item) => item.entityType === type).length})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {archiveNotice && (
              <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
                <span className="material-symbols-outlined text-base">check_circle</span>
                <span>{archiveNotice}</span>
              </p>
            )}
            {archiveError && (
              <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700 flex items-center gap-2">
                <span className="material-symbols-outlined text-base">error</span>
                <span>{archiveError}</span>
              </p>
            )}

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              {archivesLoading && archives.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">Chargement de la corbeille...</p>
              ) : filteredArchives.length === 0 ? (
                <div className="p-8 text-center space-y-1">
                  <span className="material-symbols-outlined text-3xl text-slate-300">delete_outline</span>
                  <p className="text-xs font-semibold text-slate-500">
                    {archives.length === 0
                      ? 'La corbeille est vide.'
                      : 'Aucun élément dans la corbeille ne correspond à votre filtre.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredArchives.map((archive) => {
                    const isRowBusy = busyArchiveId === archive.id || isEmptyingTrash;
                    return (
                      <div key={archive.id} className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-50/70 transition-colors">
                        <div className="flex items-center gap-3 min-w-0">
                          {archive.previewImage ? (
                            <img
                              src={archive.previewImage}
                              alt={archive.label}
                              className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 object-cover bg-slate-100"
                              loading="lazy"
                            />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-500">
                              <span className="material-symbols-outlined text-lg">inventory_2</span>
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                {entityLabels[archive.entityType] || archive.entityType}
                              </span>
                              <span className="truncate text-xs font-bold text-slate-900">{archive.label}</span>
                            </div>
                            <span className="mt-1 block text-[10px] text-slate-500">
                              Supprimé le {new Date(archive.archivedAt).toLocaleString('fr-FR')}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => void handleRestoreArchive(archive)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
                          >
                            <span className="material-symbols-outlined text-sm">restore</span>
                            {busyArchiveId === archive.id ? 'Traitement...' : 'Restaurer'}
                          </button>
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => setPendingTrashConfirm({ mode: 'single', archive })}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
                          >
                            <span className="material-symbols-outlined text-sm">delete_forever</span>
                            Supprimer définitivement
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {pendingTrashConfirm && (
              <div
                role="dialog"
                aria-modal="true"
                className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2410]/25 p-4 backdrop-blur-xs"
              >
                <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
                      <span className="material-symbols-outlined text-xl">warning</span>
                    </div>
                    <div>
                      <h3 className="font-syne text-sm font-bold text-slate-900">
                        {pendingTrashConfirm.mode === 'empty'
                          ? 'Vider définitivement la corbeille ?'
                          : 'Supprimer définitivement cet élément ?'}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {pendingTrashConfirm.mode === 'empty' ? (
                          <>
                            Vous allez supprimer définitivement les <strong>{pendingTrashConfirm.count}</strong> élément(s) présent(s) dans la corbeille ainsi que leurs images orphelines associées dans Supabase Storage (<code>electromen-image</code>). Cette action est irréversible.
                          </>
                        ) : (
                          <>
                            L’élément <strong>« {pendingTrashConfirm.archive.label} »</strong> sera effacé de manière irréversible de la base de données, et son éventuel média associé dans Supabase Storage sera supprimé.
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isActionBusy}
                      onClick={() => setPendingTrashConfirm(null)}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={isActionBusy}
                      onClick={() => {
                        if (pendingTrashConfirm.mode === 'empty') {
                          void handleEmptyTrash();
                        } else {
                          void handlePermanentDeleteArchive(pendingTrashConfirm.archive);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-sm">delete_forever</span>
                      {isActionBusy ? 'Suppression...' : 'Confirmer la suppression'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        );
      })()}


      {/* =========================================================================
          TAB: AUDIT GÉNÉRAL (COMMANDES, PAIEMENTS, INVESTISSEMENTS, CONNEXIONS, FINANCE, GESTION, RÔLES)
          ========================================================================= */}
      {activeTab === 'audit' && (isPrincipal || hasPerm('view_audit')) && (() => {
        const cleanSearch = auditSearchQuery.trim().toLowerCase();
        type UnifiedAuditItem = {
          id: string;
          source: 'admin' | 'gestion';
          date: string;
          author: string;
          actionType: string;
          entityType: string;
          targetId?: string;
          description: string;
          domain: Exclude<AuditDomainCategory, 'all'>;
          isReverted: boolean;
          rawAuditId?: string;
        };

        const adminEntries: UnifiedAuditItem[] = auditLogs
          .slice()
          .reverse()
          .map((log) => ({
            id: `admin-${log.id}`,
            source: 'admin',
            date: log.date,
            author: log.author,
            actionType: log.actionType,
            entityType: log.entityType,
            targetId: log.targetId,
            description: log.description,
            domain: classifyAuditDomain({
              actionType: log.actionType,
              entityType: log.entityType,
              description: log.description
            }),
            isReverted: Boolean(log.isReverted),
            rawAuditId: log.id
          }));

        const gestionEntries: UnifiedAuditItem[] = siteGestionDecisions.map((dec) => ({
          id: `gestion-${dec.entityType}-${dec.id}-${dec.decidedAt}`,
          source: 'gestion',
          date: dec.decidedAt
            ? new Date(dec.decidedAt).toLocaleString('fr-FR')
            : '',
          author: dec.decidedBy || 'Gestionnaire /gestion',
          actionType: dec.status,
          entityType: getGestionDecisionEntityLabel(dec.entityType),
          targetId: dec.reference || dec.id,
          description: `${getGestionDecisionEntityLabel(dec.entityType)} ${dec.reference || dec.id} — ${dec.status}${dec.note ? ` (${dec.note})` : ''}`,
          domain: classifyAuditDomain({
            actionType: dec.status,
            entityType: dec.entityType,
            description: dec.note || dec.rejectionReason || '',
            source: dec.source || 'gestion_web'
          }),
          isReverted: /refus|reject|annul|cancel|denied/i.test(dec.status)
        }));

        const unifiedAudit = [...adminEntries, ...gestionEntries];
        const domainCounts: Record<AuditDomainCategory, number> = {
          all: unifiedAudit.length,
          orders: 0,
          payments: 0,
          investments: 0,
          connections: 0,
          finance: 0,
          gestion: 0,
          roles: 0
        };
        for (const item of unifiedAudit) {
          domainCounts[item.domain] += 1;
        }

        const filteredAuditLogs = unifiedAudit.filter((log) => {
          if (auditDomainFilter !== 'all' && log.domain !== auditDomainFilter) return false;
          if (auditStatusFilter === 'active' && log.isReverted) return false;
          if (auditStatusFilter === 'reverted' && !log.isReverted) return false;
          if (!cleanSearch) return true;
          const hay = `${log.date} ${log.author} ${log.actionType} ${log.entityType} ${log.targetId || ''} ${log.description} ${log.source}`.toLowerCase();
          return hay.includes(cleanSearch);
        });

        const handleExportAuditPdf = async () => {
          if (isExportingAuditPdf) return;
          setIsExportingAuditPdf(true);
          setAuditExportError(null);
          try {
            const params = new URLSearchParams();
            if (auditStatusFilter !== 'all') params.set('status', auditStatusFilter);
            if (auditSearchQuery.trim()) params.set('search', auditSearchQuery.trim());
            const query = params.toString();
            const url = withNoCacheParam(`/api/admin/audit-logs/export-pdf${query ? `?${query}` : ''}`);
            const response = await fetch(url, {
              method: 'GET',
              ...NO_CACHE_FETCH_INIT
            });
            if (!response.ok) {
              const errData = await response.json().catch(() => ({}));
              throw new Error(errData.error || 'Accès refusé ou erreur lors de la génération du PDF d’audit.');
            }
            const buf = await response.arrayBuffer();
            const today = new Date().toISOString().slice(0, 10);
            triggerPdfDownload(new Uint8Array(buf), `audit-general-electromen-${today}.pdf`);
          } catch (error) {
            setAuditExportError(
              error instanceof Error ? error.message : 'Erreur réseau lors de l’exportation PDF du journal d’audit.'
            );
          } finally {
            setIsExportingAuditPdf(false);
          }
        };

        const domainKeys: AuditDomainCategory[] = [
          'all',
          'orders',
          'payments',
          'investments',
          'connections',
          'finance',
          'gestion',
          'roles'
        ];

        return (
        <div className="space-y-4 animate-fadeIn">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 flex flex-col xl:flex-row items-start xl:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-syne text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Audit général
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-slate-900 text-[#F2CE5E] text-[10px] font-bold uppercase tracking-wide">
                  Accès administrateur complet
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                    siteRealtimeStatus === 'subscribed' ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      siteRealtimeStatus === 'subscribed' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                    }`}
                  />
                  <span>{siteRealtimeStatus === 'subscribed' ? 'Temps réel actif' : 'Sync auto'}</span>
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Vue consolidée : commandes, paiements, investissements, connexions, finance, gestion et rôles.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isExportingAuditPdf || auditLogs.length === 0}
                onClick={() => void handleExportAuditPdf()}
                className="py-2 px-3.5 rounded-xl admin-gold-cta disabled:opacity-50 text-[#3B2600] font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs whitespace-nowrap"
                title="Générer et télécharger le journal d'audit officiel au format PDF"
              >
                <span className={`material-symbols-outlined text-sm ${isExportingAuditPdf ? 'animate-spin' : ''}`}>
                  {isExportingAuditPdf ? 'sync' : 'picture_as_pdf'}
                </span>
                <span>{isExportingAuditPdf ? 'Export…' : 'Exporter PDF'}</span>
              </button>

              {isPrincipal && onClearAuditLogs && auditLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmModal({
                      isOpen: true,
                      title: 'Vider le journal d’audit ?',
                      message:
                        "Confirmez-vous la suppression intégrale de tout le journal d'audit ? Toutes les traces d'actions seront définitivement effacées.",
                      onConfirm: async () => {
                        await Promise.resolve(onClearAuditLogs());
                        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                      }
                    });
                  }}
                  className="py-2 px-3 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-sm">delete_sweep</span>
                  <span>Vider</span>
                </button>
              )}
              {isPrincipal && (
                <button
                  type="button"
                  onClick={() => {
                    const unReverted = auditLogs.filter((l) => !l.isReverted);
                    if (unReverted.length === 0) {
                      alert('Aucune action récente à annuler.');
                      return;
                    }
                    const last = unReverted[unReverted.length - 1];
                    setConfirmModal({
                      isOpen: true,
                      title: 'Annuler la dernière action ?',
                      message: `Voulez-vous annuler "${last.description}" ?`,
                      onConfirm: () => {
                        onRevertAuditAction(last.id);
                        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                      }
                    });
                  }}
                  className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 font-semibold text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-sm">undo</span>
                  <span>Annuler dernière</span>
                </button>
              )}
            </div>
          </div>

          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3">
              <p className="text-[11px] font-medium text-slate-500">Total événements</p>
              <p className="font-syne text-xl font-bold text-slate-900 tabular-nums">{unifiedAudit.length}</p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3">
              <p className="text-[11px] font-medium text-slate-500">Actifs</p>
              <p className="font-syne text-xl font-bold text-emerald-700 tabular-nums">
                {unifiedAudit.filter((i) => !i.isReverted).length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3">
              <p className="text-[11px] font-medium text-slate-500">Annulés / Refusés</p>
              <p className="font-syne text-xl font-bold text-amber-700 tabular-nums">
                {unifiedAudit.filter((i) => i.isReverted).length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3">
              <p className="text-[11px] font-medium text-slate-500">Décisions /gestion</p>
              <p className="font-syne text-xl font-bold text-slate-900 tabular-nums">{siteGestionDecisions.length}</p>
            </div>
          </div>

          {/* Diagnostic Routes & Tables Supabase (PGRST205 / RLS) */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`material-symbols-outlined text-base ${siteDiagnosticIssues.length > 0 || siteGestionSyncError ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {siteDiagnosticIssues.length > 0 || siteGestionSyncError ? 'error' : 'verified'}
                </span>
                <h3 className="font-syne text-xs font-bold text-slate-900">
                  Diagnostic routes &amp; tables Supabase (PGRST205 / RLS)
                </h3>
              </div>
              <button
                type="button"
                disabled={isCheckingSiteDiagnostics || isSyncingSiteGestion}
                onClick={() => {
                  void runSiteDiagnostics();
                  void syncSiteGestionDecisions();
                }}
                className="px-3 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {isCheckingSiteDiagnostics ? 'Vérification…' : 'Revérifier'}
              </button>
            </div>
            <div className="p-4 space-y-2.5">
              {siteGestionSyncError && (
                <div role="alert" className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold">
                  Route API /gestion : {siteGestionSyncError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                {siteTableDiagnostics.map((item) => (
                  <div
                    key={item.table}
                    className={`p-2.5 rounded-xl border ${
                      item.status === 'ok'
                        ? 'bg-emerald-50/40 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold truncate">public.{item.table}</span>
                      <span className="text-[10px] font-bold uppercase shrink-0">
                        {item.status === 'ok' ? (typeof item.count === 'number' ? `${item.count}` : 'OK') : item.code || item.status}
                      </span>
                    </div>
                    {item.message && (
                      <p className="text-[10px] mt-1 leading-snug break-words">{item.message}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>

          {auditExportError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center gap-2">
              <span className="material-symbols-outlined text-base">error</span>
              <span>{auditExportError}</span>
            </div>
          )}

          {/* Filtres par domaine & recherche */}
          <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {domainKeys.map((key) => {
                const isSelected = auditDomainFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAuditDomainFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 tabular-nums border ${
                      isSelected
                        ? 'admin-gold-cta'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {AUDIT_DOMAIN_LABELS[key]} ({domainCounts[key]})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <div className="relative flex-1">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-base pointer-events-none">
                  search
                </span>
                <input
                  type="search"
                  value={auditSearchQuery}
                  onChange={(e) => setAuditSearchQuery(e.target.value)}
                  placeholder="Filtrer par auteur, type d'action, élément, source ou détail..."
                  className="w-full bg-slate-50 border border-slate-200 focus:border-[#B8860B] focus:bg-white rounded-xl py-2 pl-9 pr-3 text-xs text-slate-900 outline-none transition-colors"
                />
              </div>
              <div className="flex items-center gap-1.5">
                {(['all', 'active', 'reverted'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setAuditStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      auditStatusFilter === st
                        ? 'bg-slate-900 text-[#F2CE5E]'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {st === 'all' ? 'Toutes' : st === 'active' ? 'Actives' : 'Annulées'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {filteredAuditLogs.length === 0 ? (
              <div className="p-8 text-center text-slate-400 bg-white space-y-1">
                <span className="material-symbols-outlined text-3xl text-slate-300">fact_check</span>
                <p className="text-xs font-bold text-slate-600">
                  {unifiedAudit.length === 0
                    ? "L'audit général est actuellement vide."
                    : 'Aucune entrée ne correspond aux filtres sélectionnés.'}
                </p>
                <span className="text-[11px] text-slate-400">
                  {unifiedAudit.length === 0 ? "Aucune action n'est enregistrée." : 'Modifiez vos critères de recherche.'}
                </span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredAuditLogs.map((log) => (
                  <div key={log.id} className="p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-xs">{log.description}</span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-bold">
                          {AUDIT_DOMAIN_LABELS[log.domain]}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            log.source === 'gestion'
                              ? 'bg-[#FBF7EC] border-[#E5D29A] text-[#7A5403]'
                              : 'bg-slate-900 border-slate-800 text-[#F2CE5E]'
                          }`}
                        >
                          {log.source === 'gestion' ? '/gestion' : 'Admin'}
                        </span>
                        {log.isReverted ? (
                          <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                            {log.source === 'gestion' ? 'Refusé / Annulé' : 'Annulé'}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                            Actif
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        Auteur : <span className="font-semibold text-slate-700">{log.author}</span> · Type : {log.actionType} · Date : {log.date}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {log.source === 'admin' && log.rawAuditId && log.isReverted && onRelaunchAuditAction && isPrincipal && (
                        <button
                          type="button"
                          onClick={() => onRelaunchAuditAction(log.rawAuditId!)}
                          className="px-2.5 py-1 rounded-lg bg-[#FBF7EC] hover:bg-[#EFE0B4] border border-[#E5D29A] text-[#7A5403] font-bold text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <span className="material-symbols-outlined text-xs">publish</span>
                          <span>Relancer</span>
                        </button>
                      )}

                      {log.source === 'admin' && log.rawAuditId && isPrincipal && onDeleteAuditLog && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmModal({
                              isOpen: true,
                              title: 'Supprimer cette entrée d’audit ?',
                              message: `Supprimer définitivement cette entrée du journal d'audit : "${log.description}" ?`,
                              onConfirm: async () => {
                                await Promise.resolve(onDeleteAuditLog(log.rawAuditId!));
                                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                              }
                            });
                          }}
                          className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer transition-colors"
                          title="Supprimer cette ligne d'audit"
                        >
                          <span className="material-symbols-outlined text-base">delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        );
      })()}

          {/* Barre de session strictement administrative (SaaS épuré blanc) */}
          <footer className="mt-6 px-4 py-3 rounded-2xl bg-white border border-[#E6DEC8]/90 shadow-[0_2px_10px_rgba(17,18,21,0.03)] flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-500">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <span className="font-semibold text-slate-800">Console d&apos;Administration ELECTRO-MEN</span>
              <span className="text-slate-300">·</span>
              <span>{isPrincipal ? 'Administrateur principal' : `Session : ${currentAdminName}`}</span>
              <span className="text-slate-300">·</span>
              <span className="text-slate-600">Espace Administrateur</span>
            </div>
            <button
              type="button"
              onClick={onExitAdmin}
              className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <span className="material-symbols-outlined text-sm text-[#9A6F07]">logout</span>
              <span>Quitter l'administration et revenir à l'accueil</span>
            </button>
          </footer>
        </div>
      </div>

      {/* =========================================================================
          MODAL: PRÉVISUALISATION DU PRODUIT
          ========================================================================= */}
      {previewProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2C2410]/25 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-4 space-y-3 border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="font-syne text-xs font-bold text-slate-900 uppercase">Aperçu Fiche Produit</span>
              <button
                type="button"
                onClick={() => setPreviewProduct(null)}
                className="w-6 h-6 rounded bg-slate-100 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-sm">close</span>
              </button>
            </div>

            <div className="aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center p-2">
              <ProductImage
                product={previewProduct}
                alt={formatProductTitle(previewProduct.name)}
                className="w-full h-full object-contain"
              />
            </div>

            <div className="space-y-1.5">
              {previewProduct.categoryLabel && (
                <div className="text-[10px] text-[#8A6304] font-extrabold uppercase">{previewProduct.categoryLabel}</div>
              )}
              <h4 className="font-bold text-slate-900 text-sm">{previewProduct.name}</h4>
              <div className="font-extrabold text-[#8A6304] text-base tabular-nums">
                {Number(previewProduct.price || 0).toLocaleString('fr-FR')} FCFA
              </div>
              {previewProduct.description && previewProduct.description.trim() && (
                <p className="text-xs text-slate-600">{previewProduct.description}</p>
              )}
              {Array.isArray(previewProduct.specs) && previewProduct.specs.length > 0 && (
                <ul className="pt-1 space-y-0.5 text-[11px] text-slate-600">
                  {previewProduct.specs.map((spec, sIdx) => (
                    <li key={sIdx} className="flex items-start gap-1">
                      <span className="text-[#8A6304] font-bold">•</span>
                      <span>{spec}</span>
                    </li>
                  ))}
                </ul>
              )}
              {resolveProductDatasheetUrl(previewProduct) && (
                <a
                  href={resolveProductDatasheetUrl(previewProduct) || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8A6304] hover:underline pt-1"
                >
                  <span className="material-symbols-outlined text-sm">picture_as_pdf</span>
                  <span>Fiche technique PDF</span>
                </a>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPreviewProduct(null)}
              className="w-full py-2 rounded-xl admin-gold-cta text-[#3B2600] font-bold text-xs cursor-pointer transition-colors"
            >
              Fermer l'Aperçu
            </button>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: MODIFIER MOT DE PASSE ADMIN SECONDAIRE
          ========================================================================= */}
      {editingSecondaryAdminPass && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2C2410]/25 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-4 space-y-3 border border-[#E6DEC8]">
            <h3 className="font-syne text-sm font-bold text-slate-900">
              Modifier le mot de passe de {editingSecondaryAdminPass.user.name}
            </h3>
            <p className="text-[11px] text-slate-500">
              Saisie manuelle obligatoire. {INVESTOR_PASSWORD_HINT}
            </p>
            {editingSecondaryAdminPass.error && (
              <div role="alert" className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-800 text-[11px] font-semibold">
                {editingSecondaryAdminPass.error}
              </div>
            )}
            <form onSubmit={handleSaveSecondaryAdminPassword} className="space-y-3">
              <div className="relative">
                <input
                  type={editingSecondaryAdminPass.showPass ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  disabled={Boolean(editingSecondaryAdminPass.busy)}
                  placeholder="Nouveau mot de passe fort"
                  value={editingSecondaryAdminPass.newPass}
                  onChange={(e) =>
                    setEditingSecondaryAdminPass({
                      ...editingSecondaryAdminPass,
                      newPass: e.target.value,
                      error: null
                    })
                  }
                  className="w-full bg-[#FFFDF7] border border-[#E6DEC8] rounded-lg p-2 pr-9 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setEditingSecondaryAdminPass({
                      ...editingSecondaryAdminPass,
                      showPass: !editingSecondaryAdminPass.showPass
                    })
                  }
                  aria-label={editingSecondaryAdminPass.showPass ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 p-1 rounded cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base">
                    {editingSecondaryAdminPass.showPass ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
              <input
                type={editingSecondaryAdminPass.showPass ? 'text' : 'password'}
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                disabled={Boolean(editingSecondaryAdminPass.busy)}
                placeholder="Confirmer le nouveau mot de passe"
                value={editingSecondaryAdminPass.confirmPass ?? ''}
                onChange={(e) =>
                  setEditingSecondaryAdminPass({
                    ...editingSecondaryAdminPass,
                    confirmPass: e.target.value,
                    error: null
                  })
                }
                className="w-full bg-[#FFFDF7] border border-[#E6DEC8] rounded-lg p-2 text-xs text-slate-900 outline-none focus:border-[#B8860B]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={Boolean(editingSecondaryAdminPass.busy)}
                  onClick={() => setEditingSecondaryAdminPass(null)}
                  className="flex-1 py-1.5 rounded-lg bg-[#FAF6EA] border border-[#E6DEC8] text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={Boolean(editingSecondaryAdminPass.busy)}
                  className="flex-1 py-1.5 rounded-lg admin-gold-cta text-[#3B2600] font-bold text-xs cursor-pointer shadow-2xs transition-colors"
                >
                  {editingSecondaryAdminPass.busy ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: CONFIRMATION GÉNÉRIQUE
          ========================================================================= */}
      {confirmModal.isOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#2C2410]/25 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-4 space-y-3 border border-slate-200">
            <h3 className="font-syne text-sm font-bold text-slate-900">{confirmModal.title}</h3>
            <p className="text-xs text-slate-600">{confirmModal.message}</p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={confirmModalBusy}
                onClick={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
                className="flex-1 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={confirmModalBusy}
                onClick={async () => {
                  if (confirmModalBusy) return;
                  setConfirmModalBusy(true);
                  try {
                    await Promise.resolve(confirmModal.onConfirm());
                  } finally {
                    setConfirmModalBusy(false);
                  }
                }}
                className="flex-1 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer shadow-sm disabled:opacity-60"
              >
                {confirmModalBusy ? 'Traitement...' : 'Confirmer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: SUPPRESSION PRODUIT PAR DESTINATION
          ========================================================================= */}
      {deleteProductTargetModal.isOpen && deleteProductTargetModal.product && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#2C2410]/25 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5 space-y-3.5 border border-slate-200">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-syne text-sm font-bold text-slate-900">Supprimer ce produit ?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Produit :{' '}
                  <span className="font-bold text-slate-900">
                    {formatProductTitle(deleteProductTargetModal.product.name)}
                  </span>
                  {deleteProductTargetModal.product.ref?.trim() ? ` (${deleteProductTargetModal.product.ref.trim()})` : ''}
                </p>
              </div>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FBF7EC] text-[#7A5403] border border-[#E5D29A] text-[10px] font-bold shrink-0">
                {getProductPublicationBadge(deleteProductTargetModal.product).label}
              </span>
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-bold text-slate-800">
                Choisissez où supprimer ce produit :
              </p>

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteProductTargetModal.deleteMobile}
                  onChange={(e) =>
                    setDeleteProductTargetModal((prev) => ({
                      ...prev,
                      deleteMobile: e.target.checked,
                      error: null
                    }))
                  }
                  className="mt-0.5 rounded text-[#8A6304] focus:ring-0"
                />
                <span className="text-xs font-bold text-slate-900">
                  Application mobile (base principale Supabase)
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteProductTargetModal.deleteWebsite}
                  onChange={(e) =>
                    setDeleteProductTargetModal((prev) => ({
                      ...prev,
                      deleteWebsite: e.target.checked,
                      error: null
                    }))
                  }
                  className="mt-0.5 rounded text-[#8A6304] focus:ring-0"
                />
                <span className="text-xs font-bold text-slate-900">
                  Site officiel (base secondaire siteSupabase)
                </span>
              </label>
            </div>

            {deleteProductTargetModal.error && (
              <div
                role="alert"
                className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold"
              >
                {deleteProductTargetModal.error}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={deleteProductTargetModal.busy}
                onClick={() =>
                  setDeleteProductTargetModal({
                    isOpen: false,
                    product: null,
                    deleteMobile: true,
                    deleteWebsite: false,
                    error: null,
                    busy: false
                  })
                }
                className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={deleteProductTargetModal.busy}
                onClick={async () => {
                  const targetProd = deleteProductTargetModal.product;
                  if (!targetProd || deleteProductTargetModal.busy) return;
                  if (!deleteProductTargetModal.deleteMobile && !deleteProductTargetModal.deleteWebsite) {
                    setDeleteProductTargetModal((prev) => ({
                      ...prev,
                      error: 'Sélectionnez au moins une destination à supprimer.'
                    }));
                    return;
                  }
                  if (deleteProductTargetModal.deleteWebsite && !effectiveSiteSupabaseConfigured) {
                    setDeleteProductTargetModal((prev) => ({
                      ...prev,
                      error:
                        'Le client siteSupabase n’est pas configuré (VITE_SITE_SUPABASE_URL et VITE_SITE_SUPABASE_ANON_KEY requis).'
                    }));
                    return;
                  }

                  const deleteTargets: PublishDestinationSelection = {
                    mobile: deleteProductTargetModal.deleteMobile,
                    website: deleteProductTargetModal.deleteWebsite
                  };

                  setDeleteProductTargetModal((prev) => ({ ...prev, busy: true, error: null }));
                  try {
                    const deleted = await Promise.resolve(onDeleteProduct(targetProd.id, deleteTargets));
                    if (deleted !== false) {
                      const targetLabel = getProductPublicationBadge({
                        publishedOnMobile: deleteTargets.mobile,
                        publishedOnWebsite: deleteTargets.website
                      }).label;
                      onAddAuditLog({
                        author: currentAdminName,
                        date: new Date().toLocaleString('fr-FR'),
                        actionType: 'delete_product',
                        description: `Suppression du produit "${targetProd.name}" (${targetProd.ref}) [${targetLabel}]`,
                        entityType: 'product',
                        previousState: targetProd,
                        targetId: targetProd.id
                      });
                    }
                    setDeleteProductTargetModal({
                      isOpen: false,
                      product: null,
                      deleteMobile: true,
                      deleteWebsite: false,
                      error: null,
                      busy: false
                    });
                  } catch (err) {
                    setDeleteProductTargetModal((prev) => ({
                      ...prev,
                      busy: false,
                      error:
                        err instanceof Error ? err.message : 'Erreur lors de la suppression du produit.'
                    }));
                  }
                }}
                className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer shadow-sm disabled:opacity-60"
              >
                {deleteProductTargetModal.busy ? 'Suppression...' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: SUPPRESSION PAR DESTINATION (BOUTIQUES, FORMATIONS, INVESTISSEMENTS)
          ========================================================================= */}
      {deleteEntityModal.isOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#2C2410]/25 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5 space-y-3.5 border border-slate-200">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-syne text-sm font-bold text-slate-900">{deleteEntityModal.title}</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Élément :{' '}
                  <span className="font-bold text-slate-900">{deleteEntityModal.itemName}</span>
                  {deleteEntityModal.itemMeta ? ` (${deleteEntityModal.itemMeta})` : ''}
                </p>
              </div>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FBF7EC] text-[#7A5403] border border-[#E5D29A] text-[10px] font-bold shrink-0">
                {deleteEntityModal.badgeLabel}
              </span>
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-bold text-slate-800">
                Choisissez où supprimer cet élément :
              </p>

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteEntityModal.deleteMobile}
                  onChange={(e) =>
                    setDeleteEntityModal((prev) => ({
                      ...prev,
                      deleteMobile: e.target.checked,
                      error: null
                    }))
                  }
                  className="mt-0.5 rounded text-[#8A6304] focus:ring-0"
                />
                <span className="text-xs font-bold text-slate-900">
                  Application mobile (base principale Supabase)
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteEntityModal.deleteWebsite}
                  onChange={(e) =>
                    setDeleteEntityModal((prev) => ({
                      ...prev,
                      deleteWebsite: e.target.checked,
                      error: null
                    }))
                  }
                  className="mt-0.5 rounded text-[#8A6304] focus:ring-0"
                />
                <span className="text-xs font-bold text-slate-900">
                  Site officiel (base secondaire siteSupabase)
                </span>
              </label>
            </div>

            {deleteEntityModal.error && (
              <div
                role="alert"
                className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold"
              >
                {deleteEntityModal.error}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={deleteEntityModal.busy}
                onClick={() =>
                  setDeleteEntityModal((prev) => ({ ...prev, isOpen: false, error: null, busy: false }))
                }
                className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={deleteEntityModal.busy}
                onClick={async () => {
                  if (deleteEntityModal.busy) return;
                  const targetErr = validatePublishTargets({
                    mobile: deleteEntityModal.deleteMobile,
                    website: deleteEntityModal.deleteWebsite
                  });
                  if (targetErr) {
                    setDeleteEntityModal((prev) => ({ ...prev, error: targetErr }));
                    return;
                  }
                  setDeleteEntityModal((prev) => ({ ...prev, busy: true, error: null }));
                  try {
                    await Promise.resolve(
                      deleteEntityModal.onConfirm({
                        mobile: deleteEntityModal.deleteMobile,
                        website: deleteEntityModal.deleteWebsite
                      })
                    );
                    setDeleteEntityModal((prev) => ({ ...prev, isOpen: false, busy: false, error: null }));
                  } catch (err) {
                    setDeleteEntityModal((prev) => ({
                      ...prev,
                      busy: false,
                      error: err instanceof Error ? err.message : 'Erreur réseau lors de la suppression.'
                    }));
                  }
                }}
                className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer shadow-sm disabled:opacity-60"
              >
                {deleteEntityModal.busy ? 'Suppression...' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: GESTION & SUPPRESSION DES GROUPES / FAMILLES */}
      {isAddGroupModalOpen && hasPerm('manage_products') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2C2410]/25 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl p-5 space-y-4 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#8A6304] text-xl">category</span>
                <h3 className="font-syne text-sm font-bold text-slate-900">
                  Gestion des Groupes &amp; Familles de Composants
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddGroupModalOpen(false)}
                className="w-7 h-7 rounded bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-sm">close</span>
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Gérez l'ensemble des familles de produits. Vous pouvez supprimer n'importe quel groupe existant (y compris ceux d'origine) ou en créer de nouveaux.
            </p>

            {/* Sélecteur de rayon */}
            <div>
              <label className="text-[11px] font-bold text-slate-700 block mb-1">
                Sélectionner le Rayon / Domaine :
              </label>
              <select
                value={newGroupDomain}
                onChange={(e) => setNewGroupDomain(e.target.value as any)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-bold outline-none focus:border-[#B8860B]"
              >
                <option value="electronique">⚡ Boutique Électronique</option>
                <option value="electrotechnique">🏭 Boutique Électrotechnique</option>
                <option value="informatique">💻 Boutique Informatique</option>
              </select>
            </div>

            {/* Liste des groupes existants dans ce rayon avec bouton supprimer */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                <span className="tabular-nums">Groupes existants dans ce rayon ({(domainGroups?.[newGroupDomain] || []).length})</span>
                <span className="text-[10px] text-slate-400">Suppression immédiate</span>
              </div>

              <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/50">
                {(domainGroups?.[newGroupDomain] || []).length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400 italic">
                    Aucun groupe enregistré pour ce rayon.
                  </div>
                ) : (
                  (domainGroups?.[newGroupDomain] || []).map((grp) => (
                    <div
                      key={grp.id}
                      className="p-2.5 px-3 flex items-center justify-between gap-2 hover:bg-white transition-colors text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900">{grp.label}</span>
                        <span className="text-[10px] font-mono text-slate-400 ml-2">({grp.id})</span>
                      </div>

                      {hasPerm('delete_products') && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmModal({
                              isOpen: true,
                              title: 'Supprimer ce groupe ?',
                              message: `Confirmez-vous la suppression du groupe "${grp.label}" ? Ce groupe ne sera plus proposé dans les filtres de la boutique.`,
                              onConfirm: async () => {
                                let ok: boolean | void = true;
                                if (onDeleteGroup) {
                                  ok = await Promise.resolve(onDeleteGroup(newGroupDomain, grp.id));
                                }
                                if (ok !== false) {
                                  onAddAuditLog({
                                    author: currentAdminName,
                                    date: new Date().toLocaleString('fr-FR'),
                                    actionType: 'delete_custom_group',
                                    description: `Suppression du groupe "${grp.label}" au rayon ${newGroupDomain}`,
                                    entityType: 'product'
                                  });
                                  setGroupModalFeedback(`Groupe "${grp.label}" supprimé définitivement.`);
                                }
                                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                              }
                            });
                          }}
                          className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-600 font-bold text-[10px] cursor-pointer flex items-center gap-1 transition-colors"
                          title="Supprimer ce groupe"
                        >
                          <span className="material-symbols-outlined text-xs">delete</span>
                          <span>Supprimer</span>
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {groupModalFeedback && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
                <span>{groupModalFeedback}</span>
                <button
                  type="button"
                  onClick={() => setGroupModalFeedback(null)}
                  className="text-emerald-700 font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Formulaire d'ajout de nouveau groupe */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newGroupLabel.trim()) return;
                const cleanLabel = newGroupLabel.trim();
                const cleanId = cleanLabel.toLowerCase().replace(/[^a-z0-9]/g, '_');
                let ok: boolean | void = true;
                if (onAddGroup) {
                  ok = await Promise.resolve(
                    onAddGroup(newGroupDomain, { id: cleanId, label: cleanLabel, domain: newGroupDomain })
                  );
                } else if (onAddCustomGroup) {
                  onAddCustomGroup(newGroupDomain, { id: cleanId, label: cleanLabel });
                }
                if (ok !== false) {
                  onAddAuditLog({
                    author: currentAdminName,
                    date: new Date().toLocaleString('fr-FR'),
                    actionType: 'create_custom_group',
                    description: `Création du groupe "${cleanLabel}" au rayon ${newGroupDomain}`,
                    entityType: 'product'
                  });
                  setGroupModalFeedback(`Groupe / Famille "${cleanLabel}" créé avec succès pour le rayon ${newGroupDomain}.`);
                  setNewGroupLabel('');
                }
              }}
              className="space-y-3 text-xs pt-2 border-t border-slate-100"
            >
              <h4 className="font-bold text-slate-900 flex items-center gap-1">
                <span className="material-symbols-outlined text-sm text-[#8A6304]">add_circle</span>
                <span>Ajouter un nouveau groupe dans ce rayon</span>
              </h4>

              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={newGroupLabel}
                  onChange={(e) => setNewGroupLabel(e.target.value)}
                  placeholder="Ex: Automates &amp; PLC Siemens, Modules LoRa..."
                  className="flex-1 bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 outline-none focus:border-[#B8860B] focus:bg-white font-medium"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl admin-gold-cta font-bold text-[#3B2600] text-xs cursor-pointer shadow-2xs shrink-0 flex items-center gap-1 transition-colors"
                >
                  <span className="material-symbols-outlined text-sm">add</span>
                  <span>Ajouter</span>
                </button>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsAddGroupModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* MODAL: REMISE À ZÉRO TOTALE AVEC SÉCURITÉ RENFORCÉE */}
      {isTotalResetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#2C2410]/25 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-lg bg-white border-2 border-red-500 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh]">
            <div className="p-4 bg-red-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
                  <span className="material-symbols-outlined text-amber-300 text-2xl">warning</span>
                </div>
                <div>
                  <h3 className="font-syne font-black text-sm uppercase tracking-wide">
                    Remise à Zéro Totale — Zone de Haute Sécurité
                  </h3>
                  <span className="text-[10px] text-red-100 font-medium">
                    Réservé au Super-Administrateur Principal (Franck Kaboré)
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTotalResetModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto no-scrollbar space-y-4 text-xs text-slate-700">
              {resetSuccessMessage ? (
                <div className="p-6 text-center space-y-3">
                  <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <span className="material-symbols-outlined text-3xl">check_circle</span>
                  </div>
                  <h4 className="font-syne text-base font-bold text-slate-900">
                    Remise à Zéro Totale Terminée !
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Toutes les données métier ont été purgées avec succès. Une sauvegarde préalable a été enregistrée sur le serveur. Vos identifiants de Super-Administrateur sont strictement conservés.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsTotalResetModalOpen(false);
                      setResetSuccessMessage(null);
                    }}
                    className="w-full py-2.5 rounded-xl admin-gold-cta text-[#3B2600] font-bold text-xs uppercase cursor-pointer"
                  >
                    Fermer la Fenêtre
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setResetError(null);

                    if (!resetConfirmedCheckbox) {
                      setResetError('Veuillez cocher la case d’attestation confirmant la suppression irréversible.');
                      return;
                    }

                    setResetLoading(true);

                    try {
                      const res = await fetch('/api/admin/total-reset', {
                        method: 'POST',
                        credentials: 'same-origin',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({})
                      });
                      const data = await res.json();

                      if (!res.ok || !data.success) {
                        setResetError(data.error || 'Code maître invalide ou opération refusée.');
                        setResetLoading(false);
                        return;
                      }

                      if (onTotalReset) {
                        await onTotalReset();
                      }

                      setResetSuccessMessage('Toutes les données métier de l’application ont été effacées.');
                    } catch (err: any) {
                      setResetError(err.message || 'Erreur lors de la communication avec le serveur.');
                    } finally {
                      setResetLoading(false);
                    }
                  }}
                  className="space-y-4"
                >
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-red-950 space-y-1">
                    <span className="font-bold flex items-center gap-1.5 text-xs text-red-900">
                      <span className="material-symbols-outlined text-sm">lock_reset</span>
                      <span>Action Destructive &amp; Irréversible</span>
                    </span>
                    <p className="text-[11px] leading-relaxed text-red-900">
                      Cette commande supprime <strong>l’ensemble des données sans exception</strong> : tous les comptes clients, tous les comptes investisseurs, toutes les opérations créées, toutes les souscriptions, dépôts, retraits, activités, documents, messages et le journal d’audit.
                    </p>
                    <p className="text-[11px] font-bold text-emerald-800 pt-1">
                      ✓ Protection garantie : Vos identifiants de Super-Administrateur (Franck Kaboré) ainsi que le code du serveur restent préservés.
                    </p>
                  </div>

                  {resetError && (
                    <div className="p-3 bg-red-100 border border-red-400 rounded-xl text-red-900 text-xs font-semibold flex items-center gap-2">
                      <span className="material-symbols-outlined text-sm shrink-0">error</span>
                      <span>{resetError}</span>
                    </div>
                  )}

                  {/* 1. Bouton Télécharger la Sauvegarde préalable */}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between gap-3">
                    <div>
                      <span className="font-bold text-slate-800 block text-xs">
                        1. Sauvegarde Préalable Recommandée
                      </span>
                      <span className="text-[10px] text-slate-500">
                        Téléchargez une copie JSON complète avant d'effectuer la remise à zéro.
                      </span>
                    </div>
                    <a
                      href="/api/admin/backup"
                      download="backup-electromen-securite.json"
                      className="px-3 py-1.5 rounded-xl admin-gold-cta text-[#3B2600] font-bold text-xs flex items-center gap-1 cursor-pointer shrink-0 transition-colors shadow-2xs"
                    >
                      <span className="material-symbols-outlined text-sm">download</span>
                      <span>Télécharger JSON</span>
                    </a>
                  </div>

                  <p className="text-[11px] text-slate-600">
                    Cette action est autorisée par votre session administrateur active.
                  </p>

                  {/* Case d'attestation explicite */}
                  <div className="pt-1">
                    <label className="flex items-start gap-2.5 cursor-pointer select-none text-[11px] text-slate-800 leading-tight">
                      <input
                        type="checkbox"
                        checked={resetConfirmedCheckbox}
                        onChange={(e) => setResetConfirmedCheckbox(e.target.checked)}
                        className="w-4 h-4 mt-0.5 rounded text-red-600 focus:ring-red-500 border-slate-300"
                      />
                      <span className="font-semibold">
                        Je confirme vouloir exécuter la remise à zéro totale et je reconnais que toutes les données métier de l'application seront définitivement supprimées.
                      </span>
                    </label>
                  </div>

                  {/* Actions */}
                  <div className="pt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setIsTotalResetModalOpen(false)}
                      className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={resetLoading}
                      className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs uppercase tracking-wider cursor-pointer shadow-md flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-sm">restart_alt</span>
                      <span>{resetLoading ? 'Purge en cours...' : 'Exécuter la Remise à Zéro'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Exportation Produits pour Client */}
      <ExportProductsModal
        isOpen={isExportProductsOpen}
        onClose={() => setIsExportProductsOpen(false)}
        shopTitle="Catalogue Général Produits"
        domain="all"
        products={products}
        currentFilteredProducts={filteredCatalogProducts}
      />

      {/* Modal Importation Produits (CSV, Unitaire & Lot multiple) */}
      {onImportProducts && (
        <ImportProductsCsvModal
          isOpen={isImportCsvOpen}
          onClose={() => setIsImportCsvOpen(false)}
          existingProducts={products}
          domainGroups={domainGroups}
          onConfirmImport={async (items, options) => {
            const result = await onImportProducts(items, options);
            const modeLabel =
              options.importMode === 'single'
                ? 'Ajout unitaire réussi'
                : options.importMode === 'batch'
                ? 'Import multiple réussi'
                : `Import CSV réussi (${options.filename})`;
            setCsvImportFeedback(
              `${modeLabel} : ${result.createdCount} créé(s), ${result.updatedCount} mis à jour dans PostgreSQL.`
            );
            onAddAuditLog({
              author: currentAdminName,
              date: new Date().toLocaleDateString('fr-FR'),
              actionType: options.importMode === 'single' ? 'create_product' : 'import_products_csv',
              description: `${modeLabel} : ${result.createdCount} créé(s), ${result.updatedCount} mis à jour`,
              entityType: 'product'
            });
            return result;
          }}
        />
      )}
    </div>
  );
};
