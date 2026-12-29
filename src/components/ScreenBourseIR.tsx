import React, { useState, useEffect } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  MailCheck,
  Send,
  ShieldCheck,
  UserPlus
} from 'lucide-react';
import {
  InvestmentProject,
  InvestorProfile,
  InvestorActivity,
  InvestorDocument,
  InvestorClauseAcceptance,
  MarketplaceBoutique,
  hasActiveAvailableInvestmentOffer
} from '../data/mockData.ts';
import { cleanWhatsAppDigits } from '../utils/whatsapp.ts';
import {
  INVESTOR_PASSWORD_ERROR,
  INVESTOR_PASSWORD_HINT,
  normalizePasswordInput,
  sanitizeSafeNavigationUrl,
  validatePersonData,
  validateStrictEmail,
  validateStrongPassword
} from '../utils/validation.ts';
import { downloadClausePdf } from '../utils/clausePdf.ts';
import { InvestorPasswordInput } from './InvestorPasswordInput.tsx';
import { CustomOrderModal } from './CustomOrderModal.tsx';
import { InvestorSignatureSpace } from './investor/InvestorSignatureSpace.tsx';
import type {
  InvestorContactPayload,
  InvestorExitReferencePayload,
  InvestorOperationSummary,
  InvestorPasswordChangePayload,
  InvestorSharePurchasePayload,
  InvestorSpaceTab,
  InvestorSubscriptionEntry
} from './investor/types.ts';

export type InvestorStatus = 'demande_non_soumise' | 'en_attente' | 'approuve' | 'refuse' | 'suspendu' | 'bloque';

export type BoutiqueSector = 'Électronique' | 'Électrotechnique' | 'Informatique';

export interface ShareAllocation {
  id: string;
  sector: BoutiqueSector;
  operationId: string;
  operationTitle: string;
  shares: number;
  amount: number;
  updatedAt?: string;
}

export interface RegisteredInvestor {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  phone: string;
  email: string;
  status: InvestorStatus;
  statusReason?: string;
  statusUpdatedAt?: string;
  createdAt: string;
  totalInvested: number;
  sharesCount: number;
  dividendsEarned: number;
  walletBalance?: number;
  hasPasswordConfigured?: boolean;
  passwordAlgorithm?: string;
  passwordUpdatedAt?: string;
  shareAllocations?: ShareAllocation[];
  whatsapp?: string;
  city?: string;
  country?: string;
  exitReference?: InvestorExitReferencePayload;
  shortCode?: string;
  avatarUrl?: string;
}

export interface InvestorMessage {
  id: string;
  senderName: string;
  senderPhone?: string;
  senderRole?: 'admin' | 'investor';
  text: string;
  timestamp: string;
  isOfficial?: boolean;
  replyToId?: string;
}

interface InvestorSubscriptionHistory {
  id: string;
  investorId?: string;
  investorName?: string;
  investorEmail?: string;
  investorPhone?: string;
  operationId?: string;
  operationTitle?: string;
  offerId?: string;
  offerTitle?: string;
  shares: number;
  sharePrice?: number;
  totalAmount: number;
  status: string;
  requestedAt: string;
  approvedAt?: string;
  paidAt?: string;
  paymentMethod?: string;
}

interface ScreenBourseIRProps {
  currentProfile?: InvestorProfile | null;
  isAdminAuthenticated?: boolean;
  onInvestorSessionChange?: (investor: InvestorProfile | null) => void;
  onOpenPdfContract: (investorData: { name: string; phone: string; shares: number; total: number; id: string }) => void;
  onGoTab: (tab: any) => void;
  onRequestSubscription: (data: {
    id?: string;
    name: string;
    email: string;
    phone: string;
    shares: number;
    total: number;
    operationId?: string;
    operationTitle?: string;
  }) => string;
  onOpenPayment: (subId: string) => void;
  onOpenWallet: (action?: 'depot' | 'retrait' | 'history') => void;
  onOpenEmailInbox: () => void;
  // External synchronized messaging
  messages?: InvestorMessage[];
  onSendMessage?: (
    text: string,
    senderName: string,
    isOfficial?: boolean
  ) => void | Promise<void>;
  isMessagingOpen?: boolean;
  investmentsOpen?: boolean;
  projects?: InvestmentProject[];
  activities?: InvestorActivity[];
  documents?: InvestorDocument[];
  initialSectionRequest?: {
    section: 'operations' | 'dashboard' | 'activities' | 'messages';
    nonce: number;
  };
  allowUnauthenticatedOnRoute?: boolean;
  walletBalance?: number;
  availableWithdrawalBalance?: number;
  boutiques?: MarketplaceBoutique[];
  onSaveContact?: (payload: InvestorContactPayload) => Promise<{ ok: boolean; error?: string; message?: string }>;
  onSubmitExitReference?: (
    payload: InvestorExitReferencePayload
  ) => Promise<{
    ok: boolean;
    referenceCode?: string;
    exitReference?: InvestorExitReferencePayload;
    error?: string;
    message?: string;
  }>;
}

const investorFailedLoginByEmailCache = new Map<string, number>();
let investorSessionFailedLoginsCache = 0;

