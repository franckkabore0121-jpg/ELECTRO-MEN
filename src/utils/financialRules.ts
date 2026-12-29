/**
 * Shared exact NUMERIC financial, participation, and procurement lot rules for ELECTRO-MEN.
 * Zero floating-point arithmetic in intermediate calculations (BigInt fixed-point scale 10^6).
 * Strictly enforces the 3 official boutiques: Électronique, Informatique, Électrotechnique.
 */

export const NUMERIC_SCALE = 6;
export const NUMERIC_SCALE_FACTOR = 1_000_000n;
const HUNDRED_SCALED = 100n * NUMERIC_SCALE_FACTOR;

export const ALLOWED_BOUTIQUE_DOMAINS = [
  'electronique',
  'informatique',
  'electrotechnique'
] as const;

export type AllowedBoutiqueDomain = (typeof ALLOWED_BOUTIQUE_DOMAINS)[number];

export const ALLOWED_BOUTIQUE_SECTORS = [
  'Électronique',
  'Informatique',
  'Électrotechnique'
] as const;

export type AllowedBoutiqueSector = (typeof ALLOWED_BOUTIQUE_SECTORS)[number];

export const BOUTIQUE_DOMAIN_TO_SECTOR: Record<AllowedBoutiqueDomain, AllowedBoutiqueSector> = {
  electronique: 'Électronique',
  informatique: 'Informatique',
  electrotechnique: 'Électrotechnique'
};

export const DEFAULT_INVESTOR_SHARE_MIN_PERCENT = '12';
export const DEFAULT_INVESTOR_SHARE_MAX_PERCENT = '18';

export const INVESTMENT_INSTRUMENT_META = {
  instrumentType: 'participation' as const,
  guaranteedReturn: false as const,
  label: 'Participation opérationnelle (non-prêt, sans rendement garanti)'
};

function normalizeDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isAllowedBoutiqueDomain(val: unknown): val is AllowedBoutiqueDomain {
  return typeof val === 'string' && (ALLOWED_BOUTIQUE_DOMAINS as readonly string[]).includes(val);
}

export function resolveStrictBoutiqueDomain(val: unknown): AllowedBoutiqueDomain | null {
  if (typeof val !== 'string') return null;
  const cleaned = normalizeDiacritics(val);
  if (cleaned === 'electronique' || cleaned === 'boutique_electronique') return 'electronique';
  if (cleaned === 'informatique' || cleaned === 'boutique_informatique') return 'informatique';
  if (cleaned === 'electrotechnique' || cleaned === 'boutique_electrotechnique') return 'electrotechnique';
  return null;
}

export function resolveStrictBoutiqueSector(val: unknown): AllowedBoutiqueSector | null {
  const domain = resolveStrictBoutiqueDomain(val);
  return domain ? BOUTIQUE_DOMAIN_TO_SECTOR[domain] : null;
}

export function isAllowedBoutiqueSector(val: unknown): val is AllowedBoutiqueSector {
  return typeof val === 'string' && (ALLOWED_BOUTIQUE_SECTORS as readonly string[]).includes(val);
}

export class FinancialRuleError extends Error {
  public readonly code: string;
  constructor(message: string, code = 'FINANCIAL_RULE_ERROR') {
    super(message);
    this.name = 'FinancialRuleError';
    this.code = code;
  }
}

/**
 * Parses a decimal string/number/bigint into an exact BigInt scaled by 10^NUMERIC_SCALE.
 * Rejects malformed text, NaN, Infinity, or precision beyond 6 decimal places to avoid silent rounding.
 */
