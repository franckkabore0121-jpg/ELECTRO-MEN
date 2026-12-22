import {
  Product,
  ShareSubscription,
  WalletTransaction,
  InvestorWallet,
  EmailNotification
} from '../data/mockData.ts';

const PRODUCTS_KEY = 'electromen_products_v1';
const SUBSCRIPTIONS_KEY = 'electromen_subscriptions_v1';
const WALLET_KEY = 'electromen_wallet_v1';
const TRANSACTIONS_KEY = 'electromen_transactions_v1';
const EMAILS_KEY = 'electromen_emails_v1';

const EMPTY_WALLET: InvestorWallet = {
  balance: 0,
  sharesCount: 0,
  dividendsEarned: 0
};

export const getStoredProducts = (): Product[] => {
  try {
    const raw = localStorage.getItem(PRODUCTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Product[]) : [];
  } catch {
    return [];
  }
};

export const saveStoredProducts = (products: Product[]) => {
  try {
    localStorage.setItem(PRODUCTS_KEY, JSON.stringify(products));
  } catch (e) {
    console.error('Failed to save products:', e);
  }
};

export const getStoredSubscriptions = (): ShareSubscription[] => {
  try {
    const raw = localStorage.getItem(SUBSCRIPTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ShareSubscription[]) : [];
  } catch {
    return [];
  }
};

export const saveStoredSubscriptions = (subs: ShareSubscription[]) => {
  try {
    localStorage.setItem(SUBSCRIPTIONS_KEY, JSON.stringify(subs));
  } catch (e) {
    console.error('Failed to save subscriptions:', e);
  }
};

export const getStoredWallet = (): InvestorWallet => {
  try {
    const raw = localStorage.getItem(WALLET_KEY);
    if (!raw) return { ...EMPTY_WALLET };
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as InvestorWallet) : { ...EMPTY_WALLET };
  } catch {
    return { ...EMPTY_WALLET };
  }
};

export const saveStoredWallet = (wallet: InvestorWallet) => {
  try {
    localStorage.setItem(WALLET_KEY, JSON.stringify(wallet));
  } catch (e) {
    console.error('Failed to save wallet:', e);
  }
};

export const getStoredTransactions = (): WalletTransaction[] => {
  try {
    const raw = localStorage.getItem(TRANSACTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WalletTransaction[]) : [];
  } catch {
    return [];
  }
};

export const saveStoredTransactions = (txs: WalletTransaction[]) => {
  try {
    localStorage.setItem(TRANSACTIONS_KEY, JSON.stringify(txs));
  } catch (e) {
    console.error('Failed to save transactions:', e);
  }
};

export const getStoredEmails = (): EmailNotification[] => {
  try {
    const raw = localStorage.getItem(EMAILS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as EmailNotification[]) : [];
  } catch {
    return [];
  }
};

export const saveStoredEmails = (emails: EmailNotification[]) => {
  try {
    localStorage.setItem(EMAILS_KEY, JSON.stringify(emails));
  } catch (e) {
    console.error('Failed to save emails:', e);
  }
};