export const ScreenBourseIR: React.FC<ScreenBourseIRProps> = ({
  currentProfile,
  isAdminAuthenticated = false,
  onInvestorSessionChange,
  onOpenPdfContract,
  onGoTab,
  onRequestSubscription,
  onOpenPayment,
  onOpenWallet,
  onOpenEmailInbox,
  messages: externalMessages,
  onSendMessage: externalOnSendMessage,
  isMessagingOpen = true,
  investmentsOpen = true,
  projects = [],
  activities = [],
  documents = [],
  initialSectionRequest,
  allowUnauthenticatedOnRoute = false,
  walletBalance = 0,
  availableWithdrawalBalance,
  boutiques = [],
  onSaveContact,
  onSubmitExitReference
}) => {
  const [isPdfRulesModalOpen, setIsPdfRulesModalOpen] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);

  // Active view among the 4 structured buttons
  const [activeSection, setActiveSection] = useState<'operations' | 'dashboard' | 'activities' | 'messages'>(
    initialSectionRequest?.section || 'operations'
  );

  useEffect(() => {
    if (initialSectionRequest?.section) {
      setActiveSection(initialSectionRequest.section === 'dashboard' ? 'dashboard' : 'operations');
    }
  }, [initialSectionRequest?.nonce]);

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot_password'>('login');
  const [isCustomOrderOpen, setIsCustomOrderOpen] = useState(false);

  const [showLegalModal, setShowLegalModal] = useState<'cgu' | 'privacy' | null>(null);

  // Registration Form State (no username, real name & prenom validation)
  const [regLastName, setRegLastName] = useState('');
  const [regFirstName, setRegFirstName] = useState('');
  const [regEmail, setRegEmail] = useState(currentProfile?.email || '');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [regPasswordError, setRegPasswordError] = useState<string | null>(null);
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regDuplicateEmail, setRegDuplicateEmail] = useState(false);

  // Login Form State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginPasswordError, setLoginPasswordError] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginSuccessBanner, setLoginSuccessBanner] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [failedLoginByEmail, setFailedLoginByEmail] = useState<Record<string, number>>(() =>
    Object.fromEntries(investorFailedLoginByEmailCache.entries())
  );
  const [sessionFailedLogins, setSessionFailedLogins] = useState<number>(() => investorSessionFailedLoginsCache);

  // 3-Step Forgot Password OTP State (resetToken kept strictly in React state memory)
  const [forgotStep, setForgotStep] = useState<'email' | 'otp' | 'new_password'>('email');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotResetToken, setForgotResetToken] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [forgotNewPasswordError, setForgotNewPasswordError] = useState<string | null>(null);
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotInfo, setForgotInfo] = useState<string | null>(null);
  const [forgotResendCooldown, setForgotResendCooldown] = useState(0);
  const forgotRequestAbortRef = React.useRef<AbortController | null>(null);

  const [activeInvestor, setActiveInvestor] = useState<RegisteredInvestor | null>(null);
  const [subscriptionHistory, setSubscriptionHistory] = useState<InvestorSubscriptionHistory[]>([]);
  const [subscriptionHistoryLoading, setSubscriptionHistoryLoading] = useState(false);
  const [subscriptionHistoryError, setSubscriptionHistoryError] = useState<string | null>(null);
  const [clauseAcceptances, setClauseAcceptances] = useState<InvestorClauseAcceptance[]>([]);
  const [clauseModalTarget, setClauseModalTarget] = useState<{ opId: string; offerId?: string } | null>(null);
  const [clauseCheckboxChecked, setClauseCheckboxChecked] = useState(false);
  const [clauseSubmitting, setClauseSubmitting] = useState(false);
  const [clauseError, setClauseError] = useState<string | null>(null);
  const [clauseDownloadedNotice, setClauseDownloadedNotice] = useState(false);
  const [unlockedOperationId, setUnlockedOperationId] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changeNewPasswordError, setChangeNewPasswordError] = useState<string | null>(null);
  const [passwordChangeError, setPasswordChangeError] = useState<string | null>(null);
  const [passwordChangeMessage, setPasswordChangeMessage] = useState<string | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const rememberInvestorAccount = () => {
    try {
      localStorage.setItem('electromen_investor_account_seen', 'true');
    } catch {
      // The server session remains authoritative when local storage is unavailable.
    }
  };

  const clearTemporaryResetFlowState = (options?: {
    keepLoginEmail?: string;
    loginBanner?: string | null;
  }) => {
    if (forgotRequestAbortRef.current) {
      forgotRequestAbortRef.current.abort();
      forgotRequestAbortRef.current = null;
    }
    setForgotLoading(false);
    setForgotStep('email');
    setForgotEmail('');
    setForgotOtp('');
    setForgotResetToken('');
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setForgotNewPasswordError(null);
    setForgotError(null);
    setForgotInfo(null);
    setForgotResendCooldown(0);
    setLoginEmail(options?.keepLoginEmail ?? '');
    setLoginPassword('');
    setLoginError(null);
    setLoginPasswordError(null);
    setLoginSuccessBanner(options?.loginBanner ?? null);
    setAuthMode('login');

    try {
      const tempResetKeys = [
        'otpStep',
        'resetEmail',
        'resetToken',
        'electromen_otp_step',
        'electromen_reset_email',
        'electromen_forgot_step'
      ];
      for (const key of tempResetKeys) {
        window.sessionStorage?.removeItem(key);
        window.localStorage?.removeItem(key);
      }
    } catch {
      // Ignore storage access restrictions
    }
  };

  const replaceHistoryCleanAfterReset = (nextTab: 'profil' | 'bourse' = 'profil') => {
    try {
      const url = new URL(window.location.href);
      const resetParams = [
        'otp',
        'code',
        'token',
        'resetToken',
        'resetEmail',
        'otpStep',
        'forgot',
        'reset',
        'mode',
        'step'
      ];
      for (const param of resetParams) {
        url.searchParams.delete(param);
      }
      if (url.searchParams.has('tab')) {
        url.searchParams.set('tab', nextTab);
      }
      if (url.hash && /otp|reset|forgot/i.test(url.hash)) {
        url.hash = '';
      }
      const cleanUrl = `${url.pathname}${url.search}${url.hash}` || '/';
      window.history.replaceState(
        { ...(window.history.state || {}), resetCompleted: true, tab: nextTab },
        '',
        cleanUrl
      );
    } catch {
      // Ignore history API restrictions
    }
  };

  const purgeInvestorLocalSession = (emailToPurge?: string, options?: { keepAuthMode?: boolean }) => {
    const emailKey = (emailToPurge ?? activeInvestor?.email ?? currentProfile?.email ?? '').trim().toLowerCase();
    setIsLoggedIn(false);
    setActiveInvestor(null);
    setSubscriptionHistory([]);
    setClauseAcceptances([]);
    setUnlockedOperationId(null);
    setClauseModalTarget(null);
    setLoginError(null);
    if (!options?.keepAuthMode) {
      setAuthMode('login');
    }
    try {
      const keysToRemove = [
        'electromen_current_profile',
        'electromen_investor_account_seen',
        'electromen_investor_session',
        'electromen_auth_token',
        'electromen_registered_investors',
        'otpStep',
        'resetEmail',
        'resetToken',
        'electromen_otp_step',
        'electromen_reset_email',
        'electromen_forgot_step'
      ];
      for (const key of keysToRemove) {
        window.localStorage?.removeItem(key);
        window.sessionStorage?.removeItem(key);
      }
      if (emailKey) {
        const walletsRaw = window.localStorage?.getItem('electromen_wallets_by_email');
        if (walletsRaw) {
          const parsed = JSON.parse(walletsRaw) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object' && emailKey in parsed) {
            delete parsed[emailKey];
            window.localStorage?.setItem('electromen_wallets_by_email', JSON.stringify(parsed));
          }
        }
        const sessionToRemove: string[] = [];
        for (let i = 0; i < window.sessionStorage.length; i += 1) {
          const k = window.sessionStorage.key(i);
          if (k && k.toLowerCase().includes(emailKey)) sessionToRemove.push(k);
        }
        for (const k of sessionToRemove) window.sessionStorage.removeItem(k);
      }
    } catch {
      // Ignore storage access restrictions
    }
    onInvestorSessionChange?.(null);
  };

  useEffect(() => {
    let isMounted = true;
    const revalidateSession = (isInitial: boolean) => {
      fetch('/api/investor/me', {
        credentials: 'same-origin',
        cache: 'no-store'
      })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!isMounted) return;
          if (res.ok && data.success && data.investor) {
            setActiveInvestor(data.investor);
            setIsLoggedIn(true);
            clearTemporaryResetFlowState();
            replaceHistoryCleanAfterReset('bourse');
            onInvestorSessionChange?.({
              id: data.investor.id,
              shortCode: data.investor.shortCode,
              name: data.investor.name,
              email: data.investor.email,
              phone: data.investor.phone,
              isVerified: Boolean(data.investor.isVerified),
              registeredDate: data.investor.createdAt || ''
            });
            rememberInvestorAccount();
          } else if (res.status === 401 || res.status === 404) {
            purgeInvestorLocalSession(undefined, { keepAuthMode: true });
          } else if (isInitial) {
            setActiveInvestor(null);
            setIsLoggedIn(false);
          }
        })
        .catch(() => {
          if (!isMounted || !isInitial) return;
          setActiveInvestor(null);
          setIsLoggedIn(false);
        })
        .finally(() => {
          if (isMounted && isInitial) setSessionChecked(true);
        });
    };

    revalidateSession(true);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        revalidateSession(false);
      }
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        revalidateSession(false);
      }
    };
    const handleFocus = () => {
      revalidateSession(false);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('focus', handleFocus);

    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  const hasExistingSession = Boolean((isLoggedIn && activeInvestor) || currentProfile || isAdminAuthenticated);

  useEffect(() => {
    const hasInvestorSession = Boolean(isLoggedIn && activeInvestor);
    if (hasInvestorSession && authMode === 'register') {
      setAuthMode('login');
      setRegError(null);
      setRegDuplicateEmail(false);
    }
    if (
      hasInvestorSession &&
      (authMode === 'forgot_password' ||
        forgotStep !== 'email' ||
        forgotOtp !== '' ||
        forgotResetToken !== '' ||
        forgotEmail !== '')
    ) {
      clearTemporaryResetFlowState();
      replaceHistoryCleanAfterReset('profil');
    }
  }, [isLoggedIn, activeInvestor, authMode, forgotStep, forgotOtp, forgotResetToken, forgotEmail]);

  useEffect(() => {
    if (!sessionChecked) return;
    console.info('[ROUTE-TRACE] ScreenBourseIR auth', {
      sessionChecked,
      isLoggedIn,
      hasActiveInvestor: Boolean(activeInvestor),
      hasExistingSession,
      allowUnauthenticatedOnRoute,
      investmentsOpen,
      projectsCount: projects.length
    });
    if ((!isLoggedIn || !activeInvestor) && hasExistingSession && !allowUnauthenticatedOnRoute) {
      clearTemporaryResetFlowState();
      replaceHistoryCleanAfterReset('profil');
      onGoTab(currentProfile ? 'profil' : isAdminAuthenticated ? 'admin' : 'profil');
    }
  }, [
    sessionChecked,
    isLoggedIn,
    activeInvestor,
    hasExistingSession,
    allowUnauthenticatedOnRoute,
    investmentsOpen,
    projects.length,
    currentProfile,
    isAdminAuthenticated,
    onGoTab
  ]);

  useEffect(() => {
    if (forgotResendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setForgotResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [forgotResendCooldown]);

  useEffect(() => {
    if (!isLoggedIn || !activeInvestor) {
      setSubscriptionHistory([]);
      setSubscriptionHistoryError(null);
      setSubscriptionHistoryLoading(false);
      setClauseAcceptances([]);
      setUnlockedOperationId(null);
      setClauseModalTarget(null);
      return;
    }

    let isActive = true;
    const loadSubscriptions = (showLoading: boolean) => {
      if (showLoading) setSubscriptionHistoryLoading(true);
      setSubscriptionHistoryError(null);
      fetch('/api/investor/subscriptions', { credentials: 'same-origin', cache: 'no-store' })
        .then(async (response) => {
          const data = await response.json() as {
            success?: boolean;
            error?: string;
            subscriptions?: InvestorSubscriptionHistory[];
          };
          if (!response.ok || !data.success || !Array.isArray(data.subscriptions)) {
            throw new Error(data.error || 'Impossible de charger votre historique de souscriptions.');
          }
          if (isActive) setSubscriptionHistory(data.subscriptions);
        })
        .catch((error: unknown) => {
          if (!isActive) return;
          setSubscriptionHistoryError(error instanceof Error ? error.message : 'Le chargement de votre historique a échoué.');
        })
        .finally(() => {
          if (isActive && showLoading) setSubscriptionHistoryLoading(false);
        });
    };

    loadSubscriptions(true);

    fetch('/api/investor/clause-acceptances', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json() as { success?: boolean; acceptances?: InvestorClauseAcceptance[] };
        if (isActive && data.success && Array.isArray(data.acceptances)) {
          setClauseAcceptances(data.acceptances);
        }
      })
      .catch(() => {});

    const handleSubRefresh = () => {
      if (document.visibilityState === 'visible') {
        loadSubscriptions(false);
      }
    };
    const isVercelHost =
      typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');
    let subEventSource: EventSource | null = null;
    if (!isVercelHost && typeof EventSource !== 'undefined') {
      subEventSource = new EventSource('/api/events/stream');
      subEventSource.addEventListener('DATA_CHANGED', (event) => {
        try {
          const parsed = JSON.parse((event as MessageEvent).data);
          if (['subscriptions', 'investors', 'operations', 'profits', 'fund-requests'].includes(parsed?.resource)) {
            loadSubscriptions(false);
          }
        } catch {
          loadSubscriptions(false);
        }
      });
    }
    window.addEventListener('focus', handleSubRefresh);
    document.addEventListener('visibilitychange', handleSubRefresh);

    return () => {
      isActive = false;
      subEventSource?.close();
      window.removeEventListener('focus', handleSubRefresh);
      document.removeEventListener('visibilitychange', handleSubRefresh);
    };
  }, [isLoggedIn, activeInvestor?.id]);

  // Real-time polling + SSE + focus sync of investor account & balances from server API
  useEffect(() => {
    if (!isLoggedIn || !activeInvestor) return;

    let isMounted = true;
    const checkLiveStatus = async () => {
      try {
        const queryId = activeInvestor.id || activeInvestor.email;
        if (!queryId) return;
        const res = await fetch(`/api/investor/status/${encodeURIComponent(queryId)}`, { cache: 'no-store' });
        if ((res.status === 401 || res.status === 404) && isMounted) {
          purgeInvestorLocalSession(activeInvestor.email);
          return;
        }
        if (res.ok && isMounted) {
          const data = await res.json();
          if (data.success && data.investor) {
            const serverInv = data.investor;
            setActiveInvestor((prev) => {
              if (!prev) return null;
              const serverAllocations = Array.isArray(serverInv.shareAllocations) ? serverInv.shareAllocations : [];
              const prevAllocations = Array.isArray(prev.shareAllocations) ? prev.shareAllocations : [];
              if (
                prev.status !== serverInv.status ||
                prev.sharesCount !== serverInv.sharesCount ||
                prev.totalInvested !== serverInv.totalInvested ||
                prev.dividendsEarned !== serverInv.dividendsEarned ||
                prev.walletBalance !== serverInv.walletBalance ||
                prev.avatarUrl !== serverInv.avatarUrl ||
                prev.shortCode !== serverInv.shortCode ||
                prev.whatsapp !== serverInv.whatsapp ||
                prev.city !== serverInv.city ||
                prev.country !== serverInv.country ||
                JSON.stringify(prev.exitReference || null) !== JSON.stringify(serverInv.exitReference || null) ||
                JSON.stringify(prevAllocations) !== JSON.stringify(serverAllocations)
              ) {
                return {
                  ...prev,
                  ...serverInv,
                  totalInvested: Number(serverInv.totalInvested ?? 0),
                  sharesCount: Number(serverInv.sharesCount ?? 0),
                  dividendsEarned: Number(serverInv.dividendsEarned ?? 0),
                  walletBalance: Number(serverInv.walletBalance ?? 0),
                  shareAllocations: serverAllocations
                };
              }
              return prev;
            });
          }
        }
      } catch {}
    };

    checkLiveStatus();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkLiveStatus();
      }
    }, 3000);

    const isVercelHost =
      typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');
    let eventSource: EventSource | null = null;
    if (!isVercelHost && typeof EventSource !== 'undefined') {
      eventSource = new EventSource('/api/events/stream');
      eventSource.addEventListener('DATA_CHANGED', (event) => {
        try {
          const parsed = JSON.parse((event as MessageEvent).data);
          if (['investors', 'profits', 'subscriptions', 'fund-requests', 'operations'].includes(parsed?.resource)) {
            void checkLiveStatus();
          }
        } catch {
          void checkLiveStatus();
        }
      });
    }

    const handleLiveFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkLiveStatus();
      }
    };
    window.addEventListener('focus', handleLiveFocus);
    document.addEventListener('visibilitychange', handleLiveFocus);

    return () => {
      isMounted = false;
      clearInterval(interval);
      eventSource?.close();
      window.removeEventListener('focus', handleLiveFocus);
      document.removeEventListener('visibilitychange', handleLiveFocus);
    };
  }, [isLoggedIn, activeInvestor?.id, activeInvestor?.email]);

  // Participation in funding operation
  const [selectedShares, setSelectedShares] = useState<number>(4);
  const [selectedOperationId, setSelectedOperationId] = useState<string>('');
  const [selectedOfferId, setSelectedOfferId] = useState<string>('');
  const [selectedInvestmentBoutique, setSelectedInvestmentBoutique] = useState<'all' | BoutiqueSector>('all');
  const [submittingSub, setSubmittingSub] = useState(false);
  const [subSuccess, setSubSuccess] = useState<string | null>(null);

  // Community Chat Messages (text-only)
  const [localMessages, setLocalMessages] = useState<InvestorMessage[]>([]);

  const activeMessages = externalMessages || localMessages;
  const [newMessageText, setNewMessageText] = useState('');
  const [isSendingMessage, setIsSendingMessage] = useState(false);

  // Handle Investor Registration
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    setRegPasswordError(null);
    setRegDuplicateEmail(false);

    if (isLoggedIn && activeInvestor) {
      try {
        const sessionCheckRes = await fetch('/api/investor/me', {
          credentials: 'same-origin',
          cache: 'no-store'
        });
        if (sessionCheckRes.status === 401 || sessionCheckRes.status === 404) {
          purgeInvestorLocalSession(activeInvestor.email, { keepAuthMode: true });
        } else if (sessionCheckRes.ok) {
          const sessionCheckData = await sessionCheckRes.json().catch(() => ({}));
          if (sessionCheckData?.success && sessionCheckData?.investor) {
            setRegError('Vous êtes déjà connecté(e) à votre compte investisseur.');
            return;
          }
          purgeInvestorLocalSession(activeInvestor.email, { keepAuthMode: true });
        }
      } catch {
        // Proceed to server registration if preflight cannot confirm an active session
      }
    }

    const validation = validatePersonData({
      lastName: regLastName,
      firstName: regFirstName,
      email: regEmail,
      phone: '',
      allowEmptyPhone: true
    });

    if (!validation.isValid) {
      setRegError(validation.error || 'Veuillez saisir des informations réelles et vérifiables.');
      return;
    }

    const emailCheck = validateStrictEmail(regEmail);
    if (!emailCheck.isValid) {
      setRegError(emailCheck.error || 'Veuillez saisir une adresse e-mail réelle et valide.');
      return;
    }

    const normalizedPassword = normalizePasswordInput(regPassword);
    const normalizedPasswordConfirm = normalizePasswordInput(regPasswordConfirm);

    const passwordCheck = validateStrongPassword(normalizedPassword, {
      email: regEmail,
      firstName: regFirstName,
      lastName: regLastName
    });
    if (!passwordCheck.isValid) {
      const msg = passwordCheck.error || INVESTOR_PASSWORD_ERROR;
      setRegPasswordError(msg);
      setRegError(msg);
      return;
    }

    if (normalizedPassword !== normalizedPasswordConfirm) {
      setRegError('La confirmation du mot de passe ne correspond pas.');
      return;
    }

    const normalizedEmail = regEmail.trim().toLowerCase();
    setRegDuplicateEmail(false);
    setRegLoading(true);

    try {
      const res = await fetch('/api/investor/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lastName: regLastName.trim(),
          firstName: regFirstName.trim(),
          email: normalizedEmail,
          phone: '',
          password: normalizedPassword,
          termsAccepted: true
        })
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.success || !data.investor) {
        if (res.status === 403 && data.alreadyAuthenticated) {
          try {
            const meRes = await fetch('/api/investor/me', { credentials: 'same-origin', cache: 'no-store' });
            if (meRes.status === 401 || meRes.status === 404) {
              purgeInvestorLocalSession(normalizedEmail, { keepAuthMode: true });
              setRegError('Votre ancienne session expirée vient d’être effacée. Cliquez à nouveau sur « Créer un compte ».');
              return;
            }
          } catch {}
          setRegError(
            data.error ||
              'Une session est déjà active dans ce navigateur. Déconnectez-vous avant de créer un nouveau compte.'
          );
          return;
        }
        if (res.status === 409 || data.duplicateEmail) {
          setRegDuplicateEmail(true);
          setRegError(data.error || 'Un compte existe déjà avec cette adresse e-mail. Veuillez vous connecter.');
        } else {
          setRegError(data.error || 'La création du compte a échoué. Vérifiez vos informations et réessayez.');
        }
        return;
      }

      const investor: RegisteredInvestor = {
        ...data.investor,
        status: data.investor.status || 'en_attente',
        createdAt: data.investor.createdAt || new Date().toLocaleDateString('fr-FR'),
        totalInvested: data.investor.totalInvested || 0,
        sharesCount: data.investor.sharesCount || 0,
        dividendsEarned: data.investor.dividendsEarned || 0
      };
      setActiveInvestor(investor);
      setIsLoggedIn(true);
      setActiveSection('dashboard');
      setAuthMode('login');
      onInvestorSessionChange?.({
        id: investor.id,
        shortCode: investor.shortCode,
        name: investor.name,
        email: investor.email,
        phone: investor.phone,
        isVerified: Boolean(data.investor.isVerified),
        registeredDate: investor.createdAt
      });
      rememberInvestorAccount();
      setRegPassword('');
      setRegPasswordConfirm('');
    } catch {
      setRegError('Le serveur est momentanément indisponible. Votre compte n’a pas été créé, veuillez réessayer.');
    } finally {
      setRegLoading(false);
    }
  };

  const normalizedLoginEmail = loginEmail.trim().toLowerCase();
  const currentLoginFailureCount = normalizedLoginEmail
    ? Math.max(failedLoginByEmail[normalizedLoginEmail] ?? 0, sessionFailedLogins >= 2 ? sessionFailedLogins : 0)
    : sessionFailedLogins;
  const canShowForgotPassword = currentLoginFailureCount >= 2;

  const resetLoginFailureCount = (targetEmail?: string) => {
    const cleanTarget = (targetEmail ?? '').trim().toLowerCase();
    investorSessionFailedLoginsCache = 0;
    setSessionFailedLogins(0);
    if (cleanTarget) {
      investorFailedLoginByEmailCache.delete(cleanTarget);
      setFailedLoginByEmail((prev) => {
        if (!(cleanTarget in prev)) return prev;
        const next = { ...prev };
        delete next[cleanTarget];
        return next;
      });
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginSuccessBanner(null);
    setLoginPasswordError(null);

    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLoginError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (!loginPassword.trim()) {
      setLoginPasswordError('Veuillez saisir votre mot de passe.');
      return;
    }

    setLoginLoading(true);

    try {
      const res = await fetch('/api/investor/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password: loginPassword.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.investor) {
        if (res.status === 401 || res.status === 429) {
          const nextSessionCount = investorSessionFailedLoginsCache + 1;
          investorSessionFailedLoginsCache = nextSessionCount;
          setSessionFailedLogins(nextSessionCount);

          const serverFailures = typeof data.failedAttempts === 'number' ? data.failedAttempts : 0;
          const prevForEmail = investorFailedLoginByEmailCache.get(cleanEmail) ?? 0;
          const nextForEmail = res.status === 429 ? Math.max(prevForEmail + 1, 2) : Math.max(prevForEmail + 1, serverFailures);
          investorFailedLoginByEmailCache.set(cleanEmail, nextForEmail);
          setFailedLoginByEmail((prev) => ({
            ...prev,
            [cleanEmail]: nextForEmail
          }));
        }
        setLoginError(data.error || 'Adresse e-mail ou mot de passe incorrect.');
        return;
      }
      resetLoginFailureCount(cleanEmail);
      setActiveInvestor(data.investor);
      setIsLoggedIn(true);
      setLoginPassword('');
      setLoginPasswordError(null);
      onInvestorSessionChange?.({
        id: data.investor.id,
        shortCode: data.investor.shortCode,
        name: data.investor.name,
        email: data.investor.email,
        phone: data.investor.phone,
        isVerified: Boolean(data.investor.isVerified),
        registeredDate: data.investor.createdAt || ''
      });
      rememberInvestorAccount();
    } catch {
      setLoginError('La connexion est momentanément indisponible. Veuillez réessayer.');
    } finally {
      setLoginLoading(false);
    }
  };

  const cancelPendingForgotRequest = () => {
    if (forgotRequestAbortRef.current) {
      forgotRequestAbortRef.current.abort();
      forgotRequestAbortRef.current = null;
    }
    setForgotLoading(false);
  };

  const openForgotPasswordFlow = () => {
    cancelPendingForgotRequest();
    setAuthMode('forgot_password');
    setForgotStep('email');
    setForgotEmail(loginEmail.trim());
    setForgotOtp('');
    setForgotResetToken('');
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setForgotNewPasswordError(null);
    setForgotError(null);
    setForgotInfo(null);
    setLoginError(null);
    setLoginSuccessBanner(null);
  };

  const submitForgotRequestOtp = async (isResend = false) => {
    const cleanEmail = forgotEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setForgotError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (forgotRequestAbortRef.current) {
      forgotRequestAbortRef.current.abort();
    }
    setForgotError(null);
    setForgotInfo('Envoi en cours...');
    setForgotLoading(true);
    const controller = new AbortController();
    forgotRequestAbortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12000);
    try {
      const res = await fetch('/api/investor/password-reset/request', {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0) {
          setForgotResendCooldown(data.retryAfterSeconds);
        }
        setForgotInfo(null);
        setForgotError(data.error || 'Impossible d’envoyer le code de réinitialisation.');
        return;
      }
      setForgotEmail(cleanEmail);
      setForgotInfo(
        data.message ||
          'Si un compte investisseur est associé à cette adresse e-mail, un code à 6 chiffres vient d’être envoyé.'
      );
      if (!isResend) {
        setForgotOtp('');
      }
      setForgotStep('otp');
      setForgotResendCooldown(45);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setForgotInfo(null);
        if (timedOut) {
          setForgotError('L’envoi prend plus de temps que prévu. Veuillez réessayer dans un instant.');
        }
      } else {
        setForgotInfo(null);
        setForgotError('Le serveur est momentanément indisponible. Veuillez réessayer.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (forgotRequestAbortRef.current === controller) {
        forgotRequestAbortRef.current = null;
      }
      setForgotLoading(false);
    }
  };

  const handleForgotRequestOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitForgotRequestOtp(false);
  };

  const handleForgotVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = forgotEmail.trim().toLowerCase();
    const cleanCode = forgotOtp.replace(/\D/g, '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setForgotError('Saisissez le code à 6 chiffres reçu par e-mail.');
      return;
    }
    setForgotError(null);
    setForgotLoading(true);
    try {
      const res = await fetch('/api/investor/password-reset/verify-otp', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, code: cleanCode })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || typeof data.resetToken !== 'string') {
        setForgotError(data.error || 'Code de vérification invalide ou expiré.');
        return;
      }
      setForgotResetToken(data.resetToken);
      setForgotOtp('');
      setForgotInfo(data.message || 'Code vérifié. Définissez votre nouveau mot de passe.');
      setForgotStep('new_password');
    } catch {
      setForgotError('Impossible de vérifier le code pour le moment. Veuillez réessayer.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleForgotConfirmPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    setForgotNewPasswordError(null);
    const cleanEmail = forgotEmail.trim().toLowerCase();
    const normalizedNewPassword = normalizePasswordInput(forgotNewPassword);
    const normalizedConfirmPassword = normalizePasswordInput(forgotConfirmPassword);
    const strengthCheck = validateStrongPassword(normalizedNewPassword, { email: cleanEmail });
    if (!strengthCheck.isValid) {
      const msg = strengthCheck.error || INVESTOR_PASSWORD_ERROR;
      setForgotNewPasswordError(msg);
      setForgotError(msg);
      return;
    }
    if (normalizedNewPassword !== normalizedConfirmPassword) {
      setForgotError('La confirmation du mot de passe ne correspond pas.');
      return;
    }
    if (!forgotResetToken) {
      setForgotError('Session de réinitialisation expirée. Veuillez recommencer.');
      setForgotStep('email');
      return;
    }
    setForgotLoading(true);
    try {
      const res = await fetch('/api/investor/password-reset/confirm', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          resetToken: forgotResetToken,
          newPassword: normalizedNewPassword,
          confirmPassword: normalizedConfirmPassword
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setForgotError(data.error || 'La réinitialisation du mot de passe a échoué.');
        return;
      }
      resetLoginFailureCount(cleanEmail);
      clearTemporaryResetFlowState();
      if (data.investor) {
        setActiveInvestor(data.investor);
        setIsLoggedIn(true);
        onInvestorSessionChange?.({
          id: data.investor.id,
          shortCode: data.investor.shortCode,
          name: data.investor.name,
          email: data.investor.email,
          phone: data.investor.phone,
          isVerified: Boolean(data.investor.isVerified),
          registeredDate: data.investor.createdAt || ''
        });
        rememberInvestorAccount();
        replaceHistoryCleanAfterReset('profil');
        onGoTab('profil');
      } else {
        replaceHistoryCleanAfterReset('bourse');
        setLoginEmail(cleanEmail);
        setLoginSuccessBanner(
          data.message || 'Votre mot de passe a été réinitialisé avec succès.'
        );
      }
    } catch {
      setForgotError('Impossible d’enregistrer le nouveau mot de passe pour le moment.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordChangeError(null);
    setPasswordChangeMessage(null);
    setChangeNewPasswordError(null);
    const normalizedNewPassword = normalizePasswordInput(newPassword);
    const normalizedConfirmPassword = normalizePasswordInput(confirmNewPassword);
    const passwordCheck = validateStrongPassword(normalizedNewPassword, {
      email: activeInvestor?.email,
      firstName: activeInvestor?.firstName,
      lastName: activeInvestor?.lastName
    });
    if (!passwordCheck.isValid) {
      const msg = passwordCheck.error || INVESTOR_PASSWORD_ERROR;
      setChangeNewPasswordError(msg);
      setPasswordChangeError(msg);
      return;
    }
    if (normalizedNewPassword !== normalizedConfirmPassword) {
      setPasswordChangeError('La confirmation du nouveau mot de passe ne correspond pas.');
      return;
    }
    setIsChangingPassword(true);
    try {
      const response = await fetch('/api/investor/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword: normalizedNewPassword })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Le changement de mot de passe a échoué.');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setChangeNewPasswordError(null);
      setPasswordChangeMessage(result.message || 'Votre mot de passe a été modifié.');
    } catch (error) {
      setPasswordChangeError(error instanceof Error ? error.message : 'Le changement de mot de passe a échoué.');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleLogout = async () => {
    try {
      const res = await fetch('/api/investor/logout', {
        method: 'POST',
        credentials: 'same-origin'
      });
      if (!res.ok) throw new Error('logout failed');
      setIsLoggedIn(false);
      setActiveInvestor(null);
      setClauseAcceptances([]);
      setClauseModalTarget(null);
      setUnlockedOperationId(null);
      setAuthMode('login');
      setLoginEmail('');
      setLoginPassword('');
      setLoginError(null);
      onInvestorSessionChange?.(null);
    } catch {
      window.alert('La déconnexion n’a pas pu être confirmée. Veuillez réessayer.');
    }
  };

  // Handle funding subscription (requiert compte approuvé, clause validée & sélection opération + offre)
  const handleParticipate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingSub) return;
    if (!isLoggedIn || !activeInvestor) {
      alert("Accès refusé : Vous devez impérativement créer un compte investisseur avant d'accéder à l'achat de parts.");
      return;
    }
    if (activeInvestor.status !== 'approuve') {
      alert(`Accès restreint : Votre compte investisseur est actuellement "${activeInvestor.status === 'en_attente' ? 'en cours de validation administrative' : activeInvestor.status}". L'achat de parts sera débloqué dès l'approbation formelle de votre compte par l'administrateur.`);
      return;
    }
    const currentOpId = selectedOperationId || operationsList[0]?.id;
    if (!currentOpId) {
      alert("Veuillez sélectionner l'opération ou l'offre de financement souhaitée.");
      return;
    }
    const currentAcceptance = selectedOp ? getAcceptanceForOperation(selectedOp) : undefined;
    if (!currentAcceptance || unlockedOperationId !== currentOpId) {
      openClauseStep(currentOpId, selectedOffer?.id || selectedOfferId);
      return;
    }
    if (!selectedSharePrice || selectedShares > remainingShares) {
      alert('Le prix ou le nombre de parts disponibles pour cette opération est invalide.');
      return;
    }

    const currentInv = activeInvestor;
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `sub-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
        : `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    setSubmittingSub(true);
    let createdSubscription: InvestorSubscriptionHistory | undefined;

    try {
      const response = await fetch('/api/investor/subscribe-shares', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify({
          idempotencyKey,
          investorId: currentInv.id,
          operationId: currentOpId,
          offerId: selectedOffer?.id || selectedOfferId || 'standard',
          sharesCount: selectedShares,
          amount: selectedShares * selectedSharePrice
        })
      });
      const result = await response.json() as {
        success?: boolean;
        error?: string;
        clauseRequired?: boolean;
        subscription?: InvestorSubscriptionHistory;
      };
      if (!response.ok || !result.success) {
        if (response.status === 403 && result.clauseRequired) {
          setUnlockedOperationId(null);
          openClauseStep(currentOpId, selectedOffer?.id || selectedOfferId);
          return;
        }
        alert(result.error || 'La souscription a échoué. Veuillez réessayer.');
        return;
      }
      if (!result.subscription || typeof result.subscription.id !== 'string') {
        alert('Le serveur n’a pas renvoyé la souscription enregistrée. Veuillez actualiser votre espace.');
        return;
      }
      createdSubscription = result.subscription;
    } catch {
      alert('Le serveur est momentanément indisponible. Votre souscription n’a pas été enregistrée.');
      return;
    } finally {
      setSubmittingSub(false);
    }

    if (createdSubscription) {
      const newSubscription = createdSubscription;
      setSubscriptionHistory((previous) => [
        newSubscription,
        ...previous.filter((item) => item.id !== newSubscription.id)
      ]);
      const generatedId = onRequestSubscription({
        id: newSubscription.id,
        name: currentInv.name,
        email: currentInv.email,
        phone: currentInv.phone,
        shares: newSubscription.shares || selectedShares,
        total: newSubscription.totalAmount || (selectedShares * selectedSharePrice),
        operationId: newSubscription.operationId || currentOpId,
        operationTitle: newSubscription.operationTitle || selectedOp?.title
      });
      setSubSuccess(generatedId);
    }
  };


  // Handle Chat Message
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessageText.trim() || !activeInvestor || isSendingMessage) return;
    if (!isMessagingOpen) {
      alert('La messagerie est actuellement fermée par l’administrateur.');
      return;
    }

    const cleanText = newMessageText.trim();
    if (externalOnSendMessage) {
      setIsSendingMessage(true);
      try {
        await externalOnSendMessage(cleanText, activeInvestor.name, false);
        setNewMessageText('');
      } finally {
        setIsSendingMessage(false);
      }
    } else {
      const newMsg: InvestorMessage = {
        id: `msg-${Date.now()}`,
        senderName: activeInvestor.name,
        senderPhone: activeInvestor.phone,
        text: cleanText,
        timestamp: 'À l’instant'
      };
      setLocalMessages((prev) => [...prev, newMsg]);
      setNewMessageText('');
    }
  };

  const getSectorContact = (categoryStr: string, sectorStr?: string) => {
    const s = `${sectorStr || ''} ${categoryStr || ''}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const domain: 'electronique' | 'electrotechnique' | 'informatique' =
      s.includes('puissance') || s.includes('electrotech')
        ? 'electrotechnique'
        : s.includes('info')
        ? 'informatique'
        : 'electronique';
    const name =
      domain === 'electrotechnique'
        ? 'Électrotechnique'
        : domain === 'informatique'
        ? 'Informatique'
        : 'Électronique';
    const matched = boutiques.find((b) => {
      if (b.category === domain) return true;
      const bNorm = `${b.categoryLabel || ''} ${b.name || ''}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      if (domain === 'electrotechnique') return bNorm.includes('electrotech') || bNorm.includes('puissance');
      if (domain === 'informatique') return bNorm.includes('info');
      return bNorm.includes('electronique');
    });
    const rawValue = (matched?.whatsapp || matched?.phone || '').trim();
    const digits = cleanWhatsAppDigits(rawValue);
    return {
      number: digits.length >= 8 ? rawValue : '',
      display: digits.length >= 8 ? rawValue : 'Non configuré',
      raw: digits.length >= 8 ? digits : '',
      name
    };
  };

  // List of funding operations: purely dynamic from admin published projects (empty when none open)
  const operationsList = React.useMemo(() => {
    if (projects && projects.length > 0) {
      const published = projects.filter((p) => p.isPublished !== false && p.offerStatus !== 'Brouillon');
      return published.map((p) => {
        const targetAmount = Number(p.targetAmount || 0);
        const collectedAmount = Number(p.collectedAmount || 0);
        const computedPercent =
          typeof p.percent === 'number' && Number.isFinite(p.percent)
            ? Math.min(100, Math.max(0, Math.round(p.percent)))
            : targetAmount > 0
            ? Math.min(100, Math.round((collectedAmount / targetAmount) * 100))
            : 0;
        const normalizedOffers =
          p.offers && p.offers.length > 0
            ? p.offers
            : [
                {
                  id: `off-${p.id}-std`,
                  title: `Offre Principale - ${p.title}`,
                  description: 'Souscription standard aux dividendes d’exploitation.',
                  sharePrice: p.sharePrice ?? 0,
                  minShares: 1,
                  maxShares: 1000,
                  status: 'Ouverte' as const,
                  contractClauseText: p.contractClauseText || '',
                  contractClausePdfUrl: p.contractClausePdfUrl || '',
                  contractClausePdfName: p.contractClausePdfName || ''
                }
              ];
        const minShares = Math.max(1, Number(normalizedOffers[0]?.minShares || 1));

        return {
          id: p.id,
          title: p.title,
          category: p.category,
          yieldAnnual: p.yield || '',
          status: p.duration ? `Cycle ${p.cycleNumber || 1} • ${p.duration}` : 'En cours',
          duration: p.duration || '',
          distribution: p.distribution || '',
          risk: p.risk || '',
          targetAmount,
          collectedAmount,
          percent: computedPercent,
          minShares,
          description: p.description,
          offerStatus: p.offerStatus || (p.status === 'completed' ? 'Fermé' : 'Ouvert'),
          sector: (p.sector || (p.category.toLowerCase().includes('électrotechnique') ? 'Électrotechnique' : p.category.toLowerCase().includes('informatique') ? 'Informatique' : 'Électronique')) as BoutiqueSector,
          objective: p.objective || p.description,
          conditions: p.conditions || 'Conditions officielles définies pour chaque opération.',
          contractClauseText: p.contractClauseText || p.offers?.[0]?.contractClauseText || '',
          contractClausePdfUrl: p.contractClausePdfUrl || p.offers?.[0]?.contractClausePdfUrl || '',
          contractClausePdfName: p.contractClausePdfName || p.offers?.[0]?.contractClausePdfName || '',
          contractClauseUpdatedAt: p.contractClauseUpdatedAt,
          clauseDigest: p.clauseDigest,
          sharePrice: p.sharePrice ?? p.offers?.[0]?.sharePrice ?? 0,
          availableShares: p.availableShares ?? 0,
          subscribedShares: p.subscribedShares ?? 0,
          offers: normalizedOffers
        };
      });
    }
    return [];
  }, [projects]);

  const activeOpenBoutiques = React.useMemo(() => {
    const sectors = new Set<BoutiqueSector>();
    operationsList.forEach((op) => {
      if (op.offerStatus === 'Ouvert') {
        sectors.add(op.sector);
      }
    });
    return Array.from(sectors);
  }, [operationsList]);

  React.useEffect(() => {
    if (selectedInvestmentBoutique !== 'all' && !activeOpenBoutiques.includes(selectedInvestmentBoutique)) {
      setSelectedInvestmentBoutique('all');
    }
  }, [activeOpenBoutiques, selectedInvestmentBoutique]);

  const filteredOperationsList = React.useMemo(() => {
    if (selectedInvestmentBoutique === 'all') return operationsList;
    return operationsList.filter((op) => op.sector === selectedInvestmentBoutique && op.offerStatus === 'Ouvert');
  }, [operationsList, selectedInvestmentBoutique]);

  const selectedOp = operationsList.find((o) => o.id === selectedOperationId) || operationsList[0] || null;
  const currentOffers = selectedOp?.offers || [];
  const selectedOffer = currentOffers.find((off) => off.id === selectedOfferId) || currentOffers[0] || null;
  const selectedSharePrice = Number(selectedOp?.sharePrice ?? selectedOffer?.sharePrice ?? 0);
  const remainingShares = Math.max(0, (selectedOp?.availableShares || 0) - (selectedOp?.subscribedShares || 0));
  const hasOpenOffers = Boolean(investmentsOpen) && hasActiveAvailableInvestmentOffer(projects);

  const getAcceptanceForOperation = (op?: (typeof operationsList)[number] | null): InvestorClauseAcceptance | undefined => {
    if (!op) return undefined;
    return clauseAcceptances.find(
      (entry) =>
        entry.operationId === op.id &&
        (!op.clauseDigest || entry.clauseDigest === op.clauseDigest)
    );
  };

  const openClauseStep = (opId: string, offerId?: string) => {
    const targetOp = operationsList.find((o) => o.id === opId);
    setSelectedOperationId(opId);
    if (offerId) {
      setSelectedOfferId(offerId);
    } else if (targetOp?.offers && targetOp.offers.length > 0) {
      setSelectedOfferId(targetOp.offers[0].id);
    }
    setClauseCheckboxChecked(false);
    setClauseError(null);
    setClauseDownloadedNotice(false);
    setClauseModalTarget({ opId, offerId: offerId || targetOp?.offers?.[0]?.id });
  };

  const handleAcceptClauseAndContinue = async () => {
    if (!clauseModalTarget) return;
    if (!clauseCheckboxChecked) {
      setClauseError("Vous devez cocher la case d'acceptation avant de continuer.");
      return;
    }
    setClauseSubmitting(true);
    setClauseError(null);
    try {
      const res = await fetch('/api/investor/clause-acceptances', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operationId: clauseModalTarget.opId,
          offerId: clauseModalTarget.offerId,
          accepted: true
        })
      });
      const data = await res.json().catch(() => ({})) as {
        success?: boolean;
        error?: string;
        acceptance?: InvestorClauseAcceptance;
      };
      if (!res.ok || !data.success || !data.acceptance) {
        setClauseError(data.error || "Impossible d'enregistrer votre acceptation pour le moment.");
        return;
      }
      const saved = data.acceptance;
      setClauseAcceptances((prev) => [
        saved,
        ...prev.filter((item) => !(item.operationId === saved.operationId && item.clauseDigest === saved.clauseDigest))
      ]);
      const targetOpId = clauseModalTarget.opId;
      setClauseModalTarget(null);
      setUnlockedOperationId(targetOpId);
      setTimeout(() => {
        const target = document.getElementById('investment-action-section');
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 60);
    } catch {
      setClauseError("Erreur réseau lors de l'enregistrement de votre acceptation. Veuillez réessayer.");
    } finally {
      setClauseSubmitting(false);
    }
  };

  const dashboardStats = React.useMemo(() => {
    const totalInvested = Number(activeInvestor?.totalInvested || 0);
    const sharesCount = Number(activeInvestor?.sharesCount || 0);
    const dividendsEarned = Number(activeInvestor?.dividendsEarned || 0);
    const allocations = Array.isArray(activeInvestor?.shareAllocations)
      ? activeInvestor.shareAllocations
      : [];

    const enrichedAllocations = allocations.map((alloc) => {
      const matchedOp = projects.find(
        (p) =>
          (alloc.operationId && p.id === alloc.operationId) ||
          (alloc.operationTitle && p.title.toLowerCase() === alloc.operationTitle.toLowerCase())
      );
      const opTotalShares = matchedOp
        ? Math.max(Number(matchedOp.availableShares || 0), Number(alloc.shares || 0))
        : 0;
      const sharePct =
        opTotalShares > 0 ? Math.min(100, (Number(alloc.shares || 0) / opTotalShares) * 100) : null;
      return { ...alloc, sharePct, opTotalShares };
    });

    const allocatedTotalPool = enrichedAllocations.reduce(
      (sum, item) => sum + (item.opTotalShares > 0 ? item.opTotalShares : 0),
      0
    );
    const allocatedSharesSum = enrichedAllocations.reduce(
      (sum, item) => sum + (item.opTotalShares > 0 ? Number(item.shares || 0) : 0),
      0
    );
    const fallbackTotalShares = projects.reduce(
      (sum, p) => sum + Math.max(0, Number(p.availableShares || 0)),
      0
    );

    let globalOwnershipPct: number | null = null;
    if (allocatedTotalPool > 0 && allocatedSharesSum > 0) {
      globalOwnershipPct = Math.min(100, (allocatedSharesSum / allocatedTotalPool) * 100);
    } else if (fallbackTotalShares > 0 && sharesCount > 0) {
      globalOwnershipPct = Math.min(100, (sharesCount / fallbackTotalShares) * 100);
    }

    const realizedYieldPct =
      totalInvested > 0 && dividendsEarned > 0
        ? (dividendsEarned / totalInvested) * 100
        : null;

    return {
      totalInvested,
      sharesCount,
      dividendsEarned,
      enrichedAllocations,
      globalOwnershipPct,
      realizedYieldPct
    };
  }, [activeInvestor, projects]);

  const pendingSubscriptions = React.useMemo(
    () =>
      subscriptionHistory.filter(
        (sub) => sub.status !== 'paid_and_issued' && sub.status !== 'rejected'
      ),
    [subscriptionHistory]
  );

  const pendingSharesCount = React.useMemo(
    () => pendingSubscriptions.reduce((sum, sub) => sum + Math.max(0, Number(sub.shares || 0)), 0),
    [pendingSubscriptions]
  );

  const pendingAmountTotal = React.useMemo(
    () => pendingSubscriptions.reduce((sum, sub) => sum + Math.max(0, Number(sub.totalAmount || 0)), 0),
    [pendingSubscriptions]
  );

  const hasActiveInvestment =
    dashboardStats.totalInvested > 0 ||
    dashboardStats.sharesCount > 0 ||
    subscriptionHistory.some((sub) => sub.status === 'paid_and_issued');

  const hasAnyPortfolioActivity = hasActiveInvestment || pendingSubscriptions.length > 0;

  const availableBalanceDisplay = Number(
    typeof availableWithdrawalBalance === 'number' && Number.isFinite(availableWithdrawalBalance)
      ? availableWithdrawalBalance
      : walletBalance || 0
  );

  const upcomingDividendHint = React.useMemo(() => {
    const matchedIds = new Set<string>([
      ...dashboardStats.enrichedAllocations.map((a) => a.operationId).filter(Boolean),
      ...pendingSubscriptions.map((s) => s.operationId || '').filter(Boolean)
    ]);
    for (const op of operationsList) {
      if (matchedIds.has(op.id)) {
        const label = [op.yieldAnnual, op.distribution].filter(Boolean).join(' · ');
        if (label) return label;
      }
    }
    return 'Selon résultats du cycle';
  }, [dashboardStats.enrichedAllocations, pendingSubscriptions, operationsList]);

  return (
    <div
      className={
        isLoggedIn && activeInvestor
          ? 'pb-12 pt-2 px-1 sm:px-2 animate-fadeIn'
          : 'pb-12 animate-fadeIn text-[#0f172a]'
      }
    >
      {/* =========================================================================
          SI L'INVESTISSEUR N'EST PAS CONNECTÉ :
          UNE SEULE CARTE BLANCHE ÉPURÉE SANS EN-TÊTE NI DOUBLE BORDURE
          ========================================================================= */}
      {!isLoggedIn || !activeInvestor ? (
        <div className="pt-4 sm:pt-8 pb-10 px-3 sm:px-4 space-y-5">
          <div className="max-w-[440px] mx-auto text-center space-y-2.5">
            <h1 className="font-syne text-2xl sm:text-[30px] font-bold tracking-tight text-slate-900 leading-tight pt-1">
              Espace <span className="text-[#B88B14]">Investissement</span>
            </h1>
            <div className="h-[2px] w-14 mx-auto rounded-full bg-gradient-to-r from-[#C99B23] via-[#F3D06B] to-[#D4AF37]" aria-hidden="true" />
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed max-w-[380px] mx-auto">
              Connectez-vous ou créez votre compte personnel pour accéder à votre dossier ELECTRO-MEN.
            </p>
          </div>

          <section id="investor-auth-card" className="max-w-[440px] mx-auto bg-white rounded-2xl border border-[#E6D59D] shadow-[0_14px_38px_rgba(15,23,42,0.06)] overflow-hidden">
            {/* Barre d'onglets en haut de la carte */}
            <div
              role="tablist"
              aria-label="Authentification investisseur"
              className="grid grid-cols-2 border-b border-slate-200 bg-white"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'login' || authMode === 'forgot_password'}
                onClick={() => {
                  cancelPendingForgotRequest();
                  setAuthMode('login');
                  setLoginError(null);
                  setRegError(null);
                  setForgotError(null);
                }}
                className={`relative h-[52px] px-4 text-[14px] whitespace-nowrap transition-colors cursor-pointer active:scale-100 focus-visible:outline-[#b8860b] ${
                  authMode === 'login' || authMode === 'forgot_password'
                    ? 'text-[#9a720e] font-bold'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                <span>Se connecter</span>
                {(authMode === 'login' || authMode === 'forgot_password') && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 inset-x-0 h-[3px] bg-[#d4af37]"
                  />
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'register'}
                onClick={() => {
                  cancelPendingForgotRequest();
                  setAuthMode('register');
                  setLoginError(null);
                  setLoginSuccessBanner(null);
                  setRegError(null);
                  setRegDuplicateEmail(false);
                  setForgotError(null);
                  void fetch('/api/investor/me', {
                    credentials: 'same-origin',
                    cache: 'no-store'
                  })
                    .then((meRes) => {
                      if (meRes.status === 401 || meRes.status === 404) {
                        purgeInvestorLocalSession(undefined, { keepAuthMode: true });
                      }
                    })
                    .catch(() => {});
                }}
                className={`relative h-[52px] px-4 text-[14px] whitespace-nowrap transition-colors cursor-pointer active:scale-100 focus-visible:outline-[#b8860b] ${
                  authMode === 'register'
                    ? 'text-[#9a720e] font-bold'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                <span>Créer un compte</span>
                {authMode === 'register' && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 inset-x-0 h-[3px] bg-[#d4af37]"
                  />
                )}
              </button>
            </div>

            <div className="p-6 sm:p-8 space-y-5">
              {authMode === 'register' ? (
                <form onSubmit={handleRegister} noValidate className="space-y-4">
                  <div>
                    <h2 className="text-[24px] sm:text-[26px] font-bold tracking-tight text-slate-900 leading-tight">
                      Rejoignez l&apos;espace Investisseurs
                    </h2>
                    <p className="mt-1.5 text-[14px] text-slate-500 leading-relaxed">
                      Créez votre compte pour suivre vos participations et accéder à votre espace investisseur.
                    </p>
                  </div>

                  {regError && (
                    <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                        <span className="leading-relaxed">{regError}</span>
                      </div>
                      {regDuplicateEmail && (
                        <button
                          type="button"
                          onClick={() => {
                            setLoginEmail(regEmail.trim().toLowerCase());
                            setAuthMode('login');
                            setRegError(null);
                            setRegDuplicateEmail(false);
                          }}
                          className="px-3.5 py-2 rounded-lg btn-gold-obsidian text-xs font-semibold cursor-pointer"
                        >
                          Se connecter avec cet e-mail
                        </button>
                      )}
                    </div>
                  )}

                  <div>
                    <label htmlFor="investor-reg-firstname" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                      <span>Prénom</span>
                      <span className="text-rose-600 ml-1" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="investor-reg-firstname"
                      type="text"
                      required
                      autoComplete="given-name"
                      value={regFirstName}
                      onChange={(e) => setRegFirstName(e.target.value)}
                      placeholder="Votre prénom"
                      className="w-full h-[46px] bg-[#F3F4F6] border border-slate-200 rounded-lg px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                    />
                  </div>

                  <div>
                    <label htmlFor="investor-reg-lastname" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                      <span>Nom</span>
                      <span className="text-rose-600 ml-1" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="investor-reg-lastname"
                      type="text"
                      required
                      autoComplete="family-name"
                      value={regLastName}
                      onChange={(e) => setRegLastName(e.target.value)}
                      placeholder="Votre nom"
                      className="w-full h-[46px] bg-[#F3F4F6] border border-slate-200 rounded-lg px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                    />
                  </div>

                  <div>
                    <label htmlFor="investor-reg-email" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                      <span>Adresse email</span>
                      <span className="text-rose-600 ml-1" aria-hidden="true">*</span>
                    </label>
                    {(() => {
                      const trimmedEmail = regEmail.trim();
                      const emailCheck = trimmedEmail ? validateStrictEmail(trimmedEmail) : null;
                      return (
                        <>
                          <input
                            id="investor-reg-email"
                            type="email"
                            required
                            autoComplete="email"
                            value={regEmail}
                            onChange={(e) => setRegEmail(e.target.value)}
                            placeholder="vous@exemple.fr"
                            className={`w-full h-[46px] bg-[#F3F4F6] border rounded-lg px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white outline-none transition-all ${
                              emailCheck && !emailCheck.isValid
                                ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/15'
                                : emailCheck?.isValid
                                ? 'border-emerald-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20'
                                : 'border-slate-200 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20'
                            }`}
                          />
                          {emailCheck && !emailCheck.isValid && (
                            <p className="mt-1.5 text-xs text-red-600 font-medium flex items-center gap-1.5">
                              <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              <span>{emailCheck.error}</span>
                            </p>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  <InvestorPasswordInput
                    id="investor-reg-password"
                    label="Mot de passe"
                    requiredMark={true}
                    variant="clean"
                    value={regPassword}
                    onChange={(value) => {
                      setRegPassword(value);
                      if (regPasswordError) setRegPasswordError(null);
                    }}
                    placeholder="8 caractères minimum"
                    autoComplete="new-password"
                    error={regPasswordError}
                    showHint={true}
                    hintText={INVESTOR_PASSWORD_HINT}
                  />

                  <InvestorPasswordInput
                    id="investor-reg-password-confirm"
                    label="Confirmer le mot de passe"
                    requiredMark={true}
                    variant="clean"
                    value={regPasswordConfirm}
                    onChange={setRegPasswordConfirm}
                    placeholder="Retapez votre mot de passe"
                    autoComplete="new-password"
                    showHint={false}
                    error={
                      regPasswordConfirm.length > 0 &&
                      normalizePasswordInput(regPassword) !== normalizePasswordInput(regPasswordConfirm)
                        ? 'Les mots de passe ne correspondent pas.'
                        : null
                    }
                    inputClassName={
                      regPasswordConfirm.length > 0 &&
                      normalizePasswordInput(regPassword) === normalizePasswordInput(regPasswordConfirm)
                        ? 'border-emerald-400 focus:border-emerald-500'
                        : ''
                    }
                  />

                  <p className="text-center text-xs text-slate-600 leading-relaxed pt-1">
                    En créant un compte, vous acceptez nos{' '}
                    <button
                      type="button"
                      onClick={() => setShowLegalModal('cgu')}
                      className="text-[#9a720e] hover:text-[#785706] font-semibold hover:underline cursor-pointer active:scale-100 focus-visible:outline-[#b8860b]"
                    >
                      Conditions générales d&apos;utilisation
                    </button>{' '}
                    et notre{' '}
                    <button
                      type="button"
                      onClick={() => setShowLegalModal('privacy')}
                      className="text-[#9a720e] hover:text-[#785706] font-semibold hover:underline cursor-pointer active:scale-100 focus-visible:outline-[#b8860b]"
                    >
                      Politique de confidentialité
                    </button>
                    .
                  </p>

                  <button
                    type="submit"
                    disabled={regLoading}
                    className="w-full h-[46px] px-4 rounded-lg btn-gold-prestige font-semibold text-[14px] shadow-xs cursor-pointer flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {regLoading ? (
                      <Loader2 className="w-[17px] h-[17px] shrink-0 animate-spin" strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <UserPlus className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>{regLoading ? 'Création du compte...' : 'Créer mon compte'}</span>
                  </button>

                  <p className="text-center text-[13px] text-slate-600 pt-1">
                    Déjà un compte ?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('login');
                        setRegError(null);
                        setRegDuplicateEmail(false);
                      }}
                      className="text-[#9a720e] hover:text-[#785706] font-semibold hover:underline cursor-pointer active:scale-100 focus-visible:outline-[#b8860b]"
                    >
                      Se connecter
                    </button>
                  </p>
                </form>
              ) : authMode === 'forgot_password' ? (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-[24px] font-bold tracking-tight text-slate-900 leading-tight">
                      Mot de passe oublié
                    </h2>
                    <p className="mt-1.5 text-[14px] text-slate-500 leading-relaxed">
                      Réinitialisez l&apos;accès à votre espace investisseur par code de vérification.
                    </p>
                  </div>

                  {forgotInfo && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-start gap-2">
                      <MailCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                      <span className="leading-relaxed">{forgotInfo}</span>
                    </div>
                  )}

                  {forgotError && (
                    <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                      <span className="leading-relaxed">{forgotError}</span>
                    </div>
                  )}

                  {forgotStep === 'email' && (
                    <form onSubmit={handleForgotRequestOtpSubmit} className="space-y-4">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Entrez l’adresse e-mail de votre compte investisseur. Nous vous enverrons un code de vérification à 6 chiffres.
                      </p>
                      <div>
                        <label htmlFor="investor-forgot-email" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                          <span>Adresse email</span>
                          <span className="text-rose-600 ml-1" aria-hidden="true">*</span>
                        </label>
                        <input
                          id="investor-forgot-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={forgotEmail}
                          onChange={(e) => {
                            setForgotEmail(e.target.value);
                            if (forgotError) setForgotError(null);
                          }}
                          placeholder="vous@exemple.fr"
                          className="w-full h-[46px] bg-[#F3F4F6] border border-slate-200 rounded-lg px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                        />
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            cancelPendingForgotRequest();
                            setAuthMode('login');
                            setForgotError(null);
                            setForgotInfo(null);
                          }}
                          className="sm:w-1/3 h-[46px] px-4 rounded-lg btn-gold-secondary font-semibold text-[14px] cursor-pointer active:scale-[0.99]"
                        >
                          Retour
                        </button>
                        <button
                          type="submit"
                          disabled={forgotLoading}
                          className="flex-1 h-[46px] px-4 rounded-lg btn-gold-prestige font-semibold text-[14px] shadow-xs cursor-pointer flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          {forgotLoading ? (
                            <Loader2 className="w-[16px] h-[16px] shrink-0 animate-spin" strokeWidth={2} aria-hidden="true" />
                          ) : (
                            <Send className="w-[16px] h-[16px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          )}
                          <span>{forgotLoading ? 'Envoi en cours...' : 'Envoyer le code'}</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {forgotStep === 'otp' && (
                    <form onSubmit={handleForgotVerifyOtpSubmit} className="space-y-4">
                      <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[#F3F4F6] border border-slate-200">
                        <span className="text-xs text-slate-700 truncate font-medium">
                          E-mail : <strong className="text-slate-900">{forgotEmail}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            cancelPendingForgotRequest();
                            setForgotStep('email');
                            setForgotOtp('');
                            setForgotError(null);
                            setForgotInfo(null);
                          }}
                          className="text-xs font-semibold text-[#9a720e] hover:underline shrink-0 cursor-pointer active:scale-100"
                        >
                          Modifier
                        </button>
                      </div>

                      <div>
                        <label htmlFor="investor-forgot-otp" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                          <span>Code de vérification à 6 chiffres</span>
                          <span className="text-rose-600 ml-1" aria-hidden="true">*</span>
                        </label>
                        <input
                          id="investor-forgot-otp"
                          type="text"
                          inputMode="numeric"
                          pattern="\d{6}"
                          maxLength={6}
                          required
                          autoComplete="one-time-code"
                          value={forgotOtp}
                          onChange={(e) => {
                            setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                            if (forgotError) setForgotError(null);
                          }}
                          placeholder="••••••"
                          className="w-full h-[46px] bg-[#F3F4F6] border border-slate-200 rounded-lg px-3.5 text-center font-mono text-lg font-bold tracking-[0.5em] text-slate-900 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                        />
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          disabled={forgotResendCooldown > 0 || forgotLoading}
                          onClick={() => submitForgotRequestOtp(true)}
                          className="font-semibold text-[#9a720e] hover:text-[#785706] disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer active:scale-100"
                        >
                          {forgotLoading
                            ? 'Envoi en cours...'
                            : forgotResendCooldown > 0
                            ? `Renvoyer un code dans ${forgotResendCooldown}s`
                            : 'Renvoyer un nouveau code'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            cancelPendingForgotRequest();
                            setAuthMode('login');
                            setForgotError(null);
                            setForgotInfo(null);
                          }}
                          className="text-slate-500 hover:text-slate-800 font-semibold cursor-pointer active:scale-100"
                        >
                          Annuler
                        </button>
                      </div>

                      <button
                        type="submit"
                        disabled={forgotLoading || forgotOtp.length !== 6}
                        className="w-full h-[46px] px-4 rounded-lg btn-gold-prestige font-semibold text-[14px] shadow-xs cursor-pointer flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {forgotLoading ? (
                          <Loader2 className="w-[17px] h-[17px] shrink-0 animate-spin" strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <ShieldCheck className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>{forgotLoading ? 'Vérification...' : 'Vérifier le code'}</span>
                      </button>
                    </form>
                  )}

                  {forgotStep === 'new_password' && (
                    <form onSubmit={handleForgotConfirmPasswordSubmit} className="space-y-4">
                      <InvestorPasswordInput
                        id="investor-forgot-new-password"
                        label="Nouveau mot de passe"
                        requiredMark={true}
                        variant="clean"
                        value={forgotNewPassword}
                        onChange={(value) => {
                          setForgotNewPassword(value);
                          if (forgotNewPasswordError) setForgotNewPasswordError(null);
                          if (forgotError) setForgotError(null);
                        }}
                        placeholder="8 caractères minimum"
                        autoComplete="new-password"
                        error={forgotNewPasswordError}
                        showHint={true}
                      />

                      <InvestorPasswordInput
                        id="investor-forgot-confirm-password"
                        label="Confirmer le nouveau mot de passe"
                        requiredMark={true}
                        variant="clean"
                        value={forgotConfirmPassword}
                        onChange={(value) => {
                          setForgotConfirmPassword(value);
                          if (forgotError) setForgotError(null);
                        }}
                        placeholder="Retapez votre nouveau mot de passe"
                        autoComplete="new-password"
                        showHint={false}
                        error={
                          forgotConfirmPassword.length > 0 && forgotNewPassword !== forgotConfirmPassword
                            ? 'Les mots de passe ne correspondent pas.'
                            : null
                        }
                        inputClassName={
                          forgotConfirmPassword.length > 0 && forgotNewPassword === forgotConfirmPassword
                            ? 'border-emerald-400 focus:border-emerald-500'
                            : ''
                        }
                      />

                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('login');
                            setForgotResetToken('');
                            setForgotNewPassword('');
                            setForgotConfirmPassword('');
                            setForgotError(null);
                          }}
                          className="sm:w-1/3 h-[46px] px-4 rounded-lg btn-gold-secondary font-semibold text-[14px] cursor-pointer active:scale-[0.99]"
                        >
                          Annuler
                        </button>
                        <button
                          type="submit"
                          disabled={forgotLoading}
                          className="flex-1 h-[46px] px-4 rounded-lg btn-gold-prestige font-semibold text-[14px] shadow-xs cursor-pointer flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          {forgotLoading ? (
                            <Loader2 className="w-[17px] h-[17px] shrink-0 animate-spin" strokeWidth={2} aria-hidden="true" />
                          ) : (
                            <KeyRound className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          )}
                          <span>{forgotLoading ? 'Enregistrement...' : 'Enregistrer'}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <form onSubmit={handleLogin} noValidate className="space-y-4">
                  <div>
                    <h2 className="text-[26px] font-bold tracking-tight text-slate-900 leading-tight">
                      Bonjour !
                    </h2>
                    <p className="mt-1.5 text-[14px] text-slate-500 leading-relaxed">
                      Connectez-vous pour accéder à votre espace investisseur.
                    </p>
                  </div>

                  {loginSuccessBanner && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                      <span className="leading-relaxed">{loginSuccessBanner}</span>
                    </div>
                  )}

                  <div>
                    <label htmlFor="investor-login-email" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                      <span>Adresse email</span>
                      <span className="text-rose-600 ml-1" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="investor-login-email"
                      type="email"
                      required
                      autoComplete="username"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="vous@exemple.fr"
                      className="w-full h-[46px] bg-[#F3F4F6] border border-slate-200 rounded-lg px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                    />
                  </div>

                  <InvestorPasswordInput
                    id="investor-login-password"
                    label="Mot de passe"
                    requiredMark={true}
                    variant="clean"
                    value={loginPassword}
                    onChange={(value) => {
                      setLoginPassword(value);
                      if (loginPasswordError) setLoginPasswordError(null);
                    }}
                    placeholder="Votre mot de passe"
                    autoComplete="current-password"
                    error={loginPasswordError}
                    showHint={false}
                  />

                  {canShowForgotPassword && (
                    <div className="animate-forgot-reveal flex items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2">
                      <span className="text-[12px] text-slate-700 leading-snug">
                        Besoin d’aide pour accéder à votre compte ?
                      </span>
                      <button
                        type="button"
                        onClick={openForgotPasswordFlow}
                        className="shrink-0 text-[13px] font-semibold text-[#9a720e] hover:text-[#785706] hover:underline cursor-pointer active:scale-100 focus-visible:outline-[#b8860b]"
                      >
                        Mot de passe oublié ?
                      </button>
                    </div>
                  )}

                  {loginError && (
                    <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                      <span className="leading-relaxed">{loginError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loginLoading}
                    className="w-full h-[46px] px-4 rounded-lg btn-gold-prestige font-semibold text-[14px] shadow-xs cursor-pointer flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {loginLoading ? (
                      <Loader2 className="w-[17px] h-[17px] shrink-0 animate-spin" strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <LogIn className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>{loginLoading ? 'Connexion...' : 'Se connecter'}</span>
                  </button>

                  <p className="text-center text-[13px] text-slate-600 pt-1">
                    Pas encore de compte ?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('register');
                        setLoginError(null);
                        setLoginSuccessBanner(null);
                        setRegError(null);
                        setRegDuplicateEmail(false);
                      }}
                      className="text-[#9a720e] hover:text-[#785706] font-semibold hover:underline cursor-pointer active:scale-100 focus-visible:outline-[#b8860b]"
                    >
                      Créer un compte
                    </button>
                  </p>
                </form>
              )}
            </div>
          </section>
        </div>
      ) : (
        (() => {
          const signatureOperations: InvestorOperationSummary[] = operationsList.map((op) => {
            const firstOffer = op.offers?.[0];
            const contact = getSectorContact(op.category, op.sector);
            const acceptance = getAcceptanceForOperation(op);
            return {
              id: op.id,
              title: op.title,
              category: op.category,
              sector: op.sector,
              offerId: firstOffer?.id || `off-${op.id}-std`,
              offerTitle: firstOffer?.title || `Offre Principale - ${op.title}`,
              sharePrice: Number(op.sharePrice || firstOffer?.sharePrice || 0),
              availableShares: Number(op.availableShares || 0),
              subscribedShares: Number(op.subscribedShares || 0),
              minShares: Math.max(1, Number(op.minShares || firstOffer?.minShares || 1)),
              maxShares: Math.max(1, Number(firstOffer?.maxShares || op.availableShares || 1000)),
              offerStatus: (op.offerStatus || 'Ouvert') as InvestorOperationSummary['offerStatus'],
              duration: op.duration || '',
              yieldLabel: op.yieldAnnual || '',
              distribution: op.distribution || '',
              risk: op.risk || '',
              clauseText: op.contractClauseText || firstOffer?.contractClauseText || '',
              clausePdfUrl: op.contractClausePdfUrl || firstOffer?.contractClausePdfUrl || '',
              clausePdfName: op.contractClausePdfName || firstOffer?.contractClausePdfName || '',
              clauseDigest: op.clauseDigest,
              clauseAcceptedAt: acceptance?.acceptedAt,
              whatsappRaw: contact.raw ? (contact.raw.startsWith('226') ? contact.raw : `226${contact.raw}`) : '',
              whatsappDisplay: contact.display
            };
          });

          const hasActiveOpenOp =
            Boolean(investmentsOpen) &&
            signatureOperations.some(
              (op) =>
                op.offerStatus === 'Ouvert' &&
                op.sharePrice > 0 &&
                Math.max(0, op.availableShares - op.subscribedShares) > 0
            );

          const resolvedInitialTab: InvestorSpaceTab = 'contact';

          const mappedSubscriptions: InvestorSubscriptionEntry[] = subscriptionHistory.map((sub) => ({
            id: sub.id,
            operationId: sub.operationId,
            operationTitle: sub.operationTitle,
            offerTitle: sub.offerTitle,
            shares: Number(sub.shares || 0),
            sharePrice: sub.sharePrice,
            totalAmount: Number(sub.totalAmount || 0),
            status: sub.status,
            requestedAt: sub.requestedAt,
            paymentMethod: sub.paymentMethod
          }));

          return (
            <InvestorSignatureSpace
              investor={{
                id: activeInvestor.id,
                shortCode: activeInvestor.shortCode,
                avatarUrl: activeInvestor.avatarUrl,
                name: activeInvestor.name,
                firstName: activeInvestor.firstName,
                lastName: activeInvestor.lastName,
                email: activeInvestor.email,
                phone: activeInvestor.phone,
                whatsapp: activeInvestor.whatsapp,
                city: activeInvestor.city,
                country: activeInvestor.country,
                status: activeInvestor.status,
                statusReason: activeInvestor.statusReason,
                createdAt: activeInvestor.createdAt,
                totalInvested: Number(activeInvestor.totalInvested || 0),
                sharesCount: Number(activeInvestor.sharesCount || 0),
                dividendsEarned: Number(activeInvestor.dividendsEarned || 0),
                shareAllocations: activeInvestor.shareAllocations,
                exitReference: activeInvestor.exitReference
              }}
              operations={signatureOperations}
              subscriptions={mappedSubscriptions}
              subscriptionsLoading={subscriptionHistoryLoading}
              subscriptionsError={subscriptionHistoryError}
              walletBalance={availableBalanceDisplay}
              investmentsOpen={Boolean(investmentsOpen)}
              initialTab={resolvedInitialTab}
              initialOperationId={selectedOperationId || signatureOperations[0]?.id}
              onUploadAvatar={async (avatarUrl) => {
                const response = await fetch('/api/investor/avatar', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ avatarUrl })
                });
                const result = (await response.json().catch(() => ({}))) as {
                  success?: boolean;
                  error?: string;
                  message?: string;
                  avatarUrl?: string | null;
                  investor?: RegisteredInvestor;
                };
                if (!response.ok || !result.success) {
                  return {
                    ok: false,
                    error: result.error || 'Échec de l’enregistrement de la photo.'
                  };
                }
                if (result.investor) {
                  setActiveInvestor(result.investor);
                } else {
                  setActiveInvestor((prev) =>
                    prev ? { ...prev, avatarUrl: result.avatarUrl ?? undefined } : prev
                  );
                }
                return {
                  ok: true,
                  avatarUrl: result.avatarUrl ?? null,
                  message: result.message || 'Photo d’identité enregistrée.'
                };
              }}
              onSaveContact={
                onSaveContact ||
                (async (payload) => {
                  const response = await fetch('/api/investor/contact', {
                    method: 'PATCH',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                  });
                  const result = (await response.json().catch(() => ({}))) as {
                    success?: boolean;
                    error?: string;
                    message?: string;
                    investor?: RegisteredInvestor;
                  };
                  if (!response.ok || !result.success || !result.investor) {
                    return {
                      ok: false,
                      error: result.error || 'Échec de l’enregistrement des coordonnées.'
                    };
                  }
                  setActiveInvestor(result.investor);
                  onInvestorSessionChange?.({
                    id: result.investor.id,
                    name: result.investor.name,
                    email: result.investor.email,
                    phone: result.investor.phone,
                    isVerified: Boolean(result.investor.status === 'approuve'),
                    registeredDate: result.investor.createdAt || ''
                  });
                  return {
                    ok: true,
                    message: result.message || 'Coordonnées enregistrées.'
                  };
                })
              }
              onSubmitExitReference={
                onSubmitExitReference ||
                (async (payload) => {
                  const response = await fetch('/api/investor/exit-reference', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                  });
                  const result = (await response.json().catch(() => ({}))) as {
                    success?: boolean;
                    error?: string;
                    message?: string;
                    referenceCode?: string;
                    exitReference?: InvestorExitReferencePayload;
                    investor?: RegisteredInvestor;
                  };
                  if (!response.ok || !result.success || !result.exitReference) {
                    return {
                      ok: false,
                      error: result.error || 'Validation de la référence impossible.'
                    };
                  }
                  if (result.investor) {
                    setActiveInvestor(result.investor);
                  }
                  return {
                    ok: true,
                    referenceCode: result.referenceCode || result.exitReference.referenceCode,
                    exitReference: result.exitReference,
                    message: result.message || 'Coordonnées de réception enregistrées.'
                  };
                })
              }
              onChangePassword={async ({ currentPassword: curPwd, newPassword: nextPwd, confirmPassword: confPwd }) => {
                const normalizedNext = normalizePasswordInput(nextPwd);
                const normalizedConf = normalizePasswordInput(confPwd);
                const strengthCheck = validateStrongPassword(normalizedNext, {
                  email: activeInvestor.email,
                  firstName: activeInvestor.firstName,
                  lastName: activeInvestor.lastName
                });
                if (!strengthCheck.isValid) {
                  return { ok: false, error: strengthCheck.error || INVESTOR_PASSWORD_ERROR };
                }
                if (normalizedNext !== normalizedConf) {
                  return { ok: false, error: 'La confirmation du nouveau mot de passe ne correspond pas.' };
                }
                const response = await fetch('/api/investor/change-password', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ currentPassword: curPwd, newPassword: normalizedNext })
                });
                const result = await response.json().catch(() => ({})) as {
                  success?: boolean;
                  error?: string;
                  message?: string;
                };
                if (!response.ok || !result.success) {
                  return { ok: false, error: result.error || 'Le changement de mot de passe a échoué.' };
                }
                return { ok: true, message: result.message || 'Mot de passe mis à jour.' };
              }}
              onAcceptClause={async (op) => {
                const res = await fetch('/api/investor/clause-acceptances', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    operationId: op.id,
                    offerId: op.offerId,
                    accepted: true
                  })
                });
                const data = await res.json().catch(() => ({})) as {
                  success?: boolean;
                  error?: string;
                  acceptance?: InvestorClauseAcceptance;
                };
                if (!res.ok || !data.success || !data.acceptance) {
                  return { ok: false, error: data.error || 'Impossible de valider la clause.' };
                }
                const saved = data.acceptance;
                setClauseAcceptances((prev) => [
                  saved,
                  ...prev.filter((item) => !(item.operationId === saved.operationId && item.clauseDigest === saved.clauseDigest))
                ]);
                setUnlockedOperationId(op.id);
                return { ok: true, acceptedAt: saved.acceptedAt };
              }}
              onSubmitPurchase={async ({ operation, shares, unitPrice, totalAmount, paymentMethod }) => {
                const idempotencyKey =
                  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                    ? crypto.randomUUID()
                    : `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
                const response = await fetch('/api/investor/subscribe-shares', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Idempotency-Key': idempotencyKey
                  },
                  body: JSON.stringify({
                    idempotencyKey,
                    investorId: activeInvestor.id,
                    operationId: operation.id,
                    offerId: operation.offerId,
                    sharesCount: shares,
                    amount: totalAmount,
                    paymentMethod
                  })
                });
                const result = await response.json().catch(() => ({})) as {
                  success?: boolean;
                  error?: string;
                  subscription?: InvestorSubscriptionHistory;
                };
                if (!response.ok || !result.success || !result.subscription) {
                  return { ok: false, error: result.error || 'Souscription refusée. Veuillez réessayer.' };
                }
                const created = result.subscription;
                setSubscriptionHistory((previous) => [
                  created,
                  ...previous.filter((item) => item.id !== created.id)
                ]);
                onRequestSubscription({
                  id: created.id,
                  name: activeInvestor.name,
                  email: activeInvestor.email,
                  phone: activeInvestor.phone,
                  shares,
                  total: totalAmount,
                  operationId: operation.id,
                  operationTitle: operation.title
                });
                return {
                  ok: true,
                  receipt: {
                    referenceId: created.id,
                    operationTitle: operation.title,
                    shares,
                    unitPrice,
                    totalAmount,
                    paymentMethod,
                    issuedAt: created.requestedAt || new Date().toLocaleDateString('fr-FR'),
                    statusLabel:
                      created.status === 'paid_and_issued' ? 'Validée & enregistrée' : 'Souscription enregistrée',
                    whatsappRaw: operation.whatsappRaw,
                    whatsappDisplay: operation.whatsappDisplay
                  }
                };
              }}
              onDownloadClause={(op) => {
                downloadClausePdf({
                  operationTitle: op.title,
                  offerTitle: op.offerTitle,
                  category: op.category,
                  sharePrice: op.sharePrice,
                  clauseText: op.clauseText,
                  clausePdfUrl: op.clausePdfUrl,
                  clausePdfName: op.clausePdfName,
                  investorName: activeInvestor.name
                });
              }}
              onOpenContract={(shares, total) => {
                onOpenPdfContract({
                  name: activeInvestor.name,
                  phone: activeInvestor.phone,
                  shares,
                  total,
                  id: activeInvestor.id
                });
              }}
              onOpenWallet={onOpenWallet}
              onLogout={handleLogout}
            />
          );
        })()
      )}

      {/* =========================================================================
          MODAL DE CONSULTATION DU RÈGLEMENT OFFICIEL EN PDF (LECTEUR INTÉGRÉ)
          ========================================================================= */}
      {isPdfRulesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#2C2410]/25 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-4xl h-[90vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden border-2 border-[#D4AF37]">
            {/* Header du modal */}
            <div className="p-4 bg-[#FAF7EE] text-[#2E1E00] border-b border-[#E6DEC8] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[#B8860B] text-2xl">menu_book</span>
                <div>
                  <h3 className="font-syne text-sm sm:text-base font-bold text-[#2E1E00]">
                    Règles Officielles du Groupe d'Investissement ELECTRO-MEN
                  </h3>
                  <span className="text-[11px] text-[#7A5403]">
                    Document de référence officiel (11 pages) • Signé M. PARE Badra Aliyou Haidara
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href="/assets/aistudio/Note_Regle_f4d3053f.pdf"
                  download="Regles_Officielles_ELECTRO-MEN.pdf"
                  className="btn-gold-prestige px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-sm">download</span>
                  <span className="hidden sm:inline">Télécharger</span>
                </a>
                <button
                  type="button"
                  onClick={() => setIsPdfRulesModalOpen(false)}
                  className="btn-gold-secondary w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base">close</span>
                </button>
              </div>
            </div>

            {/* Lecteur Iframe du PDF */}
            <div className="flex-1 bg-slate-100">
              <iframe
                src="/assets/aistudio/Note_Regle_f4d3053f.pdf#toolbar=1"
                title="Règles Officielles ELECTRO-MEN"
                className="w-full h-full border-0"
              />
            </div>
          </div>
        </div>
      )}

      {/* MODAL RÉFÉRENCES DU COMPTE INVESTISSEUR */}
      {showAccountModal && activeInvestor && (
        <div className="fixed inset-0 z-50 bg-[#2C2410]/25 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border-2 border-[#D4AF37]">
            <div className="p-4 bg-[#FAF7EE] text-[#2E1E00] border-b border-[#E6DEC8] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#B8860B] text-xl">badge</span>
                <h3 className="font-syne font-bold text-sm text-[#2E1E00]">Références de Votre Compte</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="btn-gold-secondary w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="space-y-2.5">
                <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Identifiant Unique :</span>
                  <span className="font-mono font-bold text-slate-900">{activeInvestor.id}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Nom &amp; Prénom :</span>
                  <span className="font-bold text-slate-900">{activeInvestor.name}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">WhatsApp / Tél :</span>
                  <span className="font-semibold text-slate-900">{activeInvestor.phone || 'Non renseigné'}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Email :</span>
                  <span className="text-slate-800">{activeInvestor.email}</span>
                </div>
                {hasActiveInvestment ? (
                  <div className="flex justify-between items-center py-1.5">
                    <span className="text-slate-500">Total Investi Validé :</span>
                    <span className="font-extrabold text-slate-900 tabular-nums">{Number(activeInvestor?.totalInvested || 0).toLocaleString('fr-FR')} FCFA</span>
                  </div>
                ) : (
                  <div className="flex justify-between items-center py-1.5 text-amber-800">
                    <span>Statut financier :</span>
                    <span className="font-semibold">Investissement requis pour débloquer</span>
                  </div>
                )}
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const text = `Compte Investisseur ELECTRO-MEN\nID: ${activeInvestor.id}\nNom: ${activeInvestor.name}\nTél: ${activeInvestor.phone}\nEmail: ${activeInvestor.email}`;
                    navigator.clipboard.writeText(text);
                    alert('Références copiées dans le presse-papier !');
                  }}
                  className="flex-1 py-2.5 px-3 rounded-xl btn-gold-secondary font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-sm text-[#9A6F07]">content_copy</span>
                  <span>Copier les Références</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAccountModal(false)}
                  className="py-2.5 px-4 rounded-xl btn-gold-obsidian font-bold cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <CustomOrderModal
        isOpen={isCustomOrderOpen}
        onClose={() => setIsCustomOrderOpen(false)}
        source="messagerie"
        defaultCustomerName={activeInvestor?.name}
        defaultCustomerPhone={activeInvestor?.phone}
        defaultCustomerEmail={activeInvestor?.email}
      />

      {showLegalModal && (
        <div
          className="fixed inset-0 z-50 bg-[#2C2410]/25 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowLegalModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="investor-legal-modal-title"
            className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 id="investor-legal-modal-title" className="text-base font-bold text-slate-900">
                {showLegalModal === 'cgu'
                  ? "Conditions générales d'utilisation — Espace Investisseurs"
                  : 'Politique de confidentialité — ELECTRO-MEN'}
              </h3>
              <button
                type="button"
                onClick={() => setShowLegalModal(null)}
                aria-label="Fermer"
                className="w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700 leading-relaxed max-h-[65vh] overflow-y-auto">
              {showLegalModal === 'cgu' ? (
                <>
                  <p>
                    L&apos;espace Investisseurs ELECTRO-MEN est réservé aux personnes physiques ou morales souhaitant consulter et suivre les opérations de financement participatif proposées par l&apos;entreprise.
                  </p>
                  <p>
                    Chaque compte est personnel, unique et soumis à une vérification administrative avant l&apos;ouverture des droits de souscription. L&apos;utilisateur s&apos;engage à fournir des informations d&apos;identité exactes et à préserver la confidentialité de ses identifiants.
                  </p>
                  <p>
                    Toute tentative d&apos;accès non autorisé, d&apos;usurpation d&apos;identité ou de création de comptes multiples peut entraîner la suspension immédiate du compte concerné.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    Les données recueillies lors de votre inscription (prénom, nom, adresse e-mail et historique de participation) sont utilisées exclusivement pour la gestion de votre compte investisseur, la sécurité des accès et le suivi de vos opérations.
                  </p>
                  <p>
                    Vos mots de passe sont chiffrés et hachés côté serveur, vos sessions sont protégées par jetons sécurisés, et aucune information personnelle n&apos;est vendue ou cédée à des tiers à des fins commerciales.
                  </p>
                  <p>
                    Vous pouvez demander la mise à jour ou la suppression de vos informations personnelles auprès de l&apos;administration ELECTRO-MEN.
                  </p>
                </>
              )}
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setShowLegalModal(null)}
                className="px-4 py-2 rounded-lg btn-gold-prestige text-xs font-semibold cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
      {clauseModalTarget && (() => {
        const modalOp = operationsList.find((o) => o.id === clauseModalTarget.opId);
        if (!modalOp) return null;
        const modalOffer = modalOp.offers?.find((off) => off.id === clauseModalTarget.offerId) || modalOp.offers?.[0];
        const modalAcceptance = getAcceptanceForOperation(modalOp);
        const modalClauseText = modalOffer?.contractClauseText?.trim() || modalOp.contractClauseText?.trim() || '';
        const modalClausePdfUrl = modalOffer?.contractClausePdfUrl?.trim() || modalOp.contractClausePdfUrl?.trim() || '';
        const modalClausePdfName = modalOffer?.contractClausePdfName?.trim() || modalOp.contractClausePdfName?.trim() || '';

        return (
          <div
            className="fixed inset-0 z-50 bg-[#2C2410]/25 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            onClick={() => !clauseSubmitting && setClauseModalTarget(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="investor-clause-modal-title"
              className="w-full max-w-2xl bg-white rounded-2xl border-2 border-amber-400 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-amber-200 bg-amber-50/70 flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block">
                    Engagement Contractuel Obligatoire
                  </span>
                  <h3 id="investor-clause-modal-title" className="font-syne text-base sm:text-lg font-extrabold text-slate-900">
                    Clause de l&apos;investissement
                  </h3>
                  <p className="text-xs text-slate-600 font-medium">
                    Opération : <strong className="text-slate-900">{modalOp.title}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={clauseSubmitting}
                  onClick={() => setClauseModalTarget(null)}
                  aria-label="Fermer"
                  className="w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-amber-100 flex items-center justify-center cursor-pointer disabled:opacity-40"
                >
                  <span className="material-symbols-outlined text-lg">close</span>
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-[#b8860b]" />
                      <span>Texte intégral de la clause</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        downloadClausePdf({
                          operationTitle: modalOp.title,
                          offerTitle: modalOffer?.title,
                          category: modalOp.category,
                          sharePrice: Number(modalOp.sharePrice ?? modalOffer?.sharePrice ?? 0),
                          clauseText: modalClauseText,
                          clausePdfUrl: modalClausePdfUrl,
                          clausePdfName: modalClausePdfName,
                          investorName: activeInvestor?.name
                        });
                        setClauseDownloadedNotice(true);
                      }}
                      className="px-3.5 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-50 text-amber-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    >
                      <Download className="w-3.5 h-3.5 text-[#b8860b]" />
                      <span>Télécharger la clause</span>
                    </button>
                  </div>

                  {clauseDownloadedNotice && (
                    <p role="status" className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
                      ✓ Document de la clause téléchargé avec succès.
                    </p>
                  )}

                  {modalClauseText ? (
                    <div className="max-h-60 overflow-y-auto pr-1 text-xs sm:text-[13px] text-slate-800 leading-relaxed whitespace-pre-line font-normal">
                      {modalClauseText}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-700 leading-relaxed">
                      Les termes détaillés de cette clause d&apos;investissement sont disponibles dans le document PDF officiel joint ci-dessous. Cliquez sur « Télécharger la clause » pour le consulter avant validation.
                    </p>
                  )}

                  {modalClausePdfUrl && (
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-700 flex items-center gap-1.5 truncate">
                        <span className="material-symbols-outlined text-sm text-amber-700">picture_as_pdf</span>
                        <span className="truncate">{modalClausePdfName || 'Clause_Investissement_Officielle.pdf'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          downloadClausePdf({
                            operationTitle: modalOp.title,
                            offerTitle: modalOffer?.title,
                            category: modalOp.category,
                            sharePrice: Number(modalOp.sharePrice ?? modalOffer?.sharePrice ?? 0),
                            clauseText: modalClauseText,
                            clausePdfUrl: modalClausePdfUrl,
                            clausePdfName: modalClausePdfName,
                            investorName: activeInvestor?.name
                          })
                        }
                        className="font-bold text-[#b8860b] hover:underline shrink-0 cursor-pointer"
                      >
                        Ouvrir le PDF
                      </button>
                    </div>
                  )}
                </div>

                {modalAcceptance && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Vous avez déjà validé cette version de la clause le {new Date(modalAcceptance.acceptedAt).toLocaleString('fr-FR')}.
                    </span>
                  </div>
                )}

                <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50/70 border border-amber-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={clauseCheckboxChecked}
                    onChange={(e) => {
                      setClauseCheckboxChecked(e.target.checked);
                      if (clauseError) setClauseError(null);
                    }}
                    className="mt-0.5 w-4 h-4 accent-[#b8860b] rounded cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-semibold text-slate-900 leading-snug">
                    J&apos;ai lu et j&apos;accepte les termes de la clause d&apos;investissement
                  </span>
                </label>

                {clauseError && (
                  <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {clauseError}
                  </p>
                )}
              </div>

              <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={clauseSubmitting}
                  onClick={() => setClauseModalTarget(null)}
                  className="px-4 py-2.5 rounded-xl btn-gold-secondary text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={!clauseCheckboxChecked || clauseSubmitting}
                  onClick={handleAcceptClauseAndContinue}
                  className="px-5 py-2.5 rounded-xl btn-gold-prestige text-xs font-bold flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <span>{clauseSubmitting ? 'Validation...' : 'Accepter et continuer'}</span>
                  <span className="material-symbols-outlined text-sm">arrow_forward</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