export function parseNumeric(value: string | number | bigint): bigint {
  if (typeof value === 'bigint') {
    return value * NUMERIC_SCALE_FACTOR;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new FinancialRuleError('Valeur numérique non finie.', 'INVALID_NUMERIC');
    }
    return parseNumeric(value.toString());
  }
  if (typeof value !== 'string') {
    throw new FinancialRuleError('Valeur numérique invalide.', 'INVALID_NUMERIC');
  }
  const normalized = value.replace(/\s+/g, '').replace(',', '.');
  if (!normalized) {
    throw new FinancialRuleError('Valeur numérique requise.', 'INVALID_NUMERIC');
  }
  // Handle scientific notation from number.toString() safely
  const sciMatch = normalized.match(/^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/);
  let plain = normalized;
  if (sciMatch) {
    const [, sign, intPart, fracPart = '', expStr] = sciMatch;
    const exp = Number.parseInt(expStr, 10);
    if (!Number.isFinite(exp) || Math.abs(exp) > 30) {
      throw new FinancialRuleError('Exposant numérique hors limites.', 'INVALID_NUMERIC');
    }
    const digits = intPart + fracPart;
    const decPos = intPart.length + exp;
    if (decPos <= 0) {
      plain = `${sign}0.${'0'.repeat(-decPos)}${digits}`;
    } else if (decPos >= digits.length) {
      plain = `${sign}${digits}${'0'.repeat(decPos - digits.length)}`;
    } else {
      plain = `${sign}${digits.slice(0, decPos)}.${digits.slice(decPos)}`;
    }
  }

  const match = plain.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) {
    throw new FinancialRuleError(`Format décimal invalide : « ${value} ».`, 'INVALID_NUMERIC');
  }
  const [, sign, intPart, fracPartRaw = ''] = match;
  // Strip trailing insignificant zeros before checking scale
  const fracTrimmed = fracPartRaw.replace(/0+$/, '');
  if (fracTrimmed.length > NUMERIC_SCALE) {
    throw new FinancialRuleError(
      `Précision maximale dépassée (${NUMERIC_SCALE} décimales max) pour « ${value} ».`,
      'PRECISION_EXCEEDED'
    );
  }
  const fracPadded = fracTrimmed.padEnd(NUMERIC_SCALE, '0');
  const absScaled = BigInt(intPart) * NUMERIC_SCALE_FACTOR + BigInt(fracPadded);
  return sign === '-' && absScaled !== 0n ? -absScaled : absScaled;
}

export function formatNumeric(
  scaled: bigint,
  options: { trimTrailingZeros?: boolean } = {}
): string {
  const { trimTrailingZeros = true } = options;
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const intPart = abs / NUMERIC_SCALE_FACTOR;
  const fracRaw = (abs % NUMERIC_SCALE_FACTOR).toString().padStart(NUMERIC_SCALE, '0');
  const fracPart = trimTrailingZeros ? fracRaw.replace(/0+$/, '') : fracRaw;
  const prefix = negative ? '-' : '';
  return fracPart ? `${prefix}${intPart.toString()}.${fracPart}` : `${prefix}${intPart.toString()}`;
}

/** Canonicalizes a valid numeric input string without premature rounding. */
export function normalizeNumericString(value: string | number | bigint): string {
  return formatNumeric(parseNumeric(value), { trimTrailingZeros: true });
}

export function addNumeric(a: bigint, b: bigint): bigint {
  return a + b;
}

export function subNumeric(a: bigint, b: bigint): bigint {
  return a - b;
}

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) {
    throw new FinancialRuleError('Division par zéro impossible.', 'DIVISION_BY_ZERO');
  }
  const negative = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const rounded = remainder * 2n >= absDen ? quotient + 1n : quotient;
  return negative && rounded !== 0n ? -rounded : rounded;
}

export function mulNumeric(a: bigint, b: bigint): bigint {
  return divRoundHalfUp(a * b, NUMERIC_SCALE_FACTOR);
}

export function divNumeric(a: bigint, b: bigint): bigint {
  return divRoundHalfUp(a * NUMERIC_SCALE_FACTOR, b);
}

export function percentOfNumeric(amountScaled: bigint, percentScaled: bigint): bigint {
  return divRoundHalfUp(amountScaled * percentScaled, HUNDRED_SCALED);
}

/**
 * Only use at the final integer FCFA settlement boundary if an integer payout is strictly required.
 * Never use in intermediate calculations.
 */
export function roundHalfUpToInteger(scaled: bigint): bigint {
  return divRoundHalfUp(scaled, NUMERIC_SCALE_FACTOR);
}

/**
 * Formats an exact decimal string for French display without stripping significant decimals.
 */
export function formatExactDecimalDisplay(
  value: string | number | bigint,
  unit = 'FCFA'
): string {
  const canonical = normalizeNumericString(value);
  const negative = canonical.startsWith('-');
  const unsigned = negative ? canonical.slice(1) : canonical;
  const [intPart, fracPart] = unsigned.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  const signed = `${negative ? '-' : ''}${formattedInt}${fracPart ? `,${fracPart}` : ''}`;
  return unit ? `${signed} ${unit}` : signed;
}

