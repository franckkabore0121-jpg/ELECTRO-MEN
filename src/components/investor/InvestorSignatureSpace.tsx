import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpRight,
  Camera,
  Check,
  CheckCircle2,
  Copy,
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
import { compressImageFile } from '../../utils/imageCompression.ts';
import { formatInvestorShortCode, getInvestorInitials } from '../../utils/investorCode.ts';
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

const NAV_TABS: Array<{ id: InvestorSpaceTab; label: string }> = [
  { id: 'profile', label: 'Compte & Profil' },
  { id: 'contact', label: 'Contact' },
  { id: 'password', label: 'Mot de passe' },
  { id: 'exit_reference', label: 'Référence de sortie' },
  { id: 'buy_shares', label: 'Acheter des parts' }
];

const LIGHT_INPUT_CLASS =
  'w-full min-h-[44px] rounded-xl bg-[#FAFAF8] border border-slate-200 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-colors focus:bg-white focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 disabled:opacity-50';

const GOLD_CTA_CLASS =
  'min-h-[48px] px-6 rounded-xl bg-gradient-to-r from-[#C99B23] via-[#F3D06B] to-[#D4AF37] text-[#1E1603] font-bold text-sm tracking-tight shadow-[0_10px_24px_rgba(212,175,55,0.34)] transition-all duration-200 cursor-pointer hover:-translate-y-0.5 hover:brightness-[1.03] hover:shadow-[0_14px_30px_rgba(212,175,55,0.44)] active:translate-y-0 active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed disabled:shadow-none disabled:hover:translate-y-0 disabled:hover:brightness-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C99B23]';

const SECONDARY_BTN_CLASS =
  'min-h-[44px] px-4 rounded-xl bg-white hover:bg-[#FBF7EC] border border-[#E2D4A8] text-slate-800 font-semibold text-xs sm:text-sm transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37]';

function formatFcfa(amount: number): string {
  return `${Math.round(Number(amount || 0)).toLocaleString('fr-FR')} FCFA`;
}

function getStatusMeta(status: InvestorSummaryProfile['status']): {
  label: string;
  textClass: string;
  badgeClass: string;
} {
  switch (status) {
    case 'approuve':
      return {
        label: 'Approuvé',
        textClass: 'text-emerald-800',
        badgeClass: 'border-emerald-200 bg-emerald-50'
      };
    case 'en_attente':
      return {
        label: 'En attente',
        textClass: 'text-[#8A6508]',
        badgeClass: 'border-[#E5D29A] bg-[#FBF6E6]'
      };
    case 'refuse':
    case 'suspendu':
    case 'bloque':
      return {
        label: status === 'refuse' ? 'Refusé' : status === 'suspendu' ? 'Suspendu' : 'Bloqué',
        textClass: 'text-rose-800',
        badgeClass: 'border-rose-200 bg-rose-50'
      };
    default:
      return {
        label: 'Non vérifié',
        textClass: 'text-slate-700',
        badgeClass: 'border-slate-200 bg-slate-100'
      };
  }
}

