const SHORT_CODE_REGEX = /^(EM|INV)-\d{4,5}$/i;

export function formatInvestorShortCode(id?: string | null, preferred?: string | null): string {
  const cleanPreferred = typeof preferred === 'string' ? preferred.trim() : '';
  if (cleanPreferred && SHORT_CODE_REGEX.test(cleanPreferred)) {
    return cleanPreferred.toUpperCase();
  }
  const raw = typeof id === 'string' ? id.trim() : '';
  if (!raw) return 'EM-0000';
  if (SHORT_CODE_REGEX.test(raw)) {
    return raw.toUpperCase();
  }
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const numeric = 1000 + ((hash >>> 0) % 9000);
  return `EM-${numeric}`;
}

export function getInvestorInitials(name?: string | null): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'EM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}