export interface CoefficientSnapshot {
  version: number;
  coefficient: string;
  unitLandedCost: string;
  recommendedUnitPrice: string;
  expectedRevenue: string;
  expectedGrossMargin: string;
  changedAt: string;
  changedBy: string;
  reason: string;
}

export interface ProcurementLotCalculationInput {
  quantity: string | number;
  unitPurchasePrice: string | number;
  transportCost?: string | number;
  customsCost?: string | number;
  otherCosts?: string | number;
  coefficient: string | number;
}

export interface ProcurementLotCalculationResult {
  quantity: string;
  unitPurchasePrice: string;
  transportCost: string;
  customsCost: string;
  otherCosts: string;
  purchaseSubtotal: string;
  totalAncillaryCosts: string;
  totalLandedCost: string;
  unitLandedCost: string;
  coefficient: string;
  recommendedUnitPrice: string;
  expectedRevenue: string;
  expectedGrossMargin: string;
}

export function calculateProcurementLot(
  input: ProcurementLotCalculationInput
): ProcurementLotCalculationResult {
  const qty = parseNumeric(input.quantity);
  if (qty <= 0n) {
    throw new FinancialRuleError('La quantité du lot doit être strictement positive.', 'INVALID_QUANTITY');
  }
  const unitPrice = parseNumeric(input.unitPurchasePrice);
  if (unitPrice < 0n) {
    throw new FinancialRuleError('Le prix unitaire d’achat ne peut pas être négatif.', 'INVALID_PRICE');
  }
  const transport = input.transportCost !== undefined && input.transportCost !== '' ? parseNumeric(input.transportCost) : 0n;
  const customs = input.customsCost !== undefined && input.customsCost !== '' ? parseNumeric(input.customsCost) : 0n;
  const other = input.otherCosts !== undefined && input.otherCosts !== '' ? parseNumeric(input.otherCosts) : 0n;
  if (transport < 0n || customs < 0n || other < 0n) {
    throw new FinancialRuleError('Les frais annexes du lot ne peuvent pas être négatifs.', 'INVALID_COST');
  }
  const coeff = parseNumeric(input.coefficient);
  if (coeff <= 0n) {
    throw new FinancialRuleError('Le coefficient du lot doit être strictement positif.', 'INVALID_COEFFICIENT');
  }

  const purchaseSubtotal = mulNumeric(qty, unitPrice);
  const totalAncillaryCosts = addNumeric(addNumeric(transport, customs), other);
  const totalLandedCost = addNumeric(purchaseSubtotal, totalAncillaryCosts);
  const unitLandedCost = divNumeric(totalLandedCost, qty);
  const recommendedUnitPrice = mulNumeric(unitLandedCost, coeff);
  const expectedRevenue = mulNumeric(recommendedUnitPrice, qty);
  const expectedGrossMargin = subNumeric(expectedRevenue, totalLandedCost);

  return {
    quantity: formatNumeric(qty),
    unitPurchasePrice: formatNumeric(unitPrice),
    transportCost: formatNumeric(transport),
    customsCost: formatNumeric(customs),
    otherCosts: formatNumeric(other),
    purchaseSubtotal: formatNumeric(purchaseSubtotal),
    totalAncillaryCosts: formatNumeric(totalAncillaryCosts),
    totalLandedCost: formatNumeric(totalLandedCost),
    unitLandedCost: formatNumeric(unitLandedCost),
    coefficient: formatNumeric(coeff),
    recommendedUnitPrice: formatNumeric(recommendedUnitPrice),
    expectedRevenue: formatNumeric(expectedRevenue),
    expectedGrossMargin: formatNumeric(expectedGrossMargin)
  };
}

export interface OperationNetResultInput {
  revenue: string | number;
  cogs: string | number;
  expenses: string | number;
}

export interface OperationNetResultOutput {
  revenue: string;
  cogs: string;
  expenses: string;
  netResult: string;
  isProfitable: boolean;
  isLoss: boolean;
}

