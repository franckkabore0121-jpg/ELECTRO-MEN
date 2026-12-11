import React, { useState, useEffect } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Info,
  KeyRound,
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
  hasActiveAvailableInvestmentOffer
} from '../data/mockData.ts';
import {
  INVESTOR_PASSWORD_ERROR,
  sanitizeSafeNavigationUrl,
  validatePersonData,
  validateStrictEmail,
  validateStrongPassword
} from '../utils/validation.ts';
import { downloadClausePdf } from '../utils/clausePdf.ts';
import { InvestorPasswordInput } from './InvestorPasswordInput.tsx';
import { CustomOrderModal } from './CustomOrderModal.tsx';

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
  hasPasswordConfigured?: boolean;
  passwordAlgorithm?: string;
  passwordUpdatedAt?: string;
  shareAllocations?: ShareAllocation[];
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
  initialSectionRequest
}) => {
  const [isPdfRulesModalOpen, setIsPdfRulesModalOpen] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);

  // Active view among the 4 structured buttons
  const [activeSection, setActiveSection] = useState<'operations' | 'dashboard' | 'activities' | 'messages'>(
    initialSectionRequest?.section || 'operations'
  );

  useEffect(() => {
    if (initialSectionRequest?.section) {
      setActiveSection(initialSectionRequest.section);
    }
  }, [initialSectionRequest?.nonce]);

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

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

  useEffect(() => {
    let isMounted = true;
    fetch('/api/investor/me', { credentials: 'same-origin' })
      .then(async (res) => {
        const data = await res.json();
        if (!isMounted) return;
        if (res.ok && data.success && data.investor) {
          setActiveInvestor(data.investor);
          setIsLoggedIn(true);
          clearTemporaryResetFlowState();
          replaceHistoryCleanAfterReset('profil');
          onInvestorSessionChange?.({
            id: data.investor.id,
            name: data.investor.name,
            email: data.investor.email,
            phone: data.investor.phone,
            isVerified: Boolean(data.investor.isVerified),
            registeredDate: data.investor.createdAt || ''
          });
          rememberInvestorAccount();
        } else {
          setActiveInvestor(null);
          setIsLoggedIn(false);
        }
      })
      .catch(() => {
        if (!isMounted) return;
        setActiveInvestor(null);
        setIsLoggedIn(false);
      })
      .finally(() => {
        if (isMounted) setAuthLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const hasExistingSession = Boolean((isLoggedIn && activeInvestor) || currentProfile || isAdminAuthenticated);

  useEffect(() => {
    if (hasExistingSession && authMode === 'register') {
      setAuthMode('login');
      setRegError(null);
      setRegDuplicateEmail(false);
    }
    if (
      hasExistingSession &&
      (authMode === 'forgot_password' ||
        forgotStep !== 'email' ||
        forgotOtp !== '' ||
        forgotResetToken !== '' ||
        forgotEmail !== '')
    ) {
      clearTemporaryResetFlowState();
      replaceHistoryCleanAfterReset('profil');
    }
  }, [hasExistingSession, authMode, forgotStep, forgotOtp, forgotResetToken, forgotEmail]);

  useEffect(() => {
    if (!authLoading && (!isLoggedIn || !activeInvestor) && hasExistingSession) {
      clearTemporaryResetFlowState();
      replaceHistoryCleanAfterReset('profil');
      onGoTab(currentProfile ? 'profil' : isAdminAuthenticated ? 'admin' : 'profil');
    }
  }, [authLoading, isLoggedIn, activeInvestor, hasExistingSession, currentProfile, isAdminAuthenticated, onGoTab]);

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
    setSubscriptionHistoryLoading(true);
    setSubscriptionHistoryError(null);
    fetch('/api/investor/subscriptions', { credentials: 'same-origin' })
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
        if (isActive) setSubscriptionHistoryLoading(false);
      });

    fetch('/api/investor/clause-acceptances', { credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json() as { success?: boolean; acceptances?: InvestorClauseAcceptance[] };
        if (isActive && data.success && Array.isArray(data.acceptances)) {
          setClauseAcceptances(data.acceptances);
        }
      })
      .catch(() => {});

    return () => {
      isActive = false;
    };
  }, [isLoggedIn, activeInvestor?.id]);

  // Real-time polling of approved status from server API
  useEffect(() => {
    if (!isLoggedIn || !activeInvestor) return;

    let isMounted = true;
    const checkLiveStatus = async () => {
      try {
        const queryId = activeInvestor.id || activeInvestor.email;
        if (!queryId) return;
        const res = await fetch(`/api/investor/status/${encodeURIComponent(queryId)}`);
        if (res.ok && isMounted) {
          const data = await res.json();
          if (data.success && data.investor) {
            const serverInv = data.investor;
            setActiveInvestor((prev) => {
              if (!prev) return null;
              if (
                prev.status !== serverInv.status ||
                prev.sharesCount !== serverInv.sharesCount ||
                prev.totalInvested !== serverInv.totalInvested ||
                prev.dividendsEarned !== serverInv.dividendsEarned ||
                JSON.stringify(prev.shareAllocations || []) !== JSON.stringify(serverInv.shareAllocations || [])
              ) {
                const nextInv = { ...prev, ...serverInv };
                return nextInv;
              }
              return prev;
            });
          }
        }
      } catch {}
    };

    checkLiveStatus();
    const interval = setInterval(checkLiveStatus, 3000);
    return () => {
      isMounted = false;
      clearInterval(interval);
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
    if (hasExistingSession) {
      setAuthMode('login');
      onGoTab(isAdminAuthenticated ? 'admin' : currentProfile ? 'profil' : 'accueil');
      return;
    }
    setRegError(null);
    setRegPasswordError(null);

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

    const passwordCheck = validateStrongPassword(regPassword, {
      email: regEmail,
      firstName: regFirstName,
      lastName: regLastName
    });
    if (!passwordCheck.isValid) {
      setRegPasswordError(INVESTOR_PASSWORD_ERROR);
      return;
    }

    if (regPassword !== regPasswordConfirm) {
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
          password: regPassword,
          termsAccepted: true
        })
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        if (res.status === 403 && data.alreadyAuthenticated) {
          setAuthMode('login');
          onGoTab(currentProfile ? 'profil' : isAdminAuthenticated ? 'admin' : 'profil');
          return;
        }
        if (res.status === 409 || data.duplicateEmail) {
          setRegDuplicateEmail(true);
          setRegError(data.error || 'Un compte existe déjà avec cette adresse e-mail. Veuillez vous connecter.');
        } else {
          setRegError(data.error || 'La création du compte a échoué.');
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
      setAuthMode('login');
      onInvestorSessionChange?.({
        id: investor.id,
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
        if (res.status === 401 || res.status === 400 || res.status === 429) {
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
    const strengthCheck = validateStrongPassword(forgotNewPassword, { email: cleanEmail });
    if (!strengthCheck.isValid) {
      setForgotNewPasswordError(INVESTOR_PASSWORD_ERROR);
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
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
          newPassword: forgotNewPassword,
          confirmPassword: forgotConfirmPassword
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
    const passwordCheck = validateStrongPassword(newPassword, {
      email: activeInvestor?.email,
      firstName: activeInvestor?.firstName,
      lastName: activeInvestor?.lastName
    });
    if (!passwordCheck.isValid) {
      setChangeNewPasswordError(INVESTOR_PASSWORD_ERROR);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordChangeError('La confirmation du nouveau mot de passe ne correspond pas.');
      return;
    }
    setIsChangingPassword(true);
    try {
      const response = await fetch('/api/investor/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword })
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
    const s = `${sectorStr || ''} ${categoryStr || ''}`.toLowerCase();
    if (s.includes('puissance') || s.includes('électrotechnique')) {
      return { number: '+22607315734', display: '+226 07 31 57 34', raw: '07315734', name: 'Électrotechnique' };
    }
    if (s.includes('informatique')) {
      return { number: '+22656283526', display: '+226 56 28 35 26', raw: '56283526', name: 'Informatique' };
    }
    return { number: '+22665484738', display: '+226 65 48 47 38', raw: '65484738', name: 'Électronique' };
  };

  // List of funding operations: purely dynamic from admin published projects (empty when none open)
  const operationsList = React.useMemo(() => {
    if (projects && projects.length > 0) {
      const published = projects.filter((p) => p.isPublished !== false && p.offerStatus !== 'Brouillon');
      return published.map((p) => ({
        id: p.id,
        title: p.title,
        category: p.category,
        yieldAnnual: p.yield,
        status: p.duration ? `Cycle ${p.cycleNumber || 1} • ${p.duration}` : 'En cours',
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
        offers: (p.offers && p.offers.length > 0) ? p.offers : [
          {
            id: `off-${p.id}-std`,
            title: `Offre Principale - ${p.title}`,
            description: 'Souscription standard aux dividendes d’exploitation avec redistribution trimestrielle.',
            sharePrice: p.sharePrice ?? 0,
            minShares: 1,
            maxShares: 1000,
            status: 'Ouverte' as const,
            contractClauseText: p.contractClauseText || '',
            contractClausePdfUrl: p.contractClausePdfUrl || '',
            contractClausePdfName: p.contractClausePdfName || ''
          }
        ]
      }));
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

  const hasActiveInvestment =
    dashboardStats.totalInvested > 0 ||
    dashboardStats.sharesCount > 0 ||
    subscriptionHistory.some((sub) => sub.status === 'paid_and_issued');

  return (
    <div
      className={
        isLoggedIn && activeInvestor
          ? 'space-y-6 pb-12 animate-fadeIn text-[#0f172a] bg-white'
          : 'pb-12 animate-fadeIn text-[#0f172a]'
      }
    >
      {/* =========================================================================
          SI L'INVESTISSEUR N'EST PAS CONNECTÉ :
          UNE SEULE CARTE BLANCHE ÉPURÉE SANS EN-TÊTE NI DOUBLE BORDURE
          ========================================================================= */}
      {!isLoggedIn || !activeInvestor ? (
        authLoading ? (
          <div className="pt-3 sm:pt-6 pb-6 px-2 sm:px-4">
            <div className="max-w-[440px] mx-auto bg-white rounded-2xl border-2 border-amber-400/80 shadow-[0_8px_28px_rgba(15,23,42,0.07)] p-8 text-center text-sm text-slate-500">
              Vérification de votre session...
            </div>
          </div>
        ) : hasExistingSession ? null : (
        <div className="pt-3 sm:pt-6 pb-6 px-2 sm:px-4">
          <section className="max-w-[440px] mx-auto bg-white rounded-2xl border-2 border-amber-400/80 shadow-[0_8px_28px_rgba(15,23,42,0.07)] overflow-hidden">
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
                <form onSubmit={handleRegister} className="space-y-4">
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
                          className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors"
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
                    hintText="Au moins 8 caractères, avec des chiffres et des lettres."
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
                      regPasswordConfirm.length > 0 && regPassword !== regPasswordConfirm
                        ? 'Les mots de passe ne correspondent pas.'
                        : null
                    }
                    inputClassName={
                      regPasswordConfirm.length > 0 && regPassword === regPasswordConfirm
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
                    className="w-full h-[46px] px-4 rounded-lg bg-[#b8860b] hover:bg-[#996515] text-white font-semibold text-[14px] border-0 shadow-xs cursor-pointer flex items-center justify-center gap-2 transition-colors active:scale-[0.99] focus-visible:outline-[#b8860b]"
                  >
                    <UserPlus className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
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
                          className="sm:w-1/3 h-[46px] px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[14px] cursor-pointer transition-colors active:scale-[0.99]"
                        >
                          Retour
                        </button>
                        <button
                          type="submit"
                          disabled={forgotLoading}
                          className="flex-1 h-[46px] px-4 rounded-lg bg-[#b8860b] hover:bg-[#996515] text-white font-semibold text-[14px] border-0 shadow-xs cursor-pointer flex items-center justify-center gap-2 transition-colors active:scale-[0.99] focus-visible:outline-[#b8860b]"
                        >
                          <Send className="w-[16px] h-[16px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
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
                        className="w-full h-[46px] px-4 rounded-lg bg-[#b8860b] hover:bg-[#996515] text-white font-semibold text-[14px] border-0 shadow-xs cursor-pointer flex items-center justify-center gap-2 transition-colors active:scale-[0.99] focus-visible:outline-[#b8860b]"
                      >
                        <ShieldCheck className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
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
                          className="sm:w-1/3 h-[46px] px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[14px] cursor-pointer transition-colors active:scale-[0.99]"
                        >
                          Annuler
                        </button>
                        <button
                          type="submit"
                          disabled={forgotLoading}
                          className="flex-1 h-[46px] px-4 rounded-lg bg-[#b8860b] hover:bg-[#996515] text-white font-semibold text-[14px] border-0 shadow-xs cursor-pointer flex items-center justify-center gap-2 transition-colors active:scale-[0.99] focus-visible:outline-[#b8860b]"
                        >
                          <KeyRound className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>{forgotLoading ? 'Enregistrement...' : 'Enregistrer'}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4">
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
                    <div className="flex justify-end -mt-1">
                      <button
                        type="button"
                        onClick={openForgotPasswordFlow}
                        className="text-[13px] font-medium text-[#9a720e] hover:text-[#785706] hover:underline cursor-pointer active:scale-100 focus-visible:outline-[#b8860b]"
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
                    className="w-full h-[46px] px-4 rounded-lg bg-[#b8860b] hover:bg-[#996515] text-white font-semibold text-[14px] border-0 shadow-xs cursor-pointer flex items-center justify-center gap-2 transition-colors active:scale-[0.99] focus-visible:outline-[#b8860b]"
                  >
                    <LogIn className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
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
        )
      ) : (
        /* =========================================================================
            SI CONNECTÉ : EN-TÊTE + INTERFACE STRUCTURÉE AVEC LES 4 BOUTONS
            ========================================================================= */
        <div className="space-y-6">
          <section className="p-4 sm:p-5 bg-white rounded-2xl border-2 border-amber-400 shadow-sm">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
              <h2 className="font-syne text-xl sm:text-2xl font-black text-slate-900 uppercase">
                ELECTRO-MEN
              </h2>

              <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAccountModal(true)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                >
                  <span className="material-symbols-outlined text-sm text-amber-600">badge</span>
                  <span>Références du Compte</span>
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-sm">logout</span>
                  <span>Déconnexion</span>
                </button>
              </div>
            </div>
          </section>
          {/* BARRE DE NAVIGATION DES 4 BOUTONS OFFICIELS DE L'INTERFACE INVESTISSEURS */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {/* BOUTON 1 : OPÉRATIONS EN COURS */}
            <button
              type="button"
              onClick={() => setActiveSection('operations')}
              className={`p-3.5 rounded-2xl border-2 transition-all flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer ${
                activeSection === 'operations'
                  ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-md font-extrabold'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-amber-400 hover:bg-amber-50/40'
              }`}
            >
              <span className="material-symbols-outlined text-2xl">campaign</span>
              <span className="font-syne text-xs uppercase tracking-wide">
                Opérations en Cours
              </span>
            </button>

            {/* BOUTON 2 : TABLEAU DE BORD (SOMME INVESTIE & BÉNÉFICES) */}
            <button
              type="button"
              onClick={() => setActiveSection('dashboard')}
              className={`p-3.5 rounded-2xl border-2 transition-all flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer ${
                activeSection === 'dashboard'
                  ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-md font-extrabold'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-amber-400 hover:bg-amber-50/40'
              }`}
            >
              <span className="material-symbols-outlined text-2xl">dashboard</span>
              <span className="font-syne text-xs uppercase tracking-wide">
                Tableau de Bord
              </span>
            </button>

            {/* BOUTON 3 : ACTIVITÉS & PHOTOS DE RÉUSSITE & DOCUMENTS */}
            <button
              type="button"
              onClick={() => setActiveSection('activities')}
              className={`p-3.5 rounded-2xl border-2 transition-all flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer ${
                activeSection === 'activities'
                  ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-md font-extrabold'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-amber-400 hover:bg-amber-50/40'
              }`}
            >
              <span className="material-symbols-outlined text-2xl">workspace_premium</span>
              <span className="font-syne text-xs uppercase tracking-wide">
                Activités &amp; Documents
              </span>
            </button>

            {/* BOUTON 4 : MESSAGERIE ENTRE INVESTISSEURS */}
            <button
              type="button"
              onClick={() => setActiveSection('messages')}
              className={`p-3.5 rounded-2xl border-2 transition-all flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer relative ${
                activeSection === 'messages'
                  ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-md font-extrabold'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-amber-400 hover:bg-amber-50/40'
              }`}
            >
              <span className="material-symbols-outlined text-2xl">forum</span>
              <span className="font-syne text-xs uppercase tracking-wide">
                Messagerie Investisseurs
              </span>
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-amber-600 animate-ping"></span>
            </button>
          </div>

          {/* =========================================================================
              CONTENU 1 : OPÉRATIONS DE REGROUPEMENT DE FONDS EN COURS & PARTICIPATION
              ========================================================================= */}
          {activeSection === 'operations' && (
            <div className="space-y-5 animate-fadeIn">
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-amber-800 uppercase tracking-wider block">
                  Financement Participatif Industriel
                </span>
                <h2 className="font-syne text-xl font-black text-slate-900">
                  Opérations &amp; Offres d'Investissement
                </h2>
                <p className="text-xs text-slate-600">
                  Chaque opération définit son propre prix unitaire et son nombre de parts disponibles.
                </p>
              </div>

              {/* BANDEAU SI DES OPÉRATIONS EXISTENT MAIS AUCUNE OFFRE N'EST OUVERTE */}
              {operationsList.length > 0 && !hasOpenOffers && (
                <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-amber-700 text-xl">info</span>
                    <h3 className="font-syne text-sm font-bold">Aucune offre d&apos;investissement disponible</h3>
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    Aucune offre d&apos;investissement n&apos;est disponible pour le moment. Vous pouvez consulter les projets clôturés et contacter les boutiques concernées pour obtenir davantage d&apos;informations.
                  </p>
                </div>
              )}

              {/* Opérations sous forme de boutons ou état vierge */}
              {operationsList.length === 0 ? (
                <div className="p-8 sm:p-12 text-center bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
                    <span className="material-symbols-outlined text-3xl">campaign</span>
                  </div>
                  <h3 className="font-syne text-base font-bold text-slate-800">
                    Aucune offre d&apos;investissement n&apos;est disponible pour le moment.
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                    Le bouton et les souscriptions seront automatiquement accessibles dès que l&apos;administrateur aura publié une nouvelle opération de financement participatif ouverte avec ses conditions officielles.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeOpenBoutiques.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-600 mr-1">
                        Boutiques ouvertes à l'investissement :
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedInvestmentBoutique('all')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                          selectedInvestmentBoutique === 'all'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        Toutes ({operationsList.length})
                      </button>
                      {activeOpenBoutiques.map((boutique) => (
                        <button
                          key={boutique}
                          type="button"
                          onClick={() => setSelectedInvestmentBoutique(boutique)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                            selectedInvestmentBoutique === boutique
                              ? 'bg-amber-500 text-slate-950 border-amber-600'
                              : 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                          }`}
                        >
                          {boutique} (Ouvert)
                        </button>
                      ))}
                    </div>
                  )}
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wide block">
                    Offres &amp; Projets (Sélectionnez un projet pour consulter les conditions autorisées) :
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {filteredOperationsList.map((op) => {
                      const isSelected = selectedOperationId === op.id || (!selectedOperationId && op.id === filteredOperationsList[0]?.id);
                      const isOpClosed = op.offerStatus === 'Fermé';
                      const opRemaining = Math.max(0, (op.availableShares || 0) - (op.subscribedShares || 0));
                      const opSharePrice = Number(op.sharePrice ?? op.offers?.[0]?.sharePrice ?? 0);
                      const opHasDefinedClause = Boolean(op.contractClauseText?.trim() || op.contractClausePdfUrl?.trim());
                      const opCanOpenInvest =
                        Boolean(investmentsOpen) &&
                        activeInvestor?.status === 'approuve' &&
                        !isOpClosed &&
                        op.offerStatus !== 'Suspendu' &&
                        opRemaining > 0 &&
                        opSharePrice > 0 &&
                        opHasDefinedClause;
                      const opAcceptance = getAcceptanceForOperation(op);
                      return (
                        <button
                          key={op.id}
                          type="button"
                          onClick={() => {
                            setSelectedOperationId(op.id);
                            const defaultOfferId = op.offers?.[0]?.id;
                            if (defaultOfferId) {
                              setSelectedOfferId(defaultOfferId);
                            }
                            if (opCanOpenInvest && (!opAcceptance || unlockedOperationId !== op.id)) {
                              openClauseStep(op.id, defaultOfferId);
                              return;
                            }
                            setTimeout(() => {
                              const target = document.getElementById('investment-action-section');
                              if (target) {
                                target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                              }
                            }, 50);
                          }}
                          className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                            isSelected
                              ? 'bg-amber-50 border-amber-500 shadow-md ring-1 ring-amber-400'
                              : 'bg-white border-slate-200 hover:border-amber-300 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 uppercase">
                              {op.category}
                            </span>
                            <span
                              className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                                isOpClosed
                                  ? 'bg-slate-200 text-slate-700'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {isOpClosed ? 'Clôturé' : 'Ouvert'}
                            </span>
                          </div>
                          <h3 className="font-syne text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                            {op.title}
                          </h3>
                          <div className="text-[11px] font-extrabold text-emerald-700 flex justify-between items-center pt-1 border-t border-slate-100">
                            <span>{(op.sharePrice || 0).toLocaleString('fr-FR')} FCFA / part • {opRemaining} restante(s)</span>
                            {opCanOpenInvest ? (
                              <span className="px-2.5 py-1 rounded-lg bg-[#b8860b] text-white font-bold text-[10px] flex items-center gap-1 shadow-2xs">
                                Investir <span className="material-symbols-outlined text-[12px]">arrow_forward</span>
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400 font-normal">
                                {isSelected ? '● Sélectionné' : 'Voir conditions'}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Détails de l'Opération Sélectionnée (Confidentialité stricte des montants globaux) */}
              {selectedOp && (() => {
                const sectorContact = getSectorContact(selectedOp.category, selectedOp.sector);
                const isOpClosed = selectedOp.offerStatus === 'Fermé';
                const isOpSuspended = selectedOp.offerStatus === 'Suspendu';
                const canInvest =
                  Boolean(investmentsOpen) &&
                  (selectedOp.offerStatus === 'Ouvert' || !selectedOp.offerStatus) &&
                  selectedSharePrice > 0 &&
                  remainingShares > 0;
                const opAcceptance = getAcceptanceForOperation(selectedOp);
                const hasDefinedClause = Boolean(
                  selectedOp.contractClauseText?.trim() || selectedOp.contractClausePdfUrl?.trim()
                );
                const isClauseStepUnlocked = Boolean(opAcceptance) && unlockedOperationId === selectedOp.id;

                return (
                  <div id="investment-action-section" className="p-5 rounded-2xl bg-white border-2 border-amber-400 shadow-md space-y-4 animate-fadeIn">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider px-2 py-0.5 bg-amber-100 rounded">
                            {selectedOp.category}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isOpClosed
                                ? 'bg-slate-100 text-slate-700 border border-slate-300'
                                : isOpSuspended
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            }`}
                          >
                            {isOpClosed ? 'Offre Clôturée' : isOpSuspended ? 'Suspendue' : 'Ouvert à la Souscription'}
                          </span>
                        </div>
                        <h3 className="font-syne text-base sm:text-lg font-bold text-slate-900">
                          {selectedOp.title}
                        </h3>
                        {selectedOp.description && (
                          <p className="text-xs text-slate-600 mt-1">{selectedOp.description}</p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-mono font-bold text-amber-800 bg-amber-100 px-2.5 py-1 rounded-lg block">
                          {selectedSharePrice.toLocaleString('fr-FR')} FCFA / part
                        </span>
                      </div>
                    </div>

                    {/* Cadre Objectifs & Conditions de Participation (Sans montants globaux secrets) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                        <span className="text-[10px] uppercase font-bold text-slate-500 block">Objectif du Projet</span>
                        <p className="text-slate-800 font-medium leading-relaxed">
                          {selectedOp.objective || selectedOp.description}
                        </p>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                        <span className="text-[10px] uppercase font-bold text-slate-500 block">Conditions &amp; Durée</span>
                        <p className="text-slate-800 font-medium">
                          {selectedOp.status || 'Cycle de vente en cours'}
                        </p>
                        <span className="text-[11px] text-slate-500 block mt-1">
                          {selectedOp.conditions || 'Conditions officielles définies pour cette opération.'}
                        </span>
                      </div>
                    </div>

                    {/* Règle de Répartition Officielle */}
                    <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200 text-xs space-y-1.5">
                      <span className="font-bold text-amber-950 flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-sm text-amber-700">gavel</span>
                        <span>Règles Officielles de l'Opération</span>
                      </span>
                      <p className="text-[11px] text-amber-900 leading-relaxed">
                        Le prix unitaire de cette opération est de <strong>{selectedSharePrice.toLocaleString('fr-FR')} FCFA</strong>, dans la limite des parts disponibles. Les dividendes éventuels sont répartis selon les règles de l'opération.
                      </p>
                    </div>

                    {/* Contact Boutique WhatsApp dédié par secteur */}
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-500 block">Ligne Directe du Secteur</span>
                        <div className="text-xs font-bold text-slate-900">
                          {sectorContact.name} : <span className="font-mono text-amber-800">{sectorContact.display}</span>
                        </div>
                      </div>
                      <a
                        href={`https://wa.me/${sectorContact.raw}?text=${encodeURIComponent(
                          `Bonjour Administrateur ELECTRO-MEN (${sectorContact.name}),\nJe vous contacte concernant l'offre "${selectedOp.title}".`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-bold shadow-xs transition-colors shrink-0"
                      >
                        <span className="material-symbols-outlined text-sm">chat</span>
                        <span>Contacter la boutique sur WhatsApp</span>
                      </a>
                    </div>

                    {/* Bloc Souscription si Ouvert, ou blocage sécurisé si Fermé/Suspendu */}
                    {canInvest ? (
                      <div>
                        {activeInvestor?.status !== 'approuve' ? (
                          <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 border-2 border-amber-400 text-amber-950 space-y-3">
                            <div className="flex items-center gap-2.5">
                              <span className="material-symbols-outlined text-amber-600 text-2xl">
                                {activeInvestor?.status === 'en_attente' ? 'pending_actions' : 'shield'}
                              </span>
                              <div>
                                <h4 className="font-syne text-sm font-bold">
                                  {activeInvestor?.status === 'en_attente'
                                    ? "Compte Investisseur en Attente d'Approbation"
                                    : `Compte Investisseur : ${activeInvestor?.status || 'Non Approuvé'}`}
                                </h4>
                                <span className="text-[11px] text-amber-800">
                                  Statut du compte : <strong className="uppercase">{activeInvestor?.status || 'demande_non_soumise'}</strong>
                                </span>
                              </div>
                            </div>
                            <p className="text-xs text-amber-900 leading-relaxed">
                              {activeInvestor?.status === 'en_attente'
                                ? "Votre dossier d'investisseur a bien été enregistré. Pour garantir la sécurité financière des opérations ELECTRO-MEN, l'achat de parts est strictement réservé aux comptes vérifiés et approuvés manuellement par l'administrateur principal. Dès que votre dossier sera validé, vous pourrez souscrire immédiatement."
                                : activeInvestor?.statusReason || "L'accès à l'achat de parts n'est pas autorisé pour ce compte. Veuillez contacter la direction."}
                            </p>
                            <div className="p-2.5 bg-white/80 rounded-xl border border-amber-300 text-[11px] text-slate-700 font-medium flex items-center gap-2">
                              <span className="material-symbols-outlined text-amber-700 text-base">lock</span>
                              <span>L'achat de parts est temporairement verrouillé jusqu'à validation officielle par l'administration.</span>
                            </div>
                          </div>
                        ) : !hasDefinedClause ? (
                          <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 space-y-2">
                            <div className="flex items-center gap-2 font-bold text-xs">
                              <Lock className="w-4 h-4 text-amber-700" />
                              <span>Souscription momentanément bloquée</span>
                            </div>
                            <p className="text-xs text-amber-900">
                              La clause du contrat d&apos;investissement n&apos;a pas encore été publiée par l&apos;administrateur pour cette opération.
                            </p>
                          </div>
                        ) : !isClauseStepUnlocked ? (
                          <div className="p-5 rounded-2xl bg-amber-50/70 border-2 border-amber-300 space-y-3.5">
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-[#b8860b] shrink-0">
                                <FileText className="w-5 h-5" />
                              </div>
                              <div className="space-y-1">
                                <h4 className="font-syne text-sm font-extrabold text-slate-900">
                                  Lecture obligatoire de la Clause de l&apos;investissement
                                </h4>
                                <p className="text-xs text-slate-700 leading-relaxed">
                                  Avant de choisir votre nombre de parts ou de procéder au paiement, vous devez lire intégralement, télécharger si souhaité et accepter les termes de la clause du contrat d&apos;investissement.
                                </p>
                                {opAcceptance && (
                                  <p className="text-[11px] font-semibold text-emerald-700">
                                    ✓ Acceptation précédente enregistrée le {new Date(opAcceptance.acceptedAt).toLocaleString('fr-FR')}.
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2.5 pt-1">
                              <button
                                type="button"
                                onClick={() => openClauseStep(selectedOp.id, selectedOffer?.id || selectedOfferId)}
                                className="px-5 py-2.5 rounded-xl bg-[#b8860b] hover:bg-[#996515] text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-sm cursor-pointer transition-colors active:scale-98"
                              >
                                <span>Investir</span>
                                <span className="material-symbols-outlined text-base">arrow_forward</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  downloadClausePdf({
                                    operationTitle: selectedOp.title,
                                    offerTitle: selectedOffer?.title,
                                    category: selectedOp.category,
                                    sharePrice: selectedSharePrice,
                                    clauseText: selectedOp.contractClauseText,
                                    clausePdfUrl: selectedOp.contractClausePdfUrl,
                                    clausePdfName: selectedOp.contractClausePdfName,
                                    investorName: activeInvestor?.name
                                  })
                                }
                                className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-amber-300 text-amber-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                              >
                                <Download className="w-4 h-4 text-[#b8860b]" />
                                <span>Télécharger la clause</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <form onSubmit={handleParticipate} className="space-y-4 pt-2 border-t border-slate-100">
                            {opAcceptance && (
                              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-emerald-900 flex items-center gap-1.5">
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                  <span>
                                    Clause de l&apos;investissement acceptée le {new Date(opAcceptance.acceptedAt).toLocaleString('fr-FR')}
                                  </span>
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openClauseStep(selectedOp.id, selectedOffer?.id || selectedOfferId)}
                                    className="text-[11px] font-bold text-amber-900 hover:underline cursor-pointer"
                                  >
                                    Relire la clause
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      downloadClausePdf({
                                        operationTitle: selectedOp.title,
                                        offerTitle: selectedOffer?.title,
                                        category: selectedOp.category,
                                        sharePrice: selectedSharePrice,
                                        clauseText: selectedOp.contractClauseText,
                                        clausePdfUrl: selectedOp.contractClausePdfUrl,
                                        clausePdfName: selectedOp.contractClausePdfName,
                                        investorName: activeInvestor?.name
                                      })
                                    }
                                    className="text-[11px] font-bold text-emerald-800 hover:underline cursor-pointer"
                                  >
                                    Télécharger PDF
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Étape 1 : Choix de l'Offre au sein de l'Opération */}
                            {currentOffers.length > 0 && (
                              <div className="space-y-2">
                                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                                  <span className="flex items-center gap-1.5">
                                    <span className="material-symbols-outlined text-sm text-amber-600">checklist</span>
                                    <span>Offre d'Investissement Choisie :</span>
                                  </span>
                                  <span className="text-[11px] text-emerald-700 font-bold">
                                    {selectedOffer?.title || 'Offre Standard'}
                                  </span>
                                </label>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {currentOffers.map((off) => {
                                    const isOffSelected = selectedOfferId === off.id || (!selectedOfferId && off.id === currentOffers[0]?.id);
                                    return (
                                      <button
                                        key={off.id}
                                        type="button"
                                        onClick={() => setSelectedOfferId(off.id)}
                                        className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer space-y-1 ${
                                          isOffSelected
                                            ? 'bg-amber-50 border-amber-500 shadow-xs ring-1 ring-amber-400'
                                            : 'bg-white border-slate-200 hover:border-amber-300 hover:bg-slate-50'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold text-xs text-slate-900">{off.title}</span>
                                          <span className="text-[10px] font-mono font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                                            {selectedSharePrice.toLocaleString('fr-FR')} F / part
                                          </span>
                                        </div>
                                        {off.description && (
                                          <p className="text-[11px] text-slate-600 leading-snug">{off.description}</p>
                                        )}
                                        <div className="text-[10px] text-slate-500 flex justify-between pt-1 border-t border-slate-100">
                                          <span>Min: {off.minShares || 1} part</span>
                                          <span className="font-bold text-emerald-700">
                                            {isOffSelected ? '✓ Sélectionnée' : 'Sélectionner'}
                                          </span>
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Étape 2 : Montant et Parts */}
                            <div className="space-y-2">
                              <label className="text-xs font-bold text-slate-700 flex justify-between">
                                <span>Nombre de parts à souscrire :</span>
                                <span className="text-amber-700 font-extrabold font-syne text-sm">
                                  {selectedShares} parts = {(selectedShares * selectedSharePrice).toLocaleString('fr-FR')} FCFA
                                </span>
                              </label>

                              {/* Choix rapides prédéfinis */}
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {[1, 2, 4, 8, 12, 20, 50, 100].map((count) => (
                                  <button
                                    key={count}
                                    type="button"
                                    disabled={count > remainingShares}
                                    onClick={() => setSelectedShares(Math.min(count, remainingShares))}
                                    className={`py-2 px-1 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                      selectedShares === count
                                        ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs'
                                        : count > remainingShares
                                        ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                  >
                                    {count} {count > 1 ? 'parts' : 'part'} ({(count * selectedSharePrice).toLocaleString('fr-FR')} F)
                                  </button>
                                ))}
                              </div>

                              {/* Saisie Libre */}
                              <div className="pt-1">
                                <label className="text-[11px] text-slate-600 font-bold block mb-1">
                                  Ou saisissez librement le nombre de parts :
                                </label>
                                <input
                                  type="number"
                                  min="1"
                                  max={remainingShares}
                                  value={Math.min(selectedShares, remainingShares)}
                                  onChange={(e) => {
                                    const val = parseInt(e.target.value, 10);
                                    setSelectedShares(isNaN(val) || val < 1 ? 1 : Math.min(val, remainingShares));
                                  }}
                                  className="w-full bg-slate-50 border-2 border-slate-300 rounded-xl py-2 px-3 text-sm font-mono font-bold text-slate-900 focus:bg-white focus:border-amber-500 outline-none"
                                  placeholder="Nombre de parts libre..."
                                />
                              </div>
                            </div>

                            {subSuccess && (
                              <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-950 text-xs space-y-2">
                                <div className="flex items-center gap-2">
                                  <span className="material-symbols-outlined text-emerald-600 text-lg">check_circle</span>
                                  <span>
                                    Demande de souscription <strong>{subSuccess}</strong> enregistrée pour <strong>{selectedShares} parts ({(selectedShares * selectedSharePrice).toLocaleString('fr-FR')} FCFA)</strong> !
                                  </span>
                                </div>
                                <p className="text-[11px] text-emerald-800">
                                  Le règlement effectif se fait directement avec l'administrateur du secteur sur WhatsApp. L'administrateur validera ensuite officiellement vos parts.
                                </p>
                                <a
                                  href={`https://wa.me/${sectorContact.raw}?text=${encodeURIComponent(
                                    `Bonjour Administrateur ELECTRO-MEN, j'ai enregistré ma demande de souscription ${subSuccess} pour ${selectedShares} parts (${(selectedShares * selectedSharePrice).toLocaleString('fr-FR')} FCFA) à l'opération "${selectedOp.title}". Je souhaite procéder au règlement.`
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#25D366] text-white font-bold text-xs"
                                >
                                  <span className="material-symbols-outlined text-sm">chat</span>
                                  <span>Régler avec le Responsable sur WhatsApp ({sectorContact.display})</span>
                                </a>
                              </div>
                            )}

                            <div className="pt-2 flex flex-wrap gap-2.5">
                              <button
                                type="submit"
                                disabled={submittingSub || !canInvest || selectedShares > remainingShares}
                                className="flex-1 py-3 px-4 rounded-xl bg-[#b8860b] hover:bg-[#996515] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
                              >
                                <span className="material-symbols-outlined text-base">how_to_reg</span>
                                <span>{submittingSub ? 'En attente...' : 'Investir / Soumettre la Demande'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => onOpenPdfContract({
                                  name: activeInvestor?.name || '',
                                  phone: activeInvestor?.phone || '',
                                  shares: selectedShares,
                                  total: selectedShares * selectedSharePrice,
                                  id: activeInvestor?.id || ''
                                })}
                                className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-base text-amber-700">description</span>
                                <span>Contrat</span>
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    ) : (
                      /* BLOC INVESTISSEMENT FERMÉ */
                      <div className="p-4 rounded-xl bg-slate-100 border border-slate-300 text-slate-700 space-y-2 text-center">
                        <div className="flex items-center justify-center gap-2 text-slate-900 font-bold text-xs">
                          <span className="material-symbols-outlined text-amber-700">lock</span>
                          <span>Investissement fermé / Offre clôturée</span>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Cette offre est définitivement clôturée pour les nouvelles souscriptions. Les parts précédemment acquises restent valides et participent aux distributions de bénéfices.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* =========================================================================
              CONTENU 2 : TABLEAU DE BORD (SOMME INVESTIE & BÉNÉFICES)
              ========================================================================= */}
          {activeSection === 'dashboard' && (
            <div className="space-y-5 animate-fadeIn">
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-amber-800 uppercase tracking-wider block">
                  Portefeuille Personnel Sécurisé
                </span>
                <h2 className="font-syne text-xl font-black text-slate-900">
                  Tableau de Bord de l&apos;Investisseur
                </h2>
                <p className="text-xs text-slate-600">
                  {hasActiveInvestment
                    ? 'Visualisez en temps réel la somme que vous avez investie ainsi que vos bénéfices et dividendes.'
                    : 'Effectuez un premier investissement pour débloquer vos indicateurs financiers, votre solde et vos rendements.'}
                </p>
              </div>

              {!hasActiveInvestment ? (
                <div className="p-6 sm:p-8 rounded-2xl bg-white border-2 border-amber-300 shadow-sm text-center space-y-4">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 border border-amber-300 flex items-center justify-center text-[#b8860b]">
                    <Lock className="w-7 h-7" />
                  </div>
                  <div className="space-y-1.5 max-w-lg mx-auto">
                    <h3 className="font-syne text-lg font-extrabold text-slate-900">
                      Informations financières masquées
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      Aucun investissement actif ou validé n&apos;est encore enregistré sur votre compte. Vous devez d&apos;abord effectuer un premier investissement pour débloquer l&apos;accès au solde, aux rendements et aux détails de votre tableau de bord financier.
                    </p>
                  </div>
                  {hasOpenOffers ? (
                    <div className="pt-1 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setActiveSection('operations')}
                        className="px-6 py-3 rounded-xl bg-[#b8860b] hover:bg-[#996515] text-white font-bold text-xs uppercase tracking-wider shadow-sm cursor-pointer inline-flex items-center gap-2 transition-colors active:scale-98"
                      >
                        <span className="material-symbols-outlined text-base">trending_up</span>
                        <span>Investir</span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs sm:text-sm font-semibold text-amber-800 pt-1">
                      Aucune offre d&apos;investissement n&apos;est disponible pour le moment.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  {/* Cartes Clés du Tableau de bord (Données réelles issues de la base PostgreSQL) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {/* SOMME INVESTIE */}
                    <div className="p-4 rounded-2xl bg-white border-2 border-amber-400 shadow-sm space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-slate-500 uppercase font-bold tracking-wider">
                          Montant Réel Investi
                        </span>
                        <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center">
                          <span className="material-symbols-outlined text-lg">account_balance</span>
                        </div>
                      </div>
                      <div className="font-syne text-2xl font-black text-slate-900">
                        {dashboardStats.totalInvested.toLocaleString('fr-FR')} <span className="text-sm font-normal text-slate-500">FCFA</span>
                      </div>
                      <div className="text-[11px] text-amber-800 font-bold">
                        {dashboardStats.sharesCount} part{dashboardStats.sharesCount > 1 ? 's' : ''} détenue{dashboardStats.sharesCount > 1 ? 's' : ''}
                        {dashboardStats.globalOwnershipPct !== null
                          ? ` · ${dashboardStats.globalOwnershipPct.toFixed(2)}% du capital ouvert`
                          : ''}
                      </div>
                    </div>

                    {/* BÉNÉFICES / DIVIDENDES PERÇUS */}
                    <div className="p-4 rounded-2xl bg-white border-2 border-emerald-400 shadow-sm space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-slate-500 uppercase font-bold tracking-wider">
                          Bénéfices &amp; Dividendes
                        </span>
                        <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center">
                          <span className="material-symbols-outlined text-lg">trending_up</span>
                        </div>
                      </div>
                      <div className="font-syne text-2xl font-black text-emerald-700">
                        +{dashboardStats.dividendsEarned.toLocaleString('fr-FR')} <span className="text-sm font-normal text-slate-500">FCFA</span>
                      </div>
                      <div className="text-[11px] text-emerald-800 font-bold">
                        {dashboardStats.realizedYieldPct !== null
                          ? `+${dashboardStats.realizedYieldPct.toFixed(1)}% perçu sur capital investi`
                          : 'Dividendes réels enregistrés en base'}
                      </div>
                    </div>

                    {/* VALEUR TOTALE DU PORTEFEUILLE */}
                    <div className="p-4 rounded-2xl bg-white border-2 border-amber-300 shadow-sm space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-slate-500 uppercase font-bold tracking-wider">
                          Valorisation Totale
                        </span>
                        <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center">
                          <span className="material-symbols-outlined text-lg">savings</span>
                        </div>
                      </div>
                      <div className="font-syne text-2xl font-black text-amber-900">
                        {(dashboardStats.totalInvested + dashboardStats.dividendsEarned).toLocaleString('fr-FR')} <span className="text-sm font-normal text-slate-500">FCFA</span>
                      </div>
                      <div className="text-[11px] text-amber-800 font-bold">
                        {dashboardStats.globalOwnershipPct !== null
                          ? `Part projet réelle : ${dashboardStats.globalOwnershipPct.toFixed(2)}%`
                          : 'Capital & bénéfices cumulés'}
                      </div>
                    </div>
                  </div>

                  {/* Détail des parts détenues par Boutique et par Opération */}
                  {dashboardStats.enrichedAllocations.length > 0 && (
                    <div className="p-4 rounded-2xl bg-white border border-amber-300 shadow-xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-amber-600 text-lg">pie_chart</span>
                          <span>Répartition réelle de mes parts par Boutique &amp; Opération</span>
                        </h3>
                        <span className="text-[11px] font-bold text-amber-900 bg-amber-100 px-2 py-0.5 rounded">
                          {dashboardStats.enrichedAllocations.length} ligne(s)
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        {dashboardStats.enrichedAllocations.map((alloc) => (
                          <div
                            key={alloc.id}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                          >
                            <div>
                              <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold mb-1">
                                {alloc.sector}
                              </span>
                              <p className="font-bold text-slate-900 leading-snug">{alloc.operationTitle}</p>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="font-syne font-extrabold text-amber-800">
                                {alloc.shares} part{alloc.shares > 1 ? 's' : ''}
                                {alloc.sharePct !== null ? ` (${alloc.sharePct.toFixed(1)}%)` : ''}
                              </div>
                              <div className="text-[11px] font-mono text-slate-600">
                                {(alloc.amount || 0).toLocaleString('fr-FR')} FCFA
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Fiche d'identité Investisseur & Mot de passe attribué */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-syne text-sm font-bold text-slate-900">
                    Informations du Compte Investisseur
                  </h3>
                  <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                    ID : {activeInvestor?.id || ''}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                    <span className="text-slate-400 block text-[10px]">Titulaire du compte :</span>
                    <strong className="text-slate-800">{activeInvestor?.name || ''}</strong>
                  </div>

                  <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                    <span className="text-slate-400 block text-[10px]">Numéro WhatsApp lié :</span>
                    <strong className="text-slate-800">{activeInvestor?.phone || ''}</strong>
                  </div>

                  <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                    <span className="text-slate-400 block text-[10px]">Sécurité du compte :</span>
                    <strong className="text-emerald-700">Mot de passe protégé par chiffrement</strong>
                  </div>

                  <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                    <span className="text-slate-400 block text-[10px]">Date d'enregistrement :</span>
                    <strong className="text-slate-800">{activeInvestor?.createdAt || ''}</strong>
                  </div>
                </div>

                {hasActiveInvestment && (
                  <div className="pt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenWallet('depot')}
                      className="py-2 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                    >
                      <span className="material-symbols-outlined text-sm">add_circle</span>
                      <span>Déposer de l'argent</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenWallet('retrait')}
                      className="py-2 px-3.5 rounded-xl bg-[#b8860b] hover:bg-[#996515] text-white font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                    >
                      <span className="material-symbols-outlined text-sm">payments</span>
                      <span>Retirer de l'argent</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenWallet('history')}
                      className="py-2 px-3 rounded-xl bg-slate-900 text-white hover:bg-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm text-amber-400">account_balance_wallet</span>
                      <span>Mon Portefeuille Cash</span>
                    </button>

                    <button
                      type="button"
                      onClick={onOpenEmailInbox}
                      className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm text-amber-700">mail</span>
                      <span>Boîte de Réception des Mots de Passe</span>
                    </button>
                  </div>
                )}
              </div>

              <form onSubmit={handleChangePassword} className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
                <h3 className="font-syne text-sm font-bold text-slate-900">Sécurité du compte</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                  <InvestorPasswordInput
                    id="investor-current-password"
                    value={currentPassword}
                    onChange={setCurrentPassword}
                    placeholder="Mot de passe actuel"
                    autoComplete="current-password"
                    showHint={false}
                    inputClassName="bg-white border-slate-300 rounded-lg p-2"
                  />
                  <InvestorPasswordInput
                    id="investor-new-password"
                    value={newPassword}
                    onChange={(value) => {
                      setNewPassword(value);
                      if (changeNewPasswordError) setChangeNewPasswordError(null);
                    }}
                    placeholder="Nouveau mot de passe"
                    autoComplete="new-password"
                    showHint={true}
                    error={changeNewPasswordError}
                    inputClassName="bg-white border-slate-300 rounded-lg p-2"
                  />
                  <InvestorPasswordInput
                    id="investor-confirm-new-password"
                    value={confirmNewPassword}
                    onChange={setConfirmNewPassword}
                    placeholder="Confirmer le nouveau mot de passe"
                    autoComplete="new-password"
                    showHint={false}
                    inputClassName="bg-white border-slate-300 rounded-lg p-2"
                  />
                </div>
                {passwordChangeError && <p role="alert" className="text-xs font-semibold text-red-700">{passwordChangeError}</p>}
                {passwordChangeMessage && <p role="status" className="text-xs font-semibold text-emerald-700">{passwordChangeMessage}</p>}
                <button type="submit" disabled={isChangingPassword} className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer">
                  {isChangingPassword ? 'Modification…' : 'Changer mon mot de passe'}
                </button>
              </form>

              {hasActiveInvestment && (
                <section className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-syne text-sm font-bold text-slate-900">Historique de mes souscriptions</h3>
                    <span className="text-[10px] text-slate-500">{subscriptionHistory.length} opération(s)</span>
                  </div>
                  {subscriptionHistoryLoading ? (
                    <p className="text-xs text-slate-500">Chargement de votre historique…</p>
                  ) : subscriptionHistoryError ? (
                    <p role="alert" className="text-xs font-semibold text-red-700">{subscriptionHistoryError}</p>
                  ) : subscriptionHistory.length === 0 ? (
                    <p className="text-xs text-slate-500">Aucune souscription enregistrée pour ce compte.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {subscriptionHistory.map((subscription) => (
                        <li key={subscription.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 py-3 first:pt-0 last:pb-0">
                          <div>
                            <p className="text-xs font-bold text-slate-800">
                              {subscription.operationTitle || subscription.offerTitle || 'Souscription de parts'}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {subscription.requestedAt} • {subscription.shares} part(s) • Prix unitaire : {(subscription.sharePrice || 0).toLocaleString('fr-FR')} FCFA
                            </p>
                            {(subscription.approvedAt || subscription.paidAt || subscription.paymentMethod) && (
                              <p className="text-[10px] text-slate-500">
                                {subscription.approvedAt ? `Validée : ${subscription.approvedAt} ` : ''}
                                {subscription.paidAt ? `Payée : ${subscription.paidAt} ` : ''}
                                {subscription.paymentMethod ? `• ${subscription.paymentMethod}` : ''}
                              </p>
                            )}
                          </div>
                          <div className="sm:text-right">
                            <p className="text-xs font-bold text-slate-900">
                              {(subscription.totalAmount || 0).toLocaleString('fr-FR')} FCFA
                            </p>
                            <p className="text-[10px] text-amber-800 font-semibold">
                              {subscription.status === 'paid_and_issued'
                                ? 'Parts attribuées'
                                : subscription.status === 'approved_pending_payment'
                                  ? 'En attente de paiement'
                                  : subscription.status === 'rejected'
                                    ? 'Refusée'
                                    : 'En attente de validation'}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>
          )}

          {/* =========================================================================
              CONTENU 3 : ACTIVITÉS DE L'ENTREPRISE (PHOTOS DE RÉUSSITE & DOCUMENTS)
              ========================================================================= */}
          {activeSection === 'activities' && (
            <div className="space-y-5 animate-fadeIn">
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-amber-800 uppercase tracking-wider block">
                  Réalisations &amp; Transparence
                </span>
                <h2 className="font-syne text-xl font-black text-slate-900">
                  Activités de l'Entreprise, Photos de Réussite &amp; Documents
                </h2>
                <p className="text-xs text-slate-600">
                  Consultez les photos des projets concrétisés et téléchargez les documents légaux et financiers.
                </p>
              </div>

              {/* Réalisations Certifiées des Projets Industriels (Sans images non autorisées) */}
              <div className="space-y-2">
                <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-amber-600">verified</span>
                  <span>Jalons &amp; Réalisations Officielles des Projets Industriels</span>
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {activities.length === 0 ? (
                    <div className="sm:col-span-2 p-8 text-center bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl space-y-2">
                      <span className="material-symbols-outlined text-4xl text-slate-300">photo_library</span>
                      <h4 className="font-syne text-sm font-bold text-slate-800">Aucune activité publiée</h4>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Les réalisations, photos de projets et jalons industriels apparaîtront ici dès leur publication par l'administrateur.
                      </p>
                    </div>
                  ) : (
                    activities.map((act) => (
                      <div
                        key={act.id}
                        className="rounded-2xl border-2 border-amber-300 bg-amber-50/30 p-4 flex flex-col justify-between gap-3 shadow-xs transition-all hover:shadow-sm"
                      >
                        {(act.imageUrl || act.photoUrl) && (
                          <div className="aspect-video w-full rounded-xl overflow-hidden bg-slate-100 border border-slate-200 mb-1">
                            <img src={act.imageUrl || act.photoUrl} alt={act.title} className="w-full h-full object-cover" />
                          </div>
                        )}
                        <div className="flex items-start justify-between gap-2">
                          <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-800 shadow-2xs shrink-0">
                            <span className="material-symbols-outlined text-2xl text-amber-600">{act.icon || 'precision_manufacturing'}</span>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            {act.badge && (
                              <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-amber-300 text-[10px] font-bold">
                                {act.badge}
                              </span>
                            )}
                            {act.sector && (
                              <span className="text-[10px] font-mono text-slate-500 font-semibold">{act.sector}</span>
                            )}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <h4 className="font-syne text-sm font-bold text-slate-900">{act.title}</h4>
                          <p className="text-xs text-slate-600 leading-relaxed">{act.description || act.desc}</p>
                          {act.date && (
                            <span className="text-[10px] text-slate-400 font-mono block mt-1">Date : {act.date}</span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Documents Légaux & Financiers Téléchargeables */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-syne text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-amber-700">description</span>
                    <span>Documents Juridiques &amp; Règlement Officiel</span>
                  </h3>
                  <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-300">
                    Règlement Officiel &amp; RCCM
                  </span>
                </div>

                {/* CARTE VEDETTE : RÈGLEMENT OFFICIEL ELECTRO-MEN (11 PAGES) FOURNI PAR LA DIRECTION */}
                <div className="p-4 sm:p-5 rounded-2xl bg-linear-to-br from-amber-50 via-white to-amber-100/40 border-2 border-amber-400 shadow-md space-y-3.5">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center font-bold shadow-sm shrink-0">
                        <span className="material-symbols-outlined text-2xl">gavel</span>
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-syne text-sm sm:text-base font-black text-slate-900">
                            Règles &amp; Statuts du Groupe d'Investissement ELECTRO-MEN
                          </h4>
                          <span className="px-2 py-0.2 rounded bg-amber-200 text-amber-950 text-[10px] font-mono font-bold">
                            11 Pages Officielles
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 font-medium">
                          Signé à Bobo-Dioulasso par <strong className="text-slate-900">M. PARE Badra Aliyou Haidara</strong>, Technicien Supérieur.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 bg-white/90 rounded-xl border border-amber-200 text-xs text-slate-700 space-y-1.5 leading-relaxed">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div>• <strong>Valeur unitaire :</strong> variable selon l'opération sélectionnée</div>
                      <div>• <strong>Modalité :</strong> Versement direct des dividendes validés</div>
                      <div>• <strong>Droit de vote :</strong> 1 Part = 1 Voix en Assemblée</div>
                      <div>• <strong>Modalités :</strong> Suivi des cycles de commande, rachat &amp; sortie</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <a
                      href="/assets/aistudio/Note_Regle_f4d3053f.pdf"
                      download="Regles_Officielles_ELECTRO-MEN.pdf"
                      className="px-4 py-2 rounded-xl btn-gold-prestige font-bold text-xs flex items-center gap-2 cursor-pointer shadow-sm active:scale-95"
                    >
                      <span className="material-symbols-outlined text-base">download</span>
                      <span>Télécharger le PDF</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => setIsPdfRulesModalOpen(true)}
                      className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
                    >
                      <span className="material-symbols-outlined text-base text-amber-400">visibility</span>
                      <span>Lire le Document</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {documents.length === 0 ? (
                    <div className="sm:col-span-2 p-6 text-center bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-400 italic">
                      Aucun document additionnel publié. L'administrateur publiera ici les rapports et bilans officiels.
                    </div>
                  ) : (
                    documents.map((doc) => (
                      <div
                        key={doc.id}
                        onClick={() => {
                          const safeDocUrl = sanitizeSafeNavigationUrl(doc.url || doc.fileUrl);
                          if (safeDocUrl) {
                            window.open(safeDocUrl, '_blank', 'noopener,noreferrer');
                          } else if (doc.url || doc.fileUrl) {
                            alert('Ce lien de document n’est pas autorisé.');
                          } else if (activeInvestor) {
                            onOpenPdfContract({
                              name: activeInvestor.name,
                              phone: activeInvestor.phone,
                              shares: activeInvestor.sharesCount || 0,
                              total: activeInvestor.totalInvested || 0,
                              id: activeInvestor.id
                            });
                          } else {
                            alert(`Document "${doc.title}" disponible auprès de la Direction.`);
                          }
                        }}
                        className="p-3.5 rounded-xl bg-white border border-slate-200 hover:border-amber-400 hover:shadow-sm transition-all flex items-center justify-between cursor-pointer group"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-xl">picture_as_pdf</span>
                          </div>
                          <div>
                            <h5 className="font-syne text-xs font-bold text-slate-900 group-hover:text-amber-700 transition-colors">
                              {doc.title}
                            </h5>
                            <span className="text-[10px] text-slate-500">
                              {doc.format || 'PDF Juridique'} • {doc.size || '1.0 Mo'}
                            </span>
                          </div>
                        </div>
                        <span className="material-symbols-outlined text-slate-400 group-hover:text-amber-700 text-lg">
                          download
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              CONTENU 4 : MESSAGERIE ENTRE INVESTISSEURS (RÉSEAU COMMUNAUTAIRE)
              ========================================================================= */}
          {activeSection === 'messages' && (
            <div className="space-y-4 animate-fadeIn">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-amber-800 uppercase tracking-wider block">
                    Espace d'Échange Exclusif
                  </span>
                  <h2 className="font-syne text-xl font-black text-slate-900">
                    Messagerie &amp; Discussion des Investisseurs
                  </h2>
                  <p className="text-xs text-slate-600">
                    Échangez par écrit avec les autres associés, posez vos questions et recevez les réponses de la Direction.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCustomOrderOpen(true)}
                  className="px-3.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs cursor-pointer shrink-0 transition-colors"
                >
                  <span className="material-symbols-outlined text-base">edit_note</span>
                  <span>Commander un article non listé / Écrire ma commande</span>
                </button>
              </div>

              {/* BANNIÈRE SI LA MESSAGERIE EST FERMÉE PAR L'ADMINISTRATEUR */}
              {!isMessagingOpen && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-400 text-amber-950 flex items-center gap-3 shadow-sm animate-fadeIn">
                  <span className="material-symbols-outlined text-2xl text-amber-600 shrink-0">lock</span>
                  <div className="text-xs">
                    <strong className="block font-bold">Messagerie Suspendue / Fermée par l'Administrateur</strong>
                    <span>
                      Les nouveaux envois de messages sont temporairement fermés par la Direction. La lecture des messages et annonces officielles reste accessible.
                    </span>
                  </div>
                </div>
              )}

              {/* Boîte de discussion */}
              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm flex flex-col h-[430px]">
                {/* Header du Chat */}
                <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        isMessagingOpen ? 'bg-emerald-500 animate-pulse' : 'bg-red-500'
                      }`}
                    ></span>
                    <span className="font-bold text-slate-800">
                      Canal Général des Investisseurs ELECTRO-MEN
                    </span>
                    <span
                      className={`px-2 py-0.2 rounded text-[10px] font-bold ${
                        isMessagingOpen
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {isMessagingOpen ? 'Ouvert' : 'Fermé'}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono">
                    {activeMessages.length} messages
                  </span>
                </div>

                {/* Messages scrollables */}
                <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50/50">
                  {activeMessages.length === 0 ? (
                    <div className="text-center text-xs text-slate-400 italic py-10">
                      Aucun message dans le canal pour le moment. Soyez le premier à écrire !
                    </div>
                  ) : (
                    activeMessages.map((msg) => {
                      const isMe = activeInvestor ? msg.senderName === activeInvestor.name : false;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <span
                              className={`text-[11px] font-bold ${
                                msg.isOfficial ? 'text-amber-800' : 'text-slate-800'
                              }`}
                            >
                              {msg.senderName}
                            </span>
                            {msg.isOfficial && (
                              <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[9px] font-bold flex items-center gap-0.5">
                                <span className="material-symbols-outlined text-[11px]">verified</span>
                                <span>Direction / Admin</span>
                              </span>
                            )}
                            <span className="text-[9px] text-slate-400">{msg.timestamp}</span>
                          </div>
                          <div
                            className={`p-3 rounded-2xl max-w-sm sm:max-w-md text-xs leading-relaxed shadow-xs space-y-2 ${
                              isMe
                                ? 'bg-slate-900 text-white rounded-tr-none'
                                : msg.isOfficial
                                ? 'bg-amber-100 text-amber-950 border border-amber-300 rounded-tl-none font-medium'
                                : 'bg-white text-slate-800 border border-slate-200 rounded-tl-none'
                            }`}
                          >
                            <span>{msg.text}</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Input d'envoi de message écrit */}
                <form
                  onSubmit={handleSendMessage}
                  className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
                >
                  <input
                    type="text"
                    disabled={!isMessagingOpen || isSendingMessage}
                    value={newMessageText}
                    onChange={(e) => setNewMessageText(e.target.value)}
                    placeholder={
                      isMessagingOpen
                        ? 'Écrire un message aux autres associés et à l’administrateur...'
                        : 'La messagerie est actuellement fermée par l’administrateur.'
                    }
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 focus:bg-white focus:border-amber-500 outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                  <button
                    type="submit"
                    disabled={!isMessagingOpen || !newMessageText.trim() || isSendingMessage}
                    className="py-2 px-4 rounded-xl btn-gold-prestige font-bold text-xs flex items-center gap-1 cursor-pointer active:scale-95 shadow-xs disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    <span>{isSendingMessage ? 'En attente...' : 'Envoyer'}</span>
                    <span className="material-symbols-outlined text-sm">send</span>
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          MODAL DE CONSULTATION DU RÈGLEMENT OFFICIEL EN PDF (LECTEUR INTÉGRÉ)
          ========================================================================= */}
      {isPdfRulesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-4xl h-[90vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden border-2 border-amber-400">
            {/* Header du modal */}
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-amber-400 text-2xl">menu_book</span>
                <div>
                  <h3 className="font-syne text-sm sm:text-base font-bold text-white">
                    Règles Officielles du Groupe d'Investissement ELECTRO-MEN
                  </h3>
                  <span className="text-[11px] text-slate-300">
                    Document de référence officiel (11 pages) • Signé M. PARE Badra Aliyou Haidara
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href="/assets/aistudio/Note_Regle_f4d3053f.pdf"
                  download="Regles_Officielles_ELECTRO-MEN.pdf"
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-sm">download</span>
                  <span className="hidden sm:inline">Télécharger</span>
                </a>
                <button
                  type="button"
                  onClick={() => setIsPdfRulesModalOpen(false)}
                  className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border-2 border-amber-400">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-amber-400 text-xl">badge</span>
                <h3 className="font-syne font-bold text-sm text-white">Références de Votre Compte</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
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
                  <>
                    <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                      <span className="text-slate-500">Parts Détenues :</span>
                      <span className="font-bold text-emerald-700">{activeInvestor.sharesCount} part(s)</span>
                    </div>
                    <div className="flex justify-between items-center py-1.5">
                      <span className="text-slate-500">Total Investi Validé :</span>
                      <span className="font-extrabold text-slate-900">{activeInvestor.totalInvested.toLocaleString('fr-FR')} FCFA</span>
                    </div>
                  </>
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
                  className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-sm">content_copy</span>
                  <span>Copier les Références</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAccountModal(false)}
                  className="py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer"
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
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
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
                className="px-4 py-2 rounded-lg bg-[#b8860b] hover:bg-[#996515] text-white text-xs font-semibold cursor-pointer"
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
            className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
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
                  className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={!clauseCheckboxChecked || clauseSubmitting}
                  onClick={handleAcceptClauseAndContinue}
                  className="px-5 py-2.5 rounded-xl bg-[#b8860b] hover:bg-[#996515] text-white text-xs font-bold flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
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
