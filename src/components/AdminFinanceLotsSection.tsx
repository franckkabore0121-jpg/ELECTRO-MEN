import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ALLOWED_BOUTIQUE_SECTORS,
  type AllowedBoutiqueSector,
  DEFAULT_INVESTOR_SHARE_MAX_PERCENT,
  DEFAULT_INVESTOR_SHARE_MIN_PERCENT,
  type FinancialLedgerEntry,
  type FinancialLedgerEntryType,
  type InvestorCumulativeSummary,
  type ManualPaymentValidationRecord,
  type OperationFinancialSummary,
  type ProcurementLotRecord,
  calculateOperationNetResult,
  calculateProcurementLot,
  formatExactDecimalDisplay
} from '../utils/financialRules.ts';

interface OperationOption {
  id: string;
  title: string;
  sector?: string;
}

interface InvestorOption {
  id: string;
  name: string;
  email: string;
}

interface AdminFinanceLotsSectionProps {
  operations: OperationOption[];
  investors: InvestorOption[];
}

type FinanceSubTab = 'synthese' | 'lots' | 'ecritures' | 'paiements';

interface FinanceSummaryResponse {
  success: boolean;
  counts: { lotsCount: number; ledgerCount: number; validationsCount: number };
  operationSummaries: OperationFinancialSummary[];
  investorSummaries: InvestorCumulativeSummary[];
  error?: string;
}

async function financeApi<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {})
    },
    ...init
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    const codePrefix = data?.code ? `[${data.code}] ` : '';
    throw new Error(`${codePrefix}${data?.error || `Erreur serveur (HTTP ${res.status})`}`);
  }
  return data;
}

const ENTRY_TYPE_LABELS: Record<FinancialLedgerEntryType, string> = {
  investissement: 'Investissement (participation)',
  resultat_operation: 'Résultat opération (CA-COGS-Dép.)',
  part_benefice: 'Part bénéfice investisseur',
  perte_capital: 'Perte imputée au capital',
  retrait_anticipe: 'Retrait anticipé manuel',
  paiement_manuel: 'Paiement manuel validé',
  correctif: 'Écriture corrective'
};

