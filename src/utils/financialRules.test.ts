import { describe, expect, it } from 'vitest';
import {
  ALLOWED_BOUTIQUE_DOMAINS,
  ALLOWED_BOUTIQUE_SECTORS,
  FinancialRuleError,
  INVESTMENT_INSTRUMENT_META,
  addNumeric,
  calculateLossAllocationToCapital,
  calculateOperationNetResult,
  calculateProcurementLot,
  calculateProfitAllocation,
  computeInvestorCumulativeSummaries,
  computeOperationFinancialSummaries,
  formatExactDecimalDisplay,
  formatNumeric,
  mulNumeric,
  parseNumeric,
  resolveStrictBoutiqueDomain,
  resolveStrictBoutiqueSector,
  validateInvestorShareRate,
  type FinancialLedgerEntry
} from './financialRules.ts';

describe('financialRules — 3 boutiques uniquement', () => {
  it('authorizes strictly Électronique, Informatique, and Électrotechnique', () => {
    expect(ALLOWED_BOUTIQUE_DOMAINS).toEqual(['electronique', 'informatique', 'electrotechnique']);
    expect(ALLOWED_BOUTIQUE_SECTORS).toEqual(['Électronique', 'Informatique', 'Électrotechnique']);

    expect(resolveStrictBoutiqueDomain('Électronique')).toBe('electronique');
    expect(resolveStrictBoutiqueDomain('boutique_informatique')).toBe('informatique');
    expect(resolveStrictBoutiqueDomain('electrotechnique')).toBe('electrotechnique');
    expect(resolveStrictBoutiqueSector('electronique')).toBe('Électronique');

    expect(resolveStrictBoutiqueDomain('mode')).toBeNull();
    expect(resolveStrictBoutiqueDomain('autres')).toBeNull();
    expect(resolveStrictBoutiqueSector('quincaillerie')).toBeNull();
  });
});

describe('financialRules — exact NUMERIC decimal arithmetic', () => {
  it('avoids floating-point drift (0.1 + 0.2 === 0.3)', () => {
    const sum = addNumeric(parseNumeric('0.1'), parseNumeric('0.2'));
    expect(formatNumeric(sum)).toBe('0.3');
  });

  it('preserves exact decimals without premature rounding', () => {
    const res = mulNumeric(parseNumeric('100.25'), parseNumeric('1.175'));
    expect(formatNumeric(res)).toBe('117.79375');
    expect(formatExactDecimalDisplay('117.79375')).toBe('117,79375 FCFA');
  });

  it('rejects precision exceeding 6 decimal places rather than silently rounding', () => {
    expect(() => parseNumeric('1.1234567')).toThrow(FinancialRuleError);
  });
});

describe('financialRules — participation rules (non-prêt)', () => {
  it('marks instruments as non-loan participation without guaranteed return', () => {
    expect(INVESTMENT_INSTRUMENT_META.instrumentType).toBe('participation');
    expect(INVESTMENT_INSTRUMENT_META.guaranteedReturn).toBe(false);
  });

  it('computes net result = CA - COGS - dépenses', () => {
    const profit = calculateOperationNetResult({
      revenue: '1500000.50',
      cogs: '900000.25',
      expenses: '100000.25'
    });
    expect(profit.netResult).toBe('500000');
    expect(profit.isProfitable).toBe(true);
    expect(profit.isLoss).toBe(false);

    const loss = calculateOperationNetResult({
      revenue: '500000',
      cogs: '450000',
      expenses: '120000'
    });
    expect(loss.netResult).toBe('-70000');
    expect(loss.isProfitable).toBe(false);
    expect(loss.isLoss).toBe(true);
  });

  it('enforces 12%–18% default investor share on positive net profit only', () => {
    expect(validateInvestorShareRate({ investorPercent: '12', netResult: '100000' }).ok).toBe(true);
    expect(validateInvestorShareRate({ investorPercent: '15.5', netResult: '100000' }).ok).toBe(true);
    expect(validateInvestorShareRate({ investorPercent: '18', netResult: '100000' }).ok).toBe(true);

    // Zero or negative net result must always be rejected
    expect(validateInvestorShareRate({ investorPercent: '15', netResult: '0' }).ok).toBe(false);
    expect(validateInvestorShareRate({ investorPercent: '15', netResult: '-5000' }).ok).toBe(false);

    // Outside 12-18% rejected without explicit audited override
    const outOfRange = validateInvestorShareRate({ investorPercent: '25', netResult: '100000' });
    expect(outOfRange.ok).toBe(false);
    expect(outOfRange.requiresOverrideAudit).toBe(true);

    // Allowed with explicit overrideAuthorized + reason >= 8 chars
    const overridden = validateInvestorShareRate({
      investorPercent: '25',
      netResult: '100000',
      overrideAuthorized: true,
      overrideReason: 'Décision exceptionnelle CA approuvée'
    });
    expect(overridden.ok).toBe(true);
    expect(overridden.requiresOverrideAudit).toBe(true);
  });

  it('computes exact profit allocation pools without float error', () => {
    const alloc = calculateProfitAllocation({
      netResult: '100000.50',
      investorPercent: '15',
      promoBonusPercent: '5'
    });
    expect(alloc.investorsPool).toBe('15000.075');
    expect(alloc.promoBonusPool).toBe('5000.025');
    expect(alloc.companyPercent).toBe('80');
    expect(alloc.companyPool).toBe('80000.4');
    expect(alloc.unallocatedResidual).toBe('0');
  });

  it('charges operational losses strictly to remaining capital', () => {
    const r = calculateLossAllocationToCapital({
      capitalInvested: '500000',
      cumulativeLosses: '100000',
      newLoss: '125000.5'
    });
    expect(r.totalCumulativeLosses).toBe('225000.5');
    expect(r.remainingCapital).toBe('274999.5');
    expect(r.uncoveredDeficit).toBe('0');

    const over = calculateLossAllocationToCapital({
      capitalInvested: '100000',
      cumulativeLosses: '80000',
      newLoss: '50000'
    });
    expect(over.remainingCapital).toBe('0');
    expect(over.uncoveredDeficit).toBe('30000');
  });
});