export function calculateOperationNetResult(
  input: OperationNetResultInput
): OperationNetResultOutput {
  const ca = parseNumeric(input.revenue);
  const cogs = parseNumeric(input.cogs);
  const expenses = parseNumeric(input.expenses);
  if (ca < 0n || cogs < 0n || expenses < 0n) {
    throw new FinancialRuleError(
      'Le CA, le COGS et les dépenses doivent être positifs ou nuls.',
      'INVALID_OPERATION_AMOUNT'
    );
  }
  const net = subNumeric(subNumeric(ca, cogs), expenses);
  return {
    revenue: formatNumeric(ca),
    cogs: formatNumeric(cogs),
    expenses: formatNumeric(expenses),
    netResult: formatNumeric(net),
    isProfitable: net > 0n,
    isLoss: net < 0n
  };
}

export interface InvestorShareRateValidationInput {
  investorPercent: string | number;
  netResult: string | number;
  overrideAuthorized?: boolean;
  overrideReason?: string;
}

export interface InvestorShareRateValidationResult {
  ok: boolean;
  rateDecimal?: string;
  requiresOverrideAudit: boolean;
  error?: string;
}

export function validateInvestorShareRate(
  input: InvestorShareRateValidationInput
): InvestorShareRateValidationResult {
  let net: bigint;
  let rate: bigint;
  try {
    net = parseNumeric(input.netResult);
    rate = parseNumeric(input.investorPercent);
  } catch (err) {
    return {
      ok: false,
      requiresOverrideAudit: false,
      error: err instanceof Error ? err.message : 'Paramètres invalides.'
    };
  }

  if (net <= 0n) {
    return {
      ok: false,
      requiresOverrideAudit: false,
      error: 'Distribution refusée : le résultat net doit être strictement positif (investissement ≠ prêt).'
    };
  }

  if (rate <= 0n || rate > HUNDRED_SCALED) {
    return {
      ok: false,
      requiresOverrideAudit: false,
      error: 'La part investisseurs doit être comprise entre 0 % (exclu) et 100 %.'
    };
  }

  const minScaled = parseNumeric(DEFAULT_INVESTOR_SHARE_MIN_PERCENT);
  const maxScaled = parseNumeric(DEFAULT_INVESTOR_SHARE_MAX_PERCENT);
  const isDefaultRange = rate >= minScaled && rate <= maxScaled;

  if (!isDefaultRange) {
    const cleanReason = typeof input.overrideReason === 'string' ? input.overrideReason.trim() : '';
    if (!input.overrideAuthorized || cleanReason.length < 8) {
      return {
        ok: false,
        requiresOverrideAudit: true,
        rateDecimal: formatNumeric(rate),
        error: `La part investisseurs par défaut est de ${DEFAULT_INVESTOR_SHARE_MIN_PERCENT} % à ${DEFAULT_INVESTOR_SHARE_MAX_PERCENT} %. Un taux de ${formatNumeric(rate)} % exige une dérogation explicite motivée (min. 8 caractères) et auditée.`
      };
    }
    return {
      ok: true,
      requiresOverrideAudit: true,
      rateDecimal: formatNumeric(rate)
    };
  }

  return {
    ok: true,
    requiresOverrideAudit: false,
    rateDecimal: formatNumeric(rate)
  };
}

export interface ProfitAllocationOutput {
  netResult: string;
  investorPercent: string;
  companyPercent: string;
  promoBonusPercent: string;
  investorsPool: string;
  companyPool: string;
  promoBonusPool: string;
  unallocatedResidual: string;
}

export function calculateProfitAllocation(input: {
  netResult: string | number;
  investorPercent: string | number;
  companyPercent?: string | number;
  promoBonusPercent?: string | number;
  overrideAuthorized?: boolean;
  overrideReason?: string;
}): ProfitAllocationOutput {
  const validation = validateInvestorShareRate({
    investorPercent: input.investorPercent,
    netResult: input.netResult,
    overrideAuthorized: input.overrideAuthorized,
    overrideReason: input.overrideReason
  });
  if (!validation.ok) {
    throw new FinancialRuleError(validation.error || 'Taux investisseurs invalide.', 'INVALID_SHARE_RATE');
  }
  const net = parseNumeric(input.netResult);
  const invPct = parseNumeric(input.investorPercent);
  const promoPct =
    input.promoBonusPercent !== undefined && input.promoBonusPercent !== ''
      ? parseNumeric(input.promoBonusPercent)
      : 0n;
  const compPct =
    input.companyPercent !== undefined && input.companyPercent !== ''
      ? parseNumeric(input.companyPercent)
      : subNumeric(subNumeric(HUNDRED_SCALED, invPct), promoPct);

  if (compPct < 0n || promoPct < 0n || addNumeric(addNumeric(invPct, compPct), promoPct) > HUNDRED_SCALED) {
    throw new FinancialRuleError('La somme des pourcentages dépasse 100 %.', 'PERCENT_SUM_EXCEEDED');
  }

  const investorsPool = percentOfNumeric(net, invPct);
  const companyPool = percentOfNumeric(net, compPct);
  const promoBonusPool = percentOfNumeric(net, promoPct);
  const unallocatedResidual = subNumeric(
    subNumeric(subNumeric(net, investorsPool), companyPool),
    promoBonusPool
  );

  return {
    netResult: formatNumeric(net),
    investorPercent: formatNumeric(invPct),
    companyPercent: formatNumeric(compPct),
    promoBonusPercent: formatNumeric(promoPct),
    investorsPool: formatNumeric(investorsPool),
    companyPool: formatNumeric(companyPool),
    promoBonusPool: formatNumeric(promoBonusPool),
    unallocatedResidual: formatNumeric(unallocatedResidual)
  };
}