function getSubscriptionStatusMeta(status: string): { label: string; className: string } {
  if (status === 'paid_and_issued') {
    return { label: 'Validée', className: 'text-emerald-700' };
  }
  if (status === 'approved_pending_payment') {
    return { label: 'À régler', className: 'text-[#9A720E]' };
  }
  if (status === 'rejected') {
    return { label: 'Refusée', className: 'text-rose-700' };
  }
  return { label: 'En attente', className: 'text-[#9A720E]' };
}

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
  onUploadAvatar,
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
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<InvestorSpaceTab>(initialTab || 'profile');
  const [selectedOpId, setSelectedOpId] = useState<string>(initialOperationId || operations[0]?.id || '');

  const shortCode = useMemo(
    () => formatInvestorShortCode(investor.id, investor.shortCode),
    [investor.id, investor.shortCode]
  );
  const [codeCopied, setCodeCopied] = useState(false);

  const [avatarUrl, setAvatarUrl] = useState<string | null>(investor.avatarUrl || null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  useEffect(() => {
    setAvatarUrl(investor.avatarUrl || null);
  }, [investor.id, investor.avatarUrl]);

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

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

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

  const handleCopyShortCode = async () => {
    try {
      await navigator.clipboard.writeText(shortCode);
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 2000);
    } catch {
      setCodeCopied(false);
    }
  };

  const handleAvatarSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAvatarError(null);
    if (!file.type.startsWith('image/')) {
      setAvatarError('Sélectionnez une image JPG, PNG ou WebP.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setAvatarError('Image trop volumineuse (8 Mo max).');
      return;
    }
    if (!onUploadAvatar) {
      setAvatarError('Service de photo indisponible.');
      return;
    }
    setAvatarUploading(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 420,
        maxHeight: 420,
        quality: 0.82,
        maxSizeBytes: 180 * 1024,
        preferWebP: true
      });
      const res = await onUploadAvatar(compressed.dataUrl);
      if (!res.ok) {
        setAvatarError(res.error || 'Échec de l’enregistrement de la photo.');
        return;
      }
      setAvatarUrl(res.avatarUrl ?? compressed.dataUrl);
    } catch {
      setAvatarError('Impossible de traiter cette photo.');
    } finally {
      setAvatarUploading(false);
    }
  };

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
      setPasswordError('Service de sécurité indisponible.');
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
      setPurchaseError('Module de souscription indisponible.');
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
    <div className="w-full max-w-5xl mx-auto rounded-2xl bg-white text-slate-900 border border-[#E8DEC0] shadow-[0_14px_40px_rgba(15,23,42,0.06)] overflow-hidden">
      <header className="p-5 sm:p-7 border-b border-[#EFE7CE] bg-gradient-to-b from-[#FFFEFA] via-white to-[#FAF7EF] space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              <button
                type="button"
                disabled={avatarUploading}
                onClick={() => avatarInputRef.current?.click()}
                aria-label="Modifier la photo d’identité"
                className="group relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 border-[#D4AF37]/55 bg-[#FBF6E6] shadow-xs cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C99B23] disabled:opacity-60"
              >
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={investor.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="w-full h-full flex items-center justify-center font-syne text-lg sm:text-xl font-bold text-[#8A6508]">
                    {getInvestorInitials(investor.name)}
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={avatarUploading}
                onClick={() => avatarInputRef.current?.click()}
                aria-label="Choisir une photo"
                className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-lg bg-white hover:bg-[#FBF6E6] border border-[#E2D4A8] text-[#8A6508] shadow-xs flex items-center justify-center cursor-pointer transition-colors"
              >
                <Camera className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarSelected}
                className="hidden"
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[#8A6508] bg-[#FBF6E6] border border-[#E5D29A] px-2 py-0.5 rounded-md tabular-nums">
                  <span>{shortCode}</span>
                  <button
                    type="button"
                    onClick={handleCopyShortCode}
                    aria-label="Copier le code investisseur"
                    className="text-[#8A6508] hover:text-[#5E4403] cursor-pointer inline-flex items-center gap-0.5"
                  >
                    {codeCopied ? <Check className="w-3 h-3" strokeWidth={2.5} /> : <Copy className="w-3 h-3" strokeWidth={2} />}
                    {codeCopied && <span className="text-[10px] font-sans font-semibold">Copié</span>}
                  </button>
                </span>
                <span className={`font-semibold px-2 py-0.5 rounded-md border ${statusMeta.badgeClass} ${statusMeta.textClass}`}>
                  {statusMeta.label}
                </span>
              </div>
              <h1 className="font-syne text-xl sm:text-2xl font-bold tracking-tight text-slate-900 truncate">
                {investor.name}
              </h1>
              <p className="text-xs text-slate-500 truncate">{investor.email}</p>
              {avatarUploading && <p className="text-[11px] font-medium text-[#8A6508]">Enregistrement de la photo...</p>}
              {avatarError && <p role="alert" className="text-[11px] font-medium text-rose-700">{avatarError}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('buy_shares')}
              className={`${GOLD_CTA_CLASS} inline-flex items-center justify-center gap-2 whitespace-nowrap flex-1 sm:flex-none`}
            >
              <span>Acheter des parts</span>
              <ArrowUpRight className="w-4 h-4 shrink-0" strokeWidth={2.4} />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('exit_reference')}
              className={`${SECONDARY_BTN_CLASS} inline-flex items-center justify-center`}
            >
              Référence de sortie
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Déconnexion"
              className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-600 hover:text-rose-700 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 text-xs font-semibold"
            >
              <LogOut className="w-4 h-4 shrink-0" strokeWidth={1.8} />
              <span className="hidden sm:inline">Sortir</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="text-left rounded-xl p-4 bg-white border border-slate-200/90 hover:border-[#D4AF37]/65 shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition-all cursor-pointer"
          >
            <span className="block text-xs font-medium text-slate-500">Parts détenues</span>
            <span className="block mt-1.5 font-syne text-2xl font-bold text-slate-900 tabular-nums">
              {investor.sharesCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="text-left rounded-xl p-4 bg-white border border-[#E6D59D] hover:border-[#C99B23] shadow-[0_2px_10px_rgba(212,175,55,0.08)] transition-all cursor-pointer"
          >
            <span className="block text-xs font-medium text-[#8A6508]">Valeur estimée</span>
            <span className="block mt-1.5 font-syne text-2xl font-bold text-[#9A720E] tabular-nums">
              {formatFcfa(estimatedValue)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('exit_reference')}
            className="text-left rounded-xl p-4 bg-white border border-slate-200/90 hover:border-[#D4AF37]/65 shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition-all cursor-pointer"
          >
            <span className="block text-xs font-medium text-slate-500">Référence de sortie</span>
            <span className="block mt-1.5 font-mono text-lg sm:text-xl font-bold text-slate-900 tabular-nums truncate">
              {exitRef.referenceCode || 'À définir'}
            </span>
          </button>
        </div>
      </header>

      <nav
        aria-label="Navigation Espace Investisseur"
        className="flex items-center gap-1.5 px-4 sm:px-6 py-2.5 border-b border-slate-200/80 bg-[#F8F6F1] overflow-x-auto no-scrollbar"
      >
        {NAV_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[42px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                active
                  ? 'bg-white text-[#7A5403] border border-[#D4AF37]/60 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      <main className="p-5 sm:p-7 bg-[#FCFBFA] space-y-6">
        {activeTab === 'profile' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <section className="lg:col-span-7 p-5 rounded-2xl bg-white border border-slate-200/90 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-syne text-base font-bold text-slate-900 flex items-center gap-2">
                    <User className="w-4 h-4 text-[#C99B23]" strokeWidth={2} />
                    <span>Références du compte</span>
                  </h2>
                  <span className={`text-xs font-semibold ${statusMeta.textClass}`}>
                    {statusMeta.label}
                  </span>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-sm">
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500">Titulaire</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">{investor.name}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500">Code investisseur</dt>
                    <dd className="mt-0.5 font-mono font-bold text-[#8A6508] tabular-nums">{shortCode}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500">E-mail</dt>
                    <dd className="mt-0.5 font-medium text-slate-800 truncate">{contact.email || investor.email}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500">Inscription</dt>
                    <dd className="mt-0.5 font-medium text-slate-800 tabular-nums">{investor.createdAt}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500">Téléphone</dt>
                    <dd className="mt-0.5 font-medium text-slate-800 tabular-nums">
                      {contact.phone || investor.phone || 'Non renseigné'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500">Référence de sortie</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-slate-800 tabular-nums">
                      {exitRef.referenceCode ? `${exitRef.referenceCode} · ${exitRef.provider}` : 'Non définie'}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="lg:col-span-5 p-5 rounded-2xl bg-gradient-to-b from-[#FFFCF3] to-[#F7F1DF] border border-[#E6D59D] shadow-[0_2px_12px_rgba(212,175,55,0.08)] flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <h2 className="font-syne text-base font-bold text-slate-900">Résumé financier</h2>
                  <div className="space-y-3 pt-3 border-t border-[#E6D8AA] text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Capital engagé</span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {formatFcfa(investor.totalInvested)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Dividendes perçus</span>
                      <span className="font-mono font-bold text-emerald-700 tabular-nums">
                        +{formatFcfa(investor.dividendsEarned)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Solde disponible</span>
                      <span className="font-mono font-bold text-[#8A6508] tabular-nums">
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
                        <ArrowDownToLine className="w-3.5 h-3.5 text-[#C99B23]" strokeWidth={2} />
                        <span>Déposer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenWallet('retrait')}
                        className={`${SECONDARY_BTN_CLASS} inline-flex items-center justify-center gap-1.5`}
                      >
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#C99B23]" strokeWidth={2} />
                        <span>Retirer</span>
                      </button>
                    </>
                  )}
                </div>
              </section>
            </div>

            <section className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-syne text-base font-bold text-slate-900">Mes opérations</h2>
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  {subscriptions.length} ligne{subscriptions.length > 1 ? 's' : ''}
                  {pendingSubscriptions.length > 0 ? ` · ${pendingSubscriptions.length} en cours` : ''}
                </span>
              </div>

              {subscriptionsLoading ? (
                <div className="space-y-2.5">
                  <div className="h-11 rounded-lg bg-slate-100 animate-pulse" />
                  <div className="h-11 rounded-lg bg-slate-100 animate-pulse" />
                </div>
              ) : subscriptionsError ? (
                <p role="alert" className="text-xs font-medium text-rose-700">{subscriptionsError}</p>
              ) : subscriptions.length === 0 && investor.sharesCount === 0 ? (
                <div className="py-8 text-center space-y-3 border-t border-slate-100">
                  <p className="text-sm font-medium text-slate-600">Aucun investissement enregistré.</p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('buy_shares')}
                    className={`${GOLD_CTA_CLASS} min-h-[44px] px-6 text-xs sm:text-sm`}
                  >
                    Acheter des parts
                  </button>
                </div>
              ) : subscriptions.length > 0 ? (
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {subscriptions.map((sub) => {
                    const meta = getSubscriptionStatusMeta(sub.status);
                    return (
                      <li key={sub.id} className="flex items-center justify-between gap-4 py-3.5 text-sm">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">
                            {sub.operationTitle || sub.offerTitle || 'Souscription'}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {sub.shares} part{sub.shares > 1 ? 's' : ''} · {sub.requestedAt}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatFcfa(sub.totalAmount)}
                          </p>
                          <p className={`text-xs font-semibold ${meta.className}`}>{meta.label}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {(investor.shareAllocations || []).map((alloc) => (
                    <li key={alloc.id} className="flex items-center justify-between gap-4 py-3.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{alloc.operationTitle}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {alloc.shares} part{alloc.shares > 1 ? 's' : ''} · {alloc.sector}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-slate-900 tabular-nums">
                          {formatFcfa(alloc.amount)}
                        </p>
                        <p className="text-xs font-semibold text-emerald-700">Validée</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {activeTab === 'contact' && (
          <form
            onSubmit={handleSaveContactSubmit}
            className="max-w-2xl p-5 sm:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-5"
          >
            <h2 className="font-syne text-base font-bold text-slate-900 flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#C99B23]" strokeWidth={2} />
              <span>Coordonnées de contact</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>E-mail</span>
                <input
                  type="email"
                  required
                  value={contact.email}
                  onChange={(e) => setContact((prev) => ({ ...prev, email: e.target.value }))}
                  placeholder="nom@exemple.com"
                  className={LIGHT_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Téléphone</span>
                <input
                  type="tel"
                  required
                  value={contact.phone}
                  onChange={(e) => setContact((prev) => ({ ...prev, phone: e.target.value }))}
                  placeholder="+226 00 00 00 00"
                  className={LIGHT_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>WhatsApp</span>
                <input
                  type="tel"
                  value={contact.whatsapp}
                  onChange={(e) => setContact((prev) => ({ ...prev, whatsapp: e.target.value }))}
                  placeholder="+226 00 00 00 00"
                  className={LIGHT_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Ville</span>
                <input
                  type="text"
                  value={contact.city}
                  onChange={(e) => setContact((prev) => ({ ...prev, city: e.target.value }))}
                  placeholder="Bobo-Dioulasso"
                  className={LIGHT_INPUT_CLASS}
                />
              </label>

              <label className="block sm:col-span-2 space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Pays</span>
                <input
                  type="text"
                  value={contact.country}
                  onChange={(e) => setContact((prev) => ({ ...prev, country: e.target.value }))}
                  placeholder="Burkina Faso"
                  className={LIGHT_INPUT_CLASS}
                />
              </label>
            </div>

            {contactError && (
              <p role="alert" className="text-xs font-semibold text-rose-700">
                {contactError}
              </p>
            )}
            {contactSuccess && (
              <p role="status" className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{contactSuccess}</span>
              </p>
            )}

            <button type="submit" disabled={contactSaving} className={GOLD_CTA_CLASS}>
              {contactSaving ? 'Enregistrement...' : 'Sauvegarder'}
            </button>
          </form>
        )}

        {activeTab === 'password' && (
          <form
            onSubmit={handlePasswordSubmit}
            className="max-w-xl p-5 sm:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-syne text-base font-bold text-slate-900 flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#C99B23]" strokeWidth={2} />
                <span>Sécurité du mot de passe</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showPasswords ? 'Masquer' : 'Afficher'}</span>
              </button>
            </div>

            <div className="space-y-4">
              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Mot de passe actuel</span>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  className={LIGHT_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Nouveau mot de passe</span>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="8 caractères minimum"
                  className={LIGHT_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Confirmer le nouveau mot de passe</span>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className={LIGHT_INPUT_CLASS}
                />
              </label>
            </div>

            {passwordError && (
              <p role="alert" className="text-xs font-semibold text-rose-700">
                {passwordError}
              </p>
            )}
            {passwordSuccess && (
              <p role="status" className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{passwordSuccess}</span>
              </p>
            )}

            <button type="submit" disabled={passwordSaving} className={GOLD_CTA_CLASS}>
              {passwordSaving ? 'Mise à jour...' : 'Mettre à jour'}
            </button>
          </form>
        )}

        {activeTab === 'exit_reference' && (
          <form
            onSubmit={handleExitRefSubmit}
            className="max-w-2xl p-5 sm:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-syne text-base font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#C99B23]" strokeWidth={2} />
                <span>Référence de sortie</span>
              </h2>
              {exitRef.referenceCode && (
                <span className="font-mono text-xs font-bold text-[#8A6508] bg-[#FBF6E6] border border-[#E5D29A] px-2 py-0.5 rounded-md tabular-nums">
                  {exitRef.referenceCode}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Canal de réception</span>
                <select
                  value={exitRef.provider}
                  onChange={(e) => setExitRef((prev) => ({ ...prev, provider: e.target.value }))}
                  className={LIGHT_INPUT_CLASS}
                >
                  {EXIT_PROVIDERS.map((provider) => (
                    <option key={provider} value={provider}>
                      {provider}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Numéro / Compte / IBAN</span>
                <input
                  type="text"
                  required
                  value={exitRef.accountNumber}
                  onChange={(e) => setExitRef((prev) => ({ ...prev, accountNumber: e.target.value }))}
                  placeholder="+226 00 00 00 00 ou RIB"
                  className={`${LIGHT_INPUT_CLASS} font-mono tabular-nums`}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Titulaire du compte</span>
                <input
                  type="text"
                  required
                  value={exitRef.accountHolder}
                  onChange={(e) => setExitRef((prev) => ({ ...prev, accountHolder: e.target.value }))}
                  placeholder="Nom complet"
                  className={LIGHT_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1.5 text-xs font-semibold text-slate-700">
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
                  className={`${LIGHT_INPUT_CLASS} font-mono tabular-nums`}
                />
              </label>

              <label className="block sm:col-span-2 space-y-1.5 text-xs font-semibold text-slate-700">
                <span>Motif</span>
                <input
                  type="text"
                  value={exitRef.reason}
                  onChange={(e) => setExitRef((prev) => ({ ...prev, reason: e.target.value }))}
                  placeholder="Retrait de dividendes, rachat partiel, sortie..."
                  className={LIGHT_INPUT_CLASS}
                />
              </label>
            </div>

            {exitError && (
              <p role="alert" className="text-xs font-semibold text-rose-700">
                {exitError}
              </p>
            )}
            {exitSuccess && (
              <p role="status" className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{exitSuccess}</span>
              </p>
            )}

            <button type="submit" disabled={exitSaving} className={GOLD_CTA_CLASS}>
              {exitSaving ? 'Validation...' : 'Valider la référence'}
            </button>
          </form>
        )}

        {activeTab === 'buy_shares' && (
          <div className="space-y-5">
            {operations.length === 0 ? (
              <div className="p-10 rounded-2xl bg-white border border-slate-200/90 text-center space-y-2">
                <h2 className="font-syne text-base font-bold text-slate-900">
                  Aucune opération active
                </h2>
                <p className="text-xs text-slate-500">Revenez dès l’ouverture d’une nouvelle émission.</p>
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
                          className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#FBF6E6] text-[#7A5403] border-[#D4AF37]'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {op.title}
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedOp && requiresOnboardingClause ? (
                  <section className="max-w-3xl mx-auto p-5 sm:p-7 rounded-2xl bg-white border border-[#E5D29A] shadow-[0_8px_28px_rgba(212,175,55,0.1)] space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold text-[#8A6508] flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5" strokeWidth={2.2} />
                          <span>Étape 1 sur 2 · Acceptation obligatoire</span>
                        </span>
                        <h2 className="font-syne text-lg sm:text-xl font-bold text-slate-900">
                          Clause d’investissement — {selectedOp.title}
                        </h2>
                      </div>
                      {onDownloadClause && (
                        <button
                          type="button"
                          onClick={() => onDownloadClause(selectedOp)}
                          className={`${SECONDARY_BTN_CLASS} inline-flex items-center gap-1.5 self-start`}
                        >
                          <Download className="w-3.5 h-3.5 text-[#C99B23]" />
                          <span>PDF</span>
                        </button>
                      )}
                    </div>

                    <div className="p-4 sm:p-5 rounded-xl bg-[#FAF9F5] border border-slate-200 space-y-3 text-sm text-slate-700 leading-relaxed max-h-72 overflow-y-auto">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pb-3 border-b border-slate-200 text-xs">
                        <div>
                          <span className="block text-slate-500">Prix unitaire</span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatFcfa(selectedOp.sharePrice)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-slate-500">Durée</span>
                          <span className="font-semibold text-slate-800">
                            {selectedOp.duration || 'Cycle en cours'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-slate-500">Parts restantes</span>
                          <span className="font-mono font-bold text-[#9A720E] tabular-nums">
                            {remainingShares}
                          </span>
                        </div>
                      </div>

                      {selectedOp.clauseText ? (
                        <p className="whitespace-pre-line text-xs sm:text-sm text-slate-800">
                          {selectedOp.clauseText}
                        </p>
                      ) : (
                        <ul className="space-y-2 text-xs sm:text-sm text-slate-700">
                          <li>• Participation proportionnelle aux parts validées.</li>
                          <li>• Distribution des bénéfices selon les résultats effectifs du cycle.</li>
                          <li>• Risque de perte partielle ou totale inhérent à tout investissement.</li>
                        </ul>
                      )}
                    </div>

                    {!hasClauseContent && (
                      <p className="text-xs font-medium text-[#8A6508]">
                        Conditions contractuelles standards affichées.
                      </p>
                    )}

                    <label className="flex items-start gap-3 p-4 rounded-xl bg-[#FBF8EE] border border-[#E5D29A] hover:border-[#C99B23] cursor-pointer select-none transition-colors">
                      <input
                        type="checkbox"
                        checked={clauseChecked}
                        onChange={(e) => {
                          setClauseChecked(e.target.checked);
                          if (clauseError) setClauseError(null);
                        }}
                        className="mt-0.5 w-4 h-4 accent-[#C99B23] shrink-0 cursor-pointer"
                      />
                      <span className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                        J’ai lu et j’accepte la clause d’investissement.
                      </span>
                    </label>

                    {clauseError && (
                      <p role="alert" className="text-xs font-semibold text-rose-700">
                        {clauseError}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-slate-500">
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
                  <section className="max-w-2xl mx-auto p-6 sm:p-8 rounded-2xl bg-white border border-[#E5D29A] shadow-[0_10px_32px_rgba(212,175,55,0.12)] space-y-6">
                    <div className="flex items-start gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-6 h-6" strokeWidth={2} />
                      </div>
                      <div>
                        <span className="text-xs font-semibold text-emerald-700">
                          {receipt.statusLabel}
                        </span>
                        <h2 className="font-syne text-xl font-bold text-slate-900">
                          Confirmation de souscription
                        </h2>
                        <p className="text-xs font-mono font-bold text-[#8A6508] tabular-nums mt-0.5">
                          {receipt.referenceId}
                        </p>
                      </div>
                    </div>

                    <dl className="divide-y divide-slate-100 border-y border-slate-100 text-sm">
                      <div className="flex items-center justify-between py-3">
                        <dt className="text-slate-500">Opération</dt>
                        <dd className="font-semibold text-slate-900 text-right">{receipt.operationTitle}</dd>
                      </div>
                      <div className="flex items-center justify-between py-3">
                        <dt className="text-slate-500">Quantité</dt>
                        <dd className="font-mono font-bold text-slate-900 tabular-nums">
                          {receipt.shares} part{receipt.shares > 1 ? 's' : ''}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-3">
                        <dt className="text-slate-500">Prix unitaire</dt>
                        <dd className="font-mono text-slate-800 tabular-nums">
                          {formatFcfa(receipt.unitPrice)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-3">
                        <dt className="text-slate-500">Mode de règlement</dt>
                        <dd className="font-semibold text-slate-900">
                          {PAYMENT_OPTIONS.find((p) => p.id === receipt.paymentMethod)?.label || receipt.paymentMethod}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-3">
                        <dt className="font-semibold text-slate-800">Total</dt>
                        <dd className="font-syne text-lg font-bold text-[#9A720E] tabular-nums">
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
                        className="min-h-[46px] px-5 rounded-xl bg-[#25D366] hover:bg-[#1fb858] text-[#04140B] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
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
                  <form
                    onSubmit={handleConfirmPurchase}
                    className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
                  >
                    <section className="lg:col-span-7 p-5 sm:p-7 rounded-2xl bg-white border border-slate-200/90 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-6">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                            <span>Clause validée{clauseAcceptedDate ? ` · ${new Date(clauseAcceptedDate).toLocaleDateString('fr-FR')}` : ''}</span>
                          </span>
                          <h2 className="font-syne text-xl font-bold text-slate-900 mt-1">
                            {selectedOp.title}
                          </h2>
                        </div>
                        <span className="text-xs font-mono font-bold text-[#8A6508] bg-[#FBF6E6] border border-[#E5D29A] px-2 py-0.5 rounded-md tabular-nums shrink-0">
                          {remainingShares} dispo
                        </span>
                      </div>

                      <div className="space-y-3 pt-4 border-t border-slate-100">
                        <div className="flex items-baseline justify-between gap-2">
                          <label htmlFor="sig-shares-qty" className="text-xs font-bold text-slate-800">
                            Quantité de parts
                          </label>
                          <span className="text-xs font-mono text-slate-500 tabular-nums">
                            {formatFcfa(unitPrice)} / part
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            aria-label="Retirer une part"
                            disabled={safeQuantity <= minShares || maxBuyable < 1}
                            onClick={() => setQuantity((q) => Math.max(minShares, q - 1))}
                            className="min-w-[48px] min-h-[48px] rounded-xl bg-slate-50 hover:bg-[#FBF6E6] border border-slate-200 hover:border-[#D4AF37] text-slate-900 text-xl font-semibold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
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
                            className="flex-1 min-h-[48px] rounded-xl bg-[#FAFAF8] border border-slate-200 focus:bg-white focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 text-center font-syne text-2xl font-bold text-slate-900 tabular-nums outline-none"
                          />
                          <button
                            type="button"
                            aria-label="Ajouter une part"
                            disabled={safeQuantity >= maxBuyable || maxBuyable < 1}
                            onClick={() => setQuantity((q) => Math.min(Math.max(minShares, maxBuyable), q + 1))}
                            className="min-w-[48px] min-h-[48px] rounded-xl bg-slate-50 hover:bg-[#FBF6E6] border border-slate-200 hover:border-[#D4AF37] text-slate-900 text-xl font-semibold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                          >
                            +
                          </button>
                        </div>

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
                                className={`min-h-[38px] rounded-lg text-xs font-mono font-bold tabular-nums border transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                                  active
                                    ? 'bg-gradient-to-r from-[#C99B23] via-[#F3D06B] to-[#D4AF37] text-[#1E1603] border-[#C99B23] shadow-xs'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#D4AF37]'
                                }`}
                              >
                                {preset}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-3 pt-4 border-t border-slate-100">
                        <span className="block text-xs font-bold text-slate-800">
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
                                    ? 'bg-[#FBF6E6] border-[#C99B23] text-slate-900 shadow-xs'
                                    : 'bg-[#FAFAF8] border-slate-200 text-slate-700 hover:border-slate-300'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <Icon
                                    className={`w-4 h-4 ${selected ? 'text-[#9A720E]' : 'text-slate-400'}`}
                                    strokeWidth={2}
                                  />
                                  {selected && <Check className="w-3.5 h-3.5 text-[#9A720E]" strokeWidth={2.5} />}
                                </div>
                                <div>
                                  <span className="block text-xs font-bold text-slate-900">
                                    {option.label}
                                  </span>
                                  <span className="block text-[11px] text-slate-500 truncate">
                                    {option.detail}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </section>

                    <aside className="lg:col-span-5 p-5 sm:p-7 rounded-2xl bg-gradient-to-b from-[#FFFCF3] to-[#F7F1DF] border border-[#E2CF95] shadow-[0_8px_28px_rgba(212,175,55,0.1)] space-y-5">
                      <h3 className="font-syne text-base font-bold text-slate-900">
                        Récapitulatif
                      </h3>

                      <dl className="space-y-3 text-sm border-t border-[#E6D8AA] pt-4">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-600">Prix unitaire</dt>
                          <dd className="font-mono font-semibold text-slate-900 tabular-nums">{formatFcfa(unitPrice)}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-600">Quantité</dt>
                          <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                            {safeQuantity} part{safeQuantity > 1 ? 's' : ''}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-600">Règlement</dt>
                          <dd className="font-semibold text-slate-900">
                            {PAYMENT_OPTIONS.find((p) => p.id === paymentMethod)?.label}
                          </dd>
                        </div>
                        {selectedOp.duration && (
                          <div className="flex items-center justify-between gap-2">
                            <dt className="text-slate-600">Horizon</dt>
                            <dd className="font-medium text-slate-800">{selectedOp.duration}</dd>
                          </div>
                        )}
                      </dl>

                      <div className="pt-4 border-t border-[#DFCF99] flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700">Total à régler</span>
                        <span className="font-syne text-2xl font-bold text-[#8A6508] tabular-nums">
                          {formatFcfa(totalAmount)}
                        </span>
                      </div>

                      {investor.status !== 'approuve' && (
                        <p className="text-xs font-medium text-[#8A6508] bg-white border border-[#E5D29A] rounded-xl px-3.5 py-2.5">
                          Compte en attente de validation avant paiement.
                        </p>
                      )}

                      {purchaseError && (
                        <p role="alert" className="text-xs font-semibold text-rose-700">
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
                          <FileText className="w-4 h-4 text-[#C99B23]" strokeWidth={2} />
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
