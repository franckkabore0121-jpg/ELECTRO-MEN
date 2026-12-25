export type InvestorSpaceTab =
  | 'profile'
  | 'account'
  | 'contact'
  | 'password'
  | 'exit_reference'
  | 'buy_shares';

export type SharePaymentMethod = 'mobile_money' | 'virement' | 'carte';

export type InvestorAccountStatus =
  | 'demande_non_soumise'
  | 'en_attente'
  | 'approuve'
  | 'refuse'
  | 'suspendu'
  | 'bloque';

export interface InvestorContactPayload {
  firstName?: string;
  lastName?: string;
  name?: string;
  email: string;
  phone: string;
  whatsapp: string;
  city: string;
  country: string;
}

export interface InvestorExitReferencePayload {
  provider: string;
  accountNumber: string;
  accountHolder: string;
  sharesCount: number;
  reason: string;
  referenceCode?: string;
  updatedAt?: string;
}

export interface InvestorShareAllocation {
  id: string;
  sector: string;
  operationId: string;
  operationTitle: string;
  shares: number;
  amount: number;
  updatedAt?: string;
}

export interface InvestorOperationSummary {
  id: string;
  title: string;
  category: string;
  sector: string;
  offerId: string;
  offerTitle: string;
  sharePrice: number;
  availableShares: number;
  subscribedShares: number;
  minShares: number;
  maxShares: number;
  offerStatus: 'Brouillon' | 'Ouvert' | 'Suspendu' | 'Fermé';
  duration: string;
  yieldLabel: string;
  distribution: string;
  risk: string;
  clauseText: string;
  clausePdfUrl: string;
  clausePdfName: string;
  clauseDigest?: string;
  clauseAcceptedAt?: string;
  whatsappRaw: string;
  whatsappDisplay: string;
}

export interface InvestorSubscriptionEntry {
  id: string;
  operationId?: string;
  operationTitle?: string;
  offerTitle?: string;
  shares: number;
  sharePrice?: number;
  totalAmount: number;
  status: string;
  requestedAt: string;
  paymentMethod?: string;
}

export interface InvestorSummaryProfile {
  id: string;
  shortCode?: string;
  avatarUrl?: string;
  name: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone: string;
  whatsapp?: string;
  city?: string;
  country?: string;
  status: InvestorAccountStatus;
  statusReason?: string;
  createdAt: string;
  totalInvested: number;
  sharesCount: number;
  dividendsEarned: number;
  shareAllocations?: InvestorShareAllocation[];
  exitReference?: InvestorExitReferencePayload;
}

export interface SharePurchaseReceipt {
  referenceId: string;
  operationTitle: string;
  shares: number;
  unitPrice: number;
  totalAmount: number;
  paymentMethod: SharePaymentMethod;
  issuedAt: string;
  statusLabel: string;
  whatsappRaw: string;
  whatsappDisplay: string;
}

export interface InvestorPasswordChangePayload {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface InvestorSharePurchasePayload {
  operation: InvestorOperationSummary;
  shares: number;
  unitPrice: number;
  totalAmount: number;
  paymentMethod: SharePaymentMethod;
}

export interface InvestorSpaceCallbacks {
  onUploadAvatar?: (
    avatarUrl: string | null
  ) => Promise<{ ok: boolean; avatarUrl?: string | null; error?: string; message?: string }>;
  onSaveContact?: (payload: InvestorContactPayload) => Promise<{ ok: boolean; error?: string; message?: string }>;
  onChangePassword?: (
    payload: InvestorPasswordChangePayload
  ) => Promise<{ ok: boolean; error?: string; message?: string }>;
  onSubmitExitReference?: (
    payload: InvestorExitReferencePayload
  ) => Promise<{
    ok: boolean;
    referenceCode?: string;
    exitReference?: InvestorExitReferencePayload;
    error?: string;
    message?: string;
  }>;
  onAcceptClause?: (
    operation: InvestorOperationSummary
  ) => Promise<{ ok: boolean; acceptedAt?: string; error?: string }>;
  onSubmitPurchase?: (
    payload: InvestorSharePurchasePayload
  ) => Promise<{ ok: boolean; receipt?: SharePurchaseReceipt; error?: string }>;
  onDownloadClause?: (operation: InvestorOperationSummary) => void;
  onOpenContract?: (shares: number, totalAmount: number) => void;
  onOpenWallet?: (action: 'depot' | 'retrait' | 'history') => void;
  onLogout: () => void | Promise<void>;
}