export interface LossToCapitalResult {
  capitalInvested: string;
  previousLosses: string;
  newLoss: string;
  totalCumulativeLosses: string;
  remainingCapital: string;
  uncoveredDeficit: string;
}

/**
 * Charges operational losses strictly against the remaining investor capital (never negative loan interest).
 */
export function calculateLossAllocationToCapital(input: {
  capitalInvested: string | number;
  cumulativeLosses?: string | number;
  newLoss: string | number;
}): LossToCapitalResult {
  const capital = parseNumeric(input.capitalInvested);
  if (capital < 0n) {
    throw new FinancialRuleError('Le capital investi doit être positif ou nul.', 'INVALID_CAPITAL');
  }
  const prevRaw = input.cumulativeLosses !== undefined && input.cumulativeLosses !== '' ? parseNumeric(input.cumulativeLosses) : 0n;
  const newRaw = parseNumeric(input.newLoss);
  const prevAbs = prevRaw < 0n ? -prevRaw : prevRaw;
  const newAbs = newRaw < 0n ? -newRaw : newRaw;
  const totalLosses = addNumeric(prevAbs, newAbs);
  const diff = subNumeric(capital, totalLosses);
  const remaining = diff >= 0n ? diff : 0n;
  const uncovered = diff < 0n ? -diff : 0n;

  return {
    capitalInvested: formatNumeric(capital),
    previousLosses: formatNumeric(prevAbs),
    newLoss: formatNumeric(newAbs),
    totalCumulativeLosses: formatNumeric(totalLosses),
    remainingCapital: formatNumeric(remaining),
    uncoveredDeficit: formatNumeric(uncovered)
  };
}

export type FinancialLedgerEntryType =
  | 'investissement'
  | 'resultat_operation'
  | 'part_benefice'
  | 'perte_capital'
  | 'retrait_anticipe'
  | 'paiement_manuel'
  | 'correctif';

