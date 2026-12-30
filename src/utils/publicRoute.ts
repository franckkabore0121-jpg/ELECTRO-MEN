import type { TabType } from '../components/Navigation.tsx';

export const VALID_PUBLIC_TABS: ReadonlySet<TabType> = new Set<TabType>([
  'accueil',
  'boutiques',
  'boutique_electronique',
  'boutique_electrotechnique',
  'boutique_informatique',
  'solutions',
  'bourse',
  'profil',
  'composants'
]);

export const INVESTMENT_ROUTE_ALIASES: ReadonlySet<string> = new Set<string>([
  'investissement',
  'investissements',
  'investir',
  'bourse',
  'bourse-ir'
]);

function normalizeSegment(raw: string): string {
  return raw.replace(/\/+$/, '').replace(/^\/+/, '').trim().toLowerCase();
}

function matchTabSegment(segment: string): TabType | null {
  if (!segment) return null;
  if (INVESTMENT_ROUTE_ALIASES.has(segment)) {
    return 'bourse';
  }
  if (VALID_PUBLIC_TABS.has(segment as TabType)) {
    return segment as TabType;
  }
  return null;
}

/**
 * Résout l'onglet public à ouvrir depuis l'URL courante (pathname, query ?tab=, ou hash).
 * Priorité : pathname > query string > hash.
 */
export function resolvePublicTabFromLocation(location: {
  pathname?: string;
  search?: string;
  hash?: string;
}): TabType | null {
  try {
    const pathname = normalizeSegment(location.pathname || '');
    const fromPath = matchTabSegment(pathname);
    if (fromPath) {
      return fromPath;
    }

    const params = new URLSearchParams(location.search || '');
    const tabParam = (params.get('tab') || '').trim().toLowerCase();
    const fromQuery = matchTabSegment(tabParam);
    if (fromQuery) {
      return fromQuery;
    }

    const hashRaw = (location.hash || '').replace(/^#/, '').split('?')[0];
    const hashClean = normalizeSegment(hashRaw);
    const fromHash = matchTabSegment(hashClean);
    if (fromHash) {
      return fromHash;
    }
  } catch {
    // Ignore malformed URL values
  }
  return null;
}

export function isKnownPublicRoutePath(pathname: string): boolean {
  const segment = normalizeSegment(pathname);
  if (segment === 'index.html' || segment === 'index.htm') {
    return true;
  }
  return matchTabSegment(segment) !== null;
}