describe('financialRules — lots d’approvisionnement & cumul multi-opérations', () => {
  it('calculates exact procurement lot landed cost, unit cost, and expected margin', () => {
    const lot = calculateProcurementLot({
      quantity: '4',
      unitPurchasePrice: '10000',
      transportCost: '2000',
      customsCost: '1500',
      otherCosts: '500',
      coefficient: '1.35'
    });
    expect(lot.purchaseSubtotal).toBe('40000');
    expect(lot.totalAncillaryCosts).toBe('4000');
    expect(lot.totalLandedCost).toBe('44000');
    expect(lot.unitLandedCost).toBe('11000');
    expect(lot.recommendedUnitPrice).toBe('14850');
    expect(lot.expectedRevenue).toBe('59400');
    expect(lot.expectedGrossMargin).toBe('15400');
  });

  it('aggregates multi-operation cumul including losses, early withdrawals, and corrective entries', () => {
    const entries: FinancialLedgerEntry[] = [
      {
        id: '1',
        entryType: 'investissement',
        sector: 'Électronique',
        operationId: 'OP-1',
        investorId: 'inv-a',
        investorName: 'Alice',
        amount: '200000',
        instrumentType: 'participation',
        guaranteedReturn: false,
        note: 'Cap 1',
        createdAt: '2026-01-01T00:00:00Z',
        createdBy: 'Admin'
      },
      {
        id: '2',
        entryType: 'investissement',
        sector: 'Informatique',
        operationId: 'OP-2',
        investorId: 'inv-a',
        investorName: 'Alice',
        amount: '100000',
        instrumentType: 'participation',
        guaranteedReturn: false,
        note: 'Cap 2',
        createdAt: '2026-01-02T00:00:00Z',
        createdBy: 'Admin'
      },
      {
        id: '3',
        entryType: 'part_benefice',
        sector: 'Électronique',
        operationId: 'OP-1',
        investorId: 'inv-a',
        investorName: 'Alice',
        amount: '30000.5',
        instrumentType: 'participation',
        guaranteedReturn: false,
        note: 'Gain OP-1',
        createdAt: '2026-01-03T00:00:00Z',
        createdBy: 'Admin'
      },
      {
        id: '4',
        entryType: 'perte_capital',
        sector: 'Informatique',
        operationId: 'OP-2',
        investorId: 'inv-a',
        investorName: 'Alice',
        amount: '20000',
        instrumentType: 'participation',
        guaranteedReturn: false,
        note: 'Perte OP-2',
        createdAt: '2026-01-04T00:00:00Z',
        createdBy: 'Admin'
      },
      {
        id: '5',
        entryType: 'retrait_anticipe',
        sector: 'Électronique',
        operationId: 'OP-1',
        investorId: 'inv-a',
        investorName: 'Alice',
        amount: '50000',
        instrumentType: 'participation',
        guaranteedReturn: false,
        note: 'Retrait manuel',
        createdAt: '2026-01-05T00:00:00Z',
        createdBy: 'Admin'
      },
      {
        id: '6',
        entryType: 'correctif',
        sector: 'Électronique',
        operationId: 'OP-1',
        investorId: 'inv-a',
        investorName: 'Alice',
        amount: '-500.5',
        correctsEntryId: '3',
        instrumentType: 'participation',
        guaranteedReturn: false,
        note: 'Ajustement',
        createdAt: '2026-01-06T00:00:00Z',
        createdBy: 'Admin'
      },
      {
        id: '7',
        entryType: 'resultat_operation',
        sector: 'Électrotechnique',
        operationId: 'OP-3',
        revenue: '400000',
        cogs: '250000',
        expenses: '50000',
        amount: '100000',
        instrumentType: 'participation',
        guaranteedReturn: false,
        note: 'Résultat OP-3',
        createdAt: '2026-01-07T00:00:00Z',
        createdBy: 'Admin'
      }
    ];

    const invSummaries = computeInvestorCumulativeSummaries(entries);
    expect(invSummaries).toHaveLength(1);
    expect(invSummaries[0].operationsCount).toBe(2);
    expect(invSummaries[0].capitalInvested).toBe('300000');
    expect(invSummaries[0].cumulativeLosses).toBe('20000');
    expect(invSummaries[0].cumulativeEarlyWithdrawals).toBe('50000');
    expect(invSummaries[0].remainingCapital).toBe('230000');
    expect(invSummaries[0].cumulativeProfitShare).toBe('30000.5');
    expect(invSummaries[0].cumulativeAdjustments).toBe('-500.5');
    expect(invSummaries[0].netPosition).toBe('259500');

    const opSummaries = computeOperationFinancialSummaries(entries, []);
    const op3 = opSummaries.find((s) => s.operationId === 'OP-3');
    expect(op3?.netResult).toBe('100000');
    expect(op3?.isProfitable).toBe(true);
  });
});
