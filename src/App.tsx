import React, { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Header } from './components/Header.tsx';
import { Navigation, TabType } from './components/Navigation.tsx';
import { isKnownPublicRoutePath, resolvePublicTabFromLocation } from './utils/publicRoute.ts';
import { ScreenAccueil } from './components/ScreenAccueil.tsx';
import type {
  RegisteredInvestor,
  InvestorMessage,
  BoutiqueSector,
  ShareAllocation
} from './components/ScreenBourseIR.tsx';
import { formatInvestorShortCode } from './utils/investorCode.ts';
import type { AdminRole, AuditAction } from './components/AdminPage.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AdminPermission, resolveAdminPermissions } from './data/adminPermissions.ts';
import { CreateAccountModal } from './components/CreateAccountModal.tsx';
import { NotificationCenterModal } from './components/NotificationCenterModal.tsx';
import { CartDrawer } from './components/CartDrawer.tsx';
import { SearchModal } from './components/SearchModal.tsx';
import { VideoPlayerModal } from './components/VideoPlayerModal.tsx';
import { DatasheetModal } from './components/DatasheetModal.tsx';
import { CertificateModal } from './components/CertificateModal.tsx';
import { ContractModal } from './components/ContractModal.tsx';
import { ProductDetailModal } from './components/ProductDetailModal.tsx';
import { WalletModal } from './components/WalletModal.tsx';
import { SharePaymentModal } from './components/SharePaymentModal.tsx';
import { EmailViewerModal } from './components/EmailViewerModal.tsx';
import { CourseEnrollmentModal } from './components/CourseEnrollmentModal.tsx';
import { BoutiquesDirectory } from './components/BoutiquesDirectory.tsx';
import { BusinessInfoSection } from './components/BusinessInfoSection.tsx';
import { CustomOrderRecord } from './components/CustomOrderModal.tsx';
import { PWAInstallBanner } from './components/PWAInstallButton.tsx';

const ScreenBoutiqueElectronique = React.lazy(() =>
  import('./components/ScreenBoutiqueElectronique.tsx').then((m) => ({ default: m.ScreenBoutiqueElectronique }))
);
const ScreenBoutiqueElectrotechnique = React.lazy(() =>
  import('./components/ScreenBoutiqueElectrotechnique.tsx').then((m) => ({ default: m.ScreenBoutiqueElectrotechnique }))
);
const ScreenBoutiqueInformatique = React.lazy(() =>
  import('./components/ScreenBoutiqueInformatique.tsx').then((m) => ({ default: m.ScreenBoutiqueInformatique }))
);
const ScreenSolutions = React.lazy(() =>
  import('./components/ScreenSolutions.tsx').then((m) => ({ default: m.ScreenSolutions }))
);
const ScreenBourseIR = React.lazy(() =>
  import('./components/ScreenBourseIR.tsx').then((m) => ({ default: m.ScreenBourseIR }))
);
const AdminPage = React.lazy(() =>
  import('./components/AdminPage.tsx').then((m) => ({ default: m.AdminPage }))
);
import {
  MarketplaceBoutique,
  CartItem,
  Product,
  AcademyConfig,
  BusinessProfileConfig,
  DEFAULT_ACADEMY_CONFIG,
  EMPTY_BUSINESS_PROFILE,
  Course,
  CourseEnrollment,
  CourseEnrollmentReceipt,
  CourseModule,
  InvestmentProject,
  ShareSubscription,
  WalletTransaction,
  InvestorWallet,
  EmailNotification,
  InvestorProfile,
  AppNotification,
  FundOperationRequest,
  ProfitDistribution,
  CategoryGroup,
  InvestorActivity,
  InvestorDocument,
  INITIAL_INVESTOR_ACTIVITIES,
  INITIAL_INVESTOR_DOCUMENTS,
  ELECTRONIQUE_GROUPS,
  ELECTROTECHNIQUE_GROUPS,
  INFORMATIQUE_GROUPS
} from './data/mockData.ts';
import {
  buildProductSlug,
  clearSiteProductExistenceCache,
  deleteActivityFromSiteSupabase,
  deleteBoutiqueFromSiteSupabase,
  deleteCourseFromSiteSupabase,
  deleteDocumentFromSiteSupabase,
  deleteOperationFromSiteSupabase,
  deleteProductFromSiteSupabase,
  fetchActivitiesFromSiteSupabase,
  fetchBoutiquesFromSiteSupabase,
  fetchCoursesFromSiteSupabase,
  fetchDocumentsFromSiteSupabase,
  fetchOperationsFromSiteSupabase,
  fetchProductsFromSiteSupabase,
  getProductPublicationDestinations,
  getPublicationDestinations,
  isSiteSupabaseConfigured,
  mergeAdminCatalogProducts,
  mergeAdminEntitiesByDestination,
  normalizeSiteProductSku,
  type PublishDestinationSelection,
  SiteSupabaseError,
  saveActivityToSiteSupabase,
  saveBoutiqueToSiteSupabase,
  fetchAcademySettingsFromSiteSupabase,
  saveAcademySettingsToSiteSupabase,
  saveCourseToSiteSupabase,
  saveDocumentToSiteSupabase,
  saveOperationToSiteSupabase,
  subscribeToSiteSupabaseRealtime,
  syncProductToSiteSupabase
} from './utils/siteSupabase.ts';
import {
  areEquivalentHeroImageUrls,
  mergeAcademyConfigByRecency,
  mergeRowsByUpdatedAt,
  type AcademySaveOptions,
  type AcademySaveResult
} from './utils/academyPersistence.ts';
import {
  detectStorefrontChannel,
  isProductVisibleOnChannel,
  NO_CACHE_FETCH_INIT,
  normalizeClientProduct,
  resolveProductVisibility,
  withNoCacheParam
} from './utils/productFormat.ts';
import {
  clearOfflineCourses,
  invalidateCatalogCache,
  isCatalogCacheFresh,
  loadCartItems,
  loadOfflineActivities,
  loadOfflineBoutiques,
  loadOfflineConfig,
  loadOfflineDocuments,
  loadOfflineGroups,
  loadOfflineProducts,
  loadOfflineProjects,
  markCatalogCacheUpdated,
  saveCartItems,
  saveOfflineActivities,
  saveOfflineBoutiques,
  saveOfflineConfig,
  saveOfflineCourses,
  saveOfflineDocuments,
  saveOfflineGroups,
  saveOfflineProducts,
  saveOfflineProjects
} from './utils/offlineCache.ts';
import {
  canTriggerWithCooldown,
  fetchJsonDeduplicated
} from './utils/requestGuard.ts';
import { sanitizeSafeNavigationUrl } from './utils/validation.ts';
import {
  adminApiDelete,
  adminApiFetch,
  AdminApiError,
  buildAdminAuthHeaders,
  clearAdminSessionToken,
  clearAllTombstones,
  filterTombstonedEntities,
  installAdminFetchInterceptor,
  markEntityDeleted,
  onAdminUnauthorized,
  reconcileTombstones,
  setAdminSessionToken,
  syncDeletedEntityIds,
  unmarkEntityDeleted
} from './utils/adminApi.ts';

installAdminFetchInterceptor();

const DEFAULT_PROFILE: InvestorProfile = {
  id: '#EM-INV-4541',
  name: 'Franck Kaboré',
  email: 'franckkabore454@gmail.com',
  phone: '+226 65 48 47 38',
  city: 'Ouagadougou',
  isVerified: true,
  registeredDate: '21 Octobre 2026'
};

const COURSE_RECEIPTS_STORAGE_KEY = 'electromen_course_enrollment_receipts_v1';

function loadCourseReceipts(): CourseEnrollmentReceipt[] {
  try {
    const raw = localStorage.getItem(COURSE_RECEIPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CourseEnrollmentReceipt =>
        Boolean(item && typeof item.enrollmentId === 'string' && typeof item.receiptToken === 'string')
    );
  } catch {
    return [];
  }
}

function saveCourseReceipts(receipts: CourseEnrollmentReceipt[]): void {
  try {
    localStorage.setItem(COURSE_RECEIPTS_STORAGE_KEY, JSON.stringify(receipts.slice(0, 50)));
  } catch {
    // ignore storage quota errors
  }
}