export const AdminFinanceLotsSection: React.FC<AdminFinanceLotsSectionProps> = ({
  operations,
  investors
}) => {
  const [subTab, setSubTab] = useState<FinanceSubTab>('synthese');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [lots, setLots] = useState<ProcurementLotRecord[]>([]);
  const [entries, setEntries] = useState<FinancialLedgerEntry[]>([]);
  const [validations, setValidations] = useState<ManualPaymentValidationRecord[]>([]);
  const [operationSummaries, setOperationSummaries] = useState<OperationFinancialSummary[]>([]);
  const [investorSummaries, setInvestorSummaries] = useState<InvestorCumulativeSummary[]>([]);

  // Lot creation form
  const [lotCode, setLotCode] = useState('');
  const [lotLabel, setLotLabel] = useState('');
  const [lotSector, setLotSector] = useState<AllowedBoutiqueSector>('Électronique');
  const [lotOpId, setLotOpId] = useState(operations[0]?.id || 'OP-001');
  const [lotQty, setLotQty] = useState('10');
  const [lotUnitPrice, setLotUnitPrice] = useState('');
  const [lotTransport, setLotTransport] = useState('0');
  const [lotCustoms, setLotCustoms] = useState('0');
  const [lotOther, setLotOther] = useState('0');
  const [lotCoeff, setLotCoeff] = useState('1.25');
  const [lotReason, setLotReason] = useState('Création initiale');
  const [savingLot, setSavingLot] = useState(false);

  // Lot coefficient editing
  const [editingLotId, setEditingLotId] = useState<string | null>(null);
  const [editLotCoeff, setEditLotCoeff] = useState('');
  const [editLotReason, setEditLotReason] = useState('');
  const [openHistoryLotId, setOpenHistoryLotId] = useState<string | null>(null);

  // Ledger entry form
  const [entryType, setEntryType] = useState<Exclude<FinancialLedgerEntryType, 'correctif'>>('resultat_operation');
  const [entrySector, setEntrySector] = useState<AllowedBoutiqueSector>('Électronique');
  const [entryOpId, setEntryOpId] = useState(operations[0]?.id || 'OP-001');
  const [entryInvestorId, setEntryInvestorId] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryRevenue, setEntryRevenue] = useState('');
  const [entryCogs, setEntryCogs] = useState('');
  const [entryExpenses, setEntryExpenses] = useState('');
  const [entrySharePct, setEntrySharePct] = useState('15');
  const [entryOverrideAuth, setEntryOverrideAuth] = useState(false);
  const [entryOverrideReason, setEntryOverrideReason] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);

  // Corrective entry state
  const [correctingEntryId, setCorrectingEntryId] = useState<string | null>(null);
  const [corrAmount, setCorrAmount] = useState('');
  const [corrReason, setCorrReason] = useState('');

  // Idempotent manual payment validation form
  const [payKey, setPayKey] = useState(() => `PAY-${Date.now()}`);
  const [payRef, setPayRef] = useState('');
  const [paySector, setPaySector] = useState<AllowedBoutiqueSector>('Électronique');
  const [payOpId, setPayOpId] = useState(operations[0]?.id || 'OP-001');
  const [payInvestorId, setPayInvestorId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Virement bancaire');
  const [payNote, setPayNote] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, lotsRes, ledgerRes] = await Promise.all([
        financeApi<FinanceSummaryResponse>('/api/admin/finance/summary'),
        financeApi<{ success: boolean; lots: ProcurementLotRecord[] }>('/api/admin/finance/lots'),
        financeApi<{
          success: boolean;
          entries: FinancialLedgerEntry[];
          paymentValidations: ManualPaymentValidationRecord[];
        }>('/api/admin/finance/ledger')
      ]);
      setOperationSummaries(summaryRes.operationSummaries || []);
      setInvestorSummaries(summaryRes.investorSummaries || []);
      setLots(lotsRes.lots || []);
      setEntries(ledgerRes.entries || []);
      setValidations(ledgerRes.paymentValidations || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement financier.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const lotPreview = useMemo(() => {
    if (!lotUnitPrice.trim()) return null;
    try {
      return calculateProcurementLot({
        quantity: lotQty,
        unitPurchasePrice: lotUnitPrice,
        transportCost: lotTransport,
        customsCost: lotCustoms,
        otherCosts: lotOther,
        coefficient: lotCoeff
      });
    } catch {
      return null;
    }
  }, [lotQty, lotUnitPrice, lotTransport, lotCustoms, lotOther, lotCoeff]);

  const netResultPreview = useMemo(() => {
    if (entryType !== 'resultat_operation') return null;
    if (!entryRevenue && !entryCogs && !entryExpenses) return null;
    try {
      return calculateOperationNetResult({
        revenue: entryRevenue || '0',
        cogs: entryCogs || '0',
        expenses: entryExpenses || '0'
      });
    } catch {
      return null;
    }
  }, [entryType, entryRevenue, entryCogs, entryExpenses]);

  const selectedOpTitle = (opId: string) =>
    operations.find((o) => o.id === opId)?.title || opId;

  const selectedInvestor = (invId: string) =>
    investors.find((i) => i.id === invId);

  const handleCreateLot = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLot(true);
    setError(null);
    setFeedback(null);
    try {
      await financeApi('/api/admin/finance/lots', {
        method: 'POST',
        body: JSON.stringify({
          lotCode: lotCode || undefined,
          label: lotLabel,
          sector: lotSector,
          operationId: lotOpId,
          operationTitle: selectedOpTitle(lotOpId),
          quantity: lotQty,
          unitPurchasePrice: lotUnitPrice,
          transportCost: lotTransport || '0',
          customsCost: lotCustoms || '0',
          otherCosts: lotOther || '0',
          coefficient: lotCoeff,
          reason: lotReason
        })
      });
      setLotCode('');
      setLotLabel('');
      setLotUnitPrice('');
      setLotTransport('0');
      setLotCustoms('0');
      setLotOther('0');
      setFeedback('Lot enregistré avec snapshot v1 et journalisé dans l’Audit.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de création du lot.');
    } finally {
      setSavingLot(false);
    }
  };

  const handleSaveLotCoefficient = async (lot: ProcurementLotRecord) => {
    setError(null);
    setFeedback(null);
    try {
      await financeApi(`/api/admin/finance/lots/${encodeURIComponent(lot.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          coefficient: editLotCoeff,
          reason: editLotReason
        })
      });
      setEditingLotId(null);
      setEditLotCoeff('');
      setEditLotReason('');
      setFeedback(`Coefficient du lot ${lot.lotCode} mis à jour (nouveau snapshot immuable créé).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de mise à jour du coefficient.');
    }
  };

  const handleCloseLot = async (lot: ProcurementLotRecord) => {
    setError(null);
    setFeedback(null);
    try {
      await financeApi(`/api/admin/finance/lots/${encodeURIComponent(lot.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'cloture',
          reason: 'Clôture opérationnelle du lot (sans suppression)'
        })
      });
      setFeedback(`Lot ${lot.lotCode} clôturé et historisé dans l’Audit.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de clôture du lot.');
    }
  };

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEntry(true);
    setError(null);
    setFeedback(null);
    const inv = selectedInvestor(entryInvestorId);
    try {
      await financeApi('/api/admin/finance/ledger', {
        method: 'POST',
        body: JSON.stringify({
          entryType,
          sector: entrySector,
          operationId: entryOpId,
          operationTitle: selectedOpTitle(entryOpId),
          ...(inv ? { investorId: inv.id, investorEmail: inv.email, investorName: inv.name } : {}),
          ...(entryType === 'resultat_operation'
            ? { revenue: entryRevenue, cogs: entryCogs, expenses: entryExpenses }
            : { amount: entryAmount }),
          ...(entryType === 'part_benefice'
            ? {
                investorSharePercent: entrySharePct,
                overrideAuthorized: entryOverrideAuth,
                overrideReason: entryOverrideReason
              }
            : {}),
          note: entryNote
        })
      });
      setEntryAmount('');
      setEntryRevenue('');
      setEntryCogs('');
      setEntryExpenses('');
      setEntryNote('');
      setEntryOverrideAuth(false);
      setEntryOverrideReason('');
      setFeedback('Écriture enregistrée en ajout seul et journalisée dans l’Audit.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec d’enregistrement de l’écriture.');
    } finally {
      setSavingEntry(false);
    }
  };

  const handleCreateCorrective = async (targetId: string) => {
    setError(null);
    setFeedback(null);
    try {
      await financeApi(`/api/admin/finance/ledger/${encodeURIComponent(targetId)}/corrective`, {
        method: 'POST',
        body: JSON.stringify({ amount: corrAmount, reason: corrReason })
      });
      setCorrectingEntryId(null);
      setCorrAmount('');
      setCorrReason('');
      setFeedback(`Écriture corrective ajoutée pour ${targetId} et journalisée dans l’Audit.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’écriture corrective.');
    }
  };

  const handleValidatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPayment(true);
    setError(null);
    setFeedback(null);
    const inv = selectedInvestor(payInvestorId);
    try {
      await financeApi('/api/admin/finance/payments/validate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': payKey
        },
        body: JSON.stringify({
          idempotencyKey: payKey,
          reference: payRef,
          sector: paySector,
          operationId: payOpId,
          ...(inv ? { investorId: inv.id, investorEmail: inv.email, investorName: inv.name } : {}),
          amount: payAmount,
          method: payMethod,
          note: payNote
        })
      });
      setPayRef('');
      setPayAmount('');
      setPayNote('');
      setPayKey(`PAY-${Date.now()}`);
      setFeedback('Paiement manuel validé (idempotence garantie) et journalisé dans l’Audit.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de validation du paiement.');
    } finally {
      setSavingPayment(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Pure-White Header & Sub-Navigation */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Lots &amp; Finance</h2>
            <p className="text-[11px] text-slate-500">
              Participation (non-prêt) · Part défaut {DEFAULT_INVESTOR_SHARE_MIN_PERCENT} %–{DEFAULT_INVESTOR_SHARE_MAX_PERCENT} % sur bénéfice net positif · NUMERIC exact · Sans suppression
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <span className={`material-symbols-outlined text-base ${loading ? 'animate-spin' : ''}`}>sync</span>
            <span>Actualiser</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
          <div className="px-3 py-2 rounded border border-slate-200 bg-white">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Opérations suivies</p>
            <p className="text-base font-bold text-slate-900 tabular-nums">{operationSummaries.length}</p>
          </div>
          <div className="px-3 py-2 rounded border border-slate-200 bg-white">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Lots</p>
            <p className="text-base font-bold text-slate-900 tabular-nums">{lots.length}</p>
          </div>
          <div className="px-3 py-2 rounded border border-slate-200 bg-white">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Écritures journal</p>
            <p className="text-base font-bold text-slate-900 tabular-nums">{entries.length}</p>
          </div>
          <div className="px-3 py-2 rounded border border-slate-200 bg-white">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Paiements validés</p>
            <p className="text-base font-bold text-slate-900 tabular-nums">{validations.length}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
          {([
            ['synthese', 'Synthèse & Cumul'],
            ['lots', 'Lots & Coefficients'],
            ['ecritures', 'Écritures & Correctifs'],
            ['paiements', 'Paiements idempotents']
          ] as Array<[FinanceSubTab, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                subTab === id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div role="status" className="px-3.5 py-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">✕</button>
        </div>
      )}

      {error && (
        <div role="alert" className="px-3.5 py-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-900 text-xs font-semibold flex items-start justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer shrink-0">✕</button>
        </div>
      )}

      {/* SYNTHESE & CUMUL MULTI-OPERATIONS */}
      {subTab === 'synthese' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Résultat net par opération (CA - COGS - Dépenses)
              </h3>
            </div>
            {operationSummaries.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">Aucune opération enregistrée.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Opération</th>
                      <th className="px-3 py-2 font-semibold">Boutique</th>
                      <th className="px-3 py-2 font-semibold text-right">CA</th>
                      <th className="px-3 py-2 font-semibold text-right">COGS</th>
                      <th className="px-3 py-2 font-semibold text-right">Dépenses</th>
                      <th className="px-3 py-2 font-semibold text-right">Résultat net</th>
                      <th className="px-3 py-2 font-semibold text-right">Coût lots</th>
                      <th className="px-3 py-2 font-semibold text-right">Parts bénéf.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {operationSummaries.map((op) => (
                      <tr key={op.operationId} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-semibold text-slate-900">{op.operationTitle}</td>
                        <td className="px-3 py-2 text-slate-600">{op.sector}</td>
                        <td className="px-3 py-2 text-right">{formatExactDecimalDisplay(op.revenue, '')}</td>
                        <td className="px-3 py-2 text-right">{formatExactDecimalDisplay(op.cogs, '')}</td>
                        <td className="px-3 py-2 text-right">{formatExactDecimalDisplay(op.expenses, '')}</td>
                        <td className={`px-3 py-2 text-right font-bold ${op.isLoss ? 'text-rose-700' : op.isProfitable ? 'text-emerald-700' : 'text-slate-700'}`}>
                          {formatExactDecimalDisplay(op.netResult)}
                        </td>
                        <td className="px-3 py-2 text-right">{formatExactDecimalDisplay(op.totalLotLandedCost, '')}</td>
                        <td className="px-3 py-2 text-right">{formatExactDecimalDisplay(op.totalProfitAllocated, '')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Cumul multi-opérations par investisseur
              </h3>
            </div>
            {investorSummaries.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">Aucun mouvement investisseur enregistré.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Investisseur</th>
                      <th className="px-3 py-2 font-semibold text-right">Opér.</th>
                      <th className="px-3 py-2 font-semibold text-right">Capital investi</th>
                      <th className="px-3 py-2 font-semibold text-right">Pertes imp.</th>
                      <th className="px-3 py-2 font-semibold text-right">Retraits ant.</th>
                      <th className="px-3 py-2 font-semibold text-right">Capital restant</th>
                      <th className="px-3 py-2 font-semibold text-right">Bénéfices</th>
                      <th className="px-3 py-2 font-semibold text-right">Correctifs</th>
                      <th className="px-3 py-2 font-semibold text-right">Position nette</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {investorSummaries.map((inv) => (
                      <tr key={inv.key} className="hover:bg-slate-50">
                        <td className="px-3 py-2">
                          <div className="font-semibold text-slate-900">{inv.investorName}</div>
                          {inv.investorEmail && <div className="text-[11px] text-slate-500">{inv.investorEmail}</div>}
                        </td>
                        <td className="px-3 py-2 text-right">{inv.operationsCount}</td>
                        <td className="px-3 py-2 text-right">{formatExactDecimalDisplay(inv.capitalInvested, '')}</td>
                        <td className="px-3 py-2 text-right text-rose-700">{formatExactDecimalDisplay(inv.cumulativeLosses, '')}</td>
                        <td className="px-3 py-2 text-right">{formatExactDecimalDisplay(inv.cumulativeEarlyWithdrawals, '')}</td>
                        <td className="px-3 py-2 text-right font-semibold">{formatExactDecimalDisplay(inv.remainingCapital, '')}</td>
                        <td className="px-3 py-2 text-right text-emerald-700">{formatExactDecimalDisplay(inv.cumulativeProfitShare, '')}</td>
                        <td className="px-3 py-2 text-right">{formatExactDecimalDisplay(inv.cumulativeAdjustments, '')}</td>
                        <td className="px-3 py-2 text-right font-bold text-slate-900">{formatExactDecimalDisplay(inv.netPosition)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* LOTS D'APPROVISIONNEMENT & COEFFICIENTS */}
      {subTab === 'lots' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateLot} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Nouveau lot d’approvisionnement (NUMERIC exact)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <input value={lotCode} onChange={(e) => setLotCode(e.target.value)} placeholder="Code lot (ex. LOT-2026-01)" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input value={lotLabel} onChange={(e) => setLotLabel(e.target.value)} required placeholder="Libellé *" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <select value={lotSector} onChange={(e) => setLotSector(e.target.value as AllowedBoutiqueSector)} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
                {ALLOWED_BOUTIQUE_SECTORS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <input value={lotOpId} onChange={(e) => setLotOpId(e.target.value)} required placeholder="ID opération *" list="finance-op-ids" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <datalist id="finance-op-ids">
                {operations.map((o) => (
                  <option key={o.id} value={o.id}>{o.title}</option>
                ))}
              </datalist>
              <input value={lotQty} onChange={(e) => setLotQty(e.target.value)} required placeholder="Quantité *" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input value={lotUnitPrice} onChange={(e) => setLotUnitPrice(e.target.value)} required placeholder="Prix unit. achat *" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input value={lotTransport} onChange={(e) => setLotTransport(e.target.value)} placeholder="Transport" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input value={lotCustoms} onChange={(e) => setLotCustoms(e.target.value)} placeholder="Douane" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input value={lotOther} onChange={(e) => setLotOther(e.target.value)} placeholder="Autres frais" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input value={lotCoeff} onChange={(e) => setLotCoeff(e.target.value)} required placeholder="Coefficient *" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input value={lotReason} onChange={(e) => setLotReason(e.target.value)} placeholder="Motif snapshot v1" className="px-3 py-2 border border-slate-300 rounded-lg sm:col-span-2" />
            </div>

            {lotPreview && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] tabular-nums">
                <div><span className="text-slate-500 block">Coût total rendu</span><strong>{formatExactDecimalDisplay(lotPreview.totalLandedCost)}</strong></div>
                <div><span className="text-slate-500 block">Coût unit. rendu</span><strong>{formatExactDecimalDisplay(lotPreview.unitLandedCost)}</strong></div>
                <div><span className="text-slate-500 block">Prix unit. conseillé</span><strong>{formatExactDecimalDisplay(lotPreview.recommendedUnitPrice)}</strong></div>
                <div><span className="text-slate-500 block">Marge brute prévue</span><strong>{formatExactDecimalDisplay(lotPreview.expectedGrossMargin)}</strong></div>
              </div>
            )}

            <div className="flex justify-end">
              <button type="submit" disabled={savingLot} className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
                {savingLot ? 'Enregistrement…' : 'Créer le lot'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Lots enregistrés ({lots.length}) — sans suppression
              </h3>
            </div>
            {lots.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">Aucun lot.</p>
            ) : (
              <div className="divide-y divide-slate-200">
                {lots.map((lot) => (
                  <div key={lot.id} className="p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-slate-900">{lot.lotCode}</span>{' '}
                        <span className="font-semibold text-slate-800">{lot.label}</span>
                        <span className="text-slate-500"> · {lot.sector} · {lot.operationId}</span>
                        <span className={`ml-2 text-[10px] font-bold uppercase ${lot.status === 'cloture' ? 'text-slate-500' : 'text-emerald-700'}`}>
                          {lot.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLotId(editingLotId === lot.id ? null : lot.id);
                            setEditLotCoeff(lot.coefficient);
                            setEditLotReason('');
                          }}
                          className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
                        >
                          Modifier coeff.
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenHistoryLotId(openHistoryLotId === lot.id ? null : lot.id)}
                          className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
                        >
                          Snapshots ({lot.coefficientHistory.length})
                        </button>
                        {lot.status === 'actif' && (
                          <button
                            type="button"
                            onClick={() => void handleCloseLot(lot)}
                            className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                          >
                            Clôturer
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] tabular-nums text-slate-700">
                      <div>Qté: <strong>{lot.quantity}</strong></div>
                      <div>Coût rendu: <strong>{formatExactDecimalDisplay(lot.totalLandedCost)}</strong></div>
                      <div>Coeff.: <strong>{lot.coefficient}</strong></div>
                      <div>Prix unit.: <strong>{formatExactDecimalDisplay(lot.recommendedUnitPrice)}</strong></div>
                      <div>Marge: <strong>{formatExactDecimalDisplay(lot.expectedGrossMargin)}</strong></div>
                    </div>

                    {editingLotId === lot.id && (
                      <div className="p-2.5 rounded border border-slate-200 bg-slate-50 flex flex-wrap items-center gap-2">
                        <input value={editLotCoeff} onChange={(e) => setEditLotCoeff(e.target.value)} placeholder="Nouveau coeff." inputMode="decimal" className="px-2.5 py-1.5 border border-slate-300 rounded bg-white w-28" />
                        <input value={editLotReason} onChange={(e) => setEditLotReason(e.target.value)} placeholder="Motif obligatoire (min. 4 car.)" className="px-2.5 py-1.5 border border-slate-300 rounded bg-white flex-1 min-w-[200px]" />
                        <button type="button" onClick={() => void handleSaveLotCoefficient(lot)} className="px-3 py-1.5 rounded bg-slate-900 text-white font-semibold cursor-pointer">
                          Enregistrer snapshot
                        </button>
                      </div>
                    )}

                    {openHistoryLotId === lot.id && (
                      <div className="overflow-x-auto border border-slate-200 rounded">
                        <table className="w-full text-[11px] text-left">
                          <thead className="bg-slate-50 border-b border-slate-200">
                            <tr>
                              <th className="px-2.5 py-1.5">Ver.</th>
                              <th className="px-2.5 py-1.5">Coeff.</th>
                              <th className="px-2.5 py-1.5 text-right">Coût unit.</th>
                              <th className="px-2.5 py-1.5 text-right">Prix unit.</th>
                              <th className="px-2.5 py-1.5">Motif</th>
                              <th className="px-2.5 py-1.5">Auteur</th>
                              <th className="px-2.5 py-1.5">Date</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 tabular-nums">
                            {lot.coefficientHistory.map((snap) => (
                              <tr key={`${lot.id}-v${snap.version}`}>
                                <td className="px-2.5 py-1.5 font-mono">v{snap.version}</td>
                                <td className="px-2.5 py-1.5 font-bold">{snap.coefficient}</td>
                                <td className="px-2.5 py-1.5 text-right">{snap.unitLandedCost}</td>
                                <td className="px-2.5 py-1.5 text-right">{snap.recommendedUnitPrice}</td>
                                <td className="px-2.5 py-1.5">{snap.reason}</td>
                                <td className="px-2.5 py-1.5">{snap.changedBy}</td>
                                <td className="px-2.5 py-1.5">{new Date(snap.changedAt).toLocaleString('fr-FR')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ECRITURES & CORRECTIFS (APPEND-ONLY) */}
      {subTab === 'ecritures' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateEntry} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Nouvelle écriture financière (ajout seul)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <select value={entryType} onChange={(e) => setEntryType(e.target.value as Exclude<FinancialLedgerEntryType, 'correctif'>)} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
                <option value="resultat_operation">Résultat opération (CA-COGS-Dép.)</option>
                <option value="investissement">Investissement (participation)</option>
                <option value="part_benefice">Part bénéfice investisseur (12–18 %)</option>
                <option value="perte_capital">Perte imputée au capital restant</option>
                <option value="retrait_anticipe">Retrait anticipé manuel</option>
              </select>
              <select value={entrySector} onChange={(e) => setEntrySector(e.target.value as AllowedBoutiqueSector)} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
                {ALLOWED_BOUTIQUE_SECTORS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <input value={entryOpId} onChange={(e) => setEntryOpId(e.target.value)} required placeholder="ID opération *" list="finance-op-ids" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <select value={entryInvestorId} onChange={(e) => setEntryInvestorId(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
                <option value="">Investisseur (optionnel)</option>
                {investors.map((inv) => (
                  <option key={inv.id} value={inv.id}>{inv.name} ({inv.email})</option>
                ))}
              </select>

              {entryType === 'resultat_operation' ? (
                <>
                  <input value={entryRevenue} onChange={(e) => setEntryRevenue(e.target.value)} required placeholder="CA *" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
                  <input value={entryCogs} onChange={(e) => setEntryCogs(e.target.value)} required placeholder="COGS *" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
                  <input value={entryExpenses} onChange={(e) => setEntryExpenses(e.target.value)} required placeholder="Dépenses *" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
                  <div className="px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 tabular-nums flex items-center justify-between">
                    <span className="text-slate-500">Net :</span>
                    <strong className={netResultPreview?.isLoss ? 'text-rose-700' : netResultPreview?.isProfitable ? 'text-emerald-700' : 'text-slate-800'}>
                      {netResultPreview ? formatExactDecimalDisplay(netResultPreview.netResult) : '—'}
                    </strong>
                  </div>
                </>
              ) : (
                <input value={entryAmount} onChange={(e) => setEntryAmount(e.target.value)} required placeholder="Montant exact NUMERIC *" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
              )}

              {entryType === 'part_benefice' && (
                <>
                  <input value={entrySharePct} onChange={(e) => setEntrySharePct(e.target.value)} required placeholder="Part % (défaut 12–18)" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
                  <label className="flex items-center gap-2 px-2 py-1 text-slate-700">
                    <input type="checkbox" checked={entryOverrideAuth} onChange={(e) => setEntryOverrideAuth(e.target.checked)} className="accent-slate-900" />
                    <span>Dérogation hors 12–18 %</span>
                  </label>
                  {entryOverrideAuth && (
                    <input value={entryOverrideReason} onChange={(e) => setEntryOverrideReason(e.target.value)} required placeholder="Motif dérogation audité (min. 8 car.)" className="px-3 py-2 border border-slate-300 rounded-lg sm:col-span-2" />
                  )}
                </>
              )}

              <input value={entryNote} onChange={(e) => setEntryNote(e.target.value)} placeholder="Note / libellé" className="px-3 py-2 border border-slate-300 rounded-lg sm:col-span-2" />
            </div>

            <div className="flex justify-end">
              <button type="submit" disabled={savingEntry} className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
                {savingEntry ? 'Enregistrement…' : 'Ajouter l’écriture'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Journal financier immuable ({entries.length})
              </h3>
            </div>
            {entries.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">Aucune écriture.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">Type</th>
                      <th className="px-3 py-2 font-semibold">Boutique / Op.</th>
                      <th className="px-3 py-2 font-semibold text-right">Montant exact</th>
                      <th className="px-3 py-2 font-semibold">Note</th>
                      <th className="px-3 py-2 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {[...entries].reverse().map((entry) => (
                      <React.Fragment key={entry.id}>
                        <tr className="hover:bg-slate-50">
                          <td className="px-3 py-2 whitespace-nowrap text-slate-500">{new Date(entry.createdAt).toLocaleString('fr-FR')}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{ENTRY_TYPE_LABELS[entry.entryType] || entry.entryType}</td>
                          <td className="px-3 py-2 text-slate-700">{entry.sector} · {entry.operationId}</td>
                          <td className="px-3 py-2 text-right font-bold">{formatExactDecimalDisplay(entry.amount)}</td>
                          <td className="px-3 py-2 text-slate-600 max-w-xs truncate">{entry.note}</td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setCorrectingEntryId(correctingEntryId === entry.id ? null : entry.id);
                                setCorrAmount('');
                                setCorrReason('');
                              }}
                              className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold cursor-pointer"
                            >
                              Corriger
                            </button>
                          </td>
                        </tr>
                        {correctingEntryId === entry.id && (
                          <tr className="bg-slate-50">
                            <td colSpan={6} className="px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-semibold text-slate-700">Correctif sur {entry.id} :</span>
                                <input value={corrAmount} onChange={(e) => setCorrAmount(e.target.value)} placeholder="Montant signé (+/-)" inputMode="decimal" className="px-2.5 py-1 border border-slate-300 rounded bg-white w-36" />
                                <input value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder="Motif obligatoire (min. 5 car.)" className="px-2.5 py-1 border border-slate-300 rounded bg-white flex-1 min-w-[200px]" />
                                <button type="button" onClick={() => void handleCreateCorrective(entry.id)} className="px-3 py-1 rounded bg-slate-900 text-white font-semibold cursor-pointer">
                                  Publier correctif
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* VALIDATION MANUELLE IDEMPOTENTE DES PAIEMENTS */}
      {subTab === 'paiements' && (
        <div className="space-y-4">
          <form onSubmit={handleValidatePayment} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Validation manuelle idempotente de paiement
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <input value={payKey} onChange={(e) => setPayKey(e.target.value)} required placeholder="Clé d’idempotence *" className="px-3 py-2 border border-slate-300 rounded-lg font-mono" />
              <input value={payRef} onChange={(e) => setPayRef(e.target.value)} required placeholder="Référence paiement *" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <select value={paySector} onChange={(e) => setPaySector(e.target.value as AllowedBoutiqueSector)} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
                {ALLOWED_BOUTIQUE_SECTORS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <input value={payOpId} onChange={(e) => setPayOpId(e.target.value)} required placeholder="ID opération *" list="finance-op-ids" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <select value={payInvestorId} onChange={(e) => setPayInvestorId(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
                <option value="">Investisseur (optionnel)</option>
                {investors.map((inv) => (
                  <option key={inv.id} value={inv.id}>{inv.name} ({inv.email})</option>
                ))}
              </select>
              <input value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required placeholder="Montant exact NUMERIC *" inputMode="decimal" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input value={payMethod} onChange={(e) => setPayMethod(e.target.value)} placeholder="Mode de paiement" className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Note" className="px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={() => setPayKey(`PAY-${Date.now()}`)} className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer">
                Nouvelle clé
              </button>
              <button type="submit" disabled={savingPayment} className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
                {savingPayment ? 'Validation…' : 'Valider le paiement'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Paiements validés ({validations.length})
              </h3>
            </div>
            {validations.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">Aucun paiement validé.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">Référence</th>
                      <th className="px-3 py-2 font-semibold">Clé idemp.</th>
                      <th className="px-3 py-2 font-semibold">Boutique / Op.</th>
                      <th className="px-3 py-2 font-semibold text-right">Montant</th>
                      <th className="px-3 py-2 font-semibold">Validé par</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {[...validations].reverse().map((val) => (
                      <tr key={val.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 whitespace-nowrap text-slate-500">{new Date(val.validatedAt).toLocaleString('fr-FR')}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900">{val.reference}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{val.idempotencyKey}</td>
                        <td className="px-3 py-2">{val.sector} · {val.operationId}</td>
                        <td className="px-3 py-2 text-right font-bold">{formatExactDecimalDisplay(val.amount)}</td>
                        <td className="px-3 py-2 text-slate-600">{val.validatedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