export interface FinancialLedgerEntry {
  id: string;
  entryType: FinancialLedgerEntryType;
  sector: AllowedBoutiqueSector;
  operationId: string;
  operationTitle?: string;
  investorId?: string;
  investorEmail?: string;
  investorName?: string;
  amount: string; // canonical exact NUMERIC string (signed for correctif)
  revenue?: string;
  cogs?: string;
  expenses?: string;
  investorSharePercent?: string;
  overrideAuthorized?: boolean;
  overrideReason?: string;
  correctsEntryId?: string;
  idempotencyKey?: string;
  instrumentType: 'participation';
  guaranteedReturn: false;
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface ProcurementLotRecord {
  id: string;
  lotCode: string;
  label: string;
  sector: AllowedBoutiqueSector;
  operationId: string;
  operationTitle?: string;
  quantity: string;
  unitPurchasePrice: string;
  transportCost: string;
  customsCost: string;
  otherCosts: string;
  purchaseSubtotal: string;
  totalAncillaryCosts: string;
  totalLandedCost: string;
  unitLandedCost: string;
  coefficient: string;
  recommendedUnitPrice: string;
  expectedRevenue: string;
  expectedGrossMargin: string;
  coefficientHistory: CoefficientSnapshot[];
  status: 'actif' | 'cloture';
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ManualPaymentValidationRecord {
  id: string;
  idempotencyKey: string;
  reference: string;
  sector: AllowedBoutiqueSector;
  operationId: string;
  investorId?: string;
  investorEmail?: string;
  investorName?: string;
  amount: string;
  method: string;
  note: string;
  ledgerEntryId: string;
  validatedAt: string;
  validatedBy: string;
}

export interface InvestorCumulativeSummary {
  key: string;
  investorId?: string;
  investorEmail?: string;
  investorName: string;
  operationsCount: number;
  capitalInvested: string;
  cumulativeProfitShare: string;
  cumulativeLosses: string;
  cumulativeEarlyWithdrawals: string;
  cumulativeManualPayments: string;
  cumulativeAdjustments: string;
  remainingCapital: string;
  netPosition: string;
}

/**
 * Multi-operation cumulative ledger aggregation per investor (append-only, including corrective entries).
 */
export function computeInvestorCumulativeSummaries(
  entries: FinancialLedgerEntry[]
): InvestorCumulativeSummary[] {
  const buckets = new Map<
    string,
    {
      investorId?: string;
      investorEmail?: string;
      investorName: string;
      ops: Set<string>;
      capital: bigint;
      profit: bigint;
      losses: bigint;
      withdrawals: bigint;
      payments: bigint;
      adjustments: bigint;
    }
  >();

  for (const entry of entries) {
    if (!entry.investorId && !entry.investorEmail) continue;
    const key = (entry.investorId || entry.investorEmail || '').toLowerCase();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        investorId: entry.investorId,
        investorEmail: entry.investorEmail,
        investorName: entry.investorName || entry.investorEmail || entry.investorId || 'Investisseur',
        ops: new Set<string>(),
        capital: 0n,
        profit: 0n,
        losses: 0n,
        withdrawals: 0n,
        payments: 0n,
        adjustments: 0n
      };
      buckets.set(key, bucket);
    }
    if (entry.operationId) bucket.ops.add(entry.operationId);

    let amt: bigint;
    try {
      amt = parseNumeric(entry.amount);
    } catch {
      continue;
    }

    switch (entry.entryType) {
      case 'investissement':
        bucket.capital = addNumeric(bucket.capital, amt);
        break;
      case 'part_benefice':
        bucket.profit = addNumeric(bucket.profit, amt);
        break;
      case 'perte_capital':
        bucket.losses = addNumeric(bucket.losses, amt < 0n ? -amt : amt);
        break;
      case 'retrait_anticipe':
        bucket.withdrawals = addNumeric(bucket.withdrawals, amt < 0n ? -amt : amt);
        break;
      case 'paiement_manuel':
        bucket.payments = addNumeric(bucket.payments, amt);
        break;
      case 'correctif':
        bucket.adjustments = addNumeric(bucket.adjustments, amt);
        break;
      default:
        break;
    }
  }

  return Array.from(buckets.entries()).map(([key, b]) => {
    const rawRemaining = subNumeric(subNumeric(b.capital, b.losses), b.withdrawals);
    const remainingCapital = rawRemaining >= 0n ? rawRemaining : 0n;
    const netPosition = addNumeric(
      addNumeric(subNumeric(subNumeric(b.capital, b.losses), b.withdrawals), b.profit),
      b.adjustments
    );
    return {
      key,
      investorId: b.investorId,
      investorEmail: b.investorEmail,
      investorName: b.investorName,
      operationsCount: b.ops.size,
      capitalInvested: formatNumeric(b.capital),
      cumulativeProfitShare: formatNumeric(b.profit),
      cumulativeLosses: formatNumeric(b.losses),
      cumulativeEarlyWithdrawals: formatNumeric(b.withdrawals),
      cumulativeManualPayments: formatNumeric(b.payments),
      cumulativeAdjustments: formatNumeric(b.adjustments),
      remainingCapital: formatNumeric(remainingCapital),
      netPosition: formatNumeric(netPosition)
    };
  });
}

export interface OperationFinancialSummary {
  operationId: string;
  operationTitle: string;
  sector: AllowedBoutiqueSector;
  revenue: string;
  cogs: string;
  expenses: string;
  netResult: string;
  isProfitable: boolean;
  isLoss: boolean;
  lotsCount: number;
  totalLotLandedCost: string;
  totalExpectedRevenue: string;
  totalExpectedGrossMargin: string;
  totalCapitalInvested: string;
  totalProfitAllocated: string;
  totalLossesCharged: string;
  totalEarlyWithdrawals: string;
  totalAdjustments: string;
  instrumentType: 'participation';
  guaranteedReturn: false;
}

