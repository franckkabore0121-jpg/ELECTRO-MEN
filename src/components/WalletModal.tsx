import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Landmark,
  Loader2,
  MessageCircle,
  Monitor,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
  XCircle,
  Zap
} from 'lucide-react';
import type {
  FundOperationRequest,
  InvestmentProject,
  InvestorWallet,
  WalletTransaction
} from '../data/mockData.ts';
import { formatInvestorShortCode } from '../utils/investorCode.ts';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallet: InvestorWallet;
  transactions: WalletTransaction[];
  fundRequests: FundOperationRequest[];
  projects?: InvestmentProject[];
  onSubmitFundRequest: (
    req: Omit<FundOperationRequest, 'id' | 'requestedAt' | 'status'>
  ) => FundOperationRequest | Promise<FundOperationRequest>;
  defaultAction?: 'depot' | 'retrait' | 'history';
  investorName?: string;
  investorPhone?: string;
  investorEmail?: string;
  investorId?: string;
  investorShortCode?: string;
}

type WalletTab = 'depot' | 'retrait' | 'history';
type PaymentMethodId = 'Orange Money' | 'Moov Money' | 'Wave' | 'Virement bancaire';
type SectorId = 'electronique' | 'electrotechnique' | 'informatique';

const MIN_FUND_AMOUNT = 500;
const MAX_WITHDRAWAL_PER_TX = 5_000_000;
const MAX_DEPOSIT_PER_TX = 50_000_000;

const QUICK_DEPOSIT_AMOUNTS = [10_000, 25_000, 50_000, 100_000];
const QUICK_WITHDRAWAL_AMOUNTS = [10_000, 25_000, 50_000];

const ALL_SECTOR_IDS: SectorId[] = ['electronique', 'electrotechnique', 'informatique'];

const SECTOR_CONTACTS: Record<
  SectorId,
  {
    sector: 'Électronique' | 'Électrotechnique' | 'Informatique';
    shortLabel: string;
    number: string;
    display: string;
    Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }
> = {
  electronique: {
    sector: 'Électronique',
    shortLabel: 'Électronique',
    number: '+22665484738',
    display: '+226 65 48 47 38',
    Icon: Cpu
  },
  electrotechnique: {
    sector: 'Électrotechnique',
    shortLabel: 'Électrotechnique',
    number: '+22607315734',
    display: '+226 07 31 57 34',
    Icon: Zap
  },
  informatique: {
    sector: 'Informatique',
    shortLabel: 'Informatique',
    number: '+22656283526',
    display: '+226 56 28 35 26',
    Icon: Monitor
  }
};

function resolveSectorId(raw?: string): SectorId {
  const norm = (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (norm.includes('electrotech') || norm.includes('puissance')) return 'electrotechnique';
  if (norm.includes('info')) return 'informatique';
  return 'electronique';
}

const PAYMENT_METHODS: Array<{
  id: PaymentMethodId;
  label: string;
  detail: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'Orange Money', label: 'Orange Money', detail: 'Instantané', icon: Smartphone },
  { id: 'Moov Money', label: 'Moov Money', detail: 'Instantané', icon: Smartphone },
  { id: 'Wave', label: 'Wave', detail: 'Mobile Money', icon: Smartphone },
  { id: 'Virement bancaire', label: 'Virement', detail: 'Banque / UEMOA', icon: Landmark }
];

const GOLD_CTA_CLASS =
  'w-full min-h-[48px] px-6 rounded-xl bg-gradient-to-r from-[#C99B23] via-[#F3D06B] to-[#D4AF37] text-[#1E1603] font-bold text-sm tracking-tight shadow-[0_10px_24px_rgba(212,175,55,0.3)] transition-all duration-200 cursor-pointer hover:brightness-[1.03] active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed disabled:shadow-none flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C99B23]';

function formatFcfa(amount: number): string {
  return `${Math.round(Number(amount || 0)).toLocaleString('fr-FR')} FCFA`;
}

function generateIdempotencyKey(opType: 'depot' | 'retrait'): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `idem-${opType}-${randomPart}`;
}

function getStatusPill(status: FundOperationRequest['status']): {
  label: string;
  className: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
} {
  switch (status) {
    case 'Confirmé':
      return {
        label: 'Confirmé',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        Icon: CheckCircle2
      };
    case 'Refusé':
      return {
        label: 'Refusé',
        className: 'bg-rose-50 text-rose-700 border-rose-200',
        Icon: XCircle
      };
    case 'En cours de traitement':
      return {
        label: 'En cours',
        className: 'bg-[#FBF6E6] text-[#8A6508] border-[#E5D29A]',
        Icon: Clock
      };
    default:
      return {
        label: 'En attente',
        className: 'bg-[#FBF6E6] text-[#8A6508] border-[#E5D29A]',
        Icon: Clock
      };
  }
}

