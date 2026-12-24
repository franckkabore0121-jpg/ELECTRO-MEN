import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  Landmark,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  Smartphone,
  User
} from 'lucide-react';
import type {
  InvestorContactPayload,
  InvestorExitReferencePayload,
  InvestorOperationSummary,
  InvestorSpaceCallbacks,
  InvestorSpaceTab,
  InvestorSubscriptionEntry,
  InvestorSummaryProfile,
  SharePaymentMethod,
  SharePurchaseReceipt
} from './types.ts';

export interface InvestorSignatureSpaceProps extends InvestorSpaceCallbacks {
  investor: InvestorSummaryProfile;
  operations: InvestorOperationSummary[];
  subscriptions: InvestorSubscriptionEntry[];
  subscriptionsLoading?: boolean;
  subscriptionsError?: string | null;
  walletBalance: number;
  investmentsOpen: boolean;
  initialTab?: InvestorSpaceTab;
  initialOperationId?: string;
}

const QUICK_QUANTITIES = [1, 2, 5, 10, 25, 50];

const PAYMENT_OPTIONS: Array<{
  id: SharePaymentMethod;
  label: string;
  detail: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  {
    id: 'mobile_money',
    label: 'Mobile Money',
    detail: 'Orange Money · Moov · Wave',
    icon: Smartphone
  },
  {
    id: 'virement',
    label: 'Virement',
    detail: 'Banque locale ou UEMOA',
    icon: Landmark
  },
  {
    id: 'carte',
    label: 'Carte',
    detail: 'Visa · Mastercard',
    icon: CreditCard
  }
];

const EXIT_PROVIDERS = [
  'Orange Money',
  'Moov Money',
  'Wave',
  'Virement bancaire'
];

function formatFcfa(amount: number): string {
  return `${Math.round(Number(amount || 0)).toLocaleString('fr-FR')} FCFA`;
}

function getStatusMeta(status: InvestorSummaryProfile['status']): {
  label: string;
  textClass: string;
  dotBorderClass: string;
} {
  switch (status) {
    case 'approuve':
      return {
        label: 'Approuvé',
        textClass: 'text-emerald-300',
        dotBorderClass: 'border-emerald-400/35 bg-emerald-500/10'
      };
    case 'en_attente':
      return {
        label: 'En attente',
        textClass: 'text-[#F3D06B]',
        dotBorderClass: 'border-[#D4AF37]/40 bg-[#D4AF37]/10'
      };
    case 'refuse':
    case 'suspendu':
    case 'bloque':
      return {
        label: status === 'refuse' ? 'Refusé' : status === 'suspendu' ? 'Suspendu' : 'Bloqué',
        textClass: 'text-rose-300',
        dotBorderClass: 'border-rose-400/35 bg-rose-500/10'
      };
    default:
      return {
        label: 'Non vérifié',
        textClass: 'text-zinc-300',
        dotBorderClass: 'border-zinc-700 bg-zinc-800/60'
      };
  }
}

function getSubscriptionStatusMeta(status: string): { label: string; className: string } {
  if (status === 'paid_and_issued') {
    return { label: 'Validée', className: 'text-emerald-300' };
  }
  if (status === 'approved_pending_payment') {
    return { label: 'À régler', className: 'text-[#F3D06B]' };
  }
  if (status === 'rejected') {
    return { label: 'Refusée', className: 'text-rose-300' };
  }
  return { label: 'En attente', className: 'text-[#F3D06B]' };
}

const NAV_TABS: Array<{ id: InvestorSpaceTab; label: string }> = [
  { id: 'profile', label: 'Compte & Profil' },
  { id: 'contact', label: 'Contact' },
  { id: 'password', label: 'Mot de passe' },
  { id: 'exit_reference', label: 'Référence de sortie' },
  { id: 'buy_shares', label: 'Acheter des parts' }
];

const DARK_INPUT_CLASS =
  'w-full min-h-[44px] rounded-xl bg-[#0D1015] border border-[#2A303C] px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition-colors focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 disabled:opacity-50';

const GOLD_CTA_CLASS =
  'min-h-[46px] px-5 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F3D06B] to-[#D4AF37] text-[#0B0D10] font-semibold text-sm transition-all cursor-pointer hover:brightness-105 active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:brightness-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3D06B]';

const SECONDARY_BTN_CLASS =
  'min-h-[44px] px-4 rounded-xl bg-[#181C24] hover:bg-[#1F2530] border border-[#2E3543] text-zinc-100 font-medium text-xs sm:text-sm transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37]';