export function computeOperationFinancialSummaries(
  entries: FinancialLedgerEntry[],
  lots: ProcurementLotRecord[]
): OperationFinancialSummary[] {
  const map = new Map<
    string,
    {
      operationId: string;
      operationTitle: string;
      sector: AllowedBoutiqueSector;
      revenue: bigint;
      cogs: bigint;
      expenses: bigint;
      lotsCount: number;
      lotCost: bigint;
      lotRev: bigint;
      lotMargin: bigint;
      capital: bigint;
      profit: bigint;
      losses: bigint;
      withdrawals: bigint;
      adjustments: bigint;
    }
  >();

  const ensure = (opId: string, sector: AllowedBoutiqueSector, title?: string) => {
    let row = map.get(opId);
    if (!row) {
      row = {
        operationId: opId,
        operationTitle: title || opId,
        sector,
        revenue: 0n,
        cogs: 0n,
        expenses: 0n,
        lotsCount: 0,
        lotCost: 0n,
        lotRev: 0n,
        lotMargin: 0n,
        capital: 0n,
        profit: 0n,
        losses: 0n,
        withdrawals: 0n,
        adjustments: 0n
      };
      map.set(opId, row);
    } else if (title && row.operationTitle === opId) {
      row.operationTitle = title;
    }
    return row;
  };

  for (const lot of lots) {
    const row = ensure(lot.operationId, lot.sector, lot.operationTitle);
    row.lotsCount += 1;
    try {
      row.lotCost = addNumeric(row.lotCost, parseNumeric(lot.totalLandedCost));
      row.lotRev = addNumeric(row.lotRev, parseNumeric(lot.expectedRevenue));
      row.lotMargin = addNumeric(row.lotMargin, parseNumeric(lot.expectedGrossMargin));
    } catch {
      // skip invalid record
    }
  }

  for (const entry of entries) {
    const row = ensure(entry.operationId, entry.sector, entry.operationTitle);
    try {
      if (entry.entryType === 'resultat_operation') {
        if (entry.revenue) row.revenue = addNumeric(row.revenue, parseNumeric(entry.revenue));
        if (entry.cogs) row.cogs = addNumeric(row.cogs, parseNumeric(entry.cogs));
        if (entry.expenses) row.expenses = addNumeric(row.expenses, parseNumeric(entry.expenses));
      } else if (entry.entryType === 'investissement') {
        row.capital = addNumeric(row.capital, parseNumeric(entry.amount));
      } else if (entry.entryType === 'part_benefice') {
        row.profit = addNumeric(row.profit, parseNumeric(entry.amount));
      } else if (entry.entryType === 'perte_capital') {
        const a = parseNumeric(entry.amount);
        row.losses = addNumeric(row.losses, a < 0n ? -a : a);
      } else if (entry.entryType === 'retrait_anticipe') {
        const a = parseNumeric(entry.amount);
        row.withdrawals = addNumeric(row.withdrawals, a < 0n ? -a : a);
      } else if (entry.entryType === 'correctif') {
        row.adjustments = addNumeric(row.adjustments, parseNumeric(entry.amount));
      }
    } catch {
      // skip malformed historical value
    }
  }

  return Array.from(map.values()).map((r) => {
    const net = subNumeric(subNumeric(r.revenue, r.cogs), r.expenses);
    return {
      operationId: r.operationId,
      operationTitle: r.operationTitle,
      sector: r.sector,
      revenue: formatNumeric(r.revenue),
      cogs: formatNumeric(r.cogs),
      expenses: formatNumeric(r.expenses),
      netResult: formatNumeric(net),
      isProfitable: net > 0n,
      isLoss: net < 0n,
      lotsCount: r.lotsCount,
      totalLotLandedCost: formatNumeric(r.lotCost),
      totalExpectedRevenue: formatNumeric(r.lotRev),
      totalExpectedGrossMargin: formatNumeric(r.lotMargin),
      totalCapitalInvested: formatNumeric(r.capital),
      totalProfitAllocated: formatNumeric(r.profit),
      totalLossesCharged: formatNumeric(r.losses),
      totalEarlyWithdrawals: formatNumeric(r.withdrawals),
      totalAdjustments: formatNumeric(r.adjustments),
      instrumentType: 'participation',
      guaranteedReturn: false
    };
  });
}