export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  wallet,
  transactions,
  fundRequests,
  projects = [],
  onSubmitFundRequest,
  defaultAction = 'depot',
  investorName = '',
  investorPhone = '',
  investorEmail = '',
  investorId = '',
  investorShortCode
}) => {
  const [activeTab, setActiveTab] = useState<WalletTab>(defaultAction);
  const [selectedSector, setSelectedSector] = useState<SectorId>('electronique');
  const [amountInput, setAmountInput] = useState<string>('25000');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>('Orange Money');
  const [phoneInput, setPhoneInput] = useState<string>(
    investorPhone.replace(/^\+?226\s*/, '').trim()
  );
  const [reasonInput, setReasonInput] = useState<string>('');
  const [submittedRequest, setSubmittedRequest] = useState<FundOperationRequest | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey(defaultAction === 'retrait' ? 'retrait' : 'depot')
  );

  const displayShortCode = useMemo(
    () => (investorId ? formatInvestorShortCode(investorId, investorShortCode) : investorShortCode || ''),
    [investorId, investorShortCode]
  );

  const openOperationSectorIds = useMemo<SectorId[]>(() => {
    const active = new Set<SectorId>();
    projects.forEach((p) => {
      const isPublished = p.isPublished !== false && p.offerStatus !== 'Brouillon' && p.status !== 'draft';
      const isOpenOp = (p.offerStatus || (p.status === 'completed' ? 'Fermé' : 'Ouvert')) === 'Ouvert';
      if (!isPublished || !isOpenOp) return;
      active.add(resolveSectorId(`${p.sector || ''} ${p.category || ''}`));
    });
    return Array.from(active);
  }, [projects]);

  useEffect(() => {
    if (investorPhone) {
      setPhoneInput(investorPhone.replace(/^\+?226\s*/, '').trim());
    }
  }, [investorPhone]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(defaultAction);
    setSubmittedRequest(null);
    setErrorMessage(null);
    setReasonInput('');
    setIsSubmitting(false);
    setIdempotencyKey(generateIdempotencyKey(defaultAction === 'retrait' ? 'retrait' : 'depot'));
  }, [isOpen, defaultAction]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (activeTab === 'depot' && openOperationSectorIds.length > 0) {
      if (!openOperationSectorIds.includes(selectedSector)) {
        setSelectedSector(openOperationSectorIds[0]);
      }
    }
  }, [activeTab, openOperationSectorIds, selectedSector]);

  const myRequests = useMemo(() => {
    const cleanEmail = investorEmail.toLowerCase().trim();
    return fundRequests.filter(
      (r) =>
        (cleanEmail && r.investorEmail.toLowerCase().trim() === cleanEmail) ||
        (investorId && r.investorId === investorId)
    );
  }, [fundRequests, investorEmail, investorId]);

  const pendingRequestsCount = useMemo(
    () =>
      myRequests.filter(
        (r) => r.status === 'En attente' || r.status === 'En cours de traitement'
      ).length,
    [myRequests]
  );

  const pendingWithdrawalsTotal = useMemo(() => {
    const computed = myRequests
      .filter((r) => r.type === 'retrait' && (r.status === 'En attente' || r.status === 'En cours de traitement'))
      .reduce((sum, r) => sum + (Number.isSafeInteger(r.amount) && r.amount > 0 ? r.amount : 0), 0);
    return Math.max(
      computed,
      typeof wallet.pendingWithdrawalsTotal === 'number' ? wallet.pendingWithdrawalsTotal : 0
    );
  }, [myRequests, wallet.pendingWithdrawalsTotal]);

  const localAvailable = Math.max(0, Number(wallet.balance || 0) - pendingWithdrawalsTotal);
  const effectiveAvailableForWithdrawal =
    typeof wallet.availableWithdrawalBalance === 'number'
      ? Math.max(0, Math.min(localAvailable, wallet.availableWithdrawalBalance))
      : localAvailable;

  if (!isOpen) return null;

  const operationType: 'depot' | 'retrait' = activeTab === 'retrait' ? 'retrait' : 'depot';
  const trimmedAmount = amountInput.trim();
  const isStrictIntegerAmount = /^\d+$/.test(trimmedAmount);
  const numericAmount = isStrictIntegerAmount ? Number(trimmedAmount) : Number.NaN;

  const getAmountValidationError = (checkEmpty: boolean): string | null => {
    if (!trimmedAmount) {
      return checkEmpty ? 'Saisissez un montant valide.' : null;
    }
    if (!isStrictIntegerAmount || !Number.isSafeInteger(numericAmount) || numericAmount <= 0) {
      return 'Montant entier supérieur à 0 FCFA requis.';
    }
    if (numericAmount < MIN_FUND_AMOUNT) {
      return `Montant minimum : ${formatFcfa(MIN_FUND_AMOUNT)}.`;
    }
    if (operationType === 'retrait') {
      if (effectiveAvailableForWithdrawal <= 0) {
        return 'Solde retirable indisponible pour le moment.';
      }
      if (numericAmount > effectiveAvailableForWithdrawal) {
        return `Maximum retirable : ${formatFcfa(effectiveAvailableForWithdrawal)}.`;
      }
      if (numericAmount > MAX_WITHDRAWAL_PER_TX) {
        return `Plafond par retrait : ${formatFcfa(MAX_WITHDRAWAL_PER_TX)}.`;
      }
    } else if (numericAmount > MAX_DEPOSIT_PER_TX) {
      return `Plafond par dépôt : ${formatFcfa(MAX_DEPOSIT_PER_TX)}.`;
    }
    return null;
  };

  const liveAmountError = getAmountValidationError(false);
  const cleanPhoneDigits = phoneInput.replace(/\D/g, '');
  const noActiveDepotSectors = operationType === 'depot' && openOperationSectorIds.length === 0;
  const withdrawalZeroBalance = operationType === 'retrait' && effectiveAvailableForWithdrawal <= 0;

  const canSubmit =
    !isSubmitting &&
    !noActiveDepotSectors &&
    !withdrawalZeroBalance &&
    getAmountValidationError(true) === null &&
    (paymentMethod === 'Virement bancaire' ? phoneInput.trim().length >= 6 : cleanPhoneDigits.length >= 8);

  const switchTab = (nextTab: WalletTab) => {
    setActiveTab(nextTab);
    setSubmittedRequest(null);
    setErrorMessage(null);
    if (nextTab === 'depot' || nextTab === 'retrait') {
      setIdempotencyKey(generateIdempotencyKey(nextTab));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);

    if (noActiveDepotSectors) {
      setErrorMessage('Aucune opération de dépôt n’est ouverte actuellement.');
      return;
    }

    const amountError = getAmountValidationError(true);
    if (amountError) {
      setErrorMessage(amountError);
      return;
    }

    if (
      paymentMethod === 'Virement bancaire'
        ? phoneInput.trim().length < 6
        : cleanPhoneDigits.length < 8
    ) {
      setErrorMessage(
        paymentMethod === 'Virement bancaire'
          ? 'Saisissez un numéro de compte ou RIB valide.'
          : 'Saisissez un numéro Mobile Money valide (8 chiffres minimum).'
      );
      return;
    }

    setIsSubmitting(true);
    const refPrefix = operationType === 'depot' ? 'DEP' : 'RET';
    const reference = `${refPrefix}-${Math.floor(10000 + Math.random() * 90000)}`;
    const sectorInfo = SECTOR_CONTACTS[selectedSector];
    const formattedAccount =
      paymentMethod === 'Virement bancaire' ? phoneInput.trim() : `+226 ${phoneInput.trim()}`;
    const trimmedReason = reasonInput.trim();

    try {
      const created = await onSubmitFundRequest({
        reference,
        idempotencyKey,
        type: operationType,
        amount: numericAmount,
        investorId,
        investorName,
        investorEmail,
        investorPhone: paymentMethod === 'Virement bancaire' ? investorPhone || formattedAccount : formattedAccount,
        adminWhatsApp: sectorInfo.number,
        sector: sectorInfo.sector,
        paymentMethod: `${paymentMethod} (${formattedAccount})`,
        notes:
          operationType === 'retrait' && trimmedReason
            ? trimmedReason
            : `Demande de ${operationType === 'depot' ? 'dépôt' : 'retrait'} — ${sectorInfo.sector}.`
      });
      setSubmittedRequest(created);
      setReasonInput('');
      setIdempotencyKey(generateIdempotencyKey(operationType));
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Impossible d’enregistrer votre demande pour le moment.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const buildWhatsAppUrl = (req: FundOperationRequest) => {
    const cleanAdminNum = (req.adminWhatsApp || '+22665484738').replace(/\D/g, '');
    const opLabel = req.type === 'depot' ? 'DÉPÔT' : 'RETRAIT';
    const refCode = formatInvestorShortCode(req.investorId, displayShortCode);
    const msg = [
      `Bonjour ELECTRO-MEN (${req.sector || 'Électronique'}),`,
      `Je suis ${req.investorName} (${refCode}).`,
      `Demande de ${opLabel} enregistrée :`,
      `• Référence : ${req.reference}`,
      `• Montant : ${formatFcfa(req.amount)}`,
      `• Moyen : ${req.paymentMethod || 'Mobile Money'}`,
      `Merci de confirmer après vérification.`
    ].join('\n');
    return `https://wa.me/${cleanAdminNum}?text=${encodeURIComponent(msg)}`;
  };

  const activeSectorInfo = SECTOR_CONTACTS[selectedSector];
  const submittedSectorInfo = SECTOR_CONTACTS[resolveSectorId(submittedRequest?.sector)];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-5 bg-slate-900/45 backdrop-blur-sm animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-modal-title"
        className="w-full sm:max-w-[580px] max-h-[94vh] bg-white rounded-t-3xl sm:rounded-3xl border border-[#E6D59D] shadow-[0_24px_70px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden text-slate-900"
      >
        {/* Header */}
        <header className="px-5 sm:px-6 pt-5 pb-4 bg-gradient-to-b from-[#FFFEFA] to-[#FAF7EE] border-b border-[#EFE6C9] space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FBF3D6] to-[#F3E2A6] border border-[#DFC983] flex items-center justify-center text-[#8A6508] shrink-0">
                <Wallet className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 id="wallet-modal-title" className="font-syne text-lg font-bold text-slate-900 leading-tight">
                    Portefeuille
                  </h2>
                  {displayShortCode && (
                    <span className="font-mono text-[11px] font-bold text-[#8A6508] bg-white border border-[#E5D29A] px-2 py-0.5 rounded-md tabular-nums">
                      {displayShortCode}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {investorName || 'Espace Investisseur'} · Dépôts &amp; Retraits sécurisés
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer le portefeuille"
              className="w-9 h-9 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-500 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>

          {/* Solde disponible card */}
          <div className="p-4 rounded-2xl bg-white border border-[#E8DCBA] shadow-[0_4px_16px_rgba(212,175,55,0.08)] flex items-center justify-between gap-4">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8A6508] block">
                Solde disponible
              </span>
              <div className="font-syne text-2xl sm:text-[28px] font-bold text-slate-900 tabular-nums leading-tight mt-0.5">
                {formatFcfa(wallet.balance)}
              </div>
            </div>
            {pendingWithdrawalsTotal > 0 ? (
              <div className="text-right shrink-0">
                <span className="text-[11px] font-medium text-slate-500 block">Retirable réel</span>
                <span className="font-mono text-sm font-bold text-[#8A6508] tabular-nums">
                  {formatFcfa(effectiveAvailableForWithdrawal)}
                </span>
                <span className="text-[10px] text-slate-400 block tabular-nums">
                  {formatFcfa(pendingWithdrawalsTotal)} réservé(s)
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={2} />
                <span>Sécurisé</span>
              </div>
            )}
          </div>

          {/* Segmented control */}
          <div
            role="tablist"
            aria-label="Actions du portefeuille"
            className="grid grid-cols-3 p-1 rounded-xl bg-[#F2EEE2] border border-[#E7DEC2] gap-1"
          >
            {(
              [
                { id: 'depot', label: 'Dépôt' },
                { id: 'retrait', label: 'Retrait' },
                {
                  id: 'history',
                  label: pendingRequestsCount > 0 ? `Historique (${pendingRequestsCount})` : 'Historique'
                }
              ] as Array<{ id: WalletTab; label: string }>
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => switchTab(tab.id)}
                  className={`min-h-[38px] px-2 rounded-lg text-xs sm:text-[13px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#7A5403] shadow-[0_2px_8px_rgba(15,23,42,0.08)] border border-[#E2CF95]'
                      : 'text-slate-600 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 bg-[#FAF9F6]">
          {activeTab === 'history' ? (
            <div className="space-y-5">
              {/* Demandes */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-slate-500">
                    Demandes récentes
                  </h3>
                  <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                    {myRequests.length}
                  </span>
                </div>

                {myRequests.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-center space-y-1">
                    <p className="text-sm font-semibold text-slate-700">Aucune demande enregistrée</p>
                    <p className="text-xs text-slate-400">
                      Vos demandes de dépôt et de retrait apparaîtront ici.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {myRequests.map((req) => {
                      const pill = getStatusPill(req.status);
                      const PillIcon = pill.Icon;
                      const isDeposit = req.type === 'depot';
                      return (
                        <li
                          key={req.id}
                          className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-[0_2px_8px_rgba(15,23,42,0.02)] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                                  isDeposit
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-[#FBF6E6] border-[#E5D29A] text-[#8A6508]'
                                }`}
                              >
                                {isDeposit ? (
                                  <ArrowDownLeft className="w-4 h-4" strokeWidth={2.2} />
                                ) : (
                                  <ArrowUpRight className="w-4 h-4" strokeWidth={2.2} />
                                )}
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 truncate">
                                  {isDeposit ? 'Dépôt' : 'Retrait'} ·{' '}
                                  <span className="font-mono text-xs font-semibold text-slate-500">
                                    {req.reference}
                                  </span>
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {req.requestedAt}
                                  {req.paymentMethod ? ` · ${req.paymentMethod}` : ''}
                                </p>
                              </div>
                            </div>

                            <div className="text-right shrink-0 space-y-1">
                              <p
                                className={`font-syne text-sm font-bold tabular-nums ${
                                  isDeposit ? 'text-emerald-700' : 'text-slate-900'
                                }`}
                              >
                                {isDeposit ? '+' : '−'}
                                {formatFcfa(req.amount)}
                              </p>
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${pill.className}`}
                              >
                                <PillIcon className="w-3 h-3" strokeWidth={2.2} />
                                <span>{pill.label}</span>
                              </span>
                            </div>
                          </div>

                          {req.status === 'Refusé' && req.rejectionReason && (
                            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                              Motif : {req.rejectionReason}
                            </p>
                          )}

                          {req.status === 'En attente' && (
                            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                              <span className="text-[11px] text-slate-500">Validation administrative requise</span>
                              <a
                                href={buildWhatsAppUrl(req)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0F5132] bg-[#E8F8EE] hover:bg-[#D4F3DF] border border-[#BBE8CA] px-2.5 py-1 rounded-lg transition-colors"
                              >
                                <MessageCircle className="w-3.5 h-3.5" strokeWidth={2.2} />
                                <span>WhatsApp</span>
                              </a>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Mouvements confirmés */}
              {transactions.length > 0 && (
                <section className="space-y-2.5 pt-2 border-t border-slate-200/70">
                  <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-slate-500">
                    Mouvements confirmés
                  </h3>
                  <ul className="divide-y divide-slate-100 rounded-2xl bg-white border border-slate-200/90 overflow-hidden">
                    {transactions.map((tx) => {
                      const isDebit = tx.type === 'retrait' || tx.type === 'achat_parts';
                      const label =
                        tx.type === 'depot'
                          ? 'Dépôt validé'
                          : tx.type === 'retrait'
                          ? 'Retrait exécuté'
                          : tx.type === 'dividende'
                          ? 'Dividende versé'
                          : 'Souscription';
                      return (
                        <li
                          key={tx.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{label}</p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {tx.date}
                              {tx.method ? ` · ${tx.method}` : ''}
                            </p>
                          </div>
                          <span
                            className={`font-mono font-bold text-xs sm:text-sm tabular-nums shrink-0 ${
                              isDebit ? 'text-slate-900' : 'text-emerald-700'
                            }`}
                          >
                            {isDebit ? '−' : '+'}
                            {formatFcfa(tx.amount)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </div>
          ) : submittedRequest ? (
            /* Confirmation ticket */
            <div className="p-6 rounded-2xl bg-white border border-[#E5D29A] shadow-[0_8px_28px_rgba(212,175,55,0.12)] space-y-5 text-center animate-fadeIn">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" strokeWidth={2.2} />
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#8A6508]">
                  Demande enregistrée
                </span>
                <h3 className="font-syne text-xl font-bold text-slate-900">
                  Référence {submittedRequest.reference}
                </h3>
                <p className="text-xs text-slate-500">
                  En attente de validation par l&apos;administrateur ELECTRO-MEN.
                </p>
              </div>

              <dl className="p-4 rounded-xl bg-[#FAF9F6] border border-slate-200/80 text-left space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Opération</dt>
                  <dd className="font-bold text-slate-900">
                    {submittedRequest.type === 'depot' ? 'Dépôt' : 'Retrait'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Montant</dt>
                  <dd className="font-syne font-bold text-[#8A6508] tabular-nums">
                    {formatFcfa(submittedRequest.amount)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Boutique</dt>
                  <dd className="font-semibold text-slate-900">
                    {submittedSectorInfo.sector}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Moyen</dt>
                  <dd className="font-semibold text-slate-800 text-right">
                    {submittedRequest.paymentMethod}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Contact direct</dt>
                  <dd className="font-mono font-semibold text-slate-800">
                    {submittedSectorInfo.display}
                  </dd>
                </div>
              </dl>

              <div className="space-y-2.5">
                <a
                  href={buildWhatsAppUrl(submittedRequest)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[46px] px-5 rounded-xl bg-[#25D366] hover:bg-[#1fb858] text-[#052e16] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" strokeWidth={2.2} />
                  <span>Confirmer sur WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => switchTab('history')}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-white hover:bg-[#FBF6E6] border border-[#E2D4A8] text-slate-800 font-semibold text-sm transition-colors cursor-pointer"
                >
                  Voir l&apos;historique
                </button>
              </div>
            </div>
          ) : (
            /* Deposit or Withdrawal Form */
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {/* Calm state banner when balance = 0 on Retrait */}
              {withdrawalZeroBalance && (
                <div className="p-4 rounded-2xl bg-[#FBF8EE] border border-[#E6D59D] flex items-start gap-3">
                  <span className="w-8 h-8 rounded-lg bg-white border border-[#E5D29A] text-[#8A6508] flex items-center justify-center shrink-0 mt-0.5">
                    <Wallet className="w-4 h-4" strokeWidth={2} />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-slate-900">
                      Aucun solde disponible pour le retrait
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {pendingWithdrawalsTotal > 0
                        ? `${formatFcfa(pendingWithdrawalsTotal)} sont déjà réservés sur vos retraits en attente.`
                        : 'Votre solde retirable réel est actuellement de 0 FCFA.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Calm state banner when no open deposit sectors */}
              {noActiveDepotSectors && (
                <div className="p-4 rounded-2xl bg-[#FBF8EE] border border-[#E6D59D] text-xs font-medium text-[#7A5403] leading-relaxed">
                  Aucune opération de dépôt n&apos;est ouverte actuellement. Revenez dès la prochaine ouverture.
                </div>
              )}

              {/* Step 1: Boutique selector (ALWAYS visible on both Deposit and Withdrawal) */}
              <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-[0_2px_10px_rgba(15,23,42,0.02)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-2">
                    <span className="w-5 h-5 rounded-md bg-[#FBF6E6] border border-[#E5D29A] text-[#8A6508] font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span>Boutique concernée</span>
                  </span>
                  <span className="text-[11px] font-semibold text-[#8A6508]">
                    {activeSectorInfo.sector}
                  </span>
                </div>

                <div
                  role="radiogroup"
                  aria-label="Choisir la boutique concernée"
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                >
                  {ALL_SECTOR_IDS.map((sectorId) => {
                    const info = SECTOR_CONTACTS[sectorId];
                    const SectorIcon = info.Icon;
                    const isOpenForDepot = openOperationSectorIds.includes(sectorId);
                    const disabled =
                      withdrawalZeroBalance ||
                      (operationType === 'depot' && !isOpenForDepot);
                    const active = selectedSector === sectorId && !disabled;
                    return (
                      <button
                        key={sectorId}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={disabled}
                        onClick={() => {
                          setSelectedSector(sectorId);
                          setErrorMessage(null);
                        }}
                        className={`min-h-[68px] p-3 rounded-xl border text-left transition-all flex flex-col justify-between gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          active
                            ? 'bg-[#FBF6E6] border-[#C99B23] shadow-[0_4px_12px_rgba(212,175,55,0.14)]'
                            : 'bg-[#FAFAF8] border-slate-200 hover:border-[#D4AF37]/70 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span
                            className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                              active
                                ? 'bg-white border-[#DFC983] text-[#8A6508]'
                                : 'bg-white border-slate-200 text-slate-400'
                            }`}
                          >
                            <SectorIcon className="w-3.5 h-3.5" strokeWidth={2} />
                          </span>
                          {active ? (
                            <Check className="w-3.5 h-3.5 text-[#9A720E] shrink-0" strokeWidth={2.5} />
                          ) : (
                            <span
                              className={`text-[10px] font-semibold ${
                                operationType === 'depot'
                                  ? isOpenForDepot
                                    ? 'text-emerald-700'
                                    : 'text-slate-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {operationType === 'depot' ? (isOpenForDepot ? 'Ouverte' : 'Fermée') : 'Active'}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <span className="block text-xs font-bold text-slate-900 truncate">
                            {info.shortLabel}
                          </span>
                          <span className="block font-mono text-[10px] text-slate-500 tabular-nums truncate">
                            {info.display}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Step 2: Amount Input */}
              <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 space-y-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.02)]">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="wallet-amount-input" className="text-xs font-bold text-slate-900 flex items-center gap-2">
                    <span className="w-5 h-5 rounded-md bg-[#FBF6E6] border border-[#E5D29A] text-[#8A6508] font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span>{operationType === 'depot' ? 'Montant du dépôt' : 'Montant à retirer'}</span>
                  </label>
                  {operationType === 'retrait' && effectiveAvailableForWithdrawal > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAmountInput(String(Math.min(effectiveAvailableForWithdrawal, MAX_WITHDRAWAL_PER_TX)));
                        setErrorMessage(null);
                      }}
                      className="text-[11px] font-bold text-[#8A6508] hover:underline cursor-pointer"
                    >
                      Tout retirer ({formatFcfa(effectiveAvailableForWithdrawal)})
                    </button>
                  )}
                </div>

                <div className="relative">
                  <input
                    id="wallet-amount-input"
                    type="number"
                    inputMode="numeric"
                    min={MIN_FUND_AMOUNT}
                    step="1"
                    disabled={withdrawalZeroBalance || noActiveDepotSectors}
                    value={amountInput}
                    onChange={(e) => {
                      setAmountInput(e.target.value);
                      setErrorMessage(null);
                      setIdempotencyKey(generateIdempotencyKey(operationType));
                    }}
                    placeholder="25000"
                    className={`w-full h-[52px] rounded-xl bg-[#FAFAF8] border px-4 pr-16 font-syne text-xl font-bold text-slate-900 tabular-nums outline-none transition-colors focus:bg-white disabled:opacity-50 ${
                      liveAmountError && !withdrawalZeroBalance
                        ? 'border-rose-300 focus:border-rose-400 focus:ring-2 focus:ring-rose-200/40'
                        : 'border-slate-200 focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20'
                    }`}
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    FCFA
                  </span>
                </div>

                <div className={`grid gap-2 ${operationType === 'depot' ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
                  {(operationType === 'depot' ? QUICK_DEPOSIT_AMOUNTS : QUICK_WITHDRAWAL_AMOUNTS).map((preset) => {
                    const disabled =
                      noActiveDepotSectors ||
                      (operationType === 'retrait' && preset > effectiveAvailableForWithdrawal);
                    const active = numericAmount === preset && !disabled;
                    return (
                      <button
                        key={preset}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setAmountInput(String(preset));
                          setErrorMessage(null);
                          setIdempotencyKey(generateIdempotencyKey(operationType));
                        }}
                        className={`min-h-[38px] rounded-lg text-[11px] sm:text-xs font-mono font-bold tabular-nums border transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                          active
                            ? 'bg-[#FBF6E6] border-[#C99B23] text-[#7A5403] shadow-xs'
                            : 'bg-[#FAFAF8] border-slate-200 text-slate-600 hover:border-[#D4AF37] hover:text-slate-900'
                        }`}
                      >
                        {(preset / 1000).toLocaleString('fr-FR')} 000
                      </button>
                    );
                  })}
                </div>

                {liveAmountError && !withdrawalZeroBalance && (
                  <p role="alert" className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200/80 rounded-lg px-3 py-2">
                    {liveAmountError}
                  </p>
                )}
              </section>

              {/* Step 3: Payment Method & Account details */}
              <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 space-y-4 shadow-[0_2px_10px_rgba(15,23,42,0.02)]">
                <div className="space-y-2.5">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-2">
                    <span className="w-5 h-5 rounded-md bg-[#FBF6E6] border border-[#E5D29A] text-[#8A6508] font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span>{operationType === 'depot' ? 'Moyen de paiement' : 'Compte de réception'}</span>
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {PAYMENT_METHODS.map((method) => {
                      const Icon = method.icon;
                      const selected = paymentMethod === method.id;
                      return (
                        <button
                          key={method.id}
                          type="button"
                          disabled={withdrawalZeroBalance || noActiveDepotSectors}
                          aria-pressed={selected}
                          onClick={() => setPaymentMethod(method.id)}
                          className={`min-h-[58px] px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 disabled:opacity-50 ${
                            selected
                              ? 'bg-[#FBF6E6] border-[#C99B23] shadow-xs'
                              : 'bg-[#FAFAF8] border-slate-200 hover:border-slate-300 hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${selected ? 'text-[#9A720E]' : 'text-slate-400'}`}
                              strokeWidth={2}
                            />
                            <div className="min-w-0">
                              <span className="block text-xs font-bold text-slate-900 truncate">
                                {method.label}
                              </span>
                              <span className="block text-[10px] text-slate-500 truncate">
                                {method.detail}
                              </span>
                            </div>
                          </div>
                          {selected && <Check className="w-3.5 h-3.5 text-[#9A720E] shrink-0" strokeWidth={2.5} />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5 pt-2 border-t border-slate-100">
                  <div className="space-y-1.5">
                    <label htmlFor="wallet-phone-input" className="text-xs font-bold text-slate-800 block">
                      {paymentMethod === 'Virement bancaire'
                        ? 'Numéro de compte / RIB'
                        : 'Numéro Mobile Money'}
                    </label>
                    {paymentMethod === 'Virement bancaire' ? (
                      <input
                        id="wallet-phone-input"
                        type="text"
                        disabled={withdrawalZeroBalance || noActiveDepotSectors}
                        value={phoneInput}
                        onChange={(e) => {
                          setPhoneInput(e.target.value);
                          setErrorMessage(null);
                        }}
                        placeholder="BFXX XXXX XXXX XXXX"
                        className="w-full h-[46px] rounded-xl bg-[#FAFAF8] focus:bg-white border border-slate-200 px-3.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 disabled:opacity-50"
                      />
                    ) : (
                      <div className="flex">
                        <span className="h-[46px] px-3.5 rounded-l-xl bg-[#F2EEE2] border border-r-0 border-slate-200 text-xs font-bold text-slate-700 flex items-center shrink-0">
                          +226
                        </span>
                        <input
                          id="wallet-phone-input"
                          type="tel"
                          disabled={withdrawalZeroBalance || noActiveDepotSectors}
                          value={phoneInput}
                          onChange={(e) => {
                            setPhoneInput(e.target.value);
                            setErrorMessage(null);
                          }}
                          placeholder="70 00 00 00"
                          className="flex-1 h-[46px] rounded-r-xl bg-[#FAFAF8] focus:bg-white border border-slate-200 px-3.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 disabled:opacity-50"
                        />
                      </div>
                    )}
                  </div>

                  {operationType === 'retrait' && (
                    <div className="space-y-1.5">
                      <label htmlFor="wallet-reason-input" className="text-xs font-bold text-slate-800 block">
                        Motif <span className="font-normal text-slate-400">(optionnel)</span>
                      </label>
                      <input
                        id="wallet-reason-input"
                        type="text"
                        maxLength={300}
                        disabled={withdrawalZeroBalance}
                        value={reasonInput}
                        onChange={(e) => setReasonInput(e.target.value)}
                        placeholder="Retrait de dividendes, disponibilité..."
                        className="w-full h-[46px] rounded-xl bg-[#FAFAF8] focus:bg-white border border-slate-200 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 disabled:opacity-50"
                      />
                    </div>
                  )}
                </div>
              </section>

              {/* Clean inline summary */}
              {!withdrawalZeroBalance && !noActiveDepotSectors && Number.isSafeInteger(numericAmount) && numericAmount >= MIN_FUND_AMOUNT && (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-[#FFFCF3] to-[#F7F1DF] border border-[#E5D29A] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A6508] block">
                      Récapitulatif {operationType === 'depot' ? 'dépôt' : 'retrait'}
                    </span>
                    <div className="text-slate-700 font-medium truncate">
                      <span className="font-bold text-slate-900">{activeSectorInfo.sector}</span>
                      <span className="mx-1.5 text-slate-300">•</span>
                      <span>{paymentMethod}</span>
                    </div>
                  </div>
                  <span className="font-syne text-lg font-bold text-[#7A5403] tabular-nums shrink-0">
                    {formatFcfa(numericAmount)}
                  </span>
                </div>
              )}

              {errorMessage && (
                <p role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                  {errorMessage}
                </p>
              )}

              <button type="submit" disabled={!canSubmit} className={GOLD_CTA_CLASS}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Enregistrement...</span>
                  </>
                ) : operationType === 'depot' ? (
                  <span>Confirmer le dépôt · {activeSectorInfo.sector}</span>
                ) : (
                  <span>Confirmer le retrait · {activeSectorInfo.sector}</span>
                )}
              </button>

              <p className="text-center text-[11px] text-slate-400">
                Le solde n&apos;est actualisé qu&apos;après validation par l&apos;administrateur.
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