export default function App() {
  const initialPublicTabRef = useRef<TabType | null | undefined>(undefined);
  if (initialPublicTabRef.current === undefined) {
    try {
      const resolved = resolvePublicTabFromLocation(window.location);
      initialPublicTabRef.current = resolved;
      console.info('[ROUTE-TRACE] init', {
        pathname: window.location.pathname,
        search: window.location.search,
        hash: window.location.hash,
        resolvedTab: resolved,
        finalTab: resolved || 'accueil'
      });
    } catch {
      initialPublicTabRef.current = null;
    }
  }
  const openedViaInvestmentUrlRef = useRef<boolean>(initialPublicTabRef.current === 'bourse');
  const lastTabTraceSourceRef = useRef<string>('init');

  // Flagship Accueil is the default landing tab (or /investissement, #investissement, ?tab= deep link)
  const [currentTab, setCurrentTabState] = useState<TabType>(() => initialPublicTabRef.current || 'accueil');
  const setCurrentTab = useCallback(
    (next: TabType | ((prev: TabType) => TabType), source = 'manual') => {
      lastTabTraceSourceRef.current = source;
      setCurrentTabState((prev) => {
        const target = typeof next === 'function' ? next(prev) : next;
        if (target !== prev) {
          try {
            console.info('[ROUTE-TRACE] setCurrentTab', {
              from: prev,
              to: target,
              source,
              pathname: window.location.pathname,
              search: window.location.search,
              hash: window.location.hash
            });
          } catch {
            // ignore
          }
        }
        return target;
      });
    },
    []
  );
  const [currentAdminRole, setCurrentAdminRole] = useState<AdminRole | null>(null);
  const [bourseSectionTrigger, setBourseSectionTrigger] = useState<
    | {
        section: 'operations' | 'dashboard' | 'activities' | 'messages';
        nonce: number;
      }
    | undefined
  >(() =>
    initialPublicTabRef.current === 'bourse'
      ? { section: 'operations', nonce: Date.now() }
      : undefined
  );
  const currentAdminRoleRef = useRef<AdminRole | null>(null);
  currentAdminRoleRef.current = currentAdminRole;
  const [currentAdminName, setCurrentAdminName] = useState<string>('');
  const [currentAdminPermissions, setCurrentAdminPermissions] = useState<AdminPermission[]>([]);

  const hasAdminPermission = (permission: AdminPermission): boolean => {
    if (!currentAdminRole) return false;
    if (currentAdminRole === 'admin_principal') return true;
    return currentAdminPermissions.includes(permission);
  };

  // Personal profile with local persistence: null by default for unauthenticated users
  const [currentProfile, setCurrentProfile] = useState<InvestorProfile | null>(() => {
    try {
      const saved = localStorage.getItem('electromen_current_profile');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          parsed &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed) &&
          typeof parsed.email === 'string' &&
          typeof parsed.name === 'string'
        ) {
          return parsed as InvestorProfile;
        }
      }
    } catch {
      // fallback
    }
    return null;
  });

  useEffect(() => {
    try {
      if (currentProfile) {
        localStorage.setItem('electromen_current_profile', JSON.stringify(currentProfile));
      } else {
        localStorage.removeItem('electromen_current_profile');
      }
    } catch {
      // ignore
    }
  }, [currentProfile]);

  // Catalog Products state loaded from 10-min local cache first, then PostgreSQL Neon with degraded fallback
  const [products, setProducts] = useState<Product[]>(() =>
    filterTombstonedEntities('products', loadOfflineProducts())
  );
  const storefrontChannel = useMemo(() => detectStorefrontChannel(), []);
  const [adminProductsList, setAdminProductsList] = useState<Product[] | null>(null);
  const [siteProducts, setSiteProducts] = useState<Product[]>([]);
  const [siteBoutiques, setSiteBoutiques] = useState<MarketplaceBoutique[]>([]);
  const [siteCourses, setSiteCourses] = useState<Course[]>([]);
  const [siteProjects, setSiteProjects] = useState<InvestmentProject[]>([]);
  const [siteActivities, setSiteActivities] = useState<InvestorActivity[]>([]);
  const [siteDocuments, setSiteDocuments] = useState<InvestorDocument[]>([]);
  const siteSupabaseConfigured = isSiteSupabaseConfigured();
  const [isLoadingProducts, setIsLoadingProducts] = useState<boolean>(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
    return !isCatalogCacheFresh();
  });
  const [productsLoadError, setProductsLoadError] = useState<string | null>(null);
  const [syncToast, setSyncToast] = useState<{
    kind: 'success' | 'warning' | 'error';
    action?: string;
    target?: string;
    code?: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!syncToast) return;
    // Seuls les messages de succès se ferment automatiquement :
    // les avertissements et erreurs restent affichés pour diagnostic / capture d'écran.
    if (syncToast.kind !== 'success') return;
    const timer = window.setTimeout(() => {
      setSyncToast(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [syncToast]);

  const fetchSiteProductsNow = useCallback(async () => {
    if (!siteSupabaseConfigured) {
      setSiteProducts([]);
      setSiteBoutiques([]);
      setSiteCourses([]);
      setSiteProjects([]);
      setSiteActivities([]);
      setSiteDocuments([]);
      return;
    }

    const [
      prodRes,
      boutiquesRes,
      coursesRes,
      opsRes,
      activitiesRes,
      docsRes
    ] = await Promise.allSettled([
      fetchProductsFromSiteSupabase(),
      fetchBoutiquesFromSiteSupabase(),
      fetchCoursesFromSiteSupabase(),
      fetchOperationsFromSiteSupabase(),
      fetchActivitiesFromSiteSupabase(),
      fetchDocumentsFromSiteSupabase()
    ]);

    if (!catalogMountedRef.current) return;

    if (prodRes.status === 'fulfilled') {
      setSiteProducts(filterTombstonedEntities('products', prodRes.value));
    } else {
      console.warn('Impossible de charger les produits du site officiel (siteSupabase) :', prodRes.reason);
    }
    if (boutiquesRes.status === 'fulfilled') {
      setSiteBoutiques(filterTombstonedEntities('boutiques', boutiquesRes.value));
    } else {
      console.warn('Impossible de charger les boutiques du site officiel (siteSupabase) :', boutiquesRes.reason);
    }
    if (coursesRes.status === 'fulfilled') {
      setSiteCourses(filterTombstonedEntities('courses', coursesRes.value));
    } else {
      console.warn('Impossible de charger les formations du site officiel (siteSupabase) :', coursesRes.reason);
    }
    if (opsRes.status === 'fulfilled') {
      setSiteProjects(filterTombstonedEntities('projects', opsRes.value));
    } else {
      console.warn('Impossible de charger les opérations du site officiel (siteSupabase) :', opsRes.reason);
    }
    if (activitiesRes.status === 'fulfilled') {
      setSiteActivities(filterTombstonedEntities('activities', activitiesRes.value));
    } else {
      console.warn('Impossible de charger les activités du site officiel (siteSupabase) :', activitiesRes.reason);
    }
    if (docsRes.status === 'fulfilled') {
      setSiteDocuments(filterTombstonedEntities('documents', docsRes.value));
    } else {
      console.warn('Impossible de charger les documents du site officiel (siteSupabase) :', docsRes.reason);
    }
  }, [siteSupabaseConfigured]);

  const storefrontProducts = useMemo(
    () =>
      Array.isArray(products)
        ? products.filter((p) => isProductVisibleOnChannel(p, storefrontChannel))
        : [],
    [products, storefrontChannel]
  );

  const adminCatalogProducts = useMemo(
    () =>
      mergeAdminCatalogProducts(
        adminProductsList ?? products,
        siteProducts,
        siteSupabaseConfigured
      ),
    [adminProductsList, products, siteProducts, siteSupabaseConfigured]
  );

  const applyServerGroups = useCallback(
    (
      rawGroups:
        | Partial<Record<'electronique' | 'electrotechnique' | 'informatique', CategoryGroup[]>>
        | null
        | undefined,
      persistOffline = true
    ) => {
      if (!rawGroups || typeof rawGroups !== 'object' || Array.isArray(rawGroups)) return;
      const nextGroups = {
        electronique: Array.isArray(rawGroups.electronique)
          ? rawGroups.electronique
          : ELECTRONIQUE_GROUPS,
        electrotechnique: Array.isArray(rawGroups.electrotechnique)
          ? rawGroups.electrotechnique
          : ELECTROTECHNIQUE_GROUPS,
        informatique: Array.isArray(rawGroups.informatique)
          ? rawGroups.informatique
          : INFORMATIQUE_GROUPS
      };
      setDomainGroups(nextGroups);
      if (persistOffline) {
        saveOfflineGroups(nextGroups);
      }
    },
    []
  );

  const hydrateFromOfflineCache = useCallback((): boolean => {
    const cachedGroups = loadOfflineGroups();
    if (cachedGroups) {
      applyServerGroups(cachedGroups, false);
    }
    const cachedBoutiquesRaw = loadOfflineBoutiques();
    if (cachedBoutiquesRaw !== null) {
      setMarketplaceBoutiques(filterTombstonedEntities('boutiques', cachedBoutiquesRaw));
    }
    const cachedProjects = loadOfflineProjects();
    if (cachedProjects !== null) setProjects(filterTombstonedEntities('projects', cachedProjects));
    const cachedActivities = loadOfflineActivities();
    if (cachedActivities !== null) setInvestorActivities(filterTombstonedEntities('activities', cachedActivities));
    const cachedDocuments = loadOfflineDocuments();
    if (cachedDocuments !== null) setInvestorDocuments(filterTombstonedEntities('documents', cachedDocuments));
    const cachedConfig = loadOfflineConfig();
    if (cachedConfig) {
      if (cachedConfig.heroVideoUrl) setHeroVideoUrl(cachedConfig.heroVideoUrl);
      if (cachedConfig.academyConfig) {
        setAcademyConfig((prev) =>
          mergeAcademyConfigByRecency(prev, cachedConfig.academyConfig, { source: 'bootstrap' })
        );
      }
      if (cachedConfig.businessProfile && typeof cachedConfig.businessProfile === 'object') {
        setBusinessProfile({ ...EMPTY_BUSINESS_PROFILE, ...cachedConfig.businessProfile });
      }
      if (typeof cachedConfig.isMaintenanceMode === 'boolean') setIsMaintenanceMode(cachedConfig.isMaintenanceMode);
      if (typeof cachedConfig.isInvestorChatOpen === 'boolean') setIsInvestorChatOpen(cachedConfig.isInvestorChatOpen);
      if (typeof cachedConfig.isInvestmentsOpen === 'boolean') setIsInvestmentsOpen(cachedConfig.isInvestmentsOpen);
    }

    const cachedProducts = filterTombstonedEntities('products', loadOfflineProducts());
    if (cachedProducts.length > 0) {
      setProducts(cachedProducts);
      setProductsLoadError(null);
      return true;
    }
    return false;
  }, [applyServerGroups]);

  const catalogMountedRef = useRef<boolean>(true);
  const isSavingAcademyRef = useRef<boolean>(false);
  const lastAcademySyncErrorRef = useRef<string | null>(null);
  useEffect(() => {
    catalogMountedRef.current = true;
    return () => {
      catalogMountedRef.current = false;
    };
  }, []);

  const applyBootstrapConfig = useCallback(
    (configData: {
      heroVideoUrl?: string;
      formationsVideoUrl?: string;
      academyConfig?: AcademyConfig;
      businessProfile?: BusinessProfileConfig;
      customAdminUrl?: string;
      adminUrlVersion?: number;
      isMaintenanceMode?: boolean;
      isInvestorChatOpen?: boolean;
      isInvestmentsOpen?: boolean;
      boutiques?: MarketplaceBoutique[];
      needsAdminSetup?: boolean;
    }) => {
      if (configData.heroVideoUrl !== undefined) {
        const rawHeroVideo = typeof configData.heroVideoUrl === 'string' ? configData.heroVideoUrl.trim() : '';
        if (
          !rawHeroVideo ||
          (!rawHeroVideo.includes('BigBuckBunny') && !rawHeroVideo.includes('commondatastorage'))
        ) {
          setHeroVideoUrl(rawHeroVideo);
        }
      }
      let nextMergedAcademy: AcademyConfig | undefined;
      if (
        !isSavingAcademyRef.current &&
        configData.academyConfig &&
        typeof configData.academyConfig === 'object'
      ) {
        setAcademyConfig((prev) => {
          const merged = mergeAcademyConfigByRecency(prev, configData.academyConfig, {
            source: 'bootstrap'
          });
          nextMergedAcademy = merged;
          return merged;
        });
      }
      if (configData.businessProfile && typeof configData.businessProfile === 'object') {
        setBusinessProfile({ ...EMPTY_BUSINESS_PROFILE, ...configData.businessProfile });
      }
      if (configData.customAdminUrl) setAdminCustomUrl(configData.customAdminUrl);
      if (typeof configData.adminUrlVersion === 'number') {
        setAdminUrlVersion(configData.adminUrlVersion);
      }
      if (typeof configData.isMaintenanceMode === 'boolean') {
        setIsMaintenanceMode(configData.isMaintenanceMode);
      }
      if (typeof configData.isInvestorChatOpen === 'boolean') {
        setIsInvestorChatOpen(configData.isInvestorChatOpen);
      }
      if (typeof configData.isInvestmentsOpen === 'boolean') {
        setIsInvestmentsOpen(configData.isInvestmentsOpen);
        setInvestmentsConfigLoaded(true);
      }
      if (Array.isArray(configData.boutiques)) {
        const normalizedBoutiques = reconcileTombstones(
          'boutiques',
          configData.boutiques.map((b) => ({
            ...b,
            name: String(b.name || '').replace(/^ELECTRO-MEN\s*/i, '').trim()
          }))
        );
        setMarketplaceBoutiques(normalizedBoutiques);
        saveOfflineBoutiques(normalizedBoutiques);
      }
      const prevOfflineCfg = loadOfflineConfig() || {};
      saveOfflineConfig({
        ...prevOfflineCfg,
        ...(configData.heroVideoUrl !== undefined ? { heroVideoUrl: configData.heroVideoUrl } : {}),
        ...(nextMergedAcademy ? { academyConfig: nextMergedAcademy } : {}),
        ...(configData.businessProfile && typeof configData.businessProfile === 'object'
          ? { businessProfile: { ...EMPTY_BUSINESS_PROFILE, ...configData.businessProfile } }
          : {}),
        ...(typeof configData.isMaintenanceMode === 'boolean'
          ? { isMaintenanceMode: configData.isMaintenanceMode }
          : {}),
        ...(typeof configData.isInvestorChatOpen === 'boolean'
          ? { isInvestorChatOpen: configData.isInvestorChatOpen }
          : {}),
        ...(typeof configData.isInvestmentsOpen === 'boolean'
          ? { isInvestmentsOpen: configData.isInvestmentsOpen }
          : {})
      });
      if (typeof configData.needsAdminSetup === 'boolean') {
        setNeedsAdminSetup(configData.needsAdminSetup);
      }
    },
    []
  );

  const fetchProductsNow = useCallback(
    async (showSpinner = false, forceRefresh = false): Promise<void> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const hasCached = hydrateFromOfflineCache();
        setIsLoadingProducts(false);
        if (!hasCached) {
          setProductsLoadError(
            'Mode hors ligne : aucun catalogue local enregistré pour le moment.'
          );
        }
        return;
      }

      if (!forceRefresh && isCatalogCacheFresh()) {
        const cached = filterTombstonedEntities('products', loadOfflineProducts());
        if (cached.length > 0) {
          setProducts(cached);
          const cachedGroups = loadOfflineGroups();
          if (cachedGroups) applyServerGroups(cachedGroups, false);
          const cachedBoutiquesRaw = loadOfflineBoutiques();
          if (cachedBoutiquesRaw !== null) {
            setMarketplaceBoutiques(filterTombstonedEntities('boutiques', cachedBoutiquesRaw));
          }
          setProductsLoadError(null);
          setIsLoadingProducts(false);
          return;
        }
      }

      if (showSpinner) setIsLoadingProducts(true);
      setProductsLoadError(null);

      try {
        const data = await fetchJsonDeduplicated<{
          products?: Product[];
          deletedProductIds?: string[];
          deletedCourseIds?: string[];
          groups?: Partial<Record<'electronique' | 'electrotechnique' | 'informatique', CategoryGroup[]>>;
          operations?: InvestmentProject[];
          courses?: Course[];
          activities?: InvestorActivity[];
          documents?: InvestorDocument[];
          config?: {
            heroVideoUrl?: string;
            formationsVideoUrl?: string;
            academyConfig?: AcademyConfig;
            customAdminUrl?: string;
            isMaintenanceMode?: boolean;
            isInvestorChatOpen?: boolean;
            isInvestmentsOpen?: boolean;
            businessProfile?: BusinessProfileConfig;
            boutiques?: MarketplaceBoutique[];
            needsAdminSetup?: boolean;
          };
        }>(
          'catalog-bootstrap',
          withNoCacheParam(`/api/catalog-bootstrap?target=${storefrontChannel}`),
          {
            ...NO_CACHE_FETCH_INIT,
            timeoutMs: 7500
          }
        );

        if (!catalogMountedRef.current) return;

        if (data && Array.isArray(data.deletedProductIds)) {
          syncDeletedEntityIds('products', data.deletedProductIds);
        }
        if (data && Array.isArray(data.deletedCourseIds)) {
          syncDeletedEntityIds('courses', data.deletedCourseIds);
        }

        if (data && Array.isArray(data.products)) {
          const validRawProducts = data.products.filter(
            (item: unknown): item is Product =>
              Boolean(item && typeof item === 'object' && !Array.isArray(item) && typeof (item as Product).id === 'string')
          );
          const normalizedList = reconcileTombstones(
            'products',
            validRawProducts.map(normalizeClientProduct)
          );
          setProducts(normalizedList);
          saveOfflineProducts(normalizedList);
          setProductsLoadError(null);
          applyServerGroups(data.groups);

          if (Array.isArray(data.operations)) {
            const validOps = reconcileTombstones(
              'projects',
              data.operations.filter(
                (op: unknown): op is InvestmentProject =>
                  Boolean(op && typeof op === 'object' && !Array.isArray(op) && typeof (op as InvestmentProject).id === 'string')
              )
            );
            setProjects(validOps);
            saveOfflineProjects(validOps);
          }
          if (Array.isArray(data.courses)) {
            const validCourses = reconcileTombstones(
              'courses',
              data.courses.filter(
                (course: unknown): course is Course =>
                  Boolean(course && typeof course === 'object' && !Array.isArray(course) && typeof (course as Course).id === 'string')
              )
            );
            setCourses(validCourses);
            saveOfflineCourses(validCourses);
          }
          if (Array.isArray(data.activities)) {
            const validActivities = reconcileTombstones(
              'activities',
              data.activities.filter(
                (act: unknown): act is InvestorActivity =>
                  Boolean(act && typeof act === 'object' && !Array.isArray(act) && typeof (act as InvestorActivity).id === 'string')
              )
            );
            setInvestorActivities(validActivities);
            saveOfflineActivities(validActivities);
          }
          if (Array.isArray(data.documents)) {
            const validDocuments = reconcileTombstones(
              'documents',
              data.documents.filter(
                (doc: unknown): doc is InvestorDocument =>
                  Boolean(doc && typeof doc === 'object' && !Array.isArray(doc) && typeof (doc as InvestorDocument).id === 'string')
              )
            );
            setInvestorDocuments(validDocuments);
            saveOfflineDocuments(validDocuments);
          }
          if (data.config && typeof data.config === 'object') {
            applyBootstrapConfig(data.config);
          }
          markCatalogCacheUpdated();

          const byId = new Map(normalizedList.map((item) => [item.id, item]));
          setSelectedProduct((prev) => (prev ? byId.get(prev.id) || prev : null));
          setCartItems((prev) =>
            prev.map((entry) => {
              const latest = byId.get(entry.product.id);
              return latest ? { ...entry, product: latest } : entry;
            })
          );
        }
      } catch (error) {
        if (!catalogMountedRef.current) return;
        const errMsg = error instanceof Error ? error.message : String(error || 'Erreur réseau inconnue');
        console.warn('Unable to load live catalog from PostgreSQL:', error);
        const restored = hydrateFromOfflineCache();
        if (!restored) {
          setProductsLoadError(`Connexion au serveur catalogue interrompue : ${errMsg}`);
        }
      } finally {
        if (catalogMountedRef.current) {
          setIsLoadingProducts(false);
        }
      }
    },
    [applyBootstrapConfig, applyServerGroups, hydrateFromOfflineCache]
  );

  const [adminArchiveRefreshNonce, setAdminArchiveRefreshNonce] = useState(0);

  const handleManualCatalogRefresh = useCallback(() => {
    if (!canTriggerWithCooldown('manual-catalog-refresh', 3000)) {
      return;
    }
    invalidateCatalogCache();
    clearSiteProductExistenceCache();
    void fetchProductsNow(true, true);
    if (currentAdminRole) {
      void fetchSiteProductsNow();
    }
  }, [currentAdminRole, fetchProductsNow, fetchSiteProductsNow]);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      hydrateFromOfflineCache();
      setIsLoadingProducts(false);
      return;
    }
    // Always reconcile with live database on page load/F5 while keeping cached UI immediate
    void fetchProductsNow(!isCatalogCacheFresh(), true);
  }, [fetchProductsNow, hydrateFromOfflineCache]);

  // Courses state loaded exclusively from live backend/Supabase (no stale demo localStorage seed)
  const [courses, setCourses] = useState<Course[]>([]);

  useEffect(() => {
    clearOfflineCourses();
  }, []);

  // Investment Projects state with Admin mutability
  const [projects, setProjects] = useState<InvestmentProject[]>(() => {
    const cached = loadOfflineProjects();
    if (cached !== null) return filterTombstonedEntities('projects', cached);
    try {
      const saved = localStorage.getItem('electromen_projects');
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return filterTombstonedEntities('projects', parsed);
      }
    } catch {
      // fallback
    }
    return [];
  });

  useEffect(() => {
    saveOfflineProjects(projects);
    try {
      localStorage.setItem('electromen_projects', JSON.stringify(projects));
    } catch {
      // ignore
    }
  }, [projects]);

  // Marketplace Boutiques state synced exclusively from PostgreSQL/Supabase (zero hardcoded seed)
  const [marketplaceBoutiques, setMarketplaceBoutiques] = useState<MarketplaceBoutique[]>(() => {
    const cached = loadOfflineBoutiques();
    if (cached !== null) {
      return filterTombstonedEntities('boutiques', cached).filter(
        (b) => typeof b?.name === 'string' && b.name.trim().length > 0
      );
    }
    return [];
  });

  const persistMobileBoutiques = async (
    nextBoutiques: MarketplaceBoutique[]
  ): Promise<MarketplaceBoutique[]> => {
    const res = await fetch(withNoCacheParam('/api/admin/boutiques'), {
      method: 'PUT',
      ...NO_CACHE_FETCH_INIT,
      headers: {
        ...NO_CACHE_FETCH_INIT.headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ boutiques: nextBoutiques })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      throw new Error(
        `[HTTP ${res.status}] ${data?.error || 'Mise à jour des boutiques refusée par le serveur principal.'}`
      );
    }
    const persisted = Array.isArray(data.boutiques) ? data.boutiques : nextBoutiques;
    setMarketplaceBoutiques(persisted);
    saveOfflineBoutiques(persisted);
    invalidateCatalogCache();
    return persisted;
  };

  const handleAdminSaveBoutique = async (
    boutique: MarketplaceBoutique,
    targets?: PublishDestinationSelection
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de modifier une boutique en mode hors ligne.');
    }
    const existingMerged =
      marketplaceBoutiques.find((b) => b.id === boutique.id) ||
      siteBoutiques.find((b) => b.id === boutique.id);
    const effectiveTargets = targets ?? getPublicationDestinations(existingMerged ?? boutique);

    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error(
        'Sélectionnez au moins une destination de publication (Application mobile et/ou Site officiel).'
      );
    }

    const cleanBoutique: MarketplaceBoutique = {
      ...boutique,
      publishedOnMobile: effectiveTargets.mobile,
      publishedOnWebsite: effectiveTargets.website
    };

    let currentMobileList = marketplaceBoutiques;
    if (effectiveTargets.mobile) {
      const exists = currentMobileList.some((b) => b.id === cleanBoutique.id);
      const next = exists
        ? currentMobileList.map((b) => (b.id === cleanBoutique.id ? cleanBoutique : b))
        : [...currentMobileList, cleanBoutique];
      currentMobileList = await persistMobileBoutiques(next);
      unmarkEntityDeleted('boutiques', cleanBoutique.id);
    }

    if (effectiveTargets.website) {
      const savedSite = await saveBoutiqueToSiteSupabase(cleanBoutique);
      unmarkEntityDeleted('boutiques', savedSite.id);
      setSiteBoutiques((prev) => {
        const exists = prev.some((b) => b.id === savedSite.id || b.id === cleanBoutique.id);
        return exists
          ? prev.map((b) => (b.id === savedSite.id || b.id === cleanBoutique.id ? savedSite : b))
          : [...prev, savedSite];
      });
      if (effectiveTargets.mobile && savedSite.id && savedSite.id !== cleanBoutique.id) {
        const reconciledBoutique: MarketplaceBoutique = {
          ...cleanBoutique,
          id: savedSite.id,
          slug: cleanBoutique.slug || (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanBoutique.id) ? undefined : cleanBoutique.id)
        };
        const reconciledList = currentMobileList
          .filter((b) => b.id !== cleanBoutique.id && b.id !== savedSite.id)
          .concat(reconciledBoutique);
        await persistMobileBoutiques(reconciledList);
      }
    }
  };

  const handleAdminDeleteBoutique = async (
    boutiqueId: string,
    targets?: PublishDestinationSelection
  ): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de supprimer une boutique en mode hors ligne.');
    }
    const existsMobile = marketplaceBoutiques.some((b) => b.id === boutiqueId);
    const existsWebsite = siteBoutiques.some((b) => b.id === boutiqueId);
    const effectiveTargets = targets ?? {
      mobile: existsMobile || !existsWebsite,
      website: existsWebsite
    };
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error('Sélectionnez au moins une destination pour la suppression de la boutique.');
    }

    if (effectiveTargets.mobile) {
      const next = marketplaceBoutiques.filter((b) => b.id !== boutiqueId);
      await persistMobileBoutiques(next);
      markEntityDeleted('boutiques', boutiqueId);
    }

    if (effectiveTargets.website) {
      await deleteBoutiqueFromSiteSupabase(boutiqueId);
      markEntityDeleted('boutiques', boutiqueId);
      setSiteBoutiques((prev) => prev.filter((b) => b.id !== boutiqueId));
      invalidateCatalogCache();
    }

    return true;
  };

  const handleUpdateBoutiqueFlag = async (
    boutiqueId: string,
    newFlag: string,
    countryName?: string,
    targets?: PublishDestinationSelection
  ) => {
    const mobileTarget = marketplaceBoutiques.find((b) => b.id === boutiqueId);
    const siteTarget = siteBoutiques.find((b) => b.id === boutiqueId);
    const base = mobileTarget || siteTarget;
    if (!base) return;
    const updated: MarketplaceBoutique = {
      ...base,
      flag: newFlag,
      country: countryName || base.country
    };
    const effectiveTargets = targets ?? {
      mobile: Boolean(mobileTarget) || !siteTarget,
      website: Boolean(siteTarget)
    };
    try {
      await handleAdminSaveBoutique(updated, effectiveTargets);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de la mise à jour du drapeau de la boutique.');
    }
  };

  const handleUpdateBoutiqueLogo = async (
    boutiqueId: string,
    logoUrl: string,
    targets?: PublishDestinationSelection
  ) => {
    const mobileTarget = marketplaceBoutiques.find((b) => b.id === boutiqueId);
    const siteTarget = siteBoutiques.find((b) => b.id === boutiqueId);
    const base = mobileTarget || siteTarget;
    if (!base) return;
    const updated: MarketplaceBoutique = {
      ...base,
      logoUrl
    };
    const effectiveTargets = targets ?? {
      mobile: Boolean(mobileTarget) || !siteTarget,
      website: Boolean(siteTarget)
    };
    try {
      await handleAdminSaveBoutique(updated, effectiveTargets);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de la mise à jour du logo de la boutique.');
    }
  };

  // Wallets isolated per investor email (strictly DB-backed, never cached in localStorage)
  const [walletsByEmail, setWalletsByEmail] = useState<Record<string, InvestorWallet>>({});

  const currentEmailKey = currentProfile ? currentProfile.email.toLowerCase().trim() : '';
  const currentWallet = (currentEmailKey && walletsByEmail[currentEmailKey]) || {
    balance: 0,
    sharesCount: 0,
    dividendsEarned: 0
  };

  // Subscriptions state (strictly DB-backed, never cached in localStorage)
  const [subscriptions, setSubscriptions] = useState<ShareSubscription[]>([]);

  // Wallet transactions history (strictly DB-backed, never cached in localStorage)
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);

  // Fund Operation Requests (strictly DB-backed, never cached in localStorage)
  const [fundRequests, setFundRequests] = useState<FundOperationRequest[]>([]);

  // Profit Distributions state (strictly DB-backed, never cached in localStorage)
  const [profitDistributions, setProfitDistributions] = useState<ProfitDistribution[]>([]);

  // Purge any legacy client-side financial caches so DB remains the sole source of truth
  useEffect(() => {
    try {
      localStorage.removeItem('electromen_wallets_by_email');
      localStorage.removeItem('electromen_subscriptions');
      localStorage.removeItem('electromen_transactions');
      localStorage.removeItem('electromen_fund_requests');
      localStorage.removeItem('electromen_profit_distributions');
    } catch {
      // ignore storage access restrictions
    }
  }, []);

  // Simulated email notifications per investor
  const [emails, setEmails] = useState<EmailNotification[]>(() => {
    try {
      const saved = localStorage.getItem('electromen_emails');
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('electromen_emails', JSON.stringify(emails));
    } catch {
      // ignore
    }
  }, [emails]);

  // Emails strictly filtered for the active personal investor
  const personalEmails = emails.filter(
    (e) => e.recipientEmail.toLowerCase().trim() === currentEmailKey
  );

  // Admin custom URL managed centrally on the server (Neon) without client localStorage persistence
  const [adminCustomUrl, setAdminCustomUrl] = useState<string>('');
  const [adminUrlVersion, setAdminUrlVersion] = useState<number>(1);
  const [retiredRouteBlocked, setRetiredRouteBlocked] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.removeItem('electromen_admin_url');
    } catch {
      // ignore
    }
  }, []);

  // Site Official Base URL with persistent storage for SEO, Canonical & Sitemaps
  const [siteBaseUrl, setSiteBaseUrl] = useState<string>(() => {
    try {
      return localStorage.getItem('electromen_base_url') || 'https://electromen.bf';
    } catch {
      return 'https://electromen.bf';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('electromen_base_url', siteBaseUrl);
    } catch {
      // ignore
    }
  }, [siteBaseUrl]);



  const [academyConfig, setAcademyConfig] = useState<AcademyConfig>(() => {
    const cached = loadOfflineConfig()?.academyConfig;
    return cached ? { ...DEFAULT_ACADEMY_CONFIG, ...cached } : DEFAULT_ACADEMY_CONFIG;
  });

  const [businessProfile, setBusinessProfile] = useState<BusinessProfileConfig>(() => {
    const cached = loadOfflineConfig()?.businessProfile;
    return cached ? { ...EMPTY_BUSINESS_PROFILE, ...cached } : { ...EMPTY_BUSINESS_PROFILE };
  });

  const handleAdminSaveBusinessProfile = async (
    nextProfile: BusinessProfileConfig
  ): Promise<BusinessProfileConfig> => {
    const res = await fetch(withNoCacheParam('/api/admin/business-profile'), {
      method: 'PUT',
      ...NO_CACHE_FETCH_INIT,
      headers: {
        ...NO_CACHE_FETCH_INIT.headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ businessProfile: nextProfile })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      throw new Error(
        data?.error || `Erreur lors de l'enregistrement des informations professionnelles (HTTP ${res.status}).`
      );
    }
    const saved: BusinessProfileConfig = {
      ...EMPTY_BUSINESS_PROFILE,
      ...(data.businessProfile || nextProfile)
    };
    setBusinessProfile(saved);
    const prevCfg = loadOfflineConfig() || {};
    saveOfflineConfig({
      ...prevCfg,
      businessProfile: saved
    });
    invalidateCatalogCache();
    return saved;
  };

  // Live refresh on focus/visibility & gentle polling while viewing Académie or Admin (Web + Capacitor mobile)
  useEffect(() => {
    if (currentTab !== 'solutions' && currentTab !== 'admin') return;
    let active = true;
    const syncAcademyLive = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (isSavingAcademyRef.current) return;
      try {
        let siteReadError: unknown = null;
        const [coursesRes, configRes, siteSettings, siteCourseRows] = await Promise.all([
          fetch(withNoCacheParam('/api/courses'), NO_CACHE_FETCH_INIT).catch(() => null),
          fetch(withNoCacheParam('/api/academy-config'), NO_CACHE_FETCH_INIT).catch(() => null),
          siteSupabaseConfigured
            ? fetchAcademySettingsFromSiteSupabase().catch((err) => {
                siteReadError = err;
                return null;
              })
            : Promise.resolve(null),
          siteSupabaseConfigured
            ? fetchCoursesFromSiteSupabase().catch(() => null)
            : Promise.resolve(null)
        ]);
        if (!active || isSavingAcademyRef.current) return;

        if (siteReadError && currentTab === 'admin') {
          const code =
            siteReadError instanceof SiteSupabaseError && siteReadError.code
              ? siteReadError.code
              : 'SUPABASE_READ_ERROR';
          const message =
            siteReadError instanceof Error
              ? siteReadError.message
              : 'Erreur de lecture de public.academy_settings.';
          const sig = `${code}:${message}`;
          if (lastAcademySyncErrorRef.current !== sig) {
            lastAcademySyncErrorRef.current = sig;
            setSyncToast({
              kind: 'warning',
              action: 'Synchronisation Académie',
              target: 'public.academy_settings (Supabase)',
              code,
              message
            });
          }
        } else if (!siteReadError && siteSupabaseConfigured) {
          lastAcademySyncErrorRef.current = null;
        }

        let apiCourses: Course[] | null = null;
        if (coursesRes && coursesRes.ok) {
          const data = await coursesRes.json().catch(() => null);
          if (data && Array.isArray(data.courses)) {
            apiCourses = reconcileTombstones('courses', data.courses as Course[]);
          }
        }
        if (Array.isArray(siteCourseRows)) {
          const cleanSiteCourses = reconcileTombstones('courses', siteCourseRows);
          setSiteCourses((prev) => mergeRowsByUpdatedAt(prev, cleanSiteCourses));
          const combined = apiCourses
            ? mergeRowsByUpdatedAt(apiCourses, cleanSiteCourses)
            : cleanSiteCourses;
          setCourses(combined);
          if (combined.length > 0) saveOfflineCourses(combined);
        } else if (apiCourses) {
          setCourses(apiCourses);
          saveOfflineCourses(apiCourses);
        }
        let apiConfig: AcademyConfig | null = null;
        if (configRes && configRes.ok) {
          const data = await configRes.json().catch(() => null);
          if (data?.academyConfig && typeof data.academyConfig === 'object') {
            apiConfig = { ...DEFAULT_ACADEMY_CONFIG, ...data.academyConfig };
          }
        }
        if (apiConfig || siteSettings) {
          setAcademyConfig((prev) => {
            if (isSavingAcademyRef.current) return prev;
            let next = prev;
            if (apiConfig) {
              next = mergeAcademyConfigByRecency(next, apiConfig, { source: 'poll' });
            }
            if (siteSettings) {
              next = mergeAcademyConfigByRecency(next, siteSettings, { source: 'poll' });
            }
            const prevCfg = loadOfflineConfig() || {};
            saveOfflineConfig({
              ...prevCfg,
              academyConfig: next
            });
            return next;
          });
        }
      } catch {
        // Ignore transient offline errors; explicit Supabase errors surfaced above
      }
    };
    void syncAcademyLive();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncAcademyLive();
      }
    };
    const handleFocus = () => void syncAcademyLive();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    const interval = window.setInterval(syncAcademyLive, 30_000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.clearInterval(interval);
    };
  }, [currentTab, siteSupabaseConfigured]);

  // Synchronisation temps réel Supabase (Admin ↔ Site web ↔ Application mobile)
  useEffect(() => {
    if (!siteSupabaseConfigured) return;
    let active = true;
    const timers: Record<string, number | undefined> = {};
    const schedule = (key: string, fn: () => void, delayMs = 250) => {
      if (timers[key] !== undefined) window.clearTimeout(timers[key]);
      timers[key] = window.setTimeout(() => {
        if (active) fn();
      }, delayMs);
    };

    const unsubscribe = subscribeToSiteSupabaseRealtime({
      onProductsChange: (ev) => {
        if (ev.isDeleted && ev.id) {
          markEntityDeleted('products', ev.id);
          setSiteProducts((prev) => prev.filter((p) => p.id !== ev.id));
          setProducts((prev) => {
            const next = prev.filter((p) => p.id !== ev.id);
            saveOfflineProducts(next);
            return next;
          });
          setSelectedProduct((prev) => (prev?.id === ev.id ? null : prev));
          invalidateCatalogCache();
          return;
        }
        schedule('products', () => {
          void fetchProductsFromSiteSupabase()
            .then((rows) => {
              if (!active) return;
              const clean = reconcileTombstones('products', rows);
              setSiteProducts((prev) => mergeRowsByUpdatedAt(prev, clean));
              invalidateCatalogCache();
            })
            .catch(() => {});
        });
      },
      onBoutiquesChange: (ev) => {
        if (ev.isDeleted && ev.id) {
          markEntityDeleted('boutiques', ev.id);
          setSiteBoutiques((prev) => prev.filter((b) => b.id !== ev.id));
          setMarketplaceBoutiques((prev) => {
            const next = prev.filter((b) => b.id !== ev.id);
            saveOfflineBoutiques(next);
            return next;
          });
          return;
        }
        schedule('boutiques', () => {
          void fetchBoutiquesFromSiteSupabase()
            .then((rows) => {
              if (!active) return;
              const clean = reconcileTombstones('boutiques', rows);
              setSiteBoutiques((prev) => mergeRowsByUpdatedAt(prev, clean));
            })
            .catch((err) => {
              console.error('[siteSupabase] Erreur rafraîchissement boutiques :', err);
            });
        });
      },
      onCoursesChange: (ev) => {
        if (ev.isDeleted && ev.id) {
          markEntityDeleted('courses', ev.id);
          setSiteCourses((prev) => prev.filter((c) => c.id !== ev.id));
          setCourses((prev) => {
            const next = prev.filter((c) => c.id !== ev.id);
            if (next.length === 0) clearOfflineCourses();
            else saveOfflineCourses(next);
            return next;
          });
          setAdminCoursesList((prev) => (prev ? prev.filter((c) => c.id !== ev.id) : prev));
          return;
        }
        schedule('courses', () => {
          void fetchCoursesFromSiteSupabase()
            .then((rows) => {
              if (!active) return;
              const clean = reconcileTombstones('courses', rows);
              setSiteCourses((prev) => mergeRowsByUpdatedAt(prev, clean));
              invalidateCatalogCache();
            })
            .catch(() => {});
        });
      },
      onAcademySettingsChange: () => {
        schedule('academy_settings', () => {
          if (isSavingAcademyRef.current) return;
          void fetchAcademySettingsFromSiteSupabase()
            .then((cfg) => {
              if (!active || !cfg || isSavingAcademyRef.current) return;
              setAcademyConfig((prev) => {
                const merged = mergeAcademyConfigByRecency(prev, cfg, { source: 'realtime' });
                const prevCfg = loadOfflineConfig() || {};
                saveOfflineConfig({ ...prevCfg, academyConfig: merged });
                return merged;
              });
            })
            .catch(() => {});
        });
      },
      onAppContentsChange: () => {
        schedule('app_contents', () => {
          if (isSavingAcademyRef.current) return;
          void fetchAcademySettingsFromSiteSupabase()
            .then((cfg) => {
              if (!active || !cfg || isSavingAcademyRef.current) return;
              setAcademyConfig((prev) => {
                const merged = mergeAcademyConfigByRecency(prev, cfg, { source: 'realtime' });
                const prevCfg = loadOfflineConfig() || {};
                saveOfflineConfig({ ...prevCfg, academyConfig: merged });
                return merged;
              });
            })
            .catch(() => {});
        });
      }
    });

    return () => {
      active = false;
      Object.values(timers).forEach((t) => {
        if (t !== undefined) window.clearTimeout(t);
      });
      unsubscribe();
    };
  }, [siteSupabaseConfigured]);

  // Custom Written Orders state (Admin) & Investor Portfolio Snapshot
  const [customOrders, setCustomOrders] = useState<CustomOrderRecord[]>([]);
  const [investorPortfolio, setInvestorPortfolio] = useState<{
    totalInvested: number;
    sharesCount: number;
    dividendsEarned: number;
    shareAllocations: ShareAllocation[];
  } | null>(null);

  // App Notifications (WhatsApp-style)
  const [appNotifications, setAppNotifications] = useState<AppNotification[]>(() => {
    try {
      const saved = localStorage.getItem('electromen_app_notifications');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('electromen_app_notifications', JSON.stringify(appNotifications));
    } catch {
      // ignore
    }
  }, [appNotifications]);

  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  // Investor Messaging state
  const [isInvestorChatOpen, setIsInvestorChatOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('electromen_investor_chat_open') !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('electromen_investor_chat_open', isInvestorChatOpen ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, [isInvestorChatOpen]);

  const [investorMessages, setInvestorMessages] = useState<InvestorMessage[]>(() => {
    try {
      const saved = localStorage.getItem('electromen_investor_messages');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [
      {
        id: 'msg-init-1',
        senderName: 'Franck Kaboré (Direction)',
        text: 'Bienvenue aux actionnaires partenaires ELECTRO-MEN. Les règles de gouvernance sont consultables ci-dessus.',
        timestamp: '22/10/2026 14:30',
        isOfficial: true
      }
    ];
  });

  useEffect(() => {
    try {
      localStorage.setItem('electromen_investor_messages', JSON.stringify(investorMessages));
    } catch {
      // ignore
    }
  }, [investorMessages]);

  const unreadNotificationsCount = appNotifications.filter((n) => !n.isRead).length;

  const handleAddNotification = (notif: Omit<AppNotification, 'id' | 'timestamp'>) => {
    const newNotif: AppNotification = {
      ...notif,
      id: `notif-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      isRead: false
    };
    setAppNotifications((prev) => [newNotif, ...prev]);
  };

  const handleMarkNotificationAsRead = (id: string) => {
    setAppNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
  };

  const handleMarkAllNotificationsAsRead = () => {
    setAppNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const normalizeServerMessage = (raw: any): InvestorMessage => ({
    id: String(raw?.id || `msg-${Date.now()}`),
    senderName: String(raw?.senderName || 'Participant'),
    senderPhone: typeof raw?.senderPhone === 'string' ? raw.senderPhone : undefined,
    senderRole: raw?.senderRole === 'admin' ? 'admin' : 'investor',
    text: String(raw?.text || ''),
    timestamp: String(raw?.timestamp || raw?.time || ''),
    isOfficial: typeof raw?.isOfficial === 'boolean' ? raw.isOfficial : raw?.senderRole === 'admin',
    replyToId: typeof raw?.replyToId === 'string' ? raw.replyToId : undefined
  });

  const normalizeServerDistribution = (raw: any): ProfitDistribution => ({
    id: String(raw?.id || `dist-${Date.now()}`),
    reference: String(raw?.reference || raw?.id || 'DIST').toUpperCase(),
    sector: (raw?.sector === 'Électrotechnique' || raw?.sector === 'Informatique' ? raw.sector : 'Électronique') as BoutiqueSector,
    operationId: typeof raw?.operationId === 'string' ? raw.operationId : undefined,
    operationTitle: typeof raw?.operationTitle === 'string' ? raw.operationTitle : undefined,
    projectName: typeof raw?.projectName === 'string' ? raw.projectName : undefined,
    period: String(raw?.period || 'Cycle en cours'),
    netProfit: Number(raw?.netProfit ?? raw?.totalProfit ?? 0),
    investorsShareTotal: Number(raw?.investorsShareTotal ?? raw?.investorsAmount ?? 0),
    companyShare: Number(raw?.companyShare ?? raw?.companyAmount ?? 0),
    promoBonusAmount: Number(raw?.promoBonusAmount ?? 0),
    investorsPercent: typeof raw?.investorsPercent === 'number' ? raw.investorsPercent : undefined,
    companyPercent: typeof raw?.companyPercent === 'number' ? raw.companyPercent : undefined,
    promoBonusPercent: typeof raw?.promoBonusPercent === 'number' ? raw.promoBonusPercent : undefined,
    distributionMode: raw?.distributionMode === 'egalitaire_manuel' ? 'egalitaire_manuel' : 'prorata_parts',
    totalShares: typeof raw?.totalShares === 'number' ? raw.totalShares : undefined,
    eligibleCount: Number(raw?.eligibleCount ?? 0),
    individualAmount: Number(raw?.individualAmount ?? 0),
    payouts: Array.isArray(raw?.payouts) ? raw.payouts : undefined,
    notes: String(raw?.notes || ''),
    publishedAt: String(raw?.publishedAt || raw?.distributedAt || ''),
    status: raw?.status === 'Payé' ? 'Payé' : 'Publié',
    validatedBy: String(raw?.validatedBy || raw?.distributedBy || 'Direction Générale')
  });

  const handleSendInvestorMessage = async (
    text: string,
    _senderName: string,
    _isOfficial = false
  ) => {
    const response = await fetch('/api/messages', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        senderRole: 'investor'
      })
    });
    const data = await response.json();
    if (!response.ok || !data.success || !data.message) {
      throw new Error(data.error || 'Envoi du message refusé par le serveur.');
    }
    const normalized = normalizeServerMessage(data.message);
    setInvestorMessages((prev) => [...prev.filter((m) => m.id !== normalized.id), normalized]);
  };

  const handleSendAdminMessage = async (
    text: string,
    broadcastEmail = false
  ): Promise<{ emailNotificationQueued?: boolean; emailRecipientCount?: number; emailWarning?: string } | void> => {
    const response = await fetch('/api/messages', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        senderRole: 'admin',
        broadcastEmail
      })
    });
    const data = await response.json();
    if (!response.ok || !data.success || !data.message) {
      throw new Error(data.error || 'Envoi du message administrateur refusé par le serveur.');
    }
    const normalized = normalizeServerMessage(data.message);
    setInvestorMessages((prev) => [...prev.filter((m) => m.id !== normalized.id), normalized]);
    return {
      emailNotificationQueued: Boolean(data.emailNotificationQueued),
      emailRecipientCount: typeof data.emailRecipientCount === 'number' ? data.emailRecipientCount : undefined,
      emailWarning: typeof data.emailWarning === 'string' ? data.emailWarning : undefined
    };
  };

  const handlePublishInvestorAnnouncement = async (payload: {
    category: 'annonce' | 'conditions_generales' | 'clauses_investisseurs';
    title: string;
    message: string;
  }): Promise<{ recipientCount: number; emailNotificationQueued: boolean; emailWarning?: string }> => {
    const response = await fetch('/api/admin/announcements', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Publication de la communication refusée par le serveur.');
    }
    if (data.message) {
      const normalized = normalizeServerMessage(data.message);
      setInvestorMessages((prev) => [...prev.filter((m) => m.id !== normalized.id), normalized]);
    }
    return {
      recipientCount: typeof data.recipientCount === 'number' ? data.recipientCount : 0,
      emailNotificationQueued: Boolean(data.emailNotificationQueued),
      emailWarning: typeof data.emailWarning === 'string' ? data.emailWarning : undefined
    };
  };

  const handleUpdateCustomOrderStatus = async (
    id: string,
    status: CustomOrderRecord['status'],
    adminNote?: string
  ) => {
    const response = await fetch(`/api/admin/custom-orders/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, ...(adminNote !== undefined ? { adminNote } : {}) })
    });
    const data = await response.json();
    if (!response.ok || !data.success || !data.order) {
      alert(data.error || 'Mise à jour du statut impossible.');
      return;
    }
    setCustomOrders((prev) => prev.map((item) => (item.id === id ? data.order : item)));
  };

  const handleDeleteCustomOrder = async (id: string): Promise<boolean> => {
    try {
      await adminApiDelete(`/api/admin/custom-orders/${encodeURIComponent(id)}`);
      markEntityDeleted('customOrders', id);
      setCustomOrders((prev) => prev.filter((item) => item.id !== id));
      return true;
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : err instanceof Error
            ? err.message
            : 'Erreur réseau lors de la suppression de la commande.';
      alert(msg);
      return false;
    }
  };

  const handleToggleInvestorChat = async () => {
    const nextState = !isInvestorChatOpen;
    try {
      const response = await fetch('/api/admin/messages/status', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isInvestorChatOpen: nextState })
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        alert(data.error || 'Modification du statut de la messagerie refusée.');
        return;
      }
      setIsInvestorChatOpen(Boolean(data.isInvestorChatOpen));
    } catch {
      alert('Impossible de joindre le serveur pour modifier l’état de la messagerie.');
    }
  };

  // Deep Link handling: automatically open product if ?prod=<id> or ?product=<id> is in query string
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const prodId = params.get('prod') || params.get('product');
      if (prodId) {
        const found = products.find((p) => p.id === prodId);
        if (found) {
          setSelectedProduct(found);
        }
      }
    } catch {
      // ignore
    }
  }, [products]);

  // Verify custom admin URL dynamically against Neon on mount & browser route changes (no static alias or client cache)
  useEffect(() => {
    let cancelled = false;
    const normalizeRoutePath = (p: string) => (p.replace(/\/+$/, '') || '/').toLowerCase();

    const resolveCandidatePath = (): string | null => {
      const pathname = normalizeRoutePath(window.location.pathname);
      if (pathname && pathname !== '/') {
        return pathname;
      }
      const hashRaw = window.location.hash.replace(/^#/, '');
      if (hashRaw.startsWith('/')) {
        return normalizeRoutePath(hashRaw.split('?')[0]);
      }
      return null;
    };

    const checkPath = async () => {
      const candidatePath = resolveCandidatePath();
      if (!candidatePath) {
        if (!cancelled) setRetiredRouteBlocked(false);
        return;
      }

      if (isKnownPublicRoutePath(candidatePath)) {
        if (!cancelled) {
          setRetiredRouteBlocked(false);
        }
        return;
      }

      const isNativeCapacitor =
        window.location.protocol === 'capacitor:' ||
        window.location.protocol === 'file:' ||
        Boolean(
          (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
        );
      if (isNativeCapacitor || candidatePath === '/index.html' || candidatePath === '/index.htm') {
        if (!cancelled) {
          setRetiredRouteBlocked(false);
        }
        return;
      }

      try {
        const response = await fetch(
          `/api/admin/route-status?path=${encodeURIComponent(candidatePath)}`,
          {
            method: 'GET',
            cache: 'no-store',
            credentials: 'same-origin',
            headers: {
              'Cache-Control': 'no-cache, no-store, must-revalidate',
              Pragma: 'no-cache'
            }
          }
        );
        const data = await response.json().catch(() => null);
        if (cancelled) return;

        if (typeof data?.adminUrlVersion === 'number') {
          setAdminUrlVersion(data.adminUrlVersion);
        }

        if (response.status === 404 || response.status === 403 || data?.retired) {
          setRetiredRouteBlocked(true);
          setIsAdminAuthModalOpen(false);
          setCurrentTab((prev) => (prev === 'admin' ? 'accueil' : prev), 'admin-route-retired');
          return;
        }

        setRetiredRouteBlocked(false);
        if (response.ok && data?.active) {
          setAdminCustomUrl(candidatePath);
          if (currentAdminRoleRef.current) {
            setCurrentTab('admin', 'admin-route-active');
            setIsAdminAuthModalOpen(false);
          } else {
            setIsAdminAuthModalOpen(true);
          }
        }
      } catch {
        // Ignore transient offline failures
      }
    };

    const syncPublicRouteFromUrl = () => {
      try {
        const resolved = resolvePublicTabFromLocation(window.location);
        if (resolved) {
          if (resolved === 'bourse') {
            openedViaInvestmentUrlRef.current = true;
            setBourseSectionTrigger({ section: 'operations', nonce: Date.now() });
          }
          setCurrentTab(resolved, 'popstate-or-hashchange');
        }
      } catch {
        // ignore
      }
    };

    void checkPath();
    const handleRouteChange = () => {
      syncPublicRouteFromUrl();
      void checkPath();
    };
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    return () => {
      cancelled = true;
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
    };
  }, [currentAdminRole]);

  useEffect(() => {
    installAdminFetchInterceptor();
    const unsubscribe = onAdminUnauthorized(({ message }) => {
      setAdminAuthError(
        message ||
          'Votre session administrateur a expiré. Reconnectez-vous pour enregistrer votre brouillon en cours.'
      );
      setIsAdminAuthModalOpen(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    let active = true;
    const normalizeRoutePath = (p: string) => (p.replace(/\/+$/, '') || '/').toLowerCase();
    fetch('/api/auth/verify', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: buildAdminAuthHeaders({
        'Content-Type': 'application/json'
      }),
      body: JSON.stringify({})
    })
      .then(async (response) => {
        const data = await response.json();
        if (!active) return;
        if (!response.ok || !data.valid || !data.user) {
          clearAdminSessionToken();
          setCurrentAdminRole(null);
          setCurrentAdminName('');
          setCurrentAdminPermissions([]);
          return;
        }
        if (typeof data.token === 'string' && data.token.trim()) {
          setAdminSessionToken(data.token);
        }
        setCurrentAdminRole(data.user.role);
        setCurrentAdminName(data.user.name);
        setCurrentAdminPermissions(resolveAdminPermissions(data.user.role, data.user.permissions));
        if (data.customAdminUrl) {
          setAdminCustomUrl(data.customAdminUrl);
        }
        if (typeof data.adminUrlVersion === 'number') {
          setAdminUrlVersion(data.adminUrlVersion);
        }
        const currentPath = normalizeRoutePath(window.location.pathname);
        const normalizedActive = data.customAdminUrl ? normalizeRoutePath(data.customAdminUrl) : '';
        if (normalizedActive && currentPath === normalizedActive) {
          setRetiredRouteBlocked(false);
          setCurrentTab('admin');
          setIsAdminAuthModalOpen(false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Real-Time User Presence Heartbeat (Server Authoritative Tracking)
  useEffect(() => {
    let sessionId = '';
    try {
      sessionId = sessionStorage.getItem('electromen_session_id') || '';
      if (!sessionId) {
        sessionId = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        sessionStorage.setItem('electromen_session_id', sessionId);
      }
    } catch {
      sessionId = `sess-${Date.now()}`;
    }

    const sendHeartbeat = () => {
      const payload = {
        sessionId,
        userId: currentProfile?.id || (currentAdminRole ? 'adm-1' : undefined),
        userName: currentAdminRole ? `${currentAdminName || 'Franck Kaboré'} (Admin)` : (currentProfile?.name || 'Visiteur En Ligne'),
        userEmail: currentProfile?.email || (currentAdminRole ? 'franckkabore454@gmail.com' : undefined),
        userPhone: currentProfile?.phone,
        userRole: currentAdminRole ? 'admin' : (currentProfile ? 'investor' : 'visitor'),
        investorStatus: currentProfile ? (currentProfile as any).status : undefined,
        currentTab,
        pageTitle: document.title
      };

      fetch('/api/presence/heartbeat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => {});
    };

    // Immediate ping only when visible; slow 60s cadence to minimize serverless bandwidth
    if (document.visibilityState === 'visible') {
      sendHeartbeat();
    }

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    }, 60000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };

    const handleUnload = () => {
      try {
        const blob = new Blob([JSON.stringify({ sessionId })], { type: 'application/json' });
        navigator.sendBeacon('/api/presence/leave', blob);
      } catch {}
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [currentTab, currentProfile, currentAdminRole, currentAdminName]);

  // Dynamic SEO Technical Management (Title, Meta Description, Robots NoIndex, Canonical Link, OpenGraph)
  useEffect(() => {
    const cleanBase = siteBaseUrl.replace(/\/+$/, '');
    let pageTitle = 'ELECTRO-MEN | Haute Ingénierie Électronique, Systèmes Industriels & Bourse IR - Ouagadougou';
    let metaDesc = 'ELECTRO-MEN à Ouagadougou (Burkina Faso) : composants électroniques certifiés, équipements informatiques et électrotechniques, académie pratique et actionnariat participatif.';
    let isPrivate = false;
    let canonicalUrl = `${cleanBase}/`;

    switch (currentTab) {
      case 'accueil':
        pageTitle = 'ELECTRO-MEN | Haute Ingénierie Électronique, Systèmes Industriels & Bourse IR - Ouagadougou';
        metaDesc = 'Portail officiel ELECTRO-MEN à Ouagadougou : pôle d\'ingénierie, 3 catalogues d\'équipements de pointe, académie pratique et actionnariat industriel.';
        canonicalUrl = `${cleanBase}/`;
        break;
      case 'solutions':
        pageTitle = 'Formations Pratiques & Académie Industrielle | IoT, Électronique & Maintenance - ELECTRO-MEN';
        metaDesc = 'Découvrez les formations certifiantes et programmes pratiques de l\'Académie ELECTRO-MEN à Ouagadougou en microélectronique, programmation de cartes et puissance.';
        canonicalUrl = `${cleanBase}/?tab=solutions`;
        break;
      case 'bourse':
        pageTitle = 'Bourse IR & Projets Industriels | Investissement Participatif - ELECTRO-MEN';
        metaDesc = 'Consultez les opérations d’investissement ELECTRO-MEN, leurs prix unitaires et quotas de parts définis individuellement.';
        canonicalUrl = `${cleanBase}/investissement`;
        break;
      case 'boutiques':
        pageTitle = 'Les Boutiques Spécialisées | Électronique, Électrotechnique & Informatique - ELECTRO-MEN';
        metaDesc = 'Explorez les boutiques officielles ELECTRO-MEN à Ouagadougou : microélectronique, puissance industrielle et matériel informatique.';
        canonicalUrl = `${cleanBase}/?tab=boutiques`;
        break;
      case 'boutique_electronique':
        pageTitle = 'Boutique Électronique & Microcontrôleurs | Composants Haute Précision - ELECTRO-MEN';
        metaDesc = 'Composants électroniques certifiés à Ouagadougou : modules ESP32, microcontrôleurs STM32, capteurs IoT, circuits intégrés et kits de prototypage.';
        canonicalUrl = `${cleanBase}/?tab=boutique_electronique`;
        break;
      case 'boutique_electrotechnique':
        pageTitle = 'Boutique Électrotechnique Industrielle | Armoires, Puissance & Variateurs - ELECTRO-MEN';
        metaDesc = 'Matériel électrotechnique haute fiabilité : disjoncteurs magnétothermiques, variateurs de vitesse, contacteurs industriels et équipements de distribution électrique.';
        canonicalUrl = `${cleanBase}/?tab=boutique_electrotechnique`;
        break;
      case 'boutique_informatique':
        pageTitle = 'Boutique Informatique & Réseaux | Postes de Travail & Composants PC - ELECTRO-MEN';
        metaDesc = 'Équipements informatiques professionnels à Ouagadougou : ordinateurs portables, postes de bureau haute puissance, serveurs, switches et routeurs réseau.';
        canonicalUrl = `${cleanBase}/?tab=boutique_informatique`;
        break;
      case 'composants':
        pageTitle = 'Catalogue Général Composants & Équipements Industriels - ELECTRO-MEN';
        metaDesc = 'Explorez l\'ensemble des références en stock immédiat ou sur commande chez ELECTRO-MEN Burkina Faso.';
        canonicalUrl = `${cleanBase}/?tab=composants`;
        break;
      case 'profil':
        pageTitle = 'Espace Personnel Investisseur (Sécurisé & Confidentiel) - ELECTRO-MEN';
        metaDesc = 'Espace privé réservé aux investisseurs partenaires ELECTRO-MEN. Gestion de portefeuille, relevés de dividendes et souscriptions.';
        isPrivate = true;
        canonicalUrl = `${cleanBase}/?tab=profil`;
        break;
      case 'admin':
        pageTitle = 'Console d\'Administration & Gestion Centrale (Accès Restreint) - ELECTRO-MEN';
        metaDesc = 'Zone technique réservée aux administrateurs autorisés ELECTRO-MEN.';
        isPrivate = true;
        canonicalUrl = adminCustomUrl ? `${cleanBase}${adminCustomUrl}` : cleanBase;
        break;
      default:
        break;
    }

    // 1. Update Document Title
    document.title = pageTitle;

    // 2. Update Meta Description
    let metaDescriptionEl = document.querySelector('meta[name="description"]');
    if (metaDescriptionEl) {
      metaDescriptionEl.setAttribute('content', metaDesc);
    }

    // 3. Update Robots Meta (Protection stricte des pages privées noindex/nofollow)
    let robotsEl = document.querySelector('meta[name="robots"]');
    if (!robotsEl) {
      robotsEl = document.createElement('meta');
      robotsEl.setAttribute('name', 'robots');
      document.head.appendChild(robotsEl);
    }
    if (isPrivate) {
      robotsEl.setAttribute('content', 'noindex, nofollow, noarchive, nosnippet');
    } else {
      robotsEl.setAttribute('content', 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1');
    }

    // 4. Update Canonical Link
    let canonicalEl = document.querySelector('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);

    // 5. Update OpenGraph URL & Title
    let ogUrlEl = document.querySelector('meta[property="og:url"]');
    if (ogUrlEl) ogUrlEl.setAttribute('content', canonicalUrl);
    let ogTitleEl = document.querySelector('meta[property="og:title"]');
    if (ogTitleEl) ogTitleEl.setAttribute('content', pageTitle);
    let ogDescEl = document.querySelector('meta[property="og:description"]');
    if (ogDescEl) ogDescEl.setAttribute('content', metaDesc);
  }, [currentTab, siteBaseUrl, adminCustomUrl]);

  // Hero Video URL state with persistence and admin management (aucune vidéo de formation par défaut)
  const [heroVideoUrl, setHeroVideoUrl] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('electromen_hero_video');
      if (
        saved &&
        !saved.includes('BigBuckBunny') &&
        !saved.includes('commondatastorage') &&
        !saved.includes('mixkit.co') &&
        !saved.includes('electromen-hero.mp4')
      ) {
        return saved;
      }
      localStorage.removeItem('electromen_hero_video');
      return '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try {
      if (heroVideoUrl) {
        localStorage.setItem('electromen_hero_video', heroVideoUrl);
      } else {
        localStorage.removeItem('electromen_hero_video');
      }
    } catch {
      // ignore
    }
  }, [heroVideoUrl]);

  // Registered Investors state synchronized with server in real-time (memory only, never persisted in localStorage)
  const [registeredInvestors, setRegisteredInvestors] = useState<RegisteredInvestor[]>([]);

  useEffect(() => {
    try {
      localStorage.removeItem('electromen_registered_investors');
      localStorage.removeItem('electromen_audit_logs');
    } catch {
      // ignore
    }
  }, []);

  // Real-time synchronization of registered investors with server database (admin with permission only)
  useEffect(() => {
    const canViewInvestors = Boolean(
      currentAdminRole &&
        (currentAdminRole === 'admin_principal' ||
          currentAdminPermissions.includes('manage_investors') ||
          currentAdminPermissions.includes('manage_investors_password') ||
          currentAdminPermissions.includes('manage_funds') ||
          currentAdminPermissions.includes('manage_wallet_adjust') ||
          currentAdminPermissions.includes('manage_subscriptions') ||
          currentAdminPermissions.includes('view_investor_accounts') ||
          currentAdminPermissions.includes('view_investments') ||
          currentAdminPermissions.includes('approve_investments_payments') ||
          currentAdminPermissions.includes('manage_profit_distributions'))
    );
    if (!canViewInvestors) return;
    let isMounted = true;
    const fetchServerInvestors = async () => {
      try {
        const res = await fetch(withNoCacheParam('/api/admin/investors'), {
          ...NO_CACHE_FETCH_INIT
        });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.investors) && isMounted) {
            const serverList = data.investors;
            const serverIds = new Set(serverList.map((si: any) => String(si.id || '')));
            const serverEmails = new Set(
              serverList.map((si: any) => String(si.email || '').trim().toLowerCase()).filter(Boolean)
            );
            setRegisteredInvestors((prev) => {
              const removed = prev.filter(
                (oldInv) =>
                  !serverIds.has(String(oldInv.id || '')) &&
                  (!oldInv.email || !serverEmails.has(oldInv.email.trim().toLowerCase()))
              );
              if (removed.length > 0) {
                for (const gone of removed) {
                  purgeLocalAccountCaches(gone.id, gone.email);
                }
              }
              const formatted: RegisteredInvestor[] = serverList.map((si: any) => ({
                id: si.id,
                name: si.name || `${si.firstName || ''} ${si.lastName || ''}`.trim(),
                firstName: si.firstName,
                lastName: si.lastName,
                email: si.email,
                phone: si.phone,
                status: si.status || 'en_attente',
                statusReason: si.statusReason,
                statusUpdatedAt: si.statusUpdatedAt,
                createdAt: si.createdAt,
                totalInvested: si.totalInvested || 0,
                sharesCount: si.sharesCount || 0,
                dividendsEarned: si.dividendsEarned || 0,
                hasPasswordConfigured: Boolean(si.hasPasswordConfigured),
                passwordAlgorithm: typeof si.passwordAlgorithm === 'string' ? si.passwordAlgorithm : undefined,
                passwordUpdatedAt: typeof si.passwordUpdatedAt === 'string' ? si.passwordUpdatedAt : undefined,
                shareAllocations: Array.isArray(si.shareAllocations) ? si.shareAllocations : undefined,
                shortCode: typeof si.shortCode === 'string' ? si.shortCode : undefined,
                avatarUrl: typeof si.avatarUrl === 'string' ? si.avatarUrl : undefined
              }));
              return formatted;
            });
          }
        }
      } catch {
        // Fallback to local
      }
    };

    if (currentTab !== 'admin') return;
    fetchServerInvestors();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchServerInvestors();
      }
    }, 20000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [currentAdminRole, currentAdminPermissions, currentTab]);

  // Audit Logs & Rollback System (memory only, synchronized with authenticated admin session)
  const [auditLogs, setAuditLogs] = useState<AuditAction[]>([]);

  const handleAddAuditLog = (action: Omit<AuditAction, 'id'>) => {
    const newLog: AuditAction = {
      ...action,
      id: `aud-${Date.now()}`
    };
    setAuditLogs((prev) => [...prev, newLog]);
  };

  const handleRevertAuditAction = (actionId: string) => {
    const targetLog = auditLogs.find((l) => l.id === actionId);
    if (!targetLog) return;

    if (targetLog.entityType === 'product') {
      if (targetLog.actionType === 'create_product' && targetLog.newState?.id) {
        setProducts((prev) => prev.filter((p) => p.id !== targetLog.newState.id));
      } else if (targetLog.actionType === 'delete_product' && targetLog.previousState) {
        setProducts((prev) => [targetLog.previousState, ...prev]);
      } else if (targetLog.previousState) {
        setProducts((prev) => prev.map((p) => (p.id === targetLog.previousState.id ? targetLog.previousState : p)));
      }
    } else if (targetLog.entityType === 'course') {
      if (targetLog.actionType === 'create_course' && targetLog.newState?.id) {
        setCourses((prev) => prev.filter((c) => c.id !== targetLog.newState.id));
      } else if (targetLog.previousState) {
        setCourses((prev) => [targetLog.previousState, ...prev.filter((c) => c.id !== targetLog.previousState.id)]);
      }
    } else if (targetLog.entityType === 'video' && targetLog.previousState) {
      setHeroVideoUrl(targetLog.previousState);
    } else if (targetLog.actionType === 'update_admin_url' && targetLog.previousState) {
      setAdminCustomUrl(targetLog.previousState);
    }

    setAuditLogs((prev) =>
      prev.map((l) => (l.id === actionId ? { ...l, isReverted: true } : l))
    );

    const actorLabel = currentAdminName
      ? `${currentAdminName} (${currentAdminRole === 'admin_principal' ? 'Admin Principal' : 'Admin'})`
      : 'Administrateur Principal';

    const revertLog: AuditAction = {
      id: `aud-rev-${Date.now()}`,
      author: actorLabel,
      date: new Date().toLocaleString('fr-FR'),
      actionType: 'revert_action',
      description: `Annulation de l'action : ${targetLog.description}`,
      entityType: targetLog.entityType
    };
    setAuditLogs((prev) => [...prev, revertLog]);
  };

  // Re-publish / Relaunch an action after correction so the public sees it live
  const handleRelaunchAuditAction = (actionId: string, updatedStateOverride?: any) => {
    const targetLog = auditLogs.find((l) => l.id === actionId);
    if (!targetLog) return;

    const stateToApply = updatedStateOverride !== undefined ? updatedStateOverride : targetLog.newState;

    if (targetLog.entityType === 'product') {
      if (targetLog.actionType === 'create_product' && stateToApply) {
        setProducts((prev) => [stateToApply, ...prev.filter((p) => p.id !== stateToApply.id)]);
      } else if (targetLog.actionType === 'delete_product') {
        if (targetLog.targetId) {
          setProducts((prev) => prev.filter((p) => p.id !== targetLog.targetId));
        }
      } else if (stateToApply && stateToApply.id) {
        setProducts((prev) => prev.map((p) => (p.id === stateToApply.id ? stateToApply : p)));
      }
    } else if (targetLog.entityType === 'course') {
      if (targetLog.actionType === 'create_course' && stateToApply) {
        setCourses((prev) => [stateToApply, ...prev.filter((c) => c.id !== stateToApply.id)]);
      } else if (stateToApply && stateToApply.id) {
        setCourses((prev) => prev.map((c) => (c.id === stateToApply.id ? stateToApply : c)));
      }
    } else if (targetLog.entityType === 'video' && stateToApply) {
      setHeroVideoUrl(stateToApply);
    } else if (targetLog.actionType === 'update_admin_url' && stateToApply) {
      setAdminCustomUrl(stateToApply);
    }

    setAuditLogs((prev) =>
      prev.map((l) =>
        l.id === actionId ? { ...l, isReverted: false, newState: stateToApply } : l
      )
    );

    const actorLabel = currentAdminName
      ? `${currentAdminName} (${currentAdminRole === 'admin_principal' ? 'Admin Principal' : 'Admin'})`
      : 'Administrateur Principal';

    const publishLog: AuditAction = {
      id: `aud-pub-${Date.now()}`,
      author: actorLabel,
      date: new Date().toLocaleString('fr-FR'),
      actionType: 'relaunch_public',
      description: `Relance et publication publique réussie de : "${targetLog.description}"`,
      entityType: targetLog.entityType,
      targetId: targetLog.targetId,
      newState: stateToApply
    };
    setAuditLogs((prev) => [...prev, publishLog]);
  };

  // Cart with local offline persistence
  const [cartItems, setCartItems] = useState<CartItem[]>(() => loadCartItems());

  useEffect(() => {
    saveCartItems(cartItems);
  }, [cartItems]);

  // Modals state
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [marketplaceSearchQuery, setMarketplaceSearchQuery] = useState('');
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const [activeVideoModal, setActiveVideoModal] = useState<{
    videoUrl?: string;
    courseTitle?: string;
    moduleTitle?: string;
    duration?: string;
    syllabus?: CourseModule[];
    pdfUrl?: string;
  }>({
    videoUrl: '',
    courseTitle: 'Académie Technique & Métiers ELECTRO-MEN',
    moduleTitle: 'Présentation'
  });

  const handleOpenVideoModal = (
    videoUrl?: string,
    courseTitle?: string,
    moduleTitle?: string,
    duration?: string,
    syllabus?: CourseModule[],
    pdfUrl?: string
  ) => {
    setActiveVideoModal({
      videoUrl: videoUrl || '',
      courseTitle: courseTitle || 'Académie Technique & Métiers ELECTRO-MEN',
      moduleTitle: moduleTitle || 'Vidéo de Démonstration',
      duration: duration || 'Session Active',
      syllabus,
      pdfUrl
    });
    setIsVideoOpen(true);
  };
  const [activePdfModal, setActivePdfModal] = useState<{ url: string; title?: string } | null>(null);
  const [isCertOpen, setIsCertOpen] = useState(false);
  const [isContractOpen, setIsContractOpen] = useState(false);
  const [isWalletOpen, setIsWalletOpen] = useState(false);
  const [walletDefaultAction, setWalletDefaultAction] = useState<'depot' | 'retrait' | 'history'>('depot');
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [activePaymentSubId, setActivePaymentSubId] = useState<string | null>(null);
  const [isEmailsOpen, setIsEmailsOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isCreateAccountOpen, setIsCreateAccountOpen] = useState(false);
  const isSessionAuthenticated = Boolean(currentProfile || currentAdminRole);

  useEffect(() => {
    if (isSessionAuthenticated && isCreateAccountOpen) {
      setIsCreateAccountOpen(false);
    }
  }, [isSessionAuthenticated, isCreateAccountOpen]);
  const [enrollingCourse, setEnrollingCourse] = useState<Course | null>(null);
  const [userCourseEnrollments, setUserCourseEnrollments] = useState<CourseEnrollment[]>([]);
  const [adminCourseEnrollments, setAdminCourseEnrollments] = useState<CourseEnrollment[]>([]);
  const [adminCoursesList, setAdminCoursesList] = useState<Course[] | null>(null);

  const refreshUserCourseEnrollments = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const receipts = loadCourseReceipts();
    if (receipts.length === 0 && !currentProfile?.email) {
      setUserCourseEnrollments([]);
      return;
    }
    try {
      const response = await fetch(withNoCacheParam('/api/course-enrollments/my'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          ...NO_CACHE_FETCH_INIT.headers,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ receipts })
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.success && Array.isArray(data.enrollments)) {
        setUserCourseEnrollments(data.enrollments);
      }
    } catch {
      // Keep current enrollment snapshot on transient network error
    }
  }, [currentProfile?.email]);

  useEffect(() => {
    void refreshUserCourseEnrollments();
  }, [refreshUserCourseEnrollments, currentTab]);

  // Hidden Admin Gate state (Supports both Email/Password for secondary admins and Master PIN)
  const [isAdminAuthModalOpen, setIsAdminAuthModalOpen] = useState(false);
  const [adminLoginMode, setAdminLoginMode] = useState<'credentials' | 'pin'>('credentials');
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminPassInput, setAdminPassInput] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminPinInput, setAdminPinInput] = useState('');
  const [showAdminPin, setShowAdminPin] = useState(false);
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);
  const [adminLoginLoading, setAdminLoginLoading] = useState(false);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [adminSetupConfirmPass, setAdminSetupConfirmPass] = useState('');

  // Maintenance Mode (Site en veille)
  const [isMaintenanceMode, setIsMaintenanceMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('electromen_maintenance_mode') === 'true';
    } catch {
      return false;
    }
  });

  // Investments Availability (ouvert/fermé)
  const [investmentsConfigLoaded, setInvestmentsConfigLoaded] = useState<boolean>(false);
  const [isInvestmentsOpen, setIsInvestmentsOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('electromen_investments_open') !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('electromen_investments_open', isInvestmentsOpen ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, [isInvestmentsOpen]);

  const handleToggleInvestmentsOpen = async () => {
    const nextState = !isInvestmentsOpen;
    try {
      const response = await fetch('/api/admin/investments/status', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isInvestmentsOpen: nextState })
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        alert(data.error || 'Modification du statut des investissements refusée.');
        return;
      }
      setIsInvestmentsOpen(Boolean(data.isInvestmentsOpen));
    } catch {
      alert('Impossible de joindre le serveur pour modifier l’état des investissements.');
    }
  };

  const hasExplicitlyClosedAllProjects =
    projects.length > 0 &&
    !projects.some(
      (p) =>
        p.isPublished !== false &&
        (p.offerStatus === 'Ouvert' || (!p.offerStatus && p.status !== 'completed'))
    );
  const areInvestmentsAvailable = isInvestmentsOpen && !hasExplicitlyClosedAllProjects;

  useEffect(() => {
    if (!areInvestmentsAvailable && currentTab === 'bourse') {
      if (openedViaInvestmentUrlRef.current) {
        console.info('[ROUTE-TRACE] keeping bourse on explicit /investissement route', {
          isInvestmentsOpen,
          hasExplicitlyClosedAllProjects,
          investmentsConfigLoaded,
          projectsCount: projects.length
        });
        return;
      }
      if (!investmentsConfigLoaded) {
        console.info('[ROUTE-TRACE] waiting for /api/public/config before redirecting bourse');
        return;
      }
      setCurrentTab(currentProfile ? 'profil' : 'accueil', 'areInvestmentsAvailable-guard');
    }
  }, [
    areInvestmentsAvailable,
    currentTab,
    currentProfile,
    isInvestmentsOpen,
    hasExplicitlyClosedAllProjects,
    investmentsConfigLoaded,
    projects.length,
    setCurrentTab
  ]);

  const handleToggleMaintenanceMode = async (active: boolean) => {
    const previous = isMaintenanceMode;
    setIsMaintenanceMode(active);
    try {
      localStorage.setItem('electromen_maintenance_mode', active ? 'true' : 'false');
    } catch {}
    try {
      const res = await fetch('/api/admin/maintenance', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isMaintenanceMode: active })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setIsMaintenanceMode(previous);
        alert(data.error || 'Modification du mode maintenance refusée par le serveur.');
      }
    } catch {
      setIsMaintenanceMode(previous);
      alert('Impossible de contacter le serveur pour modifier le mode maintenance.');
    }
  };

  // Custom Product Categories / Families created by Admin
  const [customGroups, setCustomGroups] = useState<Record<string, { id: string; label: string }[]>>({
    electronique: [],
    electrotechnique: [],
    informatique: []
  });

  const handleAddCustomGroup = (domain: 'electronique' | 'electrotechnique' | 'informatique', group: { id: string; label: string }) => {
    setCustomGroups((prev) => ({
      ...prev,
      [domain]: [...(prev[domain] || []), group]
    }));
  };

  // Dynamic Domain Groups state hydrated from offline cache and synced with PostgreSQL
  const [domainGroups, setDomainGroups] = useState<{
    electronique: CategoryGroup[];
    electrotechnique: CategoryGroup[];
    informatique: CategoryGroup[];
  }>(() => {
    const cached = loadOfflineGroups();
    if (cached) {
      return {
        electronique: Array.isArray(cached.electronique) ? cached.electronique : ELECTRONIQUE_GROUPS,
        electrotechnique: Array.isArray(cached.electrotechnique) ? cached.electrotechnique : ELECTROTECHNIQUE_GROUPS,
        informatique: Array.isArray(cached.informatique) ? cached.informatique : INFORMATIQUE_GROUPS
      };
    }
    return {
      electronique: ELECTRONIQUE_GROUPS,
      electrotechnique: ELECTROTECHNIQUE_GROUPS,
      informatique: INFORMATIQUE_GROUPS
    };
  });

  // Investor Activities & Documents hydrated from offline snapshot
  const [investorActivities, setInvestorActivities] = useState<InvestorActivity[]>(() => {
    const cached = loadOfflineActivities();
    if (cached) return filterTombstonedEntities('activities', cached);
    try {
      const saved = localStorage.getItem('electromen_investor_activities');
      if (saved) return filterTombstonedEntities('activities', JSON.parse(saved));
    } catch {}
    return filterTombstonedEntities('activities', INITIAL_INVESTOR_ACTIVITIES);
  });

  useEffect(() => {
    saveOfflineActivities(investorActivities);
    try {
      localStorage.setItem('electromen_investor_activities', JSON.stringify(investorActivities));
    } catch {}
  }, [investorActivities]);

  const [investorDocuments, setInvestorDocuments] = useState<InvestorDocument[]>(() => {
    const cached = loadOfflineDocuments();
    if (cached) return filterTombstonedEntities('documents', cached);
    try {
      const saved = localStorage.getItem('electromen_investor_documents');
      if (saved) return filterTombstonedEntities('documents', JSON.parse(saved));
    } catch {}
    return filterTombstonedEntities('documents', INITIAL_INVESTOR_DOCUMENTS);
  });

  useEffect(() => {
    saveOfflineDocuments(investorDocuments);
    try {
      localStorage.setItem('electromen_investor_documents', JSON.stringify(investorDocuments));
    } catch {}
  }, [investorDocuments]);

  const adminBoutiques = useMemo(
    () => mergeAdminEntitiesByDestination(marketplaceBoutiques, siteBoutiques, siteSupabaseConfigured),
    [marketplaceBoutiques, siteBoutiques, siteSupabaseConfigured]
  );

  const adminCourses = useMemo(
    () => mergeAdminEntitiesByDestination(adminCoursesList ?? courses, siteCourses, siteSupabaseConfigured),
    [adminCoursesList, courses, siteCourses, siteSupabaseConfigured]
  );

  const adminProjects = useMemo(
    () => mergeAdminEntitiesByDestination(projects, siteProjects, siteSupabaseConfigured),
    [projects, siteProjects, siteSupabaseConfigured]
  );

  const adminInvestorActivities = useMemo(
    () => mergeAdminEntitiesByDestination(investorActivities, siteActivities, siteSupabaseConfigured),
    [investorActivities, siteActivities, siteSupabaseConfigured]
  );

  const adminInvestorDocuments = useMemo(
    () => mergeAdminEntitiesByDestination(investorDocuments, siteDocuments, siteSupabaseConfigured),
    [investorDocuments, siteDocuments, siteSupabaseConfigured]
  );

  useEffect(() => {
    let active = true;
    let refreshTimer: number | undefined;
    let activeRequest: AbortController | null = null;
    let hadPublicFallbackError = false;

    const fetchSnapshot = async <T,>(url: string, signal: AbortSignal): Promise<T | null> => {
      try {
        return await fetchJsonDeduplicated<T>(
          `snapshot:${url}`,
          withNoCacheParam(url),
          {
            ...NO_CACHE_FETCH_INIT,
            headers: buildAdminAuthHeaders(NO_CACHE_FETCH_INIT.headers as Record<string, string>),
            signal,
            timeoutMs: 7500
          }
        );
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          hadPublicFallbackError = true;
        }
        return null;
      }
    };

    const refreshAdminSessionPermissions = async () => {
      if (!currentAdminRole) return;
      try {
        const res = await fetch('/api/auth/verify', {
          method: 'POST',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: buildAdminAuthHeaders({
            'Content-Type': 'application/json'
          }),
          body: JSON.stringify({})
        });
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data.valid || !data.user) {
          clearAdminSessionToken();
          setAdminAuthError(
            'Votre session administrateur a expiré. Reconnectez-vous sans perdre vos modifications en cours.'
          );
          setIsAdminAuthModalOpen(true);
          return;
        }
        if (typeof data.token === 'string' && data.token.trim()) {
          setAdminSessionToken(data.token);
        }
        setCurrentAdminRole(data.user.role);
        setCurrentAdminName(data.user.name);
        setCurrentAdminPermissions(resolveAdminPermissions(data.user.role, data.user.permissions));
        if (data.customAdminUrl) {
          setAdminCustomUrl(data.customAdminUrl);
        }
        if (typeof data.adminUrlVersion === 'number') {
          setAdminUrlVersion(data.adminUrlVersion);
        }
        if (data.customAdminUrl) {
          const normalizedPath = (window.location.pathname.replace(/\/+$/, '') || '/').toLowerCase();
          const normalizedActive = (String(data.customAdminUrl).replace(/\/+$/, '') || '/').toLowerCase();
          if (
            normalizedPath !== '/' &&
            normalizedPath !== normalizedActive &&
            !isKnownPublicRoutePath(normalizedPath)
          ) {
            setRetiredRouteBlocked(true);
            setCurrentTab((prev) => (prev === 'admin' ? 'accueil' : prev), 'admin-refresh-non-active-route');
          }
        }
      } catch {
        // Ignore transient network failures
      }
    };

    const refreshContent = async (forcePublicRefresh = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        hydrateFromOfflineCache();
        return;
      }
      activeRequest?.abort();
      const controller = new AbortController();
      activeRequest = controller;
      hadPublicFallbackError = false;

      const canReadAdminOperations =
        currentAdminRole === 'admin_principal' ||
        currentAdminPermissions.includes('manage_operations') ||
        currentAdminPermissions.includes('manage_subscriptions') ||
        currentAdminPermissions.includes('manage_investors') ||
        currentAdminPermissions.includes('view_investments') ||
        currentAdminPermissions.includes('approve_investments_payments') ||
        currentAdminPermissions.includes('manage_profit_distributions');
      const canReadAdminFunds =
        currentAdminRole === 'admin_principal' ||
        currentAdminPermissions.includes('manage_funds') ||
        currentAdminPermissions.includes('manage_wallet_adjust') ||
        currentAdminPermissions.includes('view_investments') ||
        currentAdminPermissions.includes('approve_investments_payments');
      const canReadAdminAudit =
        currentAdminRole === 'admin_principal' || currentAdminPermissions.includes('view_audit');
      const canReadAdminSubscriptions =
        currentAdminRole === 'admin_principal' ||
        currentAdminPermissions.includes('manage_subscriptions') ||
        currentAdminPermissions.includes('manage_investors') ||
        currentAdminPermissions.includes('manage_operations') ||
        currentAdminPermissions.includes('view_investor_accounts') ||
        currentAdminPermissions.includes('view_investments') ||
        currentAdminPermissions.includes('approve_investments_payments') ||
        currentAdminPermissions.includes('manage_profit_distributions');
      const canReadMessagesAndProfits = Boolean(currentAdminRole || currentProfile?.email);
      const canReadCustomOrders =
        currentAdminRole === 'admin_principal' ||
        currentAdminPermissions.includes('manage_content') ||
        currentAdminPermissions.includes('manage_products') ||
        currentAdminPermissions.includes('manage_investors');
      const canReadAdminCourses =
        currentAdminRole === 'admin_principal' ||
        currentAdminPermissions.includes('manage_courses') ||
        currentAdminPermissions.includes('delete_courses');
      const canReadAdminCourseEnrollments =
        currentAdminRole === 'admin_principal' ||
        currentAdminPermissions.includes('manage_courses') ||
        currentAdminPermissions.includes('manage_funds') ||
        currentAdminPermissions.includes('manage_subscriptions');

      const canReadAdminProducts =
        currentAdminRole === 'admin_principal' ||
        currentAdminPermissions.includes('manage_products') ||
        currentAdminPermissions.includes('delete_products');

      const shouldFetchPublic = forcePublicRefresh || !isCatalogCacheFresh();

      const [
        ,
        ,
        adminOperationData,
        adminFundData,
        adminAuditData,
        adminSubscriptionsData,
        investorWalletData,
        investorMeData,
        adminCustomOrdersData,
        messagesData,
        profitDistributionsData,
        adminCoursesData,
        adminCourseEnrollmentsData,
        adminProductsData
      ] = await Promise.all([
        shouldFetchPublic
          ? fetchProductsNow(false, forcePublicRefresh || Boolean(currentAdminRole))
          : Promise.resolve(),
        currentAdminRole && siteSupabaseConfigured
          ? fetchSiteProductsNow()
          : Promise.resolve(),
        canReadAdminOperations
          ? fetchSnapshot<{ operations: InvestmentProject[] }>('/api/admin/operations', controller.signal)
          : Promise.resolve(null),
        canReadAdminFunds
          ? fetchSnapshot<{ fundRequests?: FundOperationRequest[]; transactions?: WalletTransaction[] }>('/api/admin/fund-requests', controller.signal)
          : Promise.resolve(null),
        canReadAdminAudit
          ? fetchSnapshot<{ auditLogs?: AuditAction[] }>('/api/admin/audit-logs', controller.signal)
          : Promise.resolve(null),
        canReadAdminSubscriptions
          ? fetchSnapshot<{ subscriptions?: ShareSubscription[] }>('/api/admin/subscriptions', controller.signal)
          : Promise.resolve(null),
        currentProfile?.email
          ? fetchSnapshot<{
              wallet?: {
                balance: number;
                availableWithdrawalBalance?: number;
                pendingWithdrawalsTotal?: number;
                sharesCount: number;
                dividendsEarned: number;
              };
              fundRequests?: FundOperationRequest[];
              transactions?: WalletTransaction[];
            }>('/api/investor/wallet', controller.signal)
          : Promise.resolve(null),
        currentProfile?.email
          ? fetchSnapshot<{ success?: boolean; investor?: RegisteredInvestor }>('/api/investor/me', controller.signal)
          : Promise.resolve(null),
        canReadCustomOrders
          ? fetchSnapshot<{ success?: boolean; orders?: CustomOrderRecord[] }>('/api/admin/custom-orders', controller.signal)
          : Promise.resolve(null),
        canReadMessagesAndProfits
          ? fetchSnapshot<{ messages?: any[]; isInvestorChatOpen?: boolean }>('/api/messages', controller.signal)
          : Promise.resolve(null),
        canReadMessagesAndProfits
          ? fetchSnapshot<{ distributions?: any[] }>('/api/profit-distributions', controller.signal)
          : Promise.resolve(null),
        canReadAdminCourses
          ? fetchSnapshot<{ success?: boolean; courses?: Course[] }>('/api/admin/courses', controller.signal)
          : Promise.resolve(null),
        canReadAdminCourseEnrollments
          ? fetchSnapshot<{ success?: boolean; enrollments?: CourseEnrollment[] }>('/api/admin/course-enrollments', controller.signal)
          : Promise.resolve(null),
        canReadAdminProducts
          ? fetchSnapshot<{ success?: boolean; products?: Product[] }>('/api/admin/products', controller.signal)
          : Promise.resolve(null)
      ]);

      if (!active || controller.signal.aborted) return;
      if (hadPublicFallbackError && shouldFetchPublic) {
        hydrateFromOfflineCache();
      }
      if (adminOperationData && Array.isArray(adminOperationData.operations)) {
        const cleanOps = reconcileTombstones('projects', adminOperationData.operations);
        setProjects(cleanOps);
        saveOfflineProjects(cleanOps);
      }

      if (adminAuditData && Array.isArray(adminAuditData.auditLogs)) {
        setAuditLogs(reconcileTombstones('auditLogs', adminAuditData.auditLogs));
      }
      if (adminSubscriptionsData && Array.isArray(adminSubscriptionsData.subscriptions)) {
        setSubscriptions(reconcileTombstones('subscriptions', adminSubscriptionsData.subscriptions));
      }
      if (adminCustomOrdersData && Array.isArray(adminCustomOrdersData.orders)) {
        setCustomOrders(reconcileTombstones('customOrders', adminCustomOrdersData.orders));
      }
      if (adminCoursesData && Array.isArray(adminCoursesData.courses)) {
        setAdminCoursesList(reconcileTombstones('courses', adminCoursesData.courses));
      } else if (!canReadAdminCourses) {
        setAdminCoursesList(null);
      }
      if (adminCourseEnrollmentsData && Array.isArray(adminCourseEnrollmentsData.enrollments)) {
        setAdminCourseEnrollments(
          reconcileTombstones('courseEnrollments', adminCourseEnrollmentsData.enrollments)
        );
      } else if (!canReadAdminCourseEnrollments) {
        setAdminCourseEnrollments([]);
      }
      if (adminProductsData && Array.isArray(adminProductsData.products)) {
        setAdminProductsList(
          reconcileTombstones('products', adminProductsData.products.map(normalizeClientProduct))
        );
      } else if (!canReadAdminProducts) {
        setAdminProductsList(null);
      }
      if (investorMeData?.success && investorMeData.investor) {
        const me = investorMeData.investor;
        setInvestorPortfolio({
          totalInvested: Number(me.totalInvested || 0),
          sharesCount: Number(me.sharesCount || 0),
          dividendsEarned: Number(me.dividendsEarned || 0),
          shareAllocations: Array.isArray(me.shareAllocations) ? me.shareAllocations : []
        });
      } else if (!currentProfile?.email) {
        setInvestorPortfolio(null);
      } else {
        void fetch('/api/investor/me', { credentials: 'same-origin', cache: 'no-store' })
          .then((res) => {
            if ((res.status === 401 || res.status === 404) && active) {
              setInvestorPortfolio(null);
              purgeLocalAccountCaches(currentProfile.id, currentProfile.email);
            }
          })
          .catch(() => {});
      }

      if (messagesData) {
        if (Array.isArray(messagesData.messages)) {
          setInvestorMessages(
            reconcileTombstones('messages', messagesData.messages.map(normalizeServerMessage))
          );
        }
        if (typeof messagesData.isInvestorChatOpen === 'boolean') {
          setIsInvestorChatOpen(messagesData.isInvestorChatOpen);
        }
      }

      if (profitDistributionsData && Array.isArray(profitDistributionsData.distributions)) {
        setProfitDistributions(
          reconcileTombstones(
            'profitDistributions',
            profitDistributionsData.distributions.map(normalizeServerDistribution)
          )
        );
      }

      if (adminFundData) {
        if (Array.isArray(adminFundData.fundRequests)) {
          setFundRequests(reconcileTombstones('fundRequests', adminFundData.fundRequests));
        }
        if (Array.isArray(adminFundData.transactions)) setTransactions(adminFundData.transactions);
      } else if (investorWalletData) {
        if (investorWalletData.wallet && currentProfile?.email) {
          const emailKey = currentProfile.email.toLowerCase().trim();
          setWalletsByEmail((prev) => ({
            ...prev,
            [emailKey]: {
              balance: investorWalletData.wallet!.balance,
              availableWithdrawalBalance: investorWalletData.wallet!.availableWithdrawalBalance,
              pendingWithdrawalsTotal: investorWalletData.wallet!.pendingWithdrawalsTotal,
              sharesCount: investorWalletData.wallet!.sharesCount,
              dividendsEarned: investorWalletData.wallet!.dividendsEarned
            }
          }));
        }
        if (Array.isArray(investorWalletData.fundRequests)) setFundRequests(investorWalletData.fundRequests);
        if (Array.isArray(investorWalletData.transactions)) setTransactions(investorWalletData.transactions);
      }
    };

    const INVESTOR_SYNC_RESOURCES = new Set([
      'investors',
      'profits',
      'subscriptions',
      'fund-requests',
      'operations'
    ]);

    const scheduleRealtimeEventRefresh = (event?: Event) => {
      let resource: string | undefined;
      if (event && 'data' in event && typeof (event as MessageEvent).data === 'string') {
        try {
          const parsed = JSON.parse((event as MessageEvent).data);
          resource = typeof parsed?.resource === 'string' ? parsed.resource : undefined;
          if (resource === 'admins' && currentAdminRole) {
            void refreshAdminSessionPermissions();
          }
        } catch {
          // Ignore non-JSON SSE payloads
        }
      }
      if (!currentAdminRole && resource && !INVESTOR_SYNC_RESOURCES.has(resource)) {
        return;
      }
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        if (currentAdminRole || resource === 'operations') {
          void fetchProductsNow(false, true);
        }
        void refreshContent(true);
      }, 150);
    };

    // Attach SSE for authenticated admin and investor sessions outside serverless Vercel
    const isVercelHost =
      typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');
    let eventSource: EventSource | null = null;
    if ((currentAdminRole || currentProfile?.email) && !isVercelHost && typeof EventSource !== 'undefined') {
      eventSource = new EventSource(withNoCacheParam('/api/events/stream'));
      eventSource.addEventListener('DATA_CHANGED', scheduleRealtimeEventRefresh);
    }

    const handleBackOnline = () => {
      if (currentAdminRole) {
        void refreshAdminSessionPermissions();
      }
      if (!isCatalogCacheFresh()) {
        void fetchProductsNow(false, true);
      }
      void refreshContent(true);
    };
    const handleFocusRefresh = () => {
      if (currentAdminRole) {
        void refreshAdminSessionPermissions();
      }
      if (currentAdminRole || currentProfile?.email) {
        void refreshContent(true);
      }
    };
    const handleVisibilityRefresh = () => {
      if (document.visibilityState === 'visible') {
        if (currentAdminRole) {
          void refreshAdminSessionPermissions();
        }
        if (currentAdminRole || currentProfile?.email) {
          void refreshContent(true);
        }
      }
    };
    window.addEventListener('online', handleBackOnline);
    window.addEventListener('focus', handleFocusRefresh);
    document.addEventListener('visibilitychange', handleVisibilityRefresh);

    void refreshContent(false);

    return () => {
      active = false;
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      activeRequest?.abort();
      eventSource?.close();
      window.removeEventListener('online', handleBackOnline);
      window.removeEventListener('focus', handleFocusRefresh);
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
    };
  }, [currentAdminRole, currentAdminPermissions, currentProfile?.email, adminArchiveRefreshNonce, fetchProductsNow, applyServerGroups, hydrateFromOfflineCache]);

  const cartCount = cartItems.reduce((acc, it) => acc + it.quantity, 0);

  // Profile Management Handler (Strictly Personal)
  const handleUpdateProfile = (updated: Partial<InvestorProfile>) => {
    if (!currentProfile) return;
    const oldEmail = currentProfile.email.toLowerCase().trim();
    const newEmail = (updated.email || currentProfile.email).toLowerCase().trim();

    setCurrentProfile((prev) => (prev ? { ...prev, ...updated } : null));

    if (oldEmail !== newEmail && walletsByEmail[oldEmail]) {
      setWalletsByEmail((prev) => {
        const next = { ...prev };
        next[newEmail] = next[oldEmail];
        delete next[oldEmail];
        return next;
      });
    }
  };

  // Cart Handlers
  const handleAddToCart = (product: Product, quantity = 1) => {
    setCartItems((prev) => {
      const existing = prev.find((it) => it.product.id === product.id);
      if (existing) {
        return prev.map((it) =>
          it.product.id === product.id ? { ...it, quantity: it.quantity + quantity } : it
        );
      }
      return [...prev, { product, quantity }];
    });
  };

  const handleUpdateQuantity = (id: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((it) => {
          if (it.product.id === id) {
            const newQty = it.quantity + delta;
            return newQty > 0 ? { ...it, quantity: newQty } : null;
          }
          return it;
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const handleRemoveItem = (id: string) => {
    setCartItems((prev) => prev.filter((it) => it.product.id !== id));
  };

  const handleClearCart = () => {
    setCartItems([]);
  };

  // Subscriptions Handlers - Sync with server-created subscription
  const handleRequestSubscription = (data: {
    id?: string;
    name: string;
    email: string;
    phone: string;
    shares: number;
    total: number;
    operationId?: string;
    operationTitle?: string;
  }) => {
    const subId = data.id || `#EM-SUB-${Math.floor(1000 + Math.random() * 9000)}`;
    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit'
    })}`;

    const newSub: ShareSubscription = {
      id: subId,
      investorName: data.name,
      investorEmail: data.email,
      investorPhone: data.phone,
      operationId: data.operationId,
      operationTitle: data.operationTitle,
      shares: data.shares,
      sharePrice: data.shares > 0 ? Math.round(data.total / data.shares) : 0,
      totalAmount: data.total,
      status: 'pending_admin',
      requestedAt: formattedDate
    };

    setSubscriptions((prev) => [newSub, ...prev.filter((s) => s.id !== subId)]);
    return subId;
  };

  // SERVER-BACKED ADMIN HANDLERS
  const handleAdminApproveSubscription = async (subId: string, customCode?: string) => {
    const generatedPass = customCode || `ELM-ACT-${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      const res = await fetch(`/api/admin/subscriptions/${encodeURIComponent(subId)}/approve`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminPasswordCode: generatedPass })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.subscription) {
        alert(data.error || 'Approbation de la souscription refusée par le serveur.');
        return;
      }

      const approvedSub: ShareSubscription = data.subscription;
      setSubscriptions((prev) => prev.map((s) => (s.id === subId ? approvedSub : s)));

      const now = new Date();
      const formattedTime = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      const emailNotif: EmailNotification = {
        id: `email-${Date.now()}`,
        recipientEmail: approvedSub.investorEmail || currentProfile?.email || 'investisseur@electromen.bf',
        recipientName: approvedSub.investorName || currentProfile?.name || 'Investisseur',
        subject: `ELECTRO-MEN | Accord Accordé pour vos ${approvedSub.shares || 1} Actions (Mot de passe d'accès au paiement)`,
        date: `${now.toLocaleDateString('fr-FR')} ${formattedTime}`,
        code: approvedSub.adminPasswordCode || generatedPass,
        subscriptionId: subId,
        shares: approvedSub.shares || 1,
        amount: approvedSub.totalAmount || 0
      };
      setEmails((prev) => [emailNotif, ...prev]);
    } catch {
      alert('Erreur réseau lors de l’approbation de la souscription.');
    }
  };

  const handleAdminForceValidateSubscription = async (subId: string) => {
    try {
      const res = await fetch(`/api/admin/subscriptions/${encodeURIComponent(subId)}/validate`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentMethod: 'Validation Directe Administration' })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.subscription) {
        alert(data.error || 'Validation de paiement refusée par le serveur.');
        return;
      }

      const validatedSub: ShareSubscription = data.subscription;
      setSubscriptions((prev) => prev.map((s) => (s.id === subId ? validatedSub : s)));

      setWalletsByEmail((prev) => {
        const targetEmailKey = validatedSub.investorEmail.toLowerCase().trim();
        const existing = prev[targetEmailKey] || { balance: 0, sharesCount: 0, dividendsEarned: 0 };
        return {
          ...prev,
          [targetEmailKey]: {
            ...existing,
            sharesCount: existing.sharesCount + validatedSub.shares
          }
        };
      });

      const tx: WalletTransaction = {
        id: `tx-admin-share-${Date.now()}`,
        type: 'achat_parts',
        amount: validatedSub.totalAmount,
        date: validatedSub.paidAt || new Date().toLocaleDateString('fr-FR'),
        method: validatedSub.paymentMethod || 'Agrément Direction Générale',
        status: 'completed',
        reference: `ADM-${validatedSub.id.replace('#', '')}`,
        note: `Actions émises par la Direction pour ${validatedSub.investorName}`
      };
      setTransactions((prev) => [tx, ...prev]);
    } catch {
      alert('Erreur réseau lors de la validation de la souscription.');
    }
  };

  const handleAdminRejectSubscription = async (subId: string) => {
    try {
      const res = await fetch(`/api/admin/subscriptions/${encodeURIComponent(subId)}/reject`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.subscription) {
        alert(data.error || 'Rejet de la souscription refusé par le serveur.');
        return;
      }
      setSubscriptions((prev) => prev.map((s) => (s.id === subId ? data.subscription : s)));
    } catch {
      alert('Erreur réseau lors du rejet de la souscription.');
    }
  };

  const handleAdminUpdateProduct = async (
    updated: Product,
    targets?: PublishDestinationSelection
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('Connexion Internet requise : impossible de modifier un produit en mode hors ligne.');
      return;
    }
    const baseVisibility = resolveProductVisibility(updated);
    const showOnWeb = targets ? Boolean(targets.website) : baseVisibility.showOnWeb;
    const showOnApp = targets ? Boolean(targets.mobile) : baseVisibility.showOnApp;

    const cleanUpdated = normalizeClientProduct({
      ...updated,
      show_on_web: showOnWeb,
      show_on_app: showOnApp,
      publishedOnWebsite: showOnWeb,
      publishedOnMobile: showOnApp
    });
    const previousSite = siteProducts;
    const targetSku = normalizeSiteProductSku(cleanUpdated.ref || cleanUpdated.id);
    const existsOnSite = siteProducts.some(
      (p) =>
        p.id === cleanUpdated.id ||
        (targetSku !== 'SKU-ND' && normalizeSiteProductSku(p.ref || p.id) === targetSku)
    );

    const putPayload = {
      ...cleanUpdated,
      show_on_web: showOnWeb,
      show_on_app: showOnApp,
      publishedOnWebsite: showOnWeb,
      publishedOnMobile: showOnApp,
      brand: cleanUpdated.brand ?? null,
      badge: cleanUpdated.badge ?? null,
      badgeStyle: cleanUpdated.badgeStyle ?? null,
      oldPrice: cleanUpdated.oldPrice ?? null,
      subGroup: cleanUpdated.subGroup ?? null,
      subGroupLabel: cleanUpdated.subGroupLabel ?? null,
      videoUrl: cleanUpdated.videoUrl ?? null,
      youtubeUrl: cleanUpdated.youtubeUrl ?? null,
      datasheetUrl: cleanUpdated.datasheetUrl ?? null,
      pdfUrl: cleanUpdated.pdfUrl ?? null
    };
    const res = await fetch(withNoCacheParam(`/api/admin/products/${encodeURIComponent(cleanUpdated.id)}`), {
      method: 'PUT',
      ...NO_CACHE_FETCH_INIT,
      headers: {
        ...NO_CACHE_FETCH_INIT.headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(putPayload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      const msg = data.error || 'La mise à jour du produit a été refusée par le serveur.';
      setSyncToast({
        kind: 'error',
        action: 'Modification produit',
        target: 'products (API)',
        code: `HTTP_${res.status}`,
        message: msg
      });
      throw new Error(`[HTTP ${res.status}] ${msg}`);
    }
    const normalizedServer = normalizeClientProduct({
      ...(data.product || cleanUpdated),
      show_on_web: showOnWeb,
      show_on_app: showOnApp,
      publishedOnWebsite: showOnWeb,
      publishedOnMobile: showOnApp
    });
    setProducts((prev) => {
      const exists = prev.some((p) => p.id === cleanUpdated.id);
      const next = exists
        ? prev.map((p) => (p.id === cleanUpdated.id ? normalizedServer : p))
        : [normalizedServer, ...prev];
      saveOfflineProducts(next);
      return next;
    });
    setAdminProductsList((prev) => {
      if (!prev) return prev;
      const exists = prev.some((p) => p.id === cleanUpdated.id);
      return exists
        ? prev.map((p) => (p.id === cleanUpdated.id ? normalizedServer : p))
        : [normalizedServer, ...prev];
    });
    invalidateCatalogCache();
    void fetchProductsNow(false, true);

    if (siteSupabaseConfigured && (showOnWeb || existsOnSite)) {
      try {
        const savedSiteProd = await syncProductToSiteSupabase(normalizedServer, undefined, {
          onSyncSuccess: (resSync) => {
            setSyncToast({
              kind: 'success',
              message: resSync.message
            });
          }
        });
        const savedSku = normalizeSiteProductSku(savedSiteProd.ref || savedSiteProd.id);
        setSiteProducts((prev) => {
          const exists = prev.some(
            (p) =>
              p.id === savedSiteProd.id ||
              (savedSku !== 'SKU-ND' && normalizeSiteProductSku(p.ref || p.id) === savedSku)
          );
          return exists
            ? prev.map((p) =>
                p.id === savedSiteProd.id ||
                (savedSku !== 'SKU-ND' && normalizeSiteProductSku(p.ref || p.id) === savedSku)
                  ? savedSiteProd
                  : p
              )
            : [savedSiteProd, ...prev];
        });
      } catch (err) {
        setSiteProducts(previousSite);
        const code = err instanceof SiteSupabaseError && err.code ? err.code : 'SUPABASE_UPDATE_ERROR';
        const msg = err instanceof Error ? err.message : 'Erreur lors de la mise à jour sur siteSupabase.';
        setSyncToast({
          kind: 'warning',
          action: 'Synchronisation Site web',
          target: 'public.products (Supabase)',
          code,
          message: `Produit enregistré dans la base principale, mais la synchronisation distante siteSupabase a échoué [${code}] : ${msg}`
        });
      }
    }
  };

  const handleAdminAddProduct = async (
    newProd: Product,
    targets?: PublishDestinationSelection
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('Connexion Internet requise : impossible d’ajouter un produit en mode hors ligne.');
      return;
    }
    const baseVisibility = resolveProductVisibility(newProd);
    const showOnWeb = targets ? Boolean(targets.website) : baseVisibility.showOnWeb;
    const showOnApp = targets ? Boolean(targets.mobile) : baseVisibility.showOnApp;

    const cleanNewProd = normalizeClientProduct({
      ...newProd,
      show_on_web: showOnWeb,
      show_on_app: showOnApp,
      publishedOnWebsite: showOnWeb,
      publishedOnMobile: showOnApp
    });
    const previousSite = siteProducts;

    const res = await fetch(withNoCacheParam('/api/admin/products'), {
      method: 'POST',
      ...NO_CACHE_FETCH_INIT,
      headers: {
        ...NO_CACHE_FETCH_INIT.headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(cleanNewProd)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      const msg = data.error || 'L’ajout du produit a été refusé par le serveur.';
      setSyncToast({
        kind: 'error',
        action: 'Création produit',
        target: 'products (API)',
        code: `HTTP_${res.status}`,
        message: msg
      });
      throw new Error(`[HTTP ${res.status}] ${msg}`);
    }
    const normalizedServer = normalizeClientProduct({
      ...(data.product || cleanNewProd),
      show_on_web: showOnWeb,
      show_on_app: showOnApp,
      publishedOnWebsite: showOnWeb,
      publishedOnMobile: showOnApp
    });
    unmarkEntityDeleted('products', normalizedServer.id);
    setProducts((prev) => {
      const next = [
        normalizedServer,
        ...prev.filter((p) => p.id !== cleanNewProd.id && p.id !== normalizedServer.id)
      ];
      saveOfflineProducts(next);
      return next;
    });
    setAdminProductsList((prev) =>
      prev
        ? [
            normalizedServer,
            ...prev.filter((p) => p.id !== cleanNewProd.id && p.id !== normalizedServer.id)
          ]
        : [normalizedServer]
    );
    invalidateCatalogCache();
    void fetchProductsNow(false, true);

    if (siteSupabaseConfigured && showOnWeb) {
      try {
        const savedSiteProd = await syncProductToSiteSupabase(normalizedServer, undefined, {
          onSyncSuccess: (resSync) => {
            setSyncToast({
              kind: 'success',
              message: resSync.message
            });
          }
        });
        const savedSku = normalizeSiteProductSku(savedSiteProd.ref || savedSiteProd.id);
        setSiteProducts((prev) => [
          savedSiteProd,
          ...prev.filter(
            (p) =>
              p.id !== savedSiteProd.id &&
              (savedSku === 'SKU-ND' || normalizeSiteProductSku(p.ref || p.id) !== savedSku)
          )
        ]);
      } catch (err) {
        setSiteProducts(previousSite);
        const code = err instanceof SiteSupabaseError && err.code ? err.code : 'SUPABASE_INSERT_ERROR';
        const msg = err instanceof Error ? err.message : 'Erreur lors de la publication sur siteSupabase.';
        setSyncToast({
          kind: 'warning',
          action: 'Synchronisation Site web',
          target: 'public.products (Supabase)',
          code,
          message: `Produit créé dans la base principale, mais la synchronisation distante siteSupabase a échoué [${code}] : ${msg}`
        });
      }
    }
  };

  const handleAdminBulkUpdateProductVisibility = async (
    ids: string[],
    patch: { show_on_web?: boolean; show_on_app?: boolean }
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('Connexion Internet requise : impossible de modifier la visibilité en mode hors ligne.');
      return;
    }
    if (!Array.isArray(ids) || ids.length === 0) return;

    const result = await adminApiFetch<{
      success?: boolean;
      error?: string;
      updatedCount?: number;
      products?: Product[];
    }>('/api/admin/products/bulk-visibility', {
      method: 'PATCH',
      body: { ids, ...patch }
    });
    if (!result?.success) {
      throw new Error(result?.error || 'La mise à jour groupée de la visibilité a échoué.');
    }

    const updatedMap = new Map<string, Product>();
    for (const item of Array.isArray(result.products) ? result.products : []) {
      const normalized = normalizeClientProduct(item);
      updatedMap.set(normalized.id, normalized);
    }

    const applyPatch = (list: Product[]): Product[] =>
      list.map((item) => {
        const fromServer = updatedMap.get(item.id);
        if (fromServer) return fromServer;
        if (!ids.includes(item.id)) return item;
        const nextWeb = typeof patch.show_on_web === 'boolean' ? patch.show_on_web : resolveProductVisibility(item).showOnWeb;
        const nextApp = typeof patch.show_on_app === 'boolean' ? patch.show_on_app : resolveProductVisibility(item).showOnApp;
        return normalizeClientProduct({
          ...item,
          show_on_web: nextWeb,
          show_on_app: nextApp,
          publishedOnWebsite: nextWeb,
          publishedOnMobile: nextApp
        });
      });

    setProducts((prev) => {
      const next = applyPatch(prev);
      saveOfflineProducts(next);
      return next;
    });
    setAdminProductsList((prev) => (prev ? applyPatch(prev) : prev));
    invalidateCatalogCache();
    void fetchProductsNow(false, true);

    if (siteSupabaseConfigured && typeof patch.show_on_web === 'boolean' && updatedMap.size > 0) {
      const failed: string[] = [];
      for (const updatedProd of updatedMap.values()) {
        try {
          await syncProductToSiteSupabase(updatedProd);
        } catch {
          failed.push(updatedProd.name || updatedProd.id);
        }
      }
      if (failed.length > 0) {
        setSyncToast({
          kind: 'warning',
          action: 'Visibilité groupée',
          target: 'public.products (Supabase)',
          code: 'SUPABASE_BULK_PARTIAL',
          message: `Visibilité mise à jour dans la base principale, mais échec de synchro distante pour ${failed.length} produit(s).`
        });
      }
    }

    setSyncToast({
      kind: 'success',
      message: `Visibilité mise à jour sur ${result.updatedCount ?? ids.length} produit(s).`
    });
  };

  const handleAdminDeleteProduct = async (
    id: string,
    targets?: PublishDestinationSelection
  ): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('Connexion Internet requise : impossible de supprimer un produit en mode hors ligne.');
      return false;
    }
    const mobileTargetForDelete = products.find((p) => p.id === id);
    const targetSku = mobileTargetForDelete?.ref
      ? normalizeSiteProductSku(mobileTargetForDelete.ref)
      : '';
    const websiteTargetForDelete = siteProducts.find(
      (p) =>
        p.id === id ||
        (targetSku && targetSku !== 'SKU-ND' && normalizeSiteProductSku(p.ref || p.id) === targetSku)
    );
    const existsMobile = Boolean(mobileTargetForDelete);
    const existsWebsite = Boolean(websiteTargetForDelete);
    const effectiveTargets = targets ?? {
      mobile: existsMobile || !existsWebsite,
      website: existsWebsite
    };

    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      alert('Sélectionnez au moins une destination pour la suppression.');
      return false;
    }

    if (effectiveTargets.mobile) {
      try {
        await adminApiDelete(`/api/admin/products/${encodeURIComponent(id)}`);
        markEntityDeleted('products', id);
        setProducts((prev) => {
          const next = prev.filter((p) => p.id !== id);
          saveOfflineProducts(next);
          return next;
        });
        setAdminProductsList((prev) => (prev ? prev.filter((p) => p.id !== id) : prev));
        setSelectedProduct((prev) => (prev?.id === id ? null : prev));
        invalidateCatalogCache();
        void fetchProductsNow(false, true);
      } catch (err) {
        const code = err instanceof AdminApiError && err.status > 0 ? `HTTP_${err.status}` : 'DELETE_ERROR';
        const message =
          err instanceof AdminApiError
            ? err.message
            : err instanceof Error && err.message
            ? err.message
            : 'Erreur réseau lors de la suppression du produit.';
        setSyncToast({
          kind: 'error',
          action: 'Suppression produit',
          target: 'products (API)',
          code,
          message
        });
        throw new Error(`[${code}] ${message}`);
      }
    }

    if (effectiveTargets.website) {
      try {
        const refProduct = websiteTargetForDelete ?? mobileTargetForDelete;
        const deleteResult = await deleteProductFromSiteSupabase(id, undefined, {
          websiteId: websiteTargetForDelete?.id,
          sku: refProduct?.ref || refProduct?.id,
          ref: refProduct?.ref,
          slug: refProduct ? buildProductSlug(refProduct.name, refProduct.ref, refProduct.id) : undefined,
          name: refProduct?.name
        });
        markEntityDeleted('products', id);
        if (websiteTargetForDelete?.id) {
          markEntityDeleted('products', websiteTargetForDelete.id);
        }
        setSiteProducts((prev) =>
          prev.filter(
            (p) =>
              p.id !== id &&
              p.id !== websiteTargetForDelete?.id &&
              (!targetSku || targetSku === 'SKU-ND' || normalizeSiteProductSku(p.ref || p.id) !== targetSku)
          )
        );
        if (!effectiveTargets.mobile) {
          setProducts((prev) => {
            const next = prev.filter((p) => p.id !== id);
            if (next.length !== prev.length) {
              saveOfflineProducts(next);
            }
            return next;
          });
          setAdminProductsList((prev) => (prev ? prev.filter((p) => p.id !== id) : prev));
        }
        if (deleteResult.alreadyAbsent) {
          setSyncToast({
            kind: 'success',
            message: 'Produit déjà absent sur le site officiel'
          });
        }
      } catch (err) {
        const code =
          err instanceof SiteSupabaseError && err.code ? err.code : 'SUPABASE_DELETE_ERROR';
        const msg = err instanceof Error ? err.message : 'Erreur lors de la suppression sur siteSupabase.';
        setSyncToast({
          kind: 'error',
          action: 'Suppression produit',
          target: 'public.products (Supabase)',
          code,
          message: msg
        });
        throw new Error(
          effectiveTargets.mobile
            ? `Supprimé de l’application mobile, mais échec sur le site officiel (siteSupabase) [${code}] : ${msg}`
            : `[${code}] ${msg}`
        );
      }
    }

    return true;
  };

  const handleAdminImportProducts = async (
    items: Product[],
    options: { upsertByRef: boolean; filename: string; importMode?: 'csv' | 'single' | 'batch' }
  ): Promise<{ createdCount: number; updatedCount: number }> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error(
        "Connexion Internet requise : l'importation des produits vers PostgreSQL est impossible en mode hors ligne."
      );
    }
    const normalizedItems = items.map(normalizeClientProduct);
    const res = await fetch(withNoCacheParam('/api/admin/products/bulk-csv'), {
      method: 'POST',
      ...NO_CACHE_FETCH_INIT,
      headers: {
        ...NO_CACHE_FETCH_INIT.headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        products: normalizedItems,
        upsertByRef: options.upsertByRef,
        filename: options.filename,
        importMode: options.importMode || 'csv'
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'L’importation des produits a été refusée par le serveur.');
    }
    if (Array.isArray(data.products)) {
      const normalizedAll = data.products.map(normalizeClientProduct);
      setProducts(normalizedAll);
      setAdminProductsList(normalizedAll);
      saveOfflineProducts(normalizedAll);
      markCatalogCacheUpdated();
    }
    return {
      createdCount: Number(data.createdCount || 0),
      updatedCount: Number(data.updatedCount || 0)
    };
  };

  const handleAdminOptimizeImages = async (payload: {
    updates: Array<{ id: string; image: string }>;
    boutiques?: Array<{ id: string; logoUrl?: string }>;
  }): Promise<{ updatedProductsCount: number; updatedBoutiquesCount: number }> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error("Connexion Internet requise pour enregistrer les images optimisées.");
    }
    const res = await fetch(withNoCacheParam('/api/admin/products/optimize-images'), {
      method: 'POST',
      ...NO_CACHE_FETCH_INIT,
      headers: {
        ...NO_CACHE_FETCH_INIT.headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || "L'optimisation des images a été refusée par le serveur.");
    }
    if (Array.isArray(data.products)) {
      const normalizedAll = data.products.map(normalizeClientProduct);
      setProducts(normalizedAll);
      setAdminProductsList(normalizedAll);
      saveOfflineProducts(normalizedAll);
    }
    if (Array.isArray(data.boutiques) && data.boutiques.length > 0) {
      setMarketplaceBoutiques(data.boutiques);
      saveOfflineBoutiques(data.boutiques);
    }
    markCatalogCacheUpdated();
    return {
      updatedProductsCount: Number(data.updatedProductsCount || 0),
      updatedBoutiquesCount: Number(data.updatedBoutiquesCount || 0)
    };
  };

  const handleAdminUpdateCourse = async (
    updated: Course,
    targets?: PublishDestinationSelection
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de modifier une formation en mode hors ligne.');
    }
    const effectiveTargets = targets ?? getPublicationDestinations(updated);
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error(
        'Sélectionnez au moins une destination de publication (Application mobile et/ou Site officiel).'
      );
    }

    const cleanUpdated: Course = {
      ...updated,
      publishedOnMobile: effectiveTargets.mobile,
      publishedOnWebsite: effectiveTargets.website
    };

    if (effectiveTargets.mobile) {
      const res = await fetch(`/api/admin/courses/${encodeURIComponent(cleanUpdated.id)}`, {
        method: 'PUT',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: buildAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(cleanUpdated)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        const msg = data.error || 'Mise à jour de la formation refusée par le serveur principal.';
        setSyncToast({
          kind: 'error',
          action: 'Modification formation',
          target: 'courses (API)',
          code: `HTTP_${res.status}`,
          message: msg
        });
        throw new Error(`[HTTP ${res.status}] ${msg}`);
      }
      if (data.course) {
        const saved: Course = {
          ...data.course,
          publishedOnMobile: true,
          publishedOnWebsite: effectiveTargets.website
        };
        const savedPublic: Course = {
          ...saved,
          accessUrl: undefined,
          hasAccessUrl: Boolean(saved.accessUrl)
        };
        setCourses((prev) => {
          const exists = prev.some((c) => c.id === saved.id);
          const next = exists ? prev.map((c) => (c.id === saved.id ? savedPublic : c)) : [savedPublic, ...prev];
          saveOfflineCourses(next);
          return next;
        });
        setAdminCoursesList((prev) => {
          if (!prev) return prev;
          const exists = prev.some((c) => c.id === saved.id);
          return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...prev];
        });
      }
      invalidateCatalogCache();
    }

    if (effectiveTargets.website) {
      try {
        const savedSiteCourse = await saveCourseToSiteSupabase(cleanUpdated, undefined, {
          onSchemaWarning: (message, skippedColumns, columnErrors) => {
            const code = columnErrors?.[0]?.code || 'PGRST204';
            const target =
              skippedColumns && skippedColumns.length > 0
                ? skippedColumns.map((c) => `public.courses.${c}`).join(', ')
                : 'public.courses (Site officiel)';
            console.warn(`[siteSupabase] ${target} [${code}] : ${message}`, { columnErrors });
            setSyncToast({
              kind: 'warning',
              action: 'Mise à jour formation',
              target,
              code,
              message
            });
          }
        });
        setSiteCourses((prev) => {
          const exists = prev.some((c) => c.id === savedSiteCourse.id);
          return exists
            ? prev.map((c) => (c.id === savedSiteCourse.id ? savedSiteCourse : c))
            : [savedSiteCourse, ...prev];
        });
      } catch (err) {
        const code = err instanceof SiteSupabaseError && err.code ? err.code : 'SITE_SYNC_ERROR';
        const message = err instanceof Error ? err.message : 'Erreur lors de la synchronisation siteSupabase.';
        console.error(`[siteSupabase] public.courses [${code}] : ${message}`, err);
        setSyncToast({
          kind: 'error',
          action: 'Mise à jour formation',
          target: 'public.courses (Site officiel)',
          code,
          message: effectiveTargets.mobile
            ? `Enregistrée sur l’Application (OK), échec sur le Site officiel : ${message}`
            : message
        });
        if (!effectiveTargets.mobile) {
          throw err;
        }
      }
    }
  };

  const handleAdminAddCourse = async (
    newCourse: Course,
    targets?: PublishDestinationSelection
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de créer une formation en mode hors ligne.');
    }
    const effectiveTargets = targets ?? { mobile: true, website: false };
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error(
        'Sélectionnez au moins une destination de publication (Application mobile et/ou Site officiel).'
      );
    }

    const cleanNewCourse: Course = {
      ...newCourse,
      publishedOnMobile: effectiveTargets.mobile,
      publishedOnWebsite: effectiveTargets.website
    };
    let persistedCourse = cleanNewCourse;

    if (effectiveTargets.mobile) {
      const res = await fetch('/api/admin/courses', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: buildAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(cleanNewCourse)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        const msg = data.error || 'Création de la formation refusée par le serveur principal.';
        setSyncToast({
          kind: 'error',
          action: 'Création formation',
          target: 'courses (API)',
          code: `HTTP_${res.status}`,
          message: msg
        });
        throw new Error(`[HTTP ${res.status}] ${msg}`);
      }
      if (data.course) {
        const saved: Course = {
          ...data.course,
          publishedOnMobile: true,
          publishedOnWebsite: effectiveTargets.website
        };
        persistedCourse = saved;
        unmarkEntityDeleted('courses', saved.id);
        const savedPublic: Course = {
          ...saved,
          accessUrl: undefined,
          hasAccessUrl: Boolean(saved.accessUrl)
        };
        setCourses((prev) => {
          const next = [savedPublic, ...prev.filter((c) => c.id !== cleanNewCourse.id && c.id !== saved.id)];
          saveOfflineCourses(next);
          return next;
        });
        setAdminCoursesList((prev) =>
          prev
            ? [saved, ...prev.filter((c) => c.id !== cleanNewCourse.id && c.id !== saved.id)]
            : [saved]
        );
      }
      invalidateCatalogCache();
    }

    if (effectiveTargets.website) {
      try {
        const savedSiteCourse = await saveCourseToSiteSupabase(persistedCourse, undefined, {
          onSchemaWarning: (message, skippedColumns, columnErrors) => {
            const code = columnErrors?.[0]?.code || 'PGRST204';
            const target =
              skippedColumns && skippedColumns.length > 0
                ? skippedColumns.map((c) => `public.courses.${c}`).join(', ')
                : 'public.courses (Site officiel)';
            console.warn(`[siteSupabase] ${target} [${code}] : ${message}`, { columnErrors });
            setSyncToast({
              kind: 'warning',
              action: 'Création formation',
              target,
              code,
              message
            });
          }
        });
        setSiteCourses((prev) => [
          savedSiteCourse,
          ...prev.filter((c) => c.id !== savedSiteCourse.id)
        ]);
      } catch (err) {
        const code = err instanceof SiteSupabaseError && err.code ? err.code : 'SITE_SYNC_ERROR';
        const message = err instanceof Error ? err.message : 'Erreur lors de la synchronisation siteSupabase.';
        console.error(`[siteSupabase] public.courses [${code}] : ${message}`, err);
        setSyncToast({
          kind: 'error',
          action: 'Création formation',
          target: 'public.courses (Site officiel)',
          code,
          message: effectiveTargets.mobile
            ? `Créée sur l’Application (OK), échec sur le Site officiel : ${message}`
            : message
        });
        if (!effectiveTargets.mobile) {
          throw err;
        }
      }
    }
  };

  const handleAdminDeleteCourse = async (
    id: string,
    targets?: PublishDestinationSelection
  ): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de supprimer une formation en mode hors ligne.');
    }
    const existsMobile = (adminCoursesList ?? courses).some((c) => c.id === id);
    const existsWebsite = siteCourses.some((c) => c.id === id);
    const effectiveTargets = targets ?? {
      mobile: existsMobile || !existsWebsite,
      website: existsWebsite
    };
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error('Sélectionnez au moins une destination pour la suppression.');
    }

    if (effectiveTargets.mobile) {
      try {
        await adminApiDelete(`/api/admin/courses/${encodeURIComponent(id)}`);
        markEntityDeleted('courses', id);
        clearOfflineCourses();
        setCourses((prev) => prev.filter((c) => c.id !== id));
        setAdminCoursesList((prev) => (prev ? prev.filter((c) => c.id !== id) : prev));
        invalidateCatalogCache();
        void fetchProductsNow(false, true);
      } catch (err) {
        const code = err instanceof AdminApiError ? `HTTP_${err.status}` : 'DELETE_ERROR';
        const message =
          err instanceof AdminApiError
            ? err.message
            : err instanceof Error && err.message
            ? err.message
            : 'Erreur réseau lors de la suppression de la formation.';
        setSyncToast({
          kind: 'error',
          action: 'Suppression formation',
          target: 'courses (API)',
          code,
          message
        });
        throw new Error(`[${code}] ${message}`);
      }
    }

    if (effectiveTargets.website) {
      try {
        await deleteCourseFromSiteSupabase(id);
        markEntityDeleted('courses', id);
        clearOfflineCourses();
        setSiteCourses((prev) => prev.filter((c) => c.id !== id));
        setCourses((prev) => prev.filter((c) => c.id !== id));
        setAdminCoursesList((prev) => (prev ? prev.filter((c) => c.id !== id) : prev));
        invalidateCatalogCache();
      } catch (err) {
        const code = err instanceof SiteSupabaseError && err.code ? err.code : 'SUPABASE_DELETE_ERROR';
        const message = err instanceof Error ? err.message : 'Erreur lors de la suppression de la formation sur Supabase.';
        setSyncToast({
          kind: 'error',
          action: 'Suppression formation',
          target: 'public.courses (Supabase)',
          code,
          message
        });
        throw new Error(`[${code}] ${message}`);
      }
    }

    return true;
  };

  const handleAdminSaveAcademyConfig = async (
    nextConfig: AcademyConfig,
    options?: AcademySaveOptions
  ): Promise<AcademySaveResult> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise pour enregistrer la page Académie.');
    }
    const allowClearHeroImage = options?.clearHeroImage === true;
    const expectedHeroImageUrl = allowClearHeroImage
      ? ''
      : typeof nextConfig.heroImageUrl === 'string'
      ? nextConfig.heroImageUrl.trim()
      : '';

    isSavingAcademyRef.current = true;
    try {
      const res = await fetch('/api/admin/academy-config', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...nextConfig,
          clearHeroImage: allowClearHeroImage
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        const code = typeof data.code === 'string' ? data.code : `HTTP_${res.status}`;
        const errMsg =
          data.error || `Erreur lors de la sauvegarde de la page Académie (HTTP ${res.status}).`;
        setSyncToast({
          kind: 'error',
          action: 'Sauvegarde page Académie',
          target: 'PUT /api/admin/academy-config',
          code,
          message: errMsg
        });
        throw new Error(`[${code}] ${errMsg}`);
      }
      const saved: AcademyConfig = mergeAcademyConfigByRecency(
        academyConfig,
        data.academyConfig || nextConfig,
        { source: 'save', allowClearHeroImage }
      );
      const serverHeroImage = typeof saved.heroImageUrl === 'string' ? saved.heroImageUrl.trim() : '';
      if (expectedHeroImageUrl && !areEquivalentHeroImageUrls(serverHeroImage, expectedHeroImageUrl)) {
        const mismatchErr = `L’API a retourné une image Hero différente de celle envoyée (attendu : ${expectedHeroImageUrl}, reçu : ${serverHeroImage || 'vide'}).`;
        setSyncToast({
          kind: 'error',
          action: 'Vérification page Académie',
          target: 'PUT /api/admin/academy-config',
          code: 'PERSISTENCE_MISMATCH',
          message: mismatchErr
        });
        throw new Error(mismatchErr);
      }

      setAcademyConfig(saved);
      const prevCfg = loadOfflineConfig() || {};
      saveOfflineConfig({
        ...prevCfg,
        academyConfig: saved
      });
      invalidateCatalogCache();

      // Cycle strict : UPSERT Supabase -> retour ligne -> relecture contrôlée
      if (siteSupabaseConfigured) {
        try {
          const siteRes = await saveAcademySettingsToSiteSupabase(saved);
          if (!siteRes.synced) {
            return {
              siteSynced: false,
              missingSiteTable: siteRes.missingTable,
              savedConfig: saved,
              verifiedHeroImageUrl: saved.heroImageUrl || ''
            };
          }
          // Relecture contrôlée depuis Supabase pour confirmer que l'affiche n'a pas été effacée
          const reread = await fetchAcademySettingsFromSiteSupabase();
          const verifiedConfig = reread
            ? mergeAcademyConfigByRecency(saved, reread, {
                source: 'save',
                allowClearHeroImage
              })
            : siteRes.config || saved;
          const rereadHeroImage =
            reread && typeof reread.heroImageUrl === 'string' ? reread.heroImageUrl.trim() : '';
          if (
            reread &&
            expectedHeroImageUrl &&
            !areEquivalentHeroImageUrls(rereadHeroImage, expectedHeroImageUrl)
          ) {
            const siteError = `[PERSISTENCE_MISMATCH] Après relecture de public.academy_settings, hero_image_url vaut « ${rereadHeroImage || 'vide'} » au lieu de « ${expectedHeroImageUrl} ».`;
            setSyncToast({
              kind: 'error',
              action: 'Vérification Supabase Académie',
              target: 'public.academy_settings (Supabase)',
              code: 'PERSISTENCE_MISMATCH',
              message: siteError
            });
            return {
              siteSynced: false,
              siteError,
              savedConfig: saved,
              verifiedHeroImageUrl: rereadHeroImage
            };
          }
          setAcademyConfig(verifiedConfig);
          const nextPrevCfg = loadOfflineConfig() || {};
          saveOfflineConfig({
            ...nextPrevCfg,
            academyConfig: verifiedConfig
          });
          lastAcademySyncErrorRef.current = null;
          return {
            siteSynced: true,
            savedConfig: verifiedConfig,
            verifiedHeroImageUrl: verifiedConfig.heroImageUrl || ''
          };
        } catch (err) {
          const code =
            err instanceof SiteSupabaseError && err.code ? err.code : 'SUPABASE_UPSERT_ERROR';
          const rawErr =
            err instanceof Error
              ? err.message
              : 'Erreur inconnue lors de la synchronisation academy_settings.';
          const siteError = `[${code}] ${rawErr}`;
          setSyncToast({
            kind: 'error',
            action: 'Sauvegarde paramètres Académie',
            target: 'public.academy_settings (Supabase)',
            code,
            message: `Enregistré sur le serveur API, mais échec Supabase : ${rawErr}`
          });
          return {
            siteSynced: false,
            siteError,
            savedConfig: saved,
            verifiedHeroImageUrl: saved.heroImageUrl || ''
          };
        }
      }
      return {
        siteSynced: false,
        savedConfig: saved,
        verifiedHeroImageUrl: saved.heroImageUrl || ''
      };
    } finally {
      isSavingAcademyRef.current = false;
    }
  };

  const handleAdminUpdateCourseStatus = async (
    id: string,
    payload: { status?: Course['status']; isActive?: boolean }
  ): Promise<void> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise pour modifier le statut de la formation.');
    }
    const res = await fetch(`/api/admin/courses/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: buildAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Mise à jour du statut refusée (HTTP ${res.status}).`);
    }
    if (data.course) {
      const saved: Course = data.course;
      const savedPublic: Course = { ...saved, accessUrl: undefined, hasAccessUrl: Boolean(saved.accessUrl || saved.hasAccessUrl) };
      setCourses((prev) => {
        const next = prev.map((c) => (c.id === saved.id ? savedPublic : c));
        saveOfflineCourses(next);
        return next;
      });
      setAdminCoursesList((prev) => (prev ? prev.map((c) => (c.id === saved.id ? saved : c)) : prev));
    }
    invalidateCatalogCache();
  };

  const handleAdminReorderCourses = async (orderedIds: string[]): Promise<void> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise pour réorganiser les formations.');
    }
    const res = await fetch('/api/admin/courses/reorder', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: buildAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ orderedIds })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Réorganisation refusée (HTTP ${res.status}).`);
    }
    if (Array.isArray(data.courses)) {
      const cleanAdmin = reconcileTombstones('courses', data.courses as Course[]);
      setAdminCoursesList(cleanAdmin);
      const cleanPublic = cleanAdmin.map((c) => ({
        ...c,
        accessUrl: undefined,
        hasAccessUrl: Boolean(c.accessUrl || c.hasAccessUrl)
      }));
      setCourses(cleanPublic);
      saveOfflineCourses(cleanPublic);
    }
    invalidateCatalogCache();
  };

  const handleCourseEnrollmentCreated = (
    enrollment: CourseEnrollment,
    receiptToken?: string,
    walletBalance?: number,
    walletTransaction?: WalletTransaction
  ) => {
    if (receiptToken) {
      const existing = loadCourseReceipts();
      const next = [
        { enrollmentId: enrollment.id, courseId: enrollment.courseId, receiptToken },
        ...existing.filter((item) => item.enrollmentId !== enrollment.id)
      ];
      saveCourseReceipts(next);
    }
    setUserCourseEnrollments((prev) => [enrollment, ...prev.filter((e) => e.id !== enrollment.id)]);
    if (currentAdminRole) {
      setAdminCourseEnrollments((prev) => [enrollment, ...prev.filter((e) => e.id !== enrollment.id)]);
    }
    if (typeof walletBalance === 'number' && currentProfile?.email) {
      const emailKey = currentProfile.email.toLowerCase().trim();
      setWalletsByEmail((prev) => {
        const current = prev[emailKey] || { balance: 0, sharesCount: 0, dividendsEarned: 0 };
        return {
          ...prev,
          [emailKey]: {
            ...current,
            balance: walletBalance
          }
        };
      });
    }
    if (walletTransaction) {
      setTransactions((prev) => [walletTransaction, ...prev.filter((t) => t.id !== walletTransaction.id)]);
    }
  };

  const handleAdminConfirmCourseEnrollment = async (id: string) => {
    const res = await fetch(`/api/admin/course-enrollments/${encodeURIComponent(id)}/confirm`, {
      method: 'POST',
      credentials: 'same-origin'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success || !data.enrollment) {
      const msg = data.error || 'Impossible de valider cette inscription.';
      setSyncToast({
        kind: 'error',
        action: 'Validation inscription',
        target: 'app_course_enrollments (API)',
        code: `HTTP_${res.status}`,
        message: msg
      });
      throw new Error(`[HTTP ${res.status}] ${msg}`);
    }
    setAdminCourseEnrollments((prev) => prev.map((e) => (e.id === id ? data.enrollment : e)));
    await refreshUserCourseEnrollments();
  };

  const handleAdminRejectCourseEnrollment = async (id: string, reason: string) => {
    const res = await fetch(`/api/admin/course-enrollments/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success || !data.enrollment) {
      const msg = data.error || 'Impossible de refuser cette inscription.';
      setSyncToast({
        kind: 'error',
        action: 'Refus inscription',
        target: 'app_course_enrollments (API)',
        code: `HTTP_${res.status}`,
        message: msg
      });
      throw new Error(`[HTTP ${res.status}] ${msg}`);
    }
    setAdminCourseEnrollments((prev) => prev.map((e) => (e.id === id ? data.enrollment : e)));
    await refreshUserCourseEnrollments();
  };

  const handleAdminDeleteCourseEnrollment = async (id: string): Promise<boolean> => {
    try {
      await adminApiDelete(`/api/admin/course-enrollments/${encodeURIComponent(id)}`);
      markEntityDeleted('courseEnrollments', id);
      setAdminCourseEnrollments((prev) => prev.filter((e) => e.id !== id));
      setUserCourseEnrollments((prev) => prev.filter((e) => e.id !== id));
      return true;
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Erreur réseau lors de la suppression de l’inscription.';
      setSyncToast({
        kind: 'error',
        action: 'Suppression inscription',
        target: 'course_enrollments (API)',
        code: err instanceof AdminApiError && err.status > 0 ? `HTTP_${err.status}` : 'DELETE_ERROR',
        message: msg
      });
      return false;
    }
  };

  const handleAdminUpdateProject = async (
    updated: InvestmentProject,
    targets?: PublishDestinationSelection
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de modifier une opération en mode hors ligne.');
    }
    const effectiveTargets = targets ?? getPublicationDestinations(updated);
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error(
        'Sélectionnez au moins une destination de publication (Application mobile et/ou Site officiel).'
      );
    }

    const cleanUpdated: InvestmentProject = {
      ...updated,
      publishedOnMobile: effectiveTargets.mobile,
      publishedOnWebsite: effectiveTargets.website
    };

    let persistedForSite: InvestmentProject = cleanUpdated;
    if (effectiveTargets.mobile) {
      const res = await fetch(`/api/admin/operations/${encodeURIComponent(cleanUpdated.id)}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanUpdated)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        const rawMsg = data.error || 'Mise à jour de l’opération refusée par le serveur principal.';
        const msg = `[HTTP ${res.status}] ${rawMsg}`;
        setSyncToast({
          kind: 'error',
          action: 'Mise à jour opération',
          target: 'operations (API/Neon)',
          code: `HTTP_${res.status}`,
          message: rawMsg
        });
        throw new Error(msg);
      }
      const persisted: InvestmentProject = {
        ...cleanUpdated,
        ...((data.operation as InvestmentProject) || {}),
        publishedOnMobile: effectiveTargets.mobile,
        publishedOnWebsite: effectiveTargets.website
      };
      persistedForSite = persisted;
      const targetRef = (cleanUpdated.ref || persisted.ref || '').trim().toLowerCase();
      setProjects((prev) => {
        const nextList = prev.filter(
          (p) =>
            p.id !== persisted.id &&
            p.id !== cleanUpdated.id &&
            !(targetRef && (p.ref || '').trim().toLowerCase() === targetRef)
        );
        return [persisted, ...nextList];
      });
      invalidateCatalogCache();
    }

    if (effectiveTargets.website) {
      try {
        const savedSiteOp = await saveOperationToSiteSupabase(persistedForSite, undefined, {
          onSchemaWarning: (message, skippedColumns, columnErrors) => {
            const code = columnErrors?.[0]?.code || 'PGRST204';
            const target =
              skippedColumns && skippedColumns.length > 0
                ? skippedColumns.map((c) => `public.investment_operations.${c}`).join(', ')
                : 'public.investment_operations (Site officiel)';
            console.warn(`[siteSupabase] ${target} [${code}] : ${message}`, { columnErrors });
            setSyncToast({
              kind: 'warning',
              action: 'Mise à jour opération',
              target,
              code,
              message
            });
          }
        });
        setSiteProjects((prev) => {
          const siteRef = (savedSiteOp.ref || persistedForSite.ref || '').trim().toLowerCase();
          const remaining = prev.filter(
            (p) =>
              p.id !== savedSiteOp.id &&
              p.id !== cleanUpdated.id &&
              !(siteRef && (p.ref || '').trim().toLowerCase() === siteRef)
          );
          return [savedSiteOp, ...remaining];
        });
      } catch (err) {
        const code = err instanceof SiteSupabaseError && err.code ? err.code : 'SITE_SYNC_ERROR';
        const message = err instanceof Error ? err.message : 'Erreur lors de la synchronisation siteSupabase.';
        console.error(`[siteSupabase] public.investment_operations [${code}] : ${message}`, err);
        setSyncToast({
          kind: 'error',
          action: 'Mise à jour opération',
          target: 'public.investment_operations (Site officiel)',
          code,
          message: effectiveTargets.mobile
            ? `Enregistrée sur l’Application (OK), échec sur le Site officiel : ${message}`
            : message
        });
        if (!effectiveTargets.mobile) {
          throw err;
        }
      }
    }
  };

  const handleAdminAddProject = async (
    newProj: InvestmentProject,
    targets?: PublishDestinationSelection
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de créer une opération en mode hors ligne.');
    }
    const effectiveTargets = targets ?? { mobile: true, website: false };
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error(
        'Sélectionnez au moins une destination de publication (Application mobile et/ou Site officiel).'
      );
    }

    const cleanNewProj: InvestmentProject = {
      ...newProj,
      publishedOnMobile: effectiveTargets.mobile,
      publishedOnWebsite: effectiveTargets.website
    };
    let persistedProj = cleanNewProj;

    if (effectiveTargets.mobile) {
      const res = await fetch('/api/admin/operations', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanNewProj)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        const rawMsg = data.error || 'Création de l’opération refusée par le serveur principal.';
        const msg = `[HTTP ${res.status}] ${rawMsg}`;
        setSyncToast({
          kind: 'error',
          action: 'Création opération',
          target: 'operations (API/Neon)',
          code: `HTTP_${res.status}`,
          message: rawMsg
        });
        throw new Error(msg);
      }
      if (data.operation) {
        persistedProj = {
          ...data.operation,
          publishedOnMobile: true,
          publishedOnWebsite: effectiveTargets.website
        };
      }
      unmarkEntityDeleted('projects', persistedProj.id);
      setProjects((prev) => [
        persistedProj,
        ...prev.filter((p) => p.id !== cleanNewProj.id && p.id !== persistedProj.id)
      ]);
      invalidateCatalogCache();
    }

    if (effectiveTargets.website) {
      try {
        const savedSiteOp = await saveOperationToSiteSupabase(persistedProj, undefined, {
          onSchemaWarning: (message, skippedColumns, columnErrors) => {
            const code = columnErrors?.[0]?.code || 'PGRST204';
            const target =
              skippedColumns && skippedColumns.length > 0
                ? skippedColumns.map((c) => `public.investment_operations.${c}`).join(', ')
                : 'public.investment_operations (Site officiel)';
            console.warn(`[siteSupabase] ${target} [${code}] : ${message}`, { columnErrors });
            setSyncToast({
              kind: 'warning',
              action: 'Création opération',
              target,
              code,
              message
            });
          }
        });
        setSiteProjects((prev) => [
          savedSiteOp,
          ...prev.filter((p) => p.id !== savedSiteOp.id)
        ]);
      } catch (err) {
        const code = err instanceof SiteSupabaseError && err.code ? err.code : 'SITE_SYNC_ERROR';
        const message = err instanceof Error ? err.message : 'Erreur lors de la synchronisation siteSupabase.';
        console.error(`[siteSupabase] public.investment_operations [${code}] : ${message}`, err);
        setSyncToast({
          kind: 'error',
          action: 'Création opération',
          target: 'public.investment_operations (Site officiel)',
          code,
          message: effectiveTargets.mobile
            ? `Créée sur l’Application (OK), échec sur le Site officiel : ${message}`
            : message
        });
        if (!effectiveTargets.mobile) {
          throw err;
        }
      }
    }
  };

  const handleAdminAdjustWallet = async (email: string, deltaBalance: number, reason: string) => {
    const key = email.toLowerCase().trim();
    const res = await fetch('/api/admin/wallet/adjust', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: key, deltaBalance, reason })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setSyncToast({
        kind: 'error',
        action: 'Ajustement solde',
        target: 'wallet (API/Neon)',
        code: `HTTP_${res.status}`,
        message: data.error || 'Ajustement du solde refusé par le serveur.'
      });
      return;
    }

    setWalletsByEmail((prev) => {
      const existing = prev[key] || { balance: 0, sharesCount: 0, dividendsEarned: 0 };
      return {
        ...prev,
        [key]: {
          ...existing,
          balance: typeof data.walletBalance === 'number' ? data.walletBalance : Math.max(0, existing.balance + deltaBalance)
        }
      };
    });

    if (data.transaction) {
      setTransactions((prev) => [data.transaction, ...prev]);
    }
  };

  // =========================================================================
  // GESTION SÉCURISÉE DES DÉPÔTS ET RETRAITS DES INVESTISSEURS
  // Règles strictes :
  // 1. Soumission par l'investisseur vérifiée côté serveur (solde réel, limites, anti-spam)
  // 2. Règlement avec l'admin sur WhatsApp
  // 3. Admission et confirmation par l'administrateur UNIQUEMENT après réception effective
  // 4. Débit/Crédit réel du solde UNIQUEMENT après validation admin côté serveur
  // 5. Rejet sans altération du solde
  // =========================================================================

  const handleSubmitFundRequest = async (
    data: Omit<FundOperationRequest, 'id' | 'requestedAt' | 'status'>
  ): Promise<FundOperationRequest> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (data.idempotencyKey) {
      headers['X-Idempotency-Key'] = data.idempotencyKey;
    }

    const res = await fetch('/api/investor/fund-requests', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(data)
    });
    const result = await res.json();
    if (!res.ok || !result.success || !result.request) {
      throw new Error(result.error || 'Demande refusée par le serveur.');
    }

    const newReq: FundOperationRequest = result.request;
    setFundRequests((prev) => [newReq, ...prev.filter((r) => r.id !== newReq.id)]);

    if (newReq.type === 'retrait' && !result.duplicate && currentProfile?.email) {
      const emailKey = currentProfile.email.toLowerCase().trim();
      setWalletsByEmail((prev) => {
        const existing = prev[emailKey] || { balance: 0, sharesCount: 0, dividendsEarned: 0 };
        const nextPending = (existing.pendingWithdrawalsTotal || 0) + newReq.amount;
        return {
          ...prev,
          [emailKey]: {
            ...existing,
            pendingWithdrawalsTotal: nextPending,
            availableWithdrawalBalance: Math.max(0, existing.balance - nextPending)
          }
        };
      });
    }

    handleAddAuditLog({
      author: newReq.investorName,
      date: newReq.requestedAt,
      actionType: 'request_fund_operation',
      description: `Demande de ${newReq.type === 'depot' ? 'dépôt' : 'retrait'} de ${newReq.amount.toLocaleString(
        'fr-FR'
      )} FCFA soumise par ${newReq.investorName} (${newReq.reference})`,
      entityType: 'wallet',
      targetId: newReq.id,
      newState: newReq
    });

    return newReq;
  };

  const handleConfirmFundRequest = async (reqId: string) => {
    const target = fundRequests.find((r) => r.id === reqId);
    if (!target || target.status === 'Confirmé') return;

    const res = await fetch(`/api/admin/fund-requests/${encodeURIComponent(reqId)}/confirm`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await res.json();
    if (!res.ok || !data.success || !data.request) {
      setSyncToast({
        kind: 'error',
        action: 'Confirmation dépôt/retrait',
        target: 'fund_requests (API/Neon)',
        code: `HTTP_${res.status}`,
        message: data.error || 'La confirmation de cette opération a été refusée par le serveur.'
      });
      return;
    }

    const targetEmailKey = target.investorEmail.toLowerCase().trim();
    setWalletsByEmail((prev) => {
      const existing = prev[targetEmailKey] || { balance: 0, sharesCount: 0, dividendsEarned: 0 };
      return {
        ...prev,
        [targetEmailKey]: {
          ...existing,
          balance: typeof data.walletBalance === 'number'
            ? data.walletBalance
            : target.type === 'depot'
              ? existing.balance + target.amount
              : Math.max(0, existing.balance - target.amount)
        }
      };
    });

    setFundRequests((prev) =>
      prev.map((r) => (r.id === reqId ? data.request : r))
    );

    if (data.transaction) {
      setTransactions((prev) => [data.transaction, ...prev]);
    }
  };

  const handleRejectFundRequest = async (reqId: string, reason: string) => {
    const target = fundRequests.find((r) => r.id === reqId);
    if (!target || target.status === 'Confirmé' || target.status === 'Refusé') return;

    const res = await fetch(`/api/admin/fund-requests/${encodeURIComponent(reqId)}/reject`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason })
    });
    const data = await res.json();
    if (!res.ok || !data.success || !data.request) {
      setSyncToast({
        kind: 'error',
        action: 'Rejet dépôt/retrait',
        target: 'fund_requests (API/Neon)',
        code: `HTTP_${res.status}`,
        message: data.error || 'Le rejet de cette demande a échoué.'
      });
      return;
    }

    setFundRequests((prev) =>
      prev.map((r) => (r.id === reqId ? data.request : r))
    );
  };

  const handleSetFundRequestProcessing = async (reqId: string) => {
    const res = await fetch(`/api/admin/fund-requests/${encodeURIComponent(reqId)}/processing`, {
      method: 'PATCH',
      credentials: 'same-origin'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.request) {
      setSyncToast({
        kind: 'error',
        action: 'Passage en traitement',
        target: 'fund_requests (API/Neon)',
        code: `HTTP_${res.status}`,
        message: data.error || 'Impossible de passer cette demande en traitement côté serveur.'
      });
      return;
    }
    setFundRequests((prev) => prev.map((r) => (r.id === reqId ? data.request : r)));
  };

  // Payment Execution (Unlocks shares for the active personal investor)
  const handleExecutePayment = (
    subId: string,
    paymentMethod: string,
    useWalletBalance: boolean
  ) => {
    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit'
    })}`;

    const sub = subscriptions.find((s) => s.id === subId);
    if (!sub) return;

    setWalletsByEmail((prev) => {
      const targetEmailKey = sub.investorEmail.toLowerCase().trim();
      const existing = prev[targetEmailKey] || { balance: 0, sharesCount: 0, dividendsEarned: 0 };
      return {
        ...prev,
        [targetEmailKey]: {
          ...existing,
          balance: useWalletBalance ? Math.max(0, existing.balance - sub.totalAmount) : existing.balance,
          sharesCount: existing.sharesCount + sub.shares
        }
      };
    });

    setSubscriptions((prev) =>
      prev.map((s) =>
        s.id === subId
          ? {
              ...s,
              status: 'paid_and_issued',
              paidAt: formattedDate,
              paymentMethod
            }
          : s
      )
    );

    const tx: WalletTransaction = {
      id: `tx-share-${Date.now()}`,
      type: 'achat_parts',
      amount: sub.totalAmount,
      date: formattedDate,
      method: paymentMethod,
      status: 'completed',
      reference: `ACT-${sub.id.replace('#', '')}`,
      note: `Souscription de ${sub.shares} parts (${sub.investorName})`
    };

    setTransactions((prev) => [tx, ...prev]);

    setIsPaymentOpen(false);
    setActivePaymentSubId(null);
    setIsContractOpen(true);
  };

  const handleOpenPayment = (subId: string) => {
    setActivePaymentSubId(subId);
    setIsPaymentOpen(true);
  };

  const handleOpenPdfContract = () => {
    setIsContractOpen(true);
  };

  const handleSelectCourse = (course: Course) => {
    setCurrentTab('solutions');
    setEnrollingCourse(course);
  };

  const handleSelectProject = (_project: InvestmentProject) => {
    if (areInvestmentsAvailable) {
      setCurrentTab('bourse');
    }
  };

  const handleAdminUpdateInvestorStatus = async (investorId: string, status: any, reason?: string) => {
    const previous = registeredInvestors;
    setRegisteredInvestors((prev) =>
      prev.map((inv) =>
        inv.id === investorId
          ? {
              ...inv,
              status,
              statusReason: reason,
              statusUpdatedAt: new Date().toLocaleDateString('fr-FR')
            }
          : inv
      )
    );
    try {
      const res = await fetch(`/api/admin/investors/${encodeURIComponent(investorId)}/status`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, reason })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setRegisteredInvestors(previous);
        alert(data.error || 'Mise à jour du statut refusée par le serveur.');
        return;
      }
      handleAddAuditLog({
        author: currentAdminName,
        date: new Date().toLocaleString('fr-FR'),
        actionType: 'update_investor_status',
        description: `Mise à jour statut investisseur ID ${investorId} -> ${status}${reason ? ` (${reason})` : ''}`,
        entityType: 'investor',
        targetId: investorId
      });
    } catch {
      setRegisteredInvestors(previous);
      alert('Erreur réseau lors de la mise à jour du statut.');
    }
  };

  const purgeLocalAccountCaches = (accountId?: string, accountEmail?: string) => {
    const cleanId = typeof accountId === 'string' ? accountId.trim() : '';
    const cleanEmail = typeof accountEmail === 'string' ? accountEmail.trim().toLowerCase() : '';
    const matchesEmail = (raw: unknown): boolean =>
      Boolean(cleanEmail && typeof raw === 'string' && raw.trim().toLowerCase() === cleanEmail);

    if (cleanEmail) {
      setWalletsByEmail((prev) => {
        if (!(cleanEmail in prev) && !Object.keys(prev).some((k) => k.trim().toLowerCase() === cleanEmail)) {
          return prev;
        }
        const next: Record<string, InvestorWallet> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (k.trim().toLowerCase() !== cleanEmail) next[k] = v;
        }
        return next;
      });
    }

    setSubscriptions((prev) =>
      prev.filter((s) => (!cleanId || s.investorId !== cleanId) && !matchesEmail(s.investorEmail))
    );
    setTransactions((prev) =>
      prev.filter((t) => {
        const tx = t as unknown as { investorId?: string; investorEmail?: string };
        return (!cleanId || tx.investorId !== cleanId) && !matchesEmail(tx.investorEmail);
      })
    );
    setFundRequests((prev) =>
      prev.filter((r) => (!cleanId || r.investorId !== cleanId) && !matchesEmail(r.investorEmail))
    );
    setEmails((prev) => prev.filter((e) => !matchesEmail(e.recipientEmail)));
    setInvestorMessages((prev) =>
      prev.filter((m) => {
        const msg = m as unknown as { senderId?: string; senderEmail?: string };
        return (!cleanId || msg.senderId !== cleanId) && !matchesEmail(msg.senderEmail);
      })
    );

    if (
      currentProfile &&
      ((cleanId && currentProfile.id === cleanId) || matchesEmail(currentProfile.email))
    ) {
      setCurrentProfile(null);
      try {
        localStorage.removeItem('electromen_current_profile');
        localStorage.removeItem('electromen_investor_account_seen');
      } catch {}
    }

    try {
      localStorage.removeItem('electromen_registered_investors');
      if (cleanEmail || cleanId) {
        const keysToRemove: string[] = [];
        for (let i = 0; i < sessionStorage.length; i += 1) {
          const key = sessionStorage.key(i);
          if (!key) continue;
          if (
            (cleanId && key.includes(cleanId)) ||
            (cleanEmail && key.toLowerCase().includes(cleanEmail))
          ) {
            keysToRemove.push(key);
          }
        }
        for (const k of keysToRemove) sessionStorage.removeItem(k);

        const localKeysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (!key || !key.startsWith('electromen_')) continue;
          if (
            (cleanId && key.includes(cleanId)) ||
            (cleanEmail && key.toLowerCase().includes(cleanEmail))
          ) {
            localKeysToRemove.push(key);
          }
        }
        for (const k of localKeysToRemove) localStorage.removeItem(k);
      }
    } catch {}
  };

  const handleAdminDeleteInvestor = async (investorId: string): Promise<boolean> => {
    const existing = registeredInvestors.find((inv) => inv.id === investorId);
    try {
      const response = await adminApiDelete<{
        success?: boolean;
        deletedId?: string;
        deletedEmail?: string;
        message?: string;
      }>(`/api/admin/investors/${encodeURIComponent(investorId)}`);
      const resolvedId = response.deletedId || investorId;
      const resolvedEmail = response.deletedEmail || existing?.email;
      markEntityDeleted('investors', resolvedId);
      setRegisteredInvestors((prev) => prev.filter((inv) => inv.id !== resolvedId && inv.id !== investorId));
      purgeLocalAccountCaches(resolvedId, resolvedEmail);
      return true;
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Erreur réseau lors de la suppression de l’investisseur.';
      alert(msg);
      return false;
    }
  };

  const handleAdminCreateInvestor = async (data: {
    email: string;
    password: string;
    lastName?: string;
    firstName?: string;
    phone?: string;
    totalInvested?: number;
    sharesCount?: number;
    dividendsEarned?: number;
    shareAllocations?: ShareAllocation[];
  }) => {
    const response = await fetch('/api/admin/investors', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok || !result.success || !result.investor) {
      throw new Error(result.error || 'La création du compte investisseur a échoué.');
    }
    const investor = result.investor;
    setRegisteredInvestors((previous) => [
      {
        id: investor.id,
        name: investor.name,
        firstName: investor.firstName,
        lastName: investor.lastName,
        email: investor.email,
        phone: investor.phone,
        status: investor.status,
        statusReason: investor.statusReason,
        statusUpdatedAt: investor.statusUpdatedAt,
        createdAt: investor.createdAt,
        totalInvested: investor.totalInvested || 0,
        sharesCount: investor.sharesCount || 0,
        dividendsEarned: investor.dividendsEarned || 0,
        hasPasswordConfigured: Boolean(investor.hasPasswordConfigured),
        passwordAlgorithm: investor.passwordAlgorithm,
        passwordUpdatedAt: investor.passwordUpdatedAt,
        shareAllocations: Array.isArray(investor.shareAllocations) ? investor.shareAllocations : undefined
      },
      ...previous.filter((item) => item.id !== investor.id)
    ]);
  };

  const handleAdminUpdateInvestor = async (investorId: string, data: Partial<RegisteredInvestor>) => {
    const response = await fetch(`/api/admin/investors/${encodeURIComponent(investorId)}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        phone: data.phone,
        status: data.status,
        statusReason: data.statusReason,
        totalInvested: data.totalInvested,
        sharesCount: data.sharesCount,
        dividendsEarned: data.dividendsEarned,
        ...(data.shareAllocations !== undefined ? { shareAllocations: data.shareAllocations } : {})
      })
    });
    const result = await response.json();
    if (!response.ok || !result.success || !result.investor) {
      throw new Error(result.error || 'La mise à jour du dossier investisseur a échoué.');
    }
    const investor = result.investor;
    setRegisteredInvestors((previous) => previous.map((item) => item.id === investor.id ? {
      ...item,
      ...investor,
      totalInvested: investor.totalInvested || 0,
      sharesCount: investor.sharesCount || 0,
      dividendsEarned: investor.dividendsEarned || 0,
      hasPasswordConfigured: Boolean(investor.hasPasswordConfigured),
      passwordAlgorithm: investor.passwordAlgorithm,
      passwordUpdatedAt: investor.passwordUpdatedAt,
      shareAllocations: Array.isArray(investor.shareAllocations) ? investor.shareAllocations : undefined
    } : item));
  };

  const handleAdminResetInvestorPassword = async (investorId: string, password: string) => {
    const response = await fetch(`/api/admin/investors/${encodeURIComponent(investorId)}/password`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
      throw new Error(result.error || 'La réinitialisation du mot de passe a échoué.');
    }
    if (result.investor) {
      setRegisteredInvestors((previous) =>
        previous.map((item) =>
          item.id === investorId
            ? {
                ...item,
                hasPasswordConfigured: Boolean(result.investor.hasPasswordConfigured),
                passwordAlgorithm: result.investor.passwordAlgorithm,
                passwordUpdatedAt: result.investor.passwordUpdatedAt
              }
            : item
        )
      );
    }
  };

  const handleAdminUpdateInvestorSubscription = async (
    investorId: string,
    subscriptionId: string,
    data: Partial<ShareSubscription>
  ) => {
    const response = await fetch(
      `/api/admin/investors/${encodeURIComponent(investorId)}/subscriptions/${encodeURIComponent(subscriptionId)}`,
      {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shares: data.shares,
          sharePrice: data.sharePrice,
          totalAmount: data.totalAmount,
          status: data.status,
          approvedAt: data.approvedAt,
          paidAt: data.paidAt,
          paymentMethod: data.paymentMethod
        })
      }
    );
    const result = await response.json();
    if (!response.ok || !result.success) {
      throw new Error(result.error || 'La mise à jour de la souscription a échoué.');
    }
  };

  const handleAdminDeleteSubscription = async (subId: string): Promise<boolean> => {
    try {
      await adminApiDelete(`/api/admin/subscriptions/${encodeURIComponent(subId)}`);
      markEntityDeleted('subscriptions', subId);
      setSubscriptions((prev) => prev.filter((s) => s.id !== subId));
      return true;
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Erreur réseau lors de la suppression de la souscription.';
      alert(msg);
      return false;
    }
  };

  const handleAdminDeleteFundRequest = async (reqId: string): Promise<boolean> => {
    try {
      await adminApiDelete(`/api/admin/fund-requests/${encodeURIComponent(reqId)}`);
      markEntityDeleted('fundRequests', reqId);
      setFundRequests((prev) => prev.filter((r) => r.id !== reqId));
      return true;
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Erreur réseau lors de la suppression de la demande.';
      alert(msg);
      return false;
    }
  };

  const handleAdminDeleteProject = async (
    projectId: string,
    targets?: PublishDestinationSelection
  ): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de supprimer une opération en mode hors ligne.');
    }
    const existsMobile = projects.some((p) => p.id === projectId);
    const existsWebsite = siteProjects.some((p) => p.id === projectId);
    const effectiveTargets = targets ?? {
      mobile: existsMobile || !existsWebsite,
      website: existsWebsite
    };
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error('Sélectionnez au moins une destination pour la suppression.');
    }

    if (effectiveTargets.mobile) {
      try {
        await adminApiDelete(`/api/admin/operations/${encodeURIComponent(projectId)}`);
        markEntityDeleted('projects', projectId);
        setProjects((prev) => {
          const next = prev.filter((p) => p.id !== projectId);
          saveOfflineProjects(next);
          return next;
        });
        invalidateCatalogCache();
      } catch (err) {
        if (err instanceof AdminApiError) {
          throw new Error(`${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`);
        }
        if (err instanceof Error && err.message) throw err;
        throw new Error('Erreur réseau lors de la suppression de l’opération.');
      }
    }

    if (effectiveTargets.website) {
      await deleteOperationFromSiteSupabase(projectId);
      markEntityDeleted('projects', projectId);
      setSiteProjects((prev) => prev.filter((p) => p.id !== projectId));
    }

    return true;
  };

  const handleAdminDeleteProfitDistribution = async (distId: string): Promise<boolean> => {
    try {
      await adminApiDelete(`/api/admin/profit-distributions/${encodeURIComponent(distId)}`);
      markEntityDeleted('profitDistributions', distId);
      setProfitDistributions((prev) => prev.filter((d) => d.id !== distId));
      return true;
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Erreur réseau lors de la suppression de la distribution.';
      alert(msg);
      return false;
    }
  };

  const handleAdminDeleteInvestorMessage = async (msgId: string): Promise<boolean> => {
    try {
      await adminApiDelete(`/api/admin/messages/${encodeURIComponent(msgId)}`);
      markEntityDeleted('messages', msgId);
      setInvestorMessages((prev) => prev.filter((m) => m.id !== msgId));
      return true;
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Erreur réseau lors de la suppression du message.';
      alert(msg);
      return false;
    }
  };

  const handleAdminClearInvestorMessages = async (): Promise<boolean> => {
    try {
      const res = await fetch(withNoCacheParam('/api/admin/messages'), {
        method: 'DELETE',
        ...NO_CACHE_FETCH_INIT
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        alert(data.error || 'Suppression du fil de discussion refusée.');
        return false;
      }
      setInvestorMessages([]);
      return true;
    } catch {
      alert('Erreur réseau lors de la suppression des messages.');
      return false;
    }
  };

  const handleAdminPurgeTestData = async (
    target: 'all' | 'requests' | 'investors' | 'wallets'
  ): Promise<boolean> => {
    try {
      const res = await fetch(withNoCacheParam('/api/admin/purge'), {
        method: 'POST',
        ...NO_CACHE_FETCH_INIT,
        headers: {
          ...NO_CACHE_FETCH_INIT.headers,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ target })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        alert(data.error || 'La purge en base de données a été refusée par le serveur.');
        return false;
      }
    } catch {
      alert('Erreur réseau lors de la purge en base de données.');
      return false;
    }

    if (target === 'requests' || target === 'all') {
      setSubscriptions([]);
      setFundRequests([]);
      setEmails([]);
      setCartItems([]);
      setProjects((prev) => prev.map((p) => ({ ...p, subscribedShares: 0 })));
      try {
        localStorage.removeItem('electromen_subscriptions');
        localStorage.removeItem('electromen_fund_requests');
        localStorage.setItem('electromen_emails', '[]');
      } catch {}
    }
    if (target === 'investors' || target === 'all') {
      setRegisteredInvestors([]);
      try {
        localStorage.removeItem('electromen_registered_investors');
      } catch {}
    }
    if (target === 'wallets' || target === 'all') {
      setWalletsByEmail({});
      setTransactions([]);
      setProfitDistributions([]);
      try {
        localStorage.removeItem('electromen_wallets_by_email');
        localStorage.removeItem('electromen_transactions');
        localStorage.removeItem('electromen_profit_distributions');
      } catch {}
    }
    if (target === 'all') {
      setInvestorMessages([]);
      setInvestorActivities([]);
      setInvestorDocuments([]);
      setCustomOrders([]);
      setAdminCourseEnrollments([]);
      saveOfflineActivities([]);
      saveOfflineDocuments([]);
      try {
        localStorage.setItem('electromen_investor_messages', '[]');
        localStorage.setItem('electromen_investor_activities', '[]');
        localStorage.setItem('electromen_investor_documents', '[]');
      } catch {}
    }
    invalidateCatalogCache();
    return true;
  };

  // Group Management Handlers (Admin can add & delete any group including defaults)
  const persistDomainGroups = async (nextGroups: typeof domainGroups): Promise<boolean> => {
    try {
      const res = await fetch(withNoCacheParam('/api/admin/groups'), {
        ...NO_CACHE_FETCH_INIT,
        method: 'PUT',
        headers: {
          ...NO_CACHE_FETCH_INIT.headers,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ groups: nextGroups })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        alert(data.error || 'Enregistrement des groupes refusé par le serveur.');
        return false;
      }
      saveOfflineGroups(nextGroups);
      invalidateCatalogCache();
      return true;
    } catch {
      alert('Erreur réseau lors de la mise à jour des groupes.');
      return false;
    }
  };

  const handleAdminAddGroup = async (
    domain: 'electronique' | 'electrotechnique' | 'informatique',
    group: CategoryGroup
  ): Promise<boolean> => {
    const next = {
      ...domainGroups,
      [domain]: [...domainGroups[domain], group]
    };
    const saved = await persistDomainGroups(next);
    if (!saved) return false;
    setDomainGroups(next);
    handleAddAuditLog({
      author: currentAdminName,
      date: new Date().toLocaleString('fr-FR'),
      actionType: 'add_group',
      description: `Ajout du groupe "${group.label}" (ID: ${group.id}) dans le domaine ${domain}`,
      entityType: 'system'
    });
    return true;
  };

  const handleAdminDeleteGroup = async (
    domain: 'electronique' | 'electrotechnique' | 'informatique',
    groupId: string
  ): Promise<boolean> => {
    const next = {
      ...domainGroups,
      [domain]: domainGroups[domain].filter((g) => g.id !== groupId)
    };
    const saved = await persistDomainGroups(next);
    if (!saved) return false;
    setDomainGroups(next);
    return true;
  };

  // Audit Logs Deletion Handlers
  const handleAdminDeleteAuditLog = async (logId: string): Promise<boolean> => {
    try {
      await adminApiDelete(`/api/admin/audit-logs/${encodeURIComponent(logId)}`);
      markEntityDeleted('auditLogs', logId);
      setAuditLogs((prev) => prev.filter((l) => l.id !== logId));
      return true;
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Erreur réseau lors de la suppression de l’audit.';
      alert(msg);
      return false;
    }
  };

  const handleAdminClearAuditLogs = async (): Promise<boolean> => {
    try {
      await adminApiDelete('/api/admin/audit-logs');
      setAuditLogs([]);
      try {
        localStorage.removeItem('electromen_audit_logs');
      } catch {}
      return true;
    } catch (err) {
      const msg =
        err instanceof AdminApiError
          ? `${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`
          : 'Erreur réseau lors de la purge de l’audit.';
      alert(msg);
      return false;
    }
  };

  // Investor Activities & Documents Handlers
  const handleAdminAddActivity = async (
    act: InvestorActivity,
    targets?: PublishDestinationSelection
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de publier une activité en mode hors ligne.');
    }
    const effectiveTargets = targets ?? { mobile: true, website: false };
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error(
        'Sélectionnez au moins une destination de publication (Application mobile et/ou Site officiel).'
      );
    }

    const cleanAct: InvestorActivity = {
      ...act,
      publishedOnMobile: effectiveTargets.mobile,
      publishedOnWebsite: effectiveTargets.website
    };
    let persistedAct = cleanAct;

    if (effectiveTargets.mobile) {
      const previous = investorActivities;
      setInvestorActivities((prev) => [cleanAct, ...prev]);
      try {
        const res = await fetch(withNoCacheParam('/api/admin/activities'), {
          method: 'POST',
          ...NO_CACHE_FETCH_INIT,
          headers: {
            ...NO_CACHE_FETCH_INIT.headers,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(cleanAct)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          setInvestorActivities(previous);
          throw new Error(data.error || 'Publication de l’activité refusée par le serveur principal.');
        }
        if (data.activity) {
          persistedAct = {
            ...data.activity,
            publishedOnMobile: true,
            publishedOnWebsite: effectiveTargets.website
          };
          setInvestorActivities((prev) => {
            const next = [
              persistedAct,
              ...prev.filter((a) => a.id !== cleanAct.id && a.id !== persistedAct.id)
            ];
            saveOfflineActivities(next);
            return next;
          });
        }
        invalidateCatalogCache();
      } catch (err) {
        setInvestorActivities(previous);
        if (err instanceof Error && err.message) throw err;
        throw new Error('Erreur réseau lors de la publication de l’activité sur la base principale.');
      }
    }

    if (effectiveTargets.website) {
      const savedSiteAct = await saveActivityToSiteSupabase(persistedAct);
      setSiteActivities((prev) => [
        savedSiteAct,
        ...prev.filter((a) => a.id !== savedSiteAct.id)
      ]);
    }
  };

  const handleAdminDeleteActivity = async (
    actId: string,
    targets?: PublishDestinationSelection
  ): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de supprimer une activité en mode hors ligne.');
    }
    const existsMobile = investorActivities.some((a) => a.id === actId);
    const existsWebsite = siteActivities.some((a) => a.id === actId);
    const effectiveTargets = targets ?? {
      mobile: existsMobile || !existsWebsite,
      website: existsWebsite
    };
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error('Sélectionnez au moins une destination pour la suppression.');
    }

    if (effectiveTargets.mobile) {
      try {
        await adminApiDelete(`/api/admin/activities/${encodeURIComponent(actId)}`);
        markEntityDeleted('activities', actId);
        setInvestorActivities((prev) => {
          const next = prev.filter((a) => a.id !== actId);
          saveOfflineActivities(next);
          return next;
        });
        invalidateCatalogCache();
      } catch (err) {
        if (err instanceof AdminApiError) {
          throw new Error(`${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`);
        }
        if (err instanceof Error && err.message) throw err;
        throw new Error('Erreur réseau lors de la suppression de l’activité.');
      }
    }

    if (effectiveTargets.website) {
      await deleteActivityFromSiteSupabase(actId);
      markEntityDeleted('activities', actId);
      setSiteActivities((prev) => prev.filter((a) => a.id !== actId));
    }

    return true;
  };

  const handleAdminAddDocument = async (
    doc: InvestorDocument,
    targets?: PublishDestinationSelection
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de publier un document en mode hors ligne.');
    }
    const effectiveTargets = targets ?? { mobile: true, website: false };
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error(
        'Sélectionnez au moins une destination de publication (Application mobile et/ou Site officiel).'
      );
    }

    const cleanDoc: InvestorDocument = {
      ...doc,
      publishedOnMobile: effectiveTargets.mobile,
      publishedOnWebsite: effectiveTargets.website
    };
    let persistedDoc = cleanDoc;

    if (effectiveTargets.mobile) {
      const previous = investorDocuments;
      setInvestorDocuments((prev) => [cleanDoc, ...prev]);
      try {
        const res = await fetch(withNoCacheParam('/api/admin/documents'), {
          method: 'POST',
          ...NO_CACHE_FETCH_INIT,
          headers: {
            ...NO_CACHE_FETCH_INIT.headers,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(cleanDoc)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          setInvestorDocuments(previous);
          throw new Error(data.error || 'Publication du document refusée par le serveur principal.');
        }
        if (data.document) {
          persistedDoc = {
            ...data.document,
            publishedOnMobile: true,
            publishedOnWebsite: effectiveTargets.website
          };
          setInvestorDocuments((prev) => {
            const next = [
              persistedDoc,
              ...prev.filter((d) => d.id !== cleanDoc.id && d.id !== persistedDoc.id)
            ];
            saveOfflineDocuments(next);
            return next;
          });
        }
        invalidateCatalogCache();
      } catch (err) {
        setInvestorDocuments(previous);
        if (err instanceof Error && err.message) throw err;
        throw new Error('Erreur réseau lors de l’ajout du document sur la base principale.');
      }
    }

    if (effectiveTargets.website) {
      const savedSiteDoc = await saveDocumentToSiteSupabase(persistedDoc);
      setSiteDocuments((prev) => [
        savedSiteDoc,
        ...prev.filter((d) => d.id !== savedSiteDoc.id)
      ]);
    }
  };

  const handleAdminDeleteDocument = async (
    docId: string,
    targets?: PublishDestinationSelection
  ): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connexion Internet requise : impossible de supprimer un document en mode hors ligne.');
    }
    const existsMobile = investorDocuments.some((d) => d.id === docId);
    const existsWebsite = siteDocuments.some((d) => d.id === docId);
    const effectiveTargets = targets ?? {
      mobile: existsMobile || !existsWebsite,
      website: existsWebsite
    };
    if (!effectiveTargets.mobile && !effectiveTargets.website) {
      throw new Error('Sélectionnez au moins une destination pour la suppression.');
    }

    if (effectiveTargets.mobile) {
      try {
        await adminApiDelete(`/api/admin/documents/${encodeURIComponent(docId)}`);
        markEntityDeleted('documents', docId);
        setInvestorDocuments((prev) => {
          const next = prev.filter((d) => d.id !== docId);
          saveOfflineDocuments(next);
          return next;
        });
        invalidateCatalogCache();
      } catch (err) {
        if (err instanceof AdminApiError) {
          throw new Error(`${err.message}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`);
        }
        if (err instanceof Error && err.message) throw err;
        throw new Error('Erreur réseau lors de la suppression du document.');
      }
    }

    if (effectiveTargets.website) {
      await deleteDocumentFromSiteSupabase(docId);
      markEntityDeleted('documents', docId);
      setSiteDocuments((prev) => prev.filter((d) => d.id !== docId));
    }

    return true;
  };

  // Total Reset Handler (Remise à zéro Totale)
  const handleAdminTotalReset = () => {
    try {
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('electromen_')) {
          localStorage.removeItem(key);
        }
      });
    } catch {}

    clearAllTombstones();
    invalidateCatalogCache();
    saveOfflineProducts([]);
    saveOfflineProjects([]);
    saveOfflineCourses([]);
    saveOfflineActivities([]);
    saveOfflineDocuments([]);
    saveOfflineGroups({});

    setCurrentProfile(null);
    setInvestorPortfolio(null);
    setSubscriptions([]);
    setFundRequests([]);
    setRegisteredInvestors([]);
    setProjects([]);
    setCourses([]);
    setAdminCoursesList([]);
    setAdminCourseEnrollments([]);
    setUserCourseEnrollments([]);
    setCustomOrders([]);
    setProducts([]);
    setProfitDistributions([]);
    setWalletsByEmail({});
    setTransactions([]);
    setInvestorMessages([]);
    setAuditLogs([]);
    setAppNotifications([]);
    setCartItems([]);
    setEmails([]);
    setInvestorActivities([]);
    setInvestorDocuments([]);
    setDomainGroups({
      electronique: ELECTRONIQUE_GROUPS,
      electrotechnique: ELECTROTECHNIQUE_GROUPS,
      informatique: INFORMATIQUE_GROUPS
    });
  };

  const handleAdminLogout = async () => {
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin'
      });
      if (!response.ok) throw new Error('Déconnexion refusée');
      clearAdminSessionToken();
      setCurrentAdminRole(null);
      setCurrentAdminName('');
      setCurrentAdminPermissions([]);
      setRegisteredInvestors([]);
      setAuditLogs([]);
      try {
        localStorage.removeItem('electromen_registered_investors');
        localStorage.removeItem('electromen_audit_logs');
      } catch {
        // ignore
      }
      setCurrentTab('accueil');
      window.history.pushState({}, '', '/');
    } catch {
      alert('La déconnexion administrateur n’a pas pu être confirmée. Veuillez réessayer.');
    }
  };

  // Targeted Profit Distribution strictly by Boutique (sector) AND Operation (operationId)
  const handleDistributeProfits = async (
    projectName: string,
    investorsAmount: number,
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
  ): Promise<boolean> => {
    const sec: BoutiqueSector = sector || 'Électronique';
    const per = period || '3ème Trimestre 2026';

    const totalInvestorsShare = Math.round(Number(investorsAmount) || 0);
    const companyShare = Math.round(Number(companyAmount) || 0);
    const promoBonusAmount = Math.round(Number(options?.promoBonusAmount) || 0);
    const distributionMode = options?.distributionMode === 'egalitaire_manuel' ? 'egalitaire_manuel' : 'prorata_parts';
    const totalProfit =
      typeof options?.totalProfit === 'number' && options.totalProfit > 0
        ? Math.round(options.totalProfit)
        : totalInvestorsShare + companyShare + promoBonusAmount;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idempotencyKey) {
      headers['X-Idempotency-Key'] = idempotencyKey;
    }

    try {
      const res = await fetch('/api/admin/profits/distribute', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          projectName,
          investorsAmount: totalInvestorsShare,
          companyAmount: companyShare,
          promoBonusAmount,
          totalProfit,
          investorsPercent: options?.investorsPercent,
          companyPercent: options?.companyPercent,
          promoBonusPercent: options?.promoBonusPercent,
          distributionMode,
          notes,
          sector: sec,
          operationId,
          period: per,
          idempotencyKey
        })
      });
      const serverRes = await res.json();
      if (!res.ok || !serverRes.success) {
        alert(serverRes.error || 'Distribution bloquée par le serveur.');
        return false;
      }

      const payoutMap = new Map<string, number>();
      if (Array.isArray(serverRes.payouts)) {
        for (const p of serverRes.payouts) {
          if (p && typeof p.investorId === 'string' && typeof p.amount === 'number' && p.amount > 0) {
            payoutMap.set(p.investorId, p.amount);
          }
        }
      }
      const individualAmount = Number(serverRes.individualAmount || 0);
      const eligibleCount = Number(serverRes.eligibleCount || payoutMap.size || 0);
      const normalizedDist = serverRes.distribution
        ? normalizeServerDistribution(serverRes.distribution)
        : normalizeServerDistribution({
            id: `dist-${Date.now()}`,
            reference: `DIST-${sec.slice(0, 4).toUpperCase()}-${Date.now().toString().slice(-4)}`,
            sector: sec,
            operationId,
            operationTitle: projectName,
            projectName,
            period: per,
            totalProfit,
            investorsAmount: totalInvestorsShare,
            companyAmount: companyShare,
            promoBonusAmount,
            distributionMode,
            investorsPercent: serverRes.investorsPercent,
            companyPercent: serverRes.companyPercent,
            promoBonusPercent: serverRes.promoBonusPercent,
            totalShares: serverRes.totalShares,
            eligibleCount,
            individualAmount,
            payouts: serverRes.payouts,
            notes: notes || 'Distribution directe des dividendes',
            distributedAt: new Date().toLocaleDateString('fr-FR'),
            distributedBy: currentAdminName || 'Admin'
          });

      setProfitDistributions((prev) => [normalizedDist, ...prev.filter((d) => d.id !== normalizedDist.id)]);

      if (payoutMap.size > 0) {
        setWalletsByEmail((prev) => {
          const next = { ...prev };
          registeredInvestors.forEach((inv) => {
            const credit = payoutMap.get(inv.id);
            if (!credit) return;
            const emailKey = inv.email.toLowerCase().trim();
            const existing = next[emailKey] || {
              balance: 0,
              sharesCount: inv.sharesCount || 0,
              dividendsEarned: 0
            };
            next[emailKey] = {
              ...existing,
              balance: existing.balance + credit,
              dividendsEarned: existing.dividendsEarned + credit
            };
          });
          return next;
        });

        setRegisteredInvestors((prev) =>
          prev.map((inv) => {
            const credit = payoutMap.get(inv.id);
            return credit
              ? { ...inv, dividendsEarned: (inv.dividendsEarned || 0) + credit }
              : inv;
          })
        );
      }

      const modeLabel = distributionMode === 'prorata_parts' ? 'Prorata des parts' : 'Égalitaire manuel';
      alert(
        `Distribution des dividendes publiée avec succès !\n\n• Boutique : ${sec}\n• Opération : ${normalizedDist.operationTitle || projectName}\n• Mode : ${modeLabel}\n• Associés : ${totalInvestorsShare.toLocaleString(
          'fr-FR'
        )} FCFA (${normalizedDist.investorsPercent ?? 0}%)\n• Gestion ELECTRO-MEN : ${companyShare.toLocaleString(
          'fr-FR'
        )} FCFA (${normalizedDist.companyPercent ?? 0}%)\n• Prime promo : ${promoBonusAmount.toLocaleString(
          'fr-FR'
        )} FCFA (${normalizedDist.promoBonusPercent ?? 0}%)\n• Bénéficiaires : ${eligibleCount} associé(s)\n• Période : ${per}`
      );
      return true;
    } catch {
      alert('Erreur réseau lors de la distribution des gains.');
      return false;
    }
  };

  // Secret Admin Authentication Handler (Dual Mode: Email/Password for secondary admins & Master PIN)
  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminAuthError(null);
    setAdminLoginLoading(true);

    try {
      const payload =
        adminLoginMode === 'credentials'
          ? { email: adminEmailInput.trim(), password: adminPassInput.trim() }
          : { masterPin: adminPinInput.trim() };

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const rawText = await res.text().catch(() => '');
      let data: { success?: boolean; user?: any; token?: string; customAdminUrl?: string; adminUrlVersion?: number; error?: string } | null = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = null;
        }
      }
      if (!res.ok || !data?.success || !data?.user) {
        setAdminAuthError(
          data?.error ||
            (res.status >= 500
              ? `Erreur technique serveur (HTTP ${res.status}). Le service est momentanément indisponible, veuillez réessayer.`
              : res.status === 404
                ? 'Route d’authentification introuvable (HTTP 404). Vérifiez le déploiement de l’API.'
                : 'Identifiants administrateur incorrects.')
        );
        return;
      }
      if (data.token) {
        setAdminSessionToken(data.token);
      }
      setCurrentAdminRole(data.user.role);
      setCurrentAdminName(data.user.name);
      setCurrentAdminPermissions(resolveAdminPermissions(data.user.role, data.user.permissions));
      if (data.customAdminUrl) setAdminCustomUrl(data.customAdminUrl);
      if (typeof data.adminUrlVersion === 'number') setAdminUrlVersion(data.adminUrlVersion);
      setRetiredRouteBlocked(false);
      setIsAdminAuthModalOpen(false);
      setAdminPassInput('');
      setAdminPinInput('');
      setCurrentTab('admin');
      const targetUrl = data.customAdminUrl || adminCustomUrl || '/';
      window.history.pushState({}, '', targetUrl);
    } catch {
      setAdminAuthError('Impossible de joindre l’API d’authentification (/api/auth/login). Vérifiez votre connexion réseau ou /api/health.');
    } finally {
      setAdminLoginLoading(false);
    }
  };

  const handleInitialAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminAuthError(null);
    const cleanEmail = adminEmailInput.trim().toLowerCase();
    const cleanPass = adminPassInput.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAdminAuthError('Veuillez saisir une adresse email administrateur valide.');
      return;
    }
    if (cleanPass.length < 8 || cleanPass.length > 128) {
      setAdminAuthError('Le mot de passe administrateur doit comporter entre 8 et 128 caractères.');
      return;
    }
    if (cleanPass !== adminSetupConfirmPass.trim()) {
      setAdminAuthError('La confirmation du mot de passe ne correspond pas.');
      return;
    }

    setAdminLoginLoading(true);
    try {
      const res = await fetch('/api/auth/setup-admin', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ email: cleanEmail, password: cleanPass })
      });
      const rawText = await res.text().catch(() => '');
      let data: { success?: boolean; user?: any; customAdminUrl?: string; adminUrlVersion?: number; error?: string } | null = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = null;
        }
      }
      if (!res.ok || !data?.success || !data?.user) {
        if (res.status === 403) {
          setNeedsAdminSetup(false);
        }
        setAdminAuthError(
          data?.error ||
            (res.status >= 500
              ? `Erreur technique serveur (HTTP ${res.status}). Vérifiez /api/health et les logs Vercel.`
              : 'La configuration du compte administrateur a échoué.')
        );
        return;
      }
      setNeedsAdminSetup(false);
      setCurrentAdminRole(data.user.role);
      setCurrentAdminName(data.user.name);
      setCurrentAdminPermissions(resolveAdminPermissions(data.user.role, data.user.permissions));
      if (data.customAdminUrl) setAdminCustomUrl(data.customAdminUrl);
      if (typeof data.adminUrlVersion === 'number') setAdminUrlVersion(data.adminUrlVersion);
      setRetiredRouteBlocked(false);
      setIsAdminAuthModalOpen(false);
      setAdminPassInput('');
      setAdminSetupConfirmPass('');
      setCurrentTab('admin');
      const targetUrl = data.customAdminUrl || adminCustomUrl || '/';
      window.history.pushState({}, '', targetUrl);
    } catch {
      setAdminAuthError('Impossible de joindre l’API d’authentification (/api/auth/setup-admin). Vérifiez votre connexion réseau ou /api/health.');
    } finally {
      setAdminLoginLoading(false);
    }
  };

  const isAdminView = currentTab === 'admin' && Boolean(currentAdminRole);

  return (
    <div
      className={`${
        isAdminView
          ? 'bg-[#F7F5F0]'
          : currentTab === 'bourse' && !currentProfile
            ? 'bg-[#faf9f5]'
            : 'bg-white'
      } text-slate-900 min-h-screen font-jakarta ${
        isAdminView
          ? 'selection:bg-[#D4AF37] selection:text-[#111317] pt-safe-top pb-8'
          : 'selection:bg-[#d4af37] selection:text-slate-950 pb-24'
      } relative`}
    >
      {/* Top Header & Ticker (strictly excluded from admin console) */}
      {!isAdminView && (
        <Header
          currentTab={currentTab}
          cartCount={cartCount}
          emailsCount={personalEmails.length}
          notificationsCount={unreadNotificationsCount}
          isAdminMode={false}
          isAuthenticated={Boolean(currentProfile)}
          investmentsOpen={areInvestmentsAvailable}
          onOpenCart={() => setIsCartOpen(true)}
          onOpenSearch={() => setIsSearchOpen(true)}
          onOpenEmails={() => setIsEmailsOpen(true)}
          onOpenNotifications={() => setIsNotificationsOpen(true)}
          onOpenWallet={() => {
            setWalletDefaultAction('depot');
            setIsWalletOpen(true);
          }}
          onOpenAccount={() => {
            if (retiredRouteBlocked) {
              setRetiredRouteBlocked(false);
              window.history.replaceState({}, '', '/');
            }
            setCurrentTab('profil');
          }}
          onGoTab={(tab) => {
            if (retiredRouteBlocked) {
              setRetiredRouteBlocked(false);
              if (tab !== 'admin') {
                window.history.replaceState({}, '', '/');
              }
            }
            setCurrentTab(tab);
          }}
          onExitAdmin={handleAdminLogout}
          searchQuery={marketplaceSearchQuery}
          onSearchChange={setMarketplaceSearchQuery}
        />
      )}

      {/* Main Content Viewport */}
      {retiredRouteBlocked ? (
        <main className="max-w-lg mx-auto px-4 pt-safe-top py-20 text-center space-y-5 animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-3xl p-8 shadow-sm space-y-4">
            <p className="text-xs font-bold uppercase tracking-widest text-red-600">
              Erreur 404
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900 font-syne">
              Lien introuvable ou désactivé
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Ce lien d’administration n’est plus valide ou a été définitivement révoqué suite à une mise à jour de sécurité.
            </p>
            <button
              type="button"
              onClick={() => {
                setRetiredRouteBlocked(false);
                setCurrentTab('accueil');
                window.history.replaceState({}, '', '/');
              }}
              className="btn-gold-prestige inline-flex items-center justify-center px-5 py-2.5 rounded-xl text-xs cursor-pointer"
            >
              Retour à l’accueil
            </button>
          </div>
        </main>
      ) : isMaintenanceMode && !isAdminView ? (
        <main className="max-w-xl mx-auto px-4 pt-safe-top py-20 text-center space-y-6 animate-fadeIn">
          <div className="w-20 h-20 mx-auto rounded-3xl bg-slate-900 border-2 border-amber-400 p-2 flex items-center justify-center shadow-2xl">
            <img
              src="/assets/aistudio/Image_1_397aca35.jpeg"
              alt="ELECTRO-MEN"
              className="w-full h-full object-contain rounded-xl"
            />
          </div>

          <div className="space-y-3">
            <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold uppercase tracking-wider">
              Opérations Techniques en Cours
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 font-syne">
              Plateforme en Maintenance Technique
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-md mx-auto">
              Notre portail procède actuellement à des opérations d'inventaire et de maintenance périodique afin de garantir une fiabilité maximale de nos services.
            </p>
            <p className="text-xs text-slate-500">
              Les accès aux catalogues et aux transactions reprendront très prochainement. Merci de votre patience et de votre confiance.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 font-mono">
            <span>ELECTRO-MEN • Pôle Industriel Ouagadougou</span>
          </div>
        </main>
      ) : (
        <ErrorBoundary
          scope={isAdminView ? 'admin' : 'app'}
          onReset={() => {
            if (isAdminView) {
              setAdminArchiveRefreshNonce((n) => n + 1);
            } else {
              window.location.reload();
            }
          }}
        >
        <Suspense
          fallback={
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-500">
              <span className="material-symbols-outlined text-3xl text-[#C89B2B] animate-spin">
                progress_activity
              </span>
              <span className="text-xs font-semibold">Chargement…</span>
            </div>
          }
        >
        <main className={
          isAdminView
            ? "max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6"
            : currentTab === 'accueil' ||
              currentTab === 'boutique_electronique' ||
              currentTab === 'composants' ||
              currentTab === 'boutique_electrotechnique' ||
              currentTab === 'boutique_informatique'
            ? "max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-2"
            : "max-w-4xl mx-auto px-3 sm:px-4 pt-4"
        }>
          {/* PAGE D'ACCUEIL FLAGSHIP : ÉLECTROTECHNIQUE & ÉLECTRONIQUE */}
          {currentTab === 'accueil' && (
          <ScreenAccueil
            products={storefrontProducts}
            isLoadingProducts={isLoadingProducts}
            productsLoadError={productsLoadError}
            onRetryLoadProducts={handleManualCatalogRefresh}
            projects={Array.isArray(projects) ? projects : []}
            onGoTab={(tab) => setCurrentTab(tab)}
            onOpenCreateAccount={!isSessionAuthenticated ? () => setIsCreateAccountOpen(true) : undefined}
            onOpenSearchModal={() => setIsSearchOpen(true)}
            onSelectProduct={(prod) => setSelectedProduct(prod)}
            onAddToCart={(prod) => handleAddToCart(prod, 1)}
            onOpenWallet={() => {
              setWalletDefaultAction('depot');
              setIsWalletOpen(true);
            }}
            onUpdateProduct={handleAdminUpdateProduct}
            searchQuery={marketplaceSearchQuery}
            onSearchChange={setMarketplaceSearchQuery}
          />
        )}

        {/* PAGE DES BOUTIQUES : UNIQUEMENT LES CARTES CLIQUABLES DIRIGEANT VERS LA BOUTIQUE CORRESPONDANTE */}
        {currentTab === 'boutiques' && (
          <BoutiquesDirectory
            boutiques={Array.isArray(marketplaceBoutiques) ? marketplaceBoutiques : []}
            onSelectBoutique={(tabId) => setCurrentTab(tabId as TabType)}
            onRefresh={handleManualCatalogRefresh}
            isRefreshing={isLoadingProducts}
            isAdmin={false}
          />
        )}

        {/* BOUTIQUE 1 : COMPOSANTS ÉLECTRONIQUES */}
        {(currentTab === 'boutique_electronique' || currentTab === 'composants') && (() => {
          const safeBoutiquesList = Array.isArray(marketplaceBoutiques) ? marketplaceBoutiques : [];
          const shopMeta = safeBoutiquesList.find((b) => b.category === 'electronique');
          return (
            <ScreenBoutiqueElectronique
              products={storefrontProducts}
              isLoadingProducts={isLoadingProducts}
              productsLoadError={productsLoadError}
              onRetryLoadProducts={handleManualCatalogRefresh}
              cartCount={cartCount}
              logoUrl={shopMeta?.logoUrl}
              locationLabel={shopMeta?.location}
              flag={shopMeta?.flag}
              country={shopMeta?.country}
              defaultCustomerName={currentProfile?.name}
              defaultCustomerPhone={currentProfile?.phone}
              defaultCustomerEmail={currentProfile?.email}
              groups={Array.isArray(domainGroups?.electronique) ? domainGroups.electronique : []}
              onAddToCart={(prod) => handleAddToCart(prod, 1)}
              onSelectProduct={(prod) => setSelectedProduct(prod)}
              onOpenCart={() => setIsCartOpen(true)}
              onGoTab={(tab) => setCurrentTab(tab)}
            />
          );
        })()}

        {/* BOUTIQUE 2 : COMPOSANTS ÉLECTROTECHNIQUES & PUISSANCE */}
        {currentTab === 'boutique_electrotechnique' && (() => {
          const safeBoutiquesList = Array.isArray(marketplaceBoutiques) ? marketplaceBoutiques : [];
          const shopMeta = safeBoutiquesList.find((b) => b.category === 'electrotechnique');
          return (
            <ScreenBoutiqueElectrotechnique
              products={storefrontProducts}
              isLoadingProducts={isLoadingProducts}
              productsLoadError={productsLoadError}
              onRetryLoadProducts={handleManualCatalogRefresh}
              cartCount={cartCount}
              logoUrl={shopMeta?.logoUrl}
              locationLabel={shopMeta?.location}
              flag={shopMeta?.flag}
              country={shopMeta?.country}
              defaultCustomerName={currentProfile?.name}
              defaultCustomerPhone={currentProfile?.phone}
              defaultCustomerEmail={currentProfile?.email}
              groups={Array.isArray(domainGroups?.electrotechnique) ? domainGroups.electrotechnique : []}
              onAddToCart={(prod) => handleAddToCart(prod, 1)}
              onSelectProduct={(prod) => setSelectedProduct(prod)}
              onOpenCart={() => setIsCartOpen(true)}
              onGoTab={(tab) => setCurrentTab(tab)}
            />
          );
        })()}

        {/* BOUTIQUE 3 : ÉQUIPEMENTS INFORMATIQUES */}
        {currentTab === 'boutique_informatique' && (() => {
          const safeBoutiquesList = Array.isArray(marketplaceBoutiques) ? marketplaceBoutiques : [];
          const shopMeta = safeBoutiquesList.find((b) => b.category === 'informatique');
          return (
            <ScreenBoutiqueInformatique
              products={storefrontProducts}
              isLoadingProducts={isLoadingProducts}
              productsLoadError={productsLoadError}
              onRetryLoadProducts={handleManualCatalogRefresh}
              cartCount={cartCount}
              logoUrl={shopMeta?.logoUrl}
              locationLabel={shopMeta?.location}
              flag={shopMeta?.flag}
              country={shopMeta?.country}
              defaultCustomerName={currentProfile?.name}
              defaultCustomerPhone={currentProfile?.phone}
              defaultCustomerEmail={currentProfile?.email}
              groups={Array.isArray(domainGroups?.informatique) ? domainGroups.informatique : []}
              onAddToCart={(prod) => handleAddToCart(prod, 1)}
              onSelectProduct={(prod) => setSelectedProduct(prod)}
              onOpenCart={() => setIsCartOpen(true)}
              onGoTab={(tab) => setCurrentTab(tab)}
            />
          );
        })()}

        {/* PAGE 2 : FORMATIONS ELECTRO-MEN */}
        {currentTab === 'solutions' && (
          <ScreenSolutions
            courses={Array.isArray(courses) ? courses : []}
            academyConfig={academyConfig}
            enrollments={Array.isArray(userCourseEnrollments) ? userCourseEnrollments : []}
            onOpenEnrollModal={(course) => setEnrollingCourse(course)}
            onRefreshEnrollments={refreshUserCourseEnrollments}
          />
        )}

        {/* PAGE 3 & 4 : ESPACE INVESTISSEUR UNIFIÉ (BOURSE & PROFIL -> InvestorSignatureSpace) */}
        {(currentTab === 'bourse' || currentTab === 'profil') && (
          <ScreenBourseIR
            currentProfile={currentProfile}
            isAdminAuthenticated={Boolean(currentAdminRole)}
            allowUnauthenticatedOnRoute={true}
            initialSectionRequest={bourseSectionTrigger}
            onInvestorSessionChange={setCurrentProfile}
            onOpenPdfContract={handleOpenPdfContract}
            onGoTab={(tab) => setCurrentTab(tab, 'ScreenBourseIR.onGoTab')}
            onRequestSubscription={handleRequestSubscription}
            onOpenPayment={handleOpenPayment}
            onOpenWallet={(action = 'depot') => {
              setWalletDefaultAction(action);
              setIsWalletOpen(true);
            }}
            onOpenEmailInbox={() => setIsEmailsOpen(true)}
            messages={Array.isArray(investorMessages) ? investorMessages : []}
            onSendMessage={handleSendInvestorMessage}
            isMessagingOpen={isInvestorChatOpen}
            investmentsOpen={areInvestmentsAvailable}
            projects={Array.isArray(projects) ? projects : []}
            activities={Array.isArray(investorActivities) ? investorActivities : []}
            documents={Array.isArray(investorDocuments) ? investorDocuments : []}
            walletBalance={Number(currentWallet?.balance || 0)}
            availableWithdrawalBalance={Number(
              currentWallet?.availableWithdrawalBalance ?? currentWallet?.balance ?? 0
            )}
            boutiques={adminBoutiques}
          />
        )}

        {/* PAGE ADMINISTRATEUR DANS UN FICHIER DISTINCT : ADMINPAGE */}
        {currentTab === 'admin' && currentAdminRole && (
          <ErrorBoundary
            scope="admin"
            onReset={() => setAdminArchiveRefreshNonce((n) => n + 1)}
          >
            <AdminPage
              currentAdminRole={currentAdminRole}
              currentAdminName={currentAdminName}
              currentAdminPermissions={currentAdminPermissions}
              adminCustomUrl={adminCustomUrl}
              adminUrlVersion={adminUrlVersion}
              onChangeAdminCustomUrl={async (newUrl) => {
                const response = await fetch('/api/admin/change-url', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ newUrl })
                });
                const result = await response.json();
                if (!response.ok || !result.success) {
                  throw new Error(result.error || "La mise à jour de l'URL a échoué.");
                }
                const nextUrl = result.customAdminUrl || newUrl;
                setAdminCustomUrl(nextUrl);
                if (typeof result.adminUrlVersion === 'number') {
                  setAdminUrlVersion(result.adminUrlVersion);
                }
                setRetiredRouteBlocked(false);
                window.history.replaceState(null, '', nextUrl);
              }}
              onChangeAdminMasterPassword={async (newPassword) => {
                const response = await fetch('/api/admin/change-master-password', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ newPassword })
                });
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.error || 'La mise à jour du code maître a échoué.');
              }}
              siteBaseUrl={siteBaseUrl}
              onChangeSiteBaseUrl={(newBaseUrl) => {
                setSiteBaseUrl(newBaseUrl);
              }}
              heroVideoUrl={heroVideoUrl}
              onChangeHeroVideoUrl={setHeroVideoUrl}
              academyConfig={academyConfig}
              onSaveAcademyConfig={handleAdminSaveAcademyConfig}
              businessProfile={businessProfile}
              onSaveBusinessProfile={handleAdminSaveBusinessProfile}
              products={adminCatalogProducts}
              siteSupabaseConfigured={siteSupabaseConfigured}
              isLoadingProducts={isLoadingProducts}
              onRefreshProducts={handleManualCatalogRefresh}
              onUpdateProduct={handleAdminUpdateProduct}
              onAddProduct={handleAdminAddProduct}
              onDeleteProduct={handleAdminDeleteProduct}
              onBulkUpdateProductVisibility={handleAdminBulkUpdateProductVisibility}
              onImportProducts={handleAdminImportProducts}
              onOptimizeImages={handleAdminOptimizeImages}
              courses={adminCourses}
              onUpdateCourse={handleAdminUpdateCourse}
              onAddCourse={handleAdminAddCourse}
              onDeleteCourse={handleAdminDeleteCourse}
              onUpdateCourseStatus={handleAdminUpdateCourseStatus}
              onReorderCourses={handleAdminReorderCourses}
              courseEnrollments={adminCourseEnrollments}
              onConfirmCourseEnrollment={handleAdminConfirmCourseEnrollment}
              onRejectCourseEnrollment={handleAdminRejectCourseEnrollment}
              onDeleteCourseEnrollment={handleAdminDeleteCourseEnrollment}
              subscriptions={subscriptions}
              onApproveSubscription={handleAdminApproveSubscription}
              onForceValidateSubscription={handleAdminForceValidateSubscription}
              onRejectSubscription={handleAdminRejectSubscription}
              projects={adminProjects}
              onUpdateProject={handleAdminUpdateProject}
              onAddProject={handleAdminAddProject}
              registeredInvestors={registeredInvestors}
              onUpdateInvestorStatus={handleAdminUpdateInvestorStatus}
              walletsByEmail={walletsByEmail}
              onAdjustWallet={handleAdminAdjustWallet}
              transactions={transactions}
              emails={emails}
              customOrders={customOrders}
              onUpdateCustomOrderStatus={handleUpdateCustomOrderStatus}
              onDeleteCustomOrder={handleDeleteCustomOrder}
              appNotifications={appNotifications}
              onAddNotification={handleAddNotification}
              isInvestorChatOpen={isInvestorChatOpen}
              onToggleInvestorChat={handleToggleInvestorChat}
              investorMessages={investorMessages}
              onSendAdminMessage={handleSendAdminMessage}
              onPublishInvestorAnnouncement={handlePublishInvestorAnnouncement}
              auditLogs={auditLogs}
              onAddAuditLog={handleAddAuditLog}
              onRevertAuditAction={handleRevertAuditAction}
              onRelaunchAuditAction={handleRelaunchAuditAction}
              isMaintenanceMode={isMaintenanceMode}
              onToggleMaintenanceMode={handleToggleMaintenanceMode}
              isInvestmentsOpen={isInvestmentsOpen}
              onToggleInvestmentsOpen={handleToggleInvestmentsOpen}
              onDistributeProfits={handleDistributeProfits}
              customGroups={customGroups}
              onAddCustomGroup={handleAddCustomGroup}
              domainGroups={domainGroups}
              onAddGroup={handleAdminAddGroup}
              onDeleteGroup={handleAdminDeleteGroup}
              onDeleteAuditLog={handleAdminDeleteAuditLog}
              onClearAuditLogs={handleAdminClearAuditLogs}
              onTotalReset={handleAdminTotalReset}
              investorActivities={adminInvestorActivities}
              onAddInvestorActivity={handleAdminAddActivity}
              onDeleteInvestorActivity={handleAdminDeleteActivity}
              investorDocuments={adminInvestorDocuments}
              onAddInvestorDocument={handleAdminAddDocument}
              onDeleteInvestorDocument={handleAdminDeleteDocument}
              fundRequests={fundRequests}
              onConfirmFundRequest={handleConfirmFundRequest}
              onRejectFundRequest={handleRejectFundRequest}
              onSetFundRequestProcessing={handleSetFundRequestProcessing}
              profitDistributions={profitDistributions}
              onDeleteInvestor={handleAdminDeleteInvestor}
              onCreateInvestor={handleAdminCreateInvestor}
              onUpdateInvestor={handleAdminUpdateInvestor}
              onResetInvestorPassword={handleAdminResetInvestorPassword}
              onUpdateInvestorSubscription={handleAdminUpdateInvestorSubscription}
              onDeleteSubscription={handleAdminDeleteSubscription}
              onDeleteFundRequest={handleAdminDeleteFundRequest}
              onDeleteProject={handleAdminDeleteProject}
              onDeleteProfitDistribution={handleAdminDeleteProfitDistribution}
              onDeleteInvestorMessage={handleAdminDeleteInvestorMessage}
              onClearInvestorMessages={handleAdminClearInvestorMessages}
              onPurgeTestData={handleAdminPurgeTestData}
              marketplaceBoutiques={adminBoutiques}
              onSaveBoutique={handleAdminSaveBoutique}
              onDeleteBoutique={handleAdminDeleteBoutique}
              onUpdateBoutiqueFlag={handleUpdateBoutiqueFlag}
              onUpdateBoutiqueLogo={handleUpdateBoutiqueLogo}
              onArchiveRestored={() => {
                invalidateCatalogCache();
                setAdminArchiveRefreshNonce((n) => n + 1);
              }}
              onRefreshAdminSession={async () => {
                try {
                  const res = await fetch('/api/auth/verify', {
                    method: 'POST',
                    cache: 'no-store',
                    credentials: 'same-origin',
                    headers: buildAdminAuthHeaders({
                      'Content-Type': 'application/json'
                    }),
                    body: JSON.stringify({})
                  });
                  const data = await res.json().catch(() => null);
                  if (res.ok && data?.valid && data?.user) {
                    if (typeof data.token === 'string' && data.token.trim()) {
                      setAdminSessionToken(data.token);
                    }
                    setCurrentAdminRole(data.user.role);
                    setCurrentAdminName(data.user.name);
                    setCurrentAdminPermissions(
                      resolveAdminPermissions(data.user.role, data.user.permissions)
                    );
                    setAdminAuthError(null);
                    setIsAdminAuthModalOpen(false);
                    return true;
                  }
                } catch {
                  // Fallback to opening login modal below
                }
                setAdminAuthError(
                  'Votre session administrateur a expiré. Reconnectez-vous pour continuer.'
                );
                setIsAdminAuthModalOpen(true);
                return false;
              }}
              onExitAdmin={handleAdminLogout}
            />
          </ErrorBoundary>
        )}

        {/* FOOTER PUBLIC ENTIÈREMENT DÉNUÉ DE TOUT INDICE ADMINISTRATEUR ET MASQUÉ EN CONSOLE ADMIN */}
        {!isAdminView && (
          <footer className="mt-12 pt-6 border-t border-[#E6DEC8] text-center space-y-2">
            <BusinessInfoSection businessProfile={businessProfile} />
            <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-500">
              <span>© 2026 ELECTRO-MEN • Écosystème Industriel &amp; Finance Panafricaine</span>
              <span>•</span>
              <span>Ouagadougou, Burkina Faso</span>
            </div>
          </footer>
        )}
      </main>
        </Suspense>
      </ErrorBoundary>
      )}

      {/* Bottom Sticky Navigation for Users (Hidden in Admin, Maintenance, or 404 blocks) */}
      {!isAdminView && !isMaintenanceMode && !retiredRouteBlocked && (
        <Navigation
          currentTab={currentTab}
          isAuthenticated={Boolean(currentProfile)}
          investmentsOpen={areInvestmentsAvailable}
          onChangeTab={setCurrentTab}
        />
      )}

      {/* Slide-in & Modal Dialogs */}
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        items={cartItems}
        activeCatalog={
          currentTab === 'boutique_informatique'
            ? 'informatique'
            : currentTab === 'boutique_electrotechnique'
            ? 'electrotechnique'
            : currentTab === 'boutique_electronique'
            ? 'electronique'
            : 'global'
        }
        clientDefaultName={currentProfile?.name || ''}
        clientDefaultPhone={currentProfile?.phone || ''}
        clientDefaultEmail={currentProfile?.email || ''}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveItem}
        onClearCart={handleClearCart}
      />

      <CreateAccountModal
        isOpen={isCreateAccountOpen && !isSessionAuthenticated}
        isAuthenticated={isSessionAuthenticated}
        onClose={() => setIsCreateAccountOpen(false)}
        onRedirectAuthenticated={() => {
          setIsCreateAccountOpen(false);
          setCurrentTab(currentAdminRole ? 'admin' : currentProfile ? 'profil' : 'accueil');
        }}
        onAccountCreated={(newProfile) => {
          setCurrentProfile(newProfile);
          setIsCreateAccountOpen(false);
        }}
      />

      <SearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        products={storefrontProducts}
        courses={courses}
        projects={projects}
        onSelectProduct={(prod) => setSelectedProduct(prod)}
        onSelectCourse={handleSelectCourse}
        onSelectProject={handleSelectProject}
        onNavigateToShop={(domain) => {
          setIsSearchOpen(false);
          setCurrentTab(domain === 'electrotechnique' ? 'boutique_electrotechnique' : 'boutique_electronique');
        }}
      />


      <VideoPlayerModal
        isOpen={isVideoOpen}
        onClose={() => setIsVideoOpen(false)}
        onOpenPdf={(pdfUrl) => {
          const safe = sanitizeSafeNavigationUrl(pdfUrl);
          if (safe) {
            setActivePdfModal({
              url: safe,
              title: activeVideoModal.courseTitle || 'Support de Cours (PDF)'
            });
          }
        }}
        videoUrl={activeVideoModal.videoUrl}
        courseTitle={activeVideoModal.courseTitle}
        moduleTitle={activeVideoModal.moduleTitle}
        duration={activeVideoModal.duration}
        syllabus={activeVideoModal.syllabus}
        pdfUrl={activeVideoModal.pdfUrl}
      />

      <DatasheetModal
        isOpen={Boolean(activePdfModal)}
        onClose={() => setActivePdfModal(null)}
        pdfUrl={activePdfModal?.url}
        title={activePdfModal?.title}
      />

      <CertificateModal
        isOpen={isCertOpen}
        onClose={() => setIsCertOpen(false)}
        investorName={currentProfile?.name || 'Investisseur ELECTRO-MEN'}
      />

      {/* Legal Contract Personalized to current investor */}
      <ContractModal
        isOpen={isContractOpen}
        onClose={() => setIsContractOpen(false)}
        investorData={
          currentProfile
            ? (() => {
                const emailLower = (currentProfile.email || '').toLowerCase();
                const investorSubs = subscriptions.filter(
                  (subscription) => subscription.investorEmail.toLowerCase() === emailLower
                );
                const latestSub = investorSubs[0];
                const matchedOp = latestSub
                  ? projects.find((p) => p.id === latestSub.operationId)
                  : projects.find((p) => p.isPublished !== false);
                return {
                  name: currentProfile.name || '',
                  email: currentProfile.email || '',
                  phone: currentProfile.phone || '',
                  shares: currentWallet.sharesCount || 0,
                  total: investorSubs.reduce((total, subscription) => total + subscription.totalAmount, 0),
                  id: currentProfile.id || '',
                  operationTitle: matchedOp?.title,
                  yieldLabel: matchedOp?.yield,
                  clauseDigest: matchedOp?.clauseDigest
                };
              })()
            : undefined
        }
      />

      <ProductDetailModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
      />

      {/* Investor Cash Wallet: Deposit & Withdrawal (Strictly Personal) */}
      <WalletModal
        isOpen={isWalletOpen}
        onClose={() => setIsWalletOpen(false)}
        wallet={currentWallet}
        transactions={transactions}
        fundRequests={fundRequests}
        projects={projects}
        boutiques={adminBoutiques}
        onSubmitFundRequest={handleSubmitFundRequest}
        defaultAction={walletDefaultAction}
        investorName={currentProfile?.name || ''}
        investorPhone={currentProfile?.phone || ''}
        investorEmail={currentProfile?.email || ''}
        investorId={currentProfile?.id || ''}
        investorShortCode={
          currentProfile?.id
            ? formatInvestorShortCode(currentProfile.id, currentProfile.shortCode)
            : undefined
        }
      />

      {/* Share Subscription Password Verification & Payment Modal */}
      <SharePaymentModal
        isOpen={isPaymentOpen}
        onClose={() => {
          setIsPaymentOpen(false);
          setActivePaymentSubId(null);
        }}
        subscription={subscriptions.find((s) => s.id === activePaymentSubId) || null}
        wallet={currentWallet}
        onExecutePayment={handleExecutePayment}
        onOpenEmailInbox={() => {
          setIsPaymentOpen(false);
          setIsEmailsOpen(true);
        }}
      />

      {/* Simulated Email Inbox for Password Credentials - Personal to Current Investor */}
      <EmailViewerModal
        isOpen={isEmailsOpen}
        onClose={() => setIsEmailsOpen(false)}
        emails={personalEmails}
        currentInvestorEmail={currentProfile?.email || ''}
        onOpenPaymentForSubscription={(subId) => {
          setIsEmailsOpen(false);
          handleOpenPayment(subId);
        }}
      />

      <CourseEnrollmentModal
        isOpen={Boolean(enrollingCourse)}
        course={enrollingCourse}
        existingEnrollment={
          enrollingCourse
            ? userCourseEnrollments.find(
                (e) =>
                  e.courseId === enrollingCourse.id &&
                  (e.status === 'Confirmé' || e.status === 'En attente')
              ) || null
            : null
        }
        onClose={() => setEnrollingCourse(null)}
        currentProfile={currentProfile}
        walletBalance={currentWallet.balance}
        onEnrollmentCreated={handleCourseEnrollmentCreated}
        onRefreshEnrollments={refreshUserCourseEnrollments}
      />

      {/* ÉCRAN DE MAINTENANCE TECHNIQUE (SI ACTIVÉ PAR L'ADMINISTRATEUR) */}
      {isMaintenanceMode && currentTab !== 'admin' && !retiredRouteBlocked && (
        <div className="fixed inset-0 z-50 bg-slate-900 text-white flex flex-col items-center justify-center p-6 text-center animate-fadeIn">
          <div className="max-w-md w-full bg-slate-950 p-6 sm:p-8 rounded-3xl border-2 border-amber-500 shadow-2xl space-y-5">
            <div
              className="w-16 h-16 rounded-2xl bg-amber-500/20 text-amber-400 mx-auto flex items-center justify-center border border-amber-400/40 shadow-inner select-none cursor-default"
              onDoubleClick={() => setIsAdminAuthModalOpen(true)}
              title=""
            >
              <span className="material-symbols-outlined text-4xl animate-spin">build</span>
            </div>

            <div className="space-y-2 select-none">
              <h1
                className="font-syne text-2xl font-black uppercase text-white tracking-wide cursor-default"
                onDoubleClick={() => setIsAdminAuthModalOpen(true)}
              >
                ELECTRO-MEN
              </h1>
              <div className="inline-block px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 font-bold text-xs uppercase tracking-wider border border-amber-400/30">
                Site en Maintenance Technique
              </div>
              <p className="text-xs text-slate-300 pt-2 leading-relaxed">
                Notre plateforme est momentanément en veille pour des travaux d'optimisation et de calibrage des systèmes industriels.
                Nous serons de retour très prochainement.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 text-left space-y-2 text-xs">
              <div className="text-[11px] font-bold text-amber-400 uppercase">
                Lignes Directes d'Assistance :
              </div>
              <div className="flex items-center justify-between text-slate-200">
                <span>Siège Social :</span>
                <span className="font-bold">Ouagadougou, Burkina Faso</span>
              </div>
              <div className="flex items-center justify-between text-slate-200">
                <span>Composants Électroniques :</span>
                <span className="font-bold text-[#25D366]">+226 65 48 47 38</span>
              </div>
              <div className="flex items-center justify-between text-slate-200">
                <span>Électrotechnique &amp; Puissance :</span>
                <span className="font-bold text-[#25D366]">+226 07 31 57 34</span>
              </div>
            </div>

            <a
              href="https://wa.me/22665484738?text=Bonjour%20ELECTRO-MEN%2C%20je%20souhaite%20contacter%20le%20service%20technique%20pendant%20la%20maintenance."
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3 px-4 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg"
            >
              <span className="material-symbols-outlined text-base">chat</span>
              <span>Contacter la Direction sur WhatsApp</span>
            </a>
          </div>
        </div>
      )}

      {/* MODAL AUTHENTIFICATION ADMINISTRATEUR MULTI-UTILISATEURS */}
      {isAdminAuthModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-md bg-white border border-[#E5D29A] rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#EFE6C9]">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center">
                  <span className="material-symbols-outlined text-lg">admin_panel_settings</span>
                </span>
                <h3 className="text-[15px] font-bold text-slate-900">
                  {currentTab === 'admin' ? 'Reconnexion Administrateur' : 'Accès Console Administrateur'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAdminAuthModalOpen(false);
                  setAdminAuthError(null);
                }}
                className="w-7 h-7 rounded-lg bg-slate-100 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            </div>

            <p className="text-xs text-slate-600">
              {currentTab === 'admin'
                ? 'Votre brouillon en cours reste conservé à l’écran. Reconnectez-vous pour enregistrer vos modifications.'
                : 'Console sécurisée réservée au propriétaire et aux collaborateurs administrateurs autorisés.'}
            </p>

            {needsAdminSetup ? (
              <form onSubmit={handleInitialAdminSetup} className="space-y-3 text-xs">
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium">
                  Aucun compte Super-Administrateur n’est encore configuré sur ce serveur. Définissez votre accès principal ci-dessous (verrouillé après création).
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-700 font-bold block">
                    Email du Super-Administrateur :
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="votre-email@exemple.com"
                    value={adminEmailInput}
                    onChange={(e) => setAdminEmailInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-xs text-slate-900 focus:border-red-500 outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-700 font-bold block">
                    Mot de Passe Super-Administrateur (8 car. min.) :
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={128}
                      placeholder="Choisissez un mot de passe solide..."
                      value={adminPassInput}
                      onChange={(e) => setAdminPassInput(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 pr-10 text-xs text-slate-900 focus:border-red-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword((visible) => !visible)}
                      aria-label={showAdminPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                      aria-pressed={showAdminPassword}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-800"
                    >
                      <span className="material-symbols-outlined text-base">
                        {showAdminPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-700 font-bold block">
                    Confirmer le Mot de Passe :
                  </label>
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={128}
                    placeholder="Confirmez le mot de passe..."
                    value={adminSetupConfirmPass}
                    onChange={(e) => setAdminSetupConfirmPass(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-xs text-slate-900 focus:border-red-500 outline-none"
                  />
                </div>

                {adminAuthError && (
                  <div className="p-2 rounded bg-red-50 border border-red-300 text-red-700 text-[11px] text-center font-semibold animate-shake">
                    {adminAuthError}
                  </div>
                )}

                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAdminAuthModalOpen(false);
                      setAdminAuthError(null);
                    }}
                    className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-200"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={adminLoginLoading}
                    className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs uppercase tracking-wider cursor-pointer shadow-lg active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-sm">admin_panel_settings</span>
                    <span>{adminLoginLoading ? 'Enregistrement...' : 'Activer Console'}</span>
                  </button>
                </div>
              </form>
            ) : (
            <>
            {/* Onglets de Connexion */}
            <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold gap-1">
              <button
                type="button"
                onClick={() => {
                  setAdminLoginMode('credentials');
                  setAdminAuthError(null);
                }}
                className={`flex-1 py-1.5 rounded-lg text-center transition-colors cursor-pointer ${
                  adminLoginMode === 'credentials'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Identifiants Administrateur
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdminLoginMode('pin');
                  setAdminAuthError(null);
                }}
                className={`flex-1 py-1.5 rounded-lg text-center transition-colors cursor-pointer ${
                  adminLoginMode === 'pin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Code Maître
              </button>
            </div>

            <form onSubmit={handleAdminLogin} className="space-y-3 text-xs">
              {adminLoginMode === 'credentials' ? (
                <>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-700 font-bold block">
                      Adresse Email Administrateur :
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="email-administrateur@exemple.com"
                      value={adminEmailInput}
                      onChange={(e) => setAdminEmailInput(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-xs text-slate-900 focus:border-red-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-700 font-bold block">
                      Mot de Passe Personnel Administrateur :
                    </label>
                    <div className="relative">
                      <input
                        type={showAdminPassword ? 'text' : 'password'}
                        required
                        placeholder="Votre mot de passe confidentiel..."
                        value={adminPassInput}
                        onChange={(e) => setAdminPassInput(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 pr-10 text-xs text-slate-900 focus:border-red-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPassword((visible) => !visible)}
                        aria-label={showAdminPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                        aria-pressed={showAdminPassword}
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-800"
                      >
                        <span className="material-symbols-outlined text-base">
                          {showAdminPassword ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-1">
                  <label className="text-[11px] text-[#8A6304] font-bold block">
                    Accès maître (code maître seul)
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminPin ? 'text' : 'password'}
                      autoFocus
                      required
                      placeholder="Saisir le code maître..."
                      value={adminPinInput}
                      onChange={(e) => setAdminPinInput(e.target.value)}
                      className="w-full bg-slate-50 border border-red-300 rounded-lg p-2.5 px-10 text-center font-mono text-base tracking-widest text-slate-900 focus:border-red-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPin((visible) => !visible)}
                      aria-label={showAdminPin ? 'Masquer le code maître' : 'Afficher le code maître'}
                      aria-pressed={showAdminPin}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-800"
                    >
                      <span className="material-symbols-outlined text-base">
                        {showAdminPin ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {adminAuthError && (
                <div className="p-2 rounded bg-red-50 border border-red-300 text-red-700 text-[11px] text-center font-semibold animate-shake">
                  {adminAuthError}
                </div>
              )}

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAdminAuthModalOpen(false);
                    setAdminAuthError(null);
                  }}
                  className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-200"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={adminLoginLoading}
                  className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs uppercase tracking-wider cursor-pointer shadow-lg active:scale-95 flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-sm">lock_open</span>
                  <span>{adminLoginLoading ? 'Vérification...' : 'Débloquer Console'}</span>
                </button>
              </div>
            </form>
            </>
            )}
          </div>
        </div>
      )}

      {/* Notification Center Modal (WhatsApp-style) */}
      <NotificationCenterModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        notifications={appNotifications}
        onMarkAsRead={handleMarkNotificationAsRead}
        onMarkAllAsRead={handleMarkAllNotificationsAsRead}
        onSelectNotification={(notif) => {
          setIsNotificationsOpen(false);
          if (notif.actionTab) {
            setCurrentTab(notif.actionTab as TabType);
          }
          if (notif.actionProductId) {
            const found = products.find((p) => p.id === notif.actionProductId);
            if (found) setSelectedProduct(found);
          }
        }}
      />

      {syncToast && (
        <div
          role={syncToast.kind === 'error' ? 'alert' : 'status'}
          aria-live={syncToast.kind === 'error' ? 'assertive' : 'polite'}
          className={`fixed inset-x-3 bottom-20 sm:inset-x-auto sm:bottom-4 sm:right-4 z-[9999] sm:w-full sm:max-w-lg max-h-[55vh] overflow-y-auto rounded-xl border px-4 py-3 text-xs shadow-2xl backdrop-blur-md ${
            syncToast.kind === 'success'
              ? 'border-[#D4AF37]/45 bg-[#111318]/95 text-slate-50'
              : syncToast.kind === 'error'
              ? 'border-red-500/80 bg-[#2A0E0E]/95 text-red-50'
              : 'border-amber-400/60 bg-[#241B08]/95 text-amber-50'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <span
              className={`material-symbols-outlined mt-0.5 text-base shrink-0 ${
                syncToast.kind === 'success'
                  ? 'text-emerald-400'
                  : syncToast.kind === 'error'
                  ? 'text-red-400'
                  : 'text-amber-400'
              }`}
            >
              {syncToast.kind === 'success'
                ? 'check_circle'
                : syncToast.kind === 'error'
                ? 'error'
                : 'warning'}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              {(syncToast.action || syncToast.target || syncToast.code) && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-bold uppercase tracking-wider opacity-90">
                  {syncToast.action && <span>{syncToast.action}</span>}
                  {syncToast.target && <span className="font-mono">· {syncToast.target}</span>}
                  {syncToast.code && (
                    <span className="px-1.5 py-0.5 rounded bg-black/30 font-mono text-[10px]">
                      {syncToast.code}
                    </span>
                  )}
                </div>
              )}
              <p className="leading-relaxed break-words whitespace-pre-wrap">{syncToast.message}</p>
            </div>
            <button
              type="button"
              onClick={() => setSyncToast(null)}
              aria-label={
                syncToast.kind === 'success'
                  ? 'Fermer la confirmation'
                  : 'Fermer le diagnostic d’erreur'
              }
              className="ml-1 shrink-0 rounded-md p-0.5 transition hover:bg-white/15 hover:text-white cursor-pointer"
            >
              <span className="material-symbols-outlined text-base">close</span>
            </button>
          </div>
        </div>
      )}
      <PWAInstallBanner hidden={currentTab === 'admin'} />
    </div>
  );
}