export const InvestorSignatureSpace: React.FC<InvestorSignatureSpaceProps> = ({
  investor,
  operations,
  subscriptions,
  subscriptionsLoading = false,
  subscriptionsError = null,
  walletBalance,
  investmentsOpen,
  initialTab,
  initialOperationId,
  onSaveContact,
  onChangePassword,
  onSubmitExitReference,
  onAcceptClause,
  onSubmitPurchase,
  onDownloadClause,
  onOpenContract,
  onOpenWallet,
  onLogout
}) => {
  const [activeTab, setActiveTab] = useState<InvestorSpaceTab>(initialTab || 'profile');
  const [selectedOpId, setSelectedOpId] = useState<string>(initialOperationId || operations[0]?.id || '');

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (operations.length === 0) return;
    if (!selectedOpId || !operations.some((op) => op.id === selectedOpId)) {
      setSelectedOpId(operations[0].id);
    }
  }, [operations, selectedOpId]);

  const selectedOp = useMemo(
    () => operations.find((op) => op.id === selectedOpId) || operations[0] || null,
    [operations, selectedOpId]
  );

  // Contact state (source de vérité : serveur / base de données)
  const [contact, setContact] = useState<InvestorContactPayload>(() => ({
    email: investor.email || '',
    phone: investor.phone || '',
    whatsapp: investor.whatsapp || investor.phone || '',
    city: investor.city || '',
    country: investor.country || 'Burkina Faso'
  }));
  useEffect(() => {
    setContact({
      email: investor.email || '',
      phone: investor.phone || '',
      whatsapp: investor.whatsapp || investor.phone || '',
      city: investor.city || '',
      country: investor.country || 'Burkina Faso'
    });
  }, [investor.id, investor.email, investor.phone, investor.whatsapp, investor.city, investor.country]);
  const [contactSaving, setContactSaving] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactSuccess, setContactSuccess] = useState<string | null>(null);

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  // Exit reference state (source de vérité : serveur / base de données)
  const [exitRef, setExitRef] = useState<InvestorExitReferencePayload>(() => ({
    provider: investor.exitReference?.provider || 'Orange Money',
    accountNumber: investor.exitReference?.accountNumber || investor.phone || '',
    accountHolder: investor.exitReference?.accountHolder || investor.name || '',
    sharesCount: investor.exitReference?.sharesCount ?? Math.max(0, investor.sharesCount || 0),
    reason: investor.exitReference?.reason || '',
    referenceCode: investor.exitReference?.referenceCode,
    updatedAt: investor.exitReference?.updatedAt
  }));
  useEffect(() => {
    if (!investor.exitReference) return;
    setExitRef({
      provider: investor.exitReference.provider || 'Orange Money',
      accountNumber: investor.exitReference.accountNumber || investor.phone || '',
      accountHolder: investor.exitReference.accountHolder || investor.name || '',
      sharesCount: investor.exitReference.sharesCount ?? Math.max(0, investor.sharesCount || 0),
      reason: investor.exitReference.reason || '',
      referenceCode: investor.exitReference.referenceCode,
      updatedAt: investor.exitReference.updatedAt
    });
  }, [investor.id, investor.exitReference, investor.name, investor.phone, investor.sharesCount]);
  const [exitSaving, setExitSaving] = useState(false);
  const [exitError, setExitError] = useState<string | null>(null);
  const [exitSuccess, setExitSuccess] = useState<string | null>(null);

  // Clause guard + Purchase studio state
  const [localAcceptedByOp, setLocalAcceptedByOp] = useState<Record<string, string>>({});
  const [clauseChecked, setClauseChecked] = useState(false);
  const [clauseSubmitting, setClauseSubmitting] = useState(false);
  const [clauseError, setClauseError] = useState<string | null>(null);

  const [quantity, setQuantity] = useState<number>(1);
  const [paymentMethod, setPaymentMethod] = useState<SharePaymentMethod>('mobile_money');
  const [purchaseSubmitting, setPurchaseSubmitting] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SharePurchaseReceipt | null>(null);

  useEffect(() => {
    setClauseChecked(false);
    setClauseError(null);
    setPurchaseError(null);
    setReceipt(null);
    if (selectedOp) {
      const remaining = Math.max(1, selectedOp.availableShares - selectedOp.subscribedShares);
      setQuantity(Math.min(Math.max(1, selectedOp.minShares || 1), remaining));
    }
  }, [selectedOp?.id]);

  const statusMeta = getStatusMeta(investor.status);
  const estimatedValue = useMemo(() => {
    if (investor.totalInvested > 0) {
      return investor.totalInvested + Math.max(0, investor.dividendsEarned || 0);
    }
    if (investor.sharesCount > 0 && selectedOp?.sharePrice) {
      return investor.sharesCount * selectedOp.sharePrice;
    }
    return 0;
  }, [investor.totalInvested, investor.dividendsEarned, investor.sharesCount, selectedOp?.sharePrice]);

  const pendingSubscriptions = useMemo(
    () => subscriptions.filter((sub) => sub.status !== 'paid_and_issued' && sub.status !== 'rejected'),
    [subscriptions]
  );

  const remainingShares = selectedOp
    ? Math.max(0, selectedOp.availableShares - selectedOp.subscribedShares)
    : 0;
  const minShares = selectedOp ? Math.max(1, selectedOp.minShares || 1) : 1;
  const maxBuyable = selectedOp
    ? Math.max(0, Math.min(remainingShares, selectedOp.maxShares || remainingShares || 0))
    : 0;

  const isClauseAccepted = Boolean(
    selectedOp && (selectedOp.clauseAcceptedAt || localAcceptedByOp[selectedOp.id])
  );
  const hasClauseContent = Boolean(
    selectedOp && (selectedOp.clauseText.trim() || selectedOp.clausePdfUrl.trim())
  );
  const isOperationOpen = Boolean(
    selectedOp &&
      investmentsOpen &&
      selectedOp.offerStatus === 'Ouvert' &&
      selectedOp.sharePrice > 0 &&
      remainingShares > 0
  );
  const requiresOnboardingClause = Boolean(selectedOp && !isClauseAccepted);

  const unitPrice = selectedOp?.sharePrice || 0;
  const safeQuantity = maxBuyable > 0 ? Math.min(Math.max(minShares, quantity), maxBuyable) : Math.max(1, quantity);
  const totalAmount = safeQuantity * unitPrice;

  const handleSaveContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactError(null);
    setContactSuccess(null);
    if (!contact.email.trim() || !contact.email.includes('@')) {
      setContactError('Adresse e-mail invalide.');
      return;
    }
    if (!contact.phone.trim()) {
      setContactError('Numéro de téléphone requis.');
      return;
    }
    if (!onSaveContact) {
      setContactError('Service de sauvegarde des coordonnées indisponible.');
      return;
    }
    setContactSaving(true);
    try {
      const normalizedContact: InvestorContactPayload = {
        email: contact.email.trim().toLowerCase(),
        phone: contact.phone.trim(),
        whatsapp: contact.whatsapp.trim() || contact.phone.trim(),
        city: contact.city.trim(),
        country: contact.country.trim()
      };
      const res = await onSaveContact(normalizedContact);
      if (!res.ok) {
        setContactError(res.error || 'Échec de l’enregistrement.');
        return;
      }
      setContact(normalizedContact);
      setContactSuccess(res.message || 'Coordonnées enregistrées.');
    } catch {
      setContactError('Impossible de sauvegarder pour le moment.');
    } finally {
      setContactSaving(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);
    if (!currentPassword) {
      setPasswordError('Mot de passe actuel requis.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('8 caractères minimum requis.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Confirmation différente.');
      return;
    }
    if (!onChangePassword) {
      setPasswordError('Service de sécurité non branché.');
      return;
    }
    setPasswordSaving(true);
    try {
      const res = await onChangePassword({
        currentPassword,
        newPassword,
        confirmPassword
      });
      if (!res.ok) {
        setPasswordError(res.error || 'Modification impossible.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess(res.message || 'Mot de passe mis à jour.');
    } catch {
      setPasswordError('Erreur réseau. Veuillez réessayer.');
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleExitRefSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setExitError(null);
    setExitSuccess(null);
    if (!exitRef.accountNumber.trim()) {
      setExitError('Numéro ou compte de réception requis.');
      return;
    }
    if (!exitRef.accountHolder.trim()) {
      setExitError('Nom du titulaire requis.');
      return;
    }
    if (!onSubmitExitReference) {
      setExitError('Service de référence de sortie indisponible.');
      return;
    }
    setExitSaving(true);
    try {
      const payload: InvestorExitReferencePayload = {
        ...exitRef,
        accountNumber: exitRef.accountNumber.trim(),
        accountHolder: exitRef.accountHolder.trim(),
        sharesCount: Math.max(0, Number(exitRef.sharesCount || 0)),
        reason: exitRef.reason.trim()
      };
      const res = await onSubmitExitReference(payload);
      if (!res.ok) {
        setExitError(res.error || 'Validation impossible.');
        return;
      }
      const saved: InvestorExitReferencePayload = res.exitReference || {
        ...payload,
        referenceCode: res.referenceCode || exitRef.referenceCode
      };
      setExitRef(saved);
      setExitSuccess(
        res.message ||
          (saved.referenceCode
            ? `Référence ${saved.referenceCode} enregistrée.`
            : 'Référence de sortie enregistrée.')
      );
    } catch {
      setExitError('Erreur lors de l’enregistrement.');
    } finally {
      setExitSaving(false);
    }
  };

  const handleAcceptClause = async () => {
    if (!selectedOp) return;
    if (!clauseChecked) {
      setClauseError('Cochez la case d’acceptation pour continuer.');
      return;
    }
    setClauseSubmitting(true);
    setClauseError(null);
    try {
      if (onAcceptClause) {
        const res = await onAcceptClause(selectedOp);
        if (!res.ok) {
          setClauseError(res.error || 'Impossible de valider la clause.');
          return;
        }
        setLocalAcceptedByOp((prev) => ({
          ...prev,
          [selectedOp.id]: res.acceptedAt || new Date().toISOString()
        }));
      } else {
        setLocalAcceptedByOp((prev) => ({
          ...prev,
          [selectedOp.id]: new Date().toISOString()
        }));
      }
    } catch {
      setClauseError('Erreur réseau lors de la validation.');
    } finally {
      setClauseSubmitting(false);
    }
  };

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOp || purchaseSubmitting) return;
    setPurchaseError(null);

    if (!isClauseAccepted) {
      setPurchaseError('Acceptez la clause avant de payer.');
      return;
    }
    if (investor.status !== 'approuve') {
      setPurchaseError('Compte en attente d’approbation administrative.');
      return;
    }
    if (!isOperationOpen || maxBuyable < 1) {
      setPurchaseError('Aucune part disponible sur cette opération.');
      return;
    }
    if (!onSubmitPurchase) {
      setPurchaseError('Module de souscription non branché.');
      return;
    }

    setPurchaseSubmitting(true);
    try {
      const res = await onSubmitPurchase({
        operation: selectedOp,
        shares: safeQuantity,
        unitPrice,
        totalAmount,
        paymentMethod
      });
      if (!res.ok || !res.receipt) {
        setPurchaseError(res.error || 'Souscription refusée. Réessayez.');
        return;
      }
      setReceipt(res.receipt);
    } catch {
      setPurchaseError('Serveur indisponible. Réessayez.');
    } finally {
      setPurchaseSubmitting(false);
    }
  };

  const clauseAcceptedDate = selectedOp
    ? selectedOp.clauseAcceptedAt || localAcceptedByOp[selectedOp.id]
    : undefined;

  return (
    <div className="w-full max-w-5xl mx-auto rounded-2xl bg-[#0B0D10] text-zinc-100 border border-[#242934] shadow-[0_24px_60px_rgba(0,0,0,0.45)] overflow-hidden">
      {/* 1. EN-TÊTE PROFIL SIGNATURE */}
      <header className="p-5 sm:p-7 border-b border-[#1E232D] bg-gradient-to-b from-[#12161E] to-[#0B0D10]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
              <span className="font-mono text-[#F3D06B] tabular-nums">{investor.id}</span>
              <span className="text-zinc-600" aria-hidden="true">·</span>
              <span className={`font-semibold px-2 py-0.5 rounded-md border ${statusMeta.dotBorderClass} ${statusMeta.textClass}`}>
                {statusMeta.label}
              </span>
            </div>
            <h1 className="font-syne text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
              {investor.name}
            </h1>
            <p className="text-xs text-zinc-400 truncate">{investor.email}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('buy_shares')}
              className={`${GOLD_CTA_CLASS} min-h-[44px] px-4 text-xs sm:text-sm inline-flex items-center gap-1.5 whitespace-nowrap`}
            >
              <span>Acheter des parts</span>
              <ArrowUpRight className="w-4 h-4 shrink-0" strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Déconnexion"
              className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-[#161A22] hover:bg-rose-500/15 border border-[#262C38] hover:border-rose-400/40 text-zinc-300 hover:text-rose-200 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 text-xs font-medium"
            >
              <LogOut className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span className="hidden sm:inline">Sortir</span>
            </button>
          </div>
        </div>

        {/* 3 Métriques clés signature */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-6 mt-5 border-t border-[#1C212B]">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="text-left group cursor-pointer rounded-xl p-3 -m-1 hover:bg-[#131720] transition-colors"
          >
            <span className="block text-[11px] font-medium text-zinc-400">Parts détenues</span>
            <span className="block mt-1 font-syne text-xl sm:text-2xl font-bold text-white tabular-nums">
              {investor.sharesCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="text-left group cursor-pointer rounded-xl p-3 -m-1 hover:bg-[#131720] transition-colors"
          >
            <span className="block text-[11px] font-medium text-zinc-400">Valeur estimée</span>
            <span className="block mt-1 font-syne text-xl sm:text-2xl font-bold text-[#F3D06B] tabular-nums">
              {formatFcfa(estimatedValue)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('exit_reference')}
            className="text-left group cursor-pointer rounded-xl p-3 -m-1 hover:bg-[#131720] transition-colors"
          >
            <span className="block text-[11px] font-medium text-zinc-400">Référence de sortie</span>
            <span className="block mt-1 font-mono text-base sm:text-lg font-semibold text-zinc-100 tabular-nums truncate">
              {exitRef.referenceCode || 'À définir'}
            </span>
          </button>
        </div>
      </header>

      {/* 2. BARRE DE NAVIGATION NETTE */}
      <nav
        aria-label="Navigation Espace Investisseur"
        className="flex items-center gap-1 px-4 sm:px-6 py-2.5 border-b border-[#1E232D] bg-[#0E1117] overflow-x-auto no-scrollbar"
      >
        {NAV_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[42px] px-3.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#D4AF37]/15 text-[#F3D06B] border border-[#D4AF37]/40'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#171B24] border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* CONTENU PRINCIPAL */}
      <main className="p-5 sm:p-7 space-y-6">
        {/* ONGLET 1 : COMPTE & PROFIL */}
        {activeTab === 'profile' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <section className="lg:col-span-7 p-5 rounded-2xl bg-[#12161E] border border-[#232936] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-syne text-base font-semibold text-white flex items-center gap-2">
                    <User className="w-4 h-4 text-[#D4AF37]" strokeWidth={1.75} />
                    <span>Références du compte</span>
                  </h2>
                  <span className={`text-xs font-semibold ${statusMeta.textClass}`}>
                    {statusMeta.label}
                  </span>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#1E2430] text-sm">
                  <div>
                    <dt className="text-[11px] text-zinc-500">Titulaire</dt>
                    <dd className="mt-0.5 font-medium text-zinc-100">{investor.name}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">Code investisseur</dt>
                    <dd className="mt-0.5 font-mono text-[#F3D06B] tabular-nums">{investor.id}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">E-mail</dt>
                    <dd className="mt-0.5 font-medium text-zinc-200 truncate">{contact.email || investor.email}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">Inscription</dt>
                    <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">{investor.createdAt}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">Téléphone</dt>
                    <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">
                      {contact.phone || investor.phone || 'Non renseigné'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">Référence de sortie</dt>
                    <dd className="mt-0.5 font-mono text-zinc-200 tabular-nums">
                      {exitRef.referenceCode ? `${exitRef.referenceCode} · ${exitRef.provider}` : 'Non définie'}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="lg:col-span-5 p-5 rounded-2xl bg-[#12161E] border border-[#232936] flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <h2 className="font-syne text-base font-semibold text-white">Résumé financier</h2>
                  <div className="space-y-3 pt-3 border-t border-[#1E2430] text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Capital engagé</span>
                      <span className="font-mono font-semibold text-white tabular-nums">
                        {formatFcfa(investor.totalInvested)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Dividendes perçus</span>
                      <span className="font-mono font-semibold text-emerald-300 tabular-nums">
                        +{formatFcfa(investor.dividendsEarned)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Solde disponible</span>
                      <span className="font-mono font-semibold text-[#F3D06B] tabular-nums">
                        {formatFcfa(walletBalance)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {onOpenWallet && (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenWallet('depot')}
                        className={`${SECONDARY_BTN_CLASS} inline-flex items-center justify-center gap-1.5`}
                      >
                        <ArrowDownToLine className="w-3.5 h-3.5 text-[#D4AF37]" strokeWidth={1.75} />
                        <span>Déposer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenWallet('retrait')}
                        className={`${SECONDARY_BTN_CLASS} inline-flex items-center justify-center gap-1.5`}
                      >
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#D4AF37]" strokeWidth={1.75} />
                        <span>Retirer</span>
                      </button>
                    </>
                  )}
                </div>
              </section>
            </div>

            {/* Opérations / Souscriptions */}
            <section className="p-5 rounded-2xl bg-[#12161E] border border-[#232936] space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-syne text-base font-semibold text-white">Mes opérations</h2>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {subscriptions.length} ligne{subscriptions.length > 1 ? 's' : ''}
                  {pendingSubscriptions.length > 0 ? ` · ${pendingSubscriptions.length} en cours` : ''}
                </span>
              </div>

              {subscriptionsLoading ? (
                <div className="space-y-2.5">
                  <div className="h-11 rounded-lg bg-[#191E28] animate-pulse" />
                  <div className="h-11 rounded-lg bg-[#191E28] animate-pulse" />
                </div>
              ) : subscriptionsError ? (
                <p role="alert" className="text-xs text-rose-300">{subscriptionsError}</p>
              ) : subscriptions.length === 0 && investor.sharesCount === 0 ? (
                <div className="py-8 text-center space-y-3 border-t border-[#1E2430]">
                  <p className="text-sm font-medium text-zinc-300">Aucun investissement enregistré.</p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('buy_shares')}
                    className={`${GOLD_CTA_CLASS} min-h-[42px] px-5 text-xs`}
                  >
                    Acheter des parts
                  </button>
                </div>
              ) : subscriptions.length > 0 ? (
                <ul className="divide-y divide-[#1E2430] border-t border-[#1E2430]">
                  {subscriptions.map((sub) => {
                    const meta = getSubscriptionStatusMeta(sub.status);
                    return (
                      <li key={sub.id} className="flex items-center justify-between gap-4 py-3.5 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-zinc-100 truncate">
                            {sub.operationTitle || sub.offerTitle || 'Souscription'}
                          </p>
                          <p className="text-xs text-zinc-400 tabular-nums">
                            {sub.shares} part{sub.shares > 1 ? 's' : ''} · {sub.requestedAt}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono font-semibold text-white tabular-nums">
                            {formatFcfa(sub.totalAmount)}
                          </p>
                          <p className={`text-xs font-medium ${meta.className}`}>{meta.label}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <ul className="divide-y divide-[#1E2430] border-t border-[#1E2430]">
                  {(investor.shareAllocations || []).map((alloc) => (
                    <li key={alloc.id} className="flex items-center justify-between gap-4 py-3.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-zinc-100 truncate">{alloc.operationTitle}</p>
                        <p className="text-xs text-zinc-400 tabular-nums">
                          {alloc.shares} part{alloc.shares > 1 ? 's' : ''} · {alloc.sector}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-semibold text-white tabular-nums">
                          {formatFcfa(alloc.amount)}
                        </p>
                        <p className="text-xs font-medium text-emerald-300">Validée</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {/* ONGLET 2 : CONTACT */}
        {activeTab === 'contact' && (
          <form
            onSubmit={handleSaveContactSubmit}
            className="max-w-2xl p-5 sm:p-6 rounded-2xl bg-[#12161E] border border-[#232936] space-y-5"
          >
            <h2 className="font-syne text-base font-semibold text-white flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#D4AF37]" strokeWidth={1.75} />
              <span>Coordonnées de contact</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>E-mail</span>
                <input
                  type="email"
                  required
                  value={contact.email}
                  onChange={(e) => setContact((prev) => ({ ...prev, email: e.target.value }))}
                  placeholder="nom@exemple.com"
                  className={DARK_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Téléphone</span>
                <input
                  type="tel"
                  required
                  value={contact.phone}
                  onChange={(e) => setContact((prev) => ({ ...prev, phone: e.target.value }))}
                  placeholder="+226 00 00 00 00"
                  className={DARK_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>WhatsApp</span>
                <input
                  type="tel"
                  value={contact.whatsapp}
                  onChange={(e) => setContact((prev) => ({ ...prev, whatsapp: e.target.value }))}
                  placeholder="+226 00 00 00 00"
                  className={DARK_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Ville</span>
                <input
                  type="text"
                  value={contact.city}
                  onChange={(e) => setContact((prev) => ({ ...prev, city: e.target.value }))}
                  placeholder="Bobo-Dioulasso"
                  className={DARK_INPUT_CLASS}
                />
              </label>

              <label className="block sm:col-span-2 space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Pays</span>
                <input
                  type="text"
                  value={contact.country}
                  onChange={(e) => setContact((prev) => ({ ...prev, country: e.target.value }))}
                  placeholder="Burkina Faso"
                  className={DARK_INPUT_CLASS}
                />
              </label>
            </div>

            {contactError && (
              <p role="alert" className="text-xs font-medium text-rose-300">
                {contactError}
              </p>
            )}
            {contactSuccess && (
              <p role="status" className="text-xs font-medium text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{contactSuccess}</span>
              </p>
            )}

            <button type="submit" disabled={contactSaving} className={GOLD_CTA_CLASS}>
              {contactSaving ? 'Enregistrement...' : 'Sauvegarder'}
            </button>
          </form>
        )}

        {/* ONGLET 3 : MOT DE PASSE */}
        {activeTab === 'password' && (
          <form
            onSubmit={handlePasswordSubmit}
            className="max-w-xl p-5 sm:p-6 rounded-2xl bg-[#12161E] border border-[#232936] space-y-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-syne text-base font-semibold text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#D4AF37]" strokeWidth={1.75} />
                <span>Sécurité du mot de passe</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="min-h-[36px] px-2.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showPasswords ? 'Masquer' : 'Afficher'}</span>
              </button>
            </div>

            <div className="space-y-4">
              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Mot de passe actuel</span>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  className={DARK_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Nouveau mot de passe</span>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="8 caractères minimum"
                  className={DARK_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Confirmer le nouveau mot de passe</span>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className={DARK_INPUT_CLASS}
                />
              </label>
            </div>

            {passwordError && (
              <p role="alert" className="text-xs font-medium text-rose-300">
                {passwordError}
              </p>
            )}
            {passwordSuccess && (
              <p role="status" className="text-xs font-medium text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{passwordSuccess}</span>
              </p>
            )}

            <button type="submit" disabled={passwordSaving} className={GOLD_CTA_CLASS}>
              {passwordSaving ? 'Mise à jour...' : 'Mettre à jour'}
            </button>
          </form>
        )}

        {/* ONGLET 4 : RÉFÉRENCE DE SORTIE */}
        {activeTab === 'exit_reference' && (
          <form
            onSubmit={handleExitRefSubmit}
            className="max-w-2xl p-5 sm:p-6 rounded-2xl bg-[#12161E] border border-[#232936] space-y-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-syne text-base font-semibold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#D4AF37]" strokeWidth={1.75} />
                <span>Référence de sortie</span>
              </h2>
              {exitRef.referenceCode && (
                <span className="font-mono text-xs text-[#F3D06B] tabular-nums">
                  {exitRef.referenceCode}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Canal de réception</span>
                <select
                  value={exitRef.provider}
                  onChange={(e) => setExitRef((prev) => ({ ...prev, provider: e.target.value }))}
                  className={DARK_INPUT_CLASS}
                >
                  {EXIT_PROVIDERS.map((provider) => (
                    <option key={provider} value={provider} className="bg-[#12161E]">
                      {provider}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Numéro / Compte / IBAN</span>
                <input
                  type="text"
                  required
                  value={exitRef.accountNumber}
                  onChange={(e) => setExitRef((prev) => ({ ...prev, accountNumber: e.target.value }))}
                  placeholder="+226 00 00 00 00 ou RIB"
                  className={`${DARK_INPUT_CLASS} font-mono tabular-nums`}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Titulaire du compte</span>
                <input
                  type="text"
                  required
                  value={exitRef.accountHolder}
                  onChange={(e) => setExitRef((prev) => ({ ...prev, accountHolder: e.target.value }))}
                  placeholder="Nom complet"
                  className={DARK_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Parts concernées</span>
                <input
                  type="number"
                  min={0}
                  max={Math.max(0, investor.sharesCount || 0) || 10000}
                  value={exitRef.sharesCount}
                  onChange={(e) =>
                    setExitRef((prev) => ({
                      ...prev,
                      sharesCount: Math.max(0, parseInt(e.target.value, 10) || 0)
                    }))
                  }
                  className={`${DARK_INPUT_CLASS} font-mono tabular-nums`}
                />
              </label>

              <label className="block sm:col-span-2 space-y-1.5 text-xs font-medium text-zinc-300">
                <span>Motif</span>
                <input
                  type="text"
                  value={exitRef.reason}
                  onChange={(e) => setExitRef((prev) => ({ ...prev, reason: e.target.value }))}
                  placeholder="Retrait de dividendes, rachat partiel, sortie..."
                  className={DARK_INPUT_CLASS}
                />
              </label>
            </div>

            {exitError && (
              <p role="alert" className="text-xs font-medium text-rose-300">
                {exitError}
              </p>
            )}
            {exitSuccess && (
              <p role="status" className="text-xs font-medium text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{exitSuccess}</span>
              </p>
            )}

            <button type="submit" disabled={exitSaving} className={GOLD_CTA_CLASS}>
              {exitSaving ? 'Validation...' : 'Valider la référence'}
            </button>
          </form>
        )}

        {/* ONGLET 5 : ACHETER DES PARTS (GARDE CLAUSE OBLIGATOIRE + PAIEMENT PREMIUM) */}
        {activeTab === 'buy_shares' && (
          <div className="space-y-5">
            {operations.length === 0 ? (
              <div className="p-10 rounded-2xl bg-[#12161E] border border-[#232936] text-center space-y-2">
                <h2 className="font-syne text-base font-semibold text-white">
                  Aucune opération active
                </h2>
                <p className="text-xs text-zinc-400">Revenez dès l’ouverture d’une nouvelle émission.</p>
              </div>
            ) : (
              <>
                {operations.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                    {operations.map((op) => {
                      const active = selectedOp?.id === op.id;
                      return (
                        <button
                          key={op.id}
                          type="button"
                          onClick={() => setSelectedOpId(op.id)}
                          className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#D4AF37]/15 text-[#F3D06B] border-[#D4AF37]/50'
                              : 'bg-[#12161E] text-zinc-300 border-[#262C38] hover:border-zinc-500'
                          }`}
                        >
                          {op.title}
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedOp && requiresOnboardingClause ? (
                  /* 3. GARDE D'ONBOARDING OBLIGATOIRE — CLAUSE AVANT PAIEMENT */
                  <section className="max-w-3xl mx-auto p-5 sm:p-7 rounded-2xl bg-[#12161E] border border-[#D4AF37]/40 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-[11px] font-medium text-[#F3D06B] flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5" strokeWidth={2} />
                          <span>Étape 1 sur 2 · Acceptation obligatoire</span>
                        </span>
                        <h2 className="font-syne text-lg sm:text-xl font-bold text-white">
                          Clause d’investissement — {selectedOp.title}
                        </h2>
                      </div>
                      {onDownloadClause && (
                        <button
                          type="button"
                          onClick={() => onDownloadClause(selectedOp)}
                          className={`${SECONDARY_BTN_CLASS} inline-flex items-center gap-1.5 self-start`}
                        >
                          <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                          <span>PDF</span>
                        </button>
                      )}
                    </div>

                    <div className="p-4 sm:p-5 rounded-xl bg-[#0B0D10] border border-[#232936] space-y-3 text-sm text-zinc-300 leading-relaxed max-h-72 overflow-y-auto">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pb-3 border-b border-[#1D222D] text-xs">
                        <div>
                          <span className="block text-zinc-500">Prix unitaire</span>
                          <span className="font-mono font-semibold text-white tabular-nums">
                            {formatFcfa(selectedOp.sharePrice)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-zinc-500">Durée</span>
                          <span className="font-medium text-zinc-200">
                            {selectedOp.duration || 'Cycle en cours'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-zinc-500">Parts restantes</span>
                          <span className="font-mono font-semibold text-[#F3D06B] tabular-nums">
                            {remainingShares}
                          </span>
                        </div>
                      </div>

                      {selectedOp.clauseText ? (
                        <p className="whitespace-pre-line text-xs sm:text-sm text-zinc-200">
                          {selectedOp.clauseText}
                        </p>
                      ) : (
                        <ul className="space-y-2 text-xs sm:text-sm text-zinc-300">
                          <li>• Participation proportionnelle aux parts validées.</li>
                          <li>• Distribution des bénéfices selon les résultats effectifs du cycle.</li>
                          <li>• Risque de perte partielle ou totale inhérent à tout investissement.</li>
                        </ul>
                      )}
                    </div>

                    {!hasClauseContent && (
                      <p className="text-xs text-[#F3D06B]">
                        Conditions contractuelles standards affichées.
                      </p>
                    )}

                    <label className="flex items-start gap-3 p-4 rounded-xl bg-[#0D1015] border border-[#2C3341] hover:border-[#D4AF37]/50 cursor-pointer select-none transition-colors">
                      <input
                        type="checkbox"
                        checked={clauseChecked}
                        onChange={(e) => {
                          setClauseChecked(e.target.checked);
                          if (clauseError) setClauseError(null);
                        }}
                        className="mt-0.5 w-4 h-4 accent-[#D4AF37] shrink-0 cursor-pointer"
                      />
                      <span className="text-xs sm:text-sm font-medium text-zinc-100 leading-snug">
                        J’ai lu et j’accepte la clause d’investissement.
                      </span>
                    </label>

                    {clauseError && (
                      <p role="alert" className="text-xs font-medium text-rose-300">
                        {clauseError}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-zinc-500">
                        Paiement verrouillé tant que la clause n’est pas validée.
                      </span>
                      <button
                        type="button"
                        disabled={!clauseChecked || clauseSubmitting}
                        onClick={handleAcceptClause}
                        className={GOLD_CTA_CLASS}
                      >
                        {clauseSubmitting ? 'Validation...' : 'Accepter et déverrouiller'}
                      </button>
                    </div>
                  </section>
                ) : selectedOp && receipt ? (
                  /* REÇU DE CONFIRMATION IMMÉDIAT */
                  <section className="max-w-2xl mx-auto p-6 sm:p-8 rounded-2xl bg-[#12161E] border border-[#D4AF37]/50 space-y-6">
                    <div className="flex items-start gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-6 h-6" strokeWidth={1.75} />
                      </div>
                      <div>
                        <span className="text-xs font-medium text-emerald-300">
                          {receipt.statusLabel}
                        </span>
                        <h2 className="font-syne text-xl font-bold text-white">
                          Confirmation de souscription
                        </h2>
                        <p className="text-xs font-mono text-[#F3D06B] tabular-nums mt-0.5">
                          {receipt.referenceId}
                        </p>
                      </div>
                    </div>

                    <dl className="divide-y divide-[#1E2430] border-y border-[#1E2430] text-sm">
                      <div className="flex items-center justify-between py-3">
                        <dt className="text-zinc-400">Opération</dt>
                        <dd className="font-medium text-white text-right">{receipt.operationTitle}</dd>
                      </div>
                      <div className="flex items-center justify-between py-3">
                        <dt className="text-zinc-400">Quantité</dt>
                        <dd className="font-mono font-semibold text-white tabular-nums">
                          {receipt.shares} part{receipt.shares > 1 ? 's' : ''}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-3">
                        <dt className="text-zinc-400">Prix unitaire</dt>
                        <dd className="font-mono text-zinc-200 tabular-nums">
                          {formatFcfa(receipt.unitPrice)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-3">
                        <dt className="text-zinc-400">Mode de règlement</dt>
                        <dd className="font-medium text-zinc-100">
                          {PAYMENT_OPTIONS.find((p) => p.id === receipt.paymentMethod)?.label || receipt.paymentMethod}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-3">
                        <dt className="font-semibold text-zinc-200">Total</dt>
                        <dd className="font-syne text-lg font-bold text-[#F3D06B] tabular-nums">
                          {formatFcfa(receipt.totalAmount)}
                        </dd>
                      </div>
                    </dl>

                    <div className="flex flex-wrap gap-2.5">
                      <a
                        href={`https://wa.me/${receipt.whatsappRaw}?text=${encodeURIComponent(
                          `Bonjour ELECTRO-MEN, souscription ${receipt.referenceId} — ${receipt.shares} part(s) (${formatFcfa(receipt.totalAmount)}) — ${receipt.operationTitle}.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[46px] px-5 rounded-xl bg-[#25D366] hover:bg-[#1fb858] text-[#04140B] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <span>Finaliser sur WhatsApp</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setActiveTab('profile')}
                        className={SECONDARY_BTN_CLASS}
                      >
                        Voir mon compte
                      </button>
                      {onOpenContract && (
                        <button
                          type="button"
                          onClick={() => onOpenContract(receipt.shares, receipt.totalAmount)}
                          className={SECONDARY_BTN_CLASS}
                        >
                          Contrat
                        </button>
                      )}
                    </div>
                  </section>
                ) : selectedOp ? (
                  /* 4. ESPACE DE PAIEMENT DES PARTS (BANQUE PRIVÉE / FINTECH DORÉE) */
                  <form
                    onSubmit={handleConfirmPurchase}
                    className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
                  >
                    {/* Colonne gauche : Quantité & Mode de règlement */}
                    <section className="lg:col-span-7 p-5 sm:p-7 rounded-2xl bg-[#12161E] border border-[#232936] space-y-6">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="text-[11px] font-medium text-emerald-300 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5" strokeWidth={2.25} />
                            <span>Clause validée{clauseAcceptedDate ? ` · ${new Date(clauseAcceptedDate).toLocaleDateString('fr-FR')}` : ''}</span>
                          </span>
                          <h2 className="font-syne text-xl font-bold text-white mt-1">
                            {selectedOp.title}
                          </h2>
                        </div>
                        <span className="text-xs font-mono text-[#F3D06B] tabular-nums shrink-0">
                          {remainingShares} dispo
                        </span>
                      </div>

                      {/* Sélecteur de quantité fluide */}
                      <div className="space-y-3 pt-4 border-t border-[#1E2430]">
                        <div className="flex items-baseline justify-between gap-2">
                          <label htmlFor="sig-shares-qty" className="text-xs font-semibold text-zinc-200">
                            Quantité de parts
                          </label>
                          <span className="text-xs font-mono text-zinc-400 tabular-nums">
                            {formatFcfa(unitPrice)} / part
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            aria-label="Retirer une part"
                            disabled={safeQuantity <= minShares || maxBuyable < 1}
                            onClick={() => setQuantity((q) => Math.max(minShares, q - 1))}
                            className="min-w-[48px] min-h-[48px] rounded-xl bg-[#181C24] hover:bg-[#222836] border border-[#2E3543] text-white text-xl font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            −
                          </button>
                          <input
                            id="sig-shares-qty"
                            type="number"
                            min={minShares}
                            max={Math.max(minShares, maxBuyable)}
                            value={safeQuantity}
                            disabled={maxBuyable < 1}
                            onChange={(e) => {
                              const parsed = parseInt(e.target.value, 10);
                              if (isNaN(parsed)) {
                                setQuantity(minShares);
                                return;
                              }
                              setQuantity(Math.min(Math.max(minShares, parsed), Math.max(minShares, maxBuyable)));
                            }}
                            className="flex-1 min-h-[48px] rounded-xl bg-[#0B0D10] border border-[#2E3543] focus:border-[#D4AF37] text-center font-syne text-2xl font-bold text-white tabular-nums outline-none"
                          />
                          <button
                            type="button"
                            aria-label="Ajouter une part"
                            disabled={safeQuantity >= maxBuyable || maxBuyable < 1}
                            onClick={() => setQuantity((q) => Math.min(Math.max(minShares, maxBuyable), q + 1))}
                            className="min-w-[48px] min-h-[48px] rounded-xl bg-[#181C24] hover:bg-[#222836] border border-[#2E3543] text-white text-xl font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            +
                          </button>
                        </div>

                        {/* Paliers rapides */}
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                          {QUICK_QUANTITIES.map((preset) => {
                            const disabled = preset < minShares || preset > maxBuyable;
                            const active = safeQuantity === preset && !disabled;
                            return (
                              <button
                                key={preset}
                                type="button"
                                disabled={disabled}
                                onClick={() => setQuantity(preset)}
                                className={`min-h-[38px] rounded-lg text-xs font-mono font-semibold tabular-nums border transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                                  active
                                    ? 'bg-[#D4AF37] text-[#0B0D10] border-[#F3D06B]'
                                    : 'bg-[#0D1015] text-zinc-300 border-[#262C38] hover:border-[#D4AF37]/50'
                                }`}
                              >
                                {preset}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Mode de règlement */}
                      <div className="space-y-3 pt-4 border-t border-[#1E2430]">
                        <span className="block text-xs font-semibold text-zinc-200">
                          Mode de règlement
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          {PAYMENT_OPTIONS.map((option) => {
                            const Icon = option.icon;
                            const selected = paymentMethod === option.id;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => setPaymentMethod(option.id)}
                                className={`min-h-[68px] p-3.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                                  selected
                                    ? 'bg-[#D4AF37]/12 border-[#D4AF37] text-white'
                                    : 'bg-[#0D1015] border-[#262C38] text-zinc-300 hover:border-zinc-500'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <Icon
                                    className={`w-4 h-4 ${selected ? 'text-[#F3D06B]' : 'text-zinc-400'}`}
                                    strokeWidth={1.75}
                                  />
                                  {selected && <Check className="w-3.5 h-3.5 text-[#F3D06B]" strokeWidth={2.5} />}
                                </div>
                                <div>
                                  <span className="block text-xs font-semibold text-white">
                                    {option.label}
                                  </span>
                                  <span className="block text-[11px] text-zinc-400 truncate">
                                    {option.detail}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </section>

                    {/* Colonne droite : Récapitulatif net & CTA principal fort */}
                    <aside className="lg:col-span-5 p-5 sm:p-7 rounded-2xl bg-gradient-to-b from-[#171B24] to-[#11141B] border border-[#D4AF37]/35 space-y-5">
                      <h3 className="font-syne text-base font-semibold text-white">
                        Récapitulatif
                      </h3>

                      <dl className="space-y-3 text-sm border-t border-[#232936] pt-4">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-zinc-400">Prix unitaire</dt>
                          <dd className="font-mono text-zinc-100 tabular-nums">{formatFcfa(unitPrice)}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-zinc-400">Quantité</dt>
                          <dd className="font-mono text-zinc-100 tabular-nums">
                            {safeQuantity} part{safeQuantity > 1 ? 's' : ''}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-zinc-400">Règlement</dt>
                          <dd className="font-medium text-zinc-100">
                            {PAYMENT_OPTIONS.find((p) => p.id === paymentMethod)?.label}
                          </dd>
                        </div>
                        {selectedOp.duration && (
                          <div className="flex items-center justify-between gap-2">
                            <dt className="text-zinc-400">Horizon</dt>
                            <dd className="text-zinc-200">{selectedOp.duration}</dd>
                          </div>
                        )}
                      </dl>

                      <div className="pt-4 border-t border-[#2A3140] flex items-baseline justify-between gap-2">
                        <span className="text-xs font-medium text-zinc-300">Total à régler</span>
                        <span className="font-syne text-2xl font-bold text-[#F3D06B] tabular-nums">
                          {formatFcfa(totalAmount)}
                        </span>
                      </div>

                      {investor.status !== 'approuve' && (
                        <p className="text-xs text-[#F3D06B] bg-[#D4AF37]/10 border border-[#D4AF37]/30 rounded-xl px-3.5 py-2.5">
                          Compte en attente de validation avant paiement.
                        </p>
                      )}

                      {purchaseError && (
                        <p role="alert" className="text-xs font-medium text-rose-300">
                          {purchaseError}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={
                          purchaseSubmitting ||
                          !isOperationOpen ||
                          investor.status !== 'approuve' ||
                          maxBuyable < 1
                        }
                        className={`${GOLD_CTA_CLASS} w-full flex items-center justify-center gap-2`}
                      >
                        <span>
                          {purchaseSubmitting
                            ? 'Traitement...'
                            : !isOperationOpen
                            ? 'Opération fermée'
                            : `Confirmer · ${formatFcfa(totalAmount)}`}
                        </span>
                      </button>

                      {onOpenContract && (
                        <button
                          type="button"
                          onClick={() => onOpenContract(safeQuantity, totalAmount)}
                          className={`${SECONDARY_BTN_CLASS} w-full inline-flex items-center justify-center gap-2`}
                        >
                          <FileText className="w-4 h-4 text-[#D4AF37]" strokeWidth={1.75} />
                          <span>Aperçu contrat</span>
                        </button>
                      )}
                    </aside>
                  </form>
                ) : null}
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
