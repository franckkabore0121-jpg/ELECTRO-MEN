export interface CountryOption {
  code: string;
  name: string;
  flag: string;
}

export const COUNTRY_OPTIONS: CountryOption[] = [
  { code: 'BF', name: 'Burkina Faso', flag: '🇧🇫' },
  { code: 'CI', name: "Côte d'Ivoire", flag: '🇨🇮' },
  { code: 'SN', name: 'Sénégal', flag: '🇸🇳' },
  { code: 'ML', name: 'Mali', flag: '🇲🇱' },
  { code: 'NE', name: 'Niger', flag: '🇳🇪' },
  { code: 'TG', name: 'Togo', flag: '🇹🇬' },
  { code: 'BJ', name: 'Bénin', flag: '🇧🇯' },
  { code: 'GN', name: 'Guinée', flag: '🇬🇳' },
  { code: 'GH', name: 'Ghana', flag: '🇬🇭' },
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬' },
  { code: 'CM', name: 'Cameroun', flag: '🇨🇲' },
  { code: 'GA', name: 'Gabon', flag: '🇬🇦' },
  { code: 'CG', name: 'Congo', flag: '🇨🇬' },
  { code: 'CD', name: 'RD Congo', flag: '🇨🇩' },
  { code: 'MA', name: 'Maroc', flag: '🇲🇦' },
  { code: 'TN', name: 'Tunisie', flag: '🇹🇳' },
  { code: 'DZ', name: 'Algérie', flag: '🇩🇿' },
  { code: 'FR', name: 'France', flag: '🇫🇷' },
  { code: 'DE', name: 'Allemagne', flag: '🇩🇪' },
  { code: 'IT', name: 'Italie', flag: '🇮🇹' },
  { code: 'ES', name: 'Espagne', flag: '🇪🇸' },
  { code: 'BE', name: 'Belgique', flag: '🇧🇪' },
  { code: 'NL', name: 'Pays-Bas', flag: '🇳🇱' },
  { code: 'CH', name: 'Suisse', flag: '🇨🇭' },
  { code: 'GB', name: 'Royaume-Uni', flag: '🇬🇧' },
  { code: 'EU', name: 'Union Européenne', flag: '🇪🇺' },
  { code: 'CN', name: 'Chine', flag: '🇨🇳' },
  { code: 'TR', name: 'Turquie', flag: '🇹🇷' },
  { code: 'AE', name: 'Émirats arabes unis', flag: '🇦🇪' },
  { code: 'IN', name: 'Inde', flag: '🇮🇳' },
  { code: 'JP', name: 'Japon', flag: '🇯🇵' },
  { code: 'KR', name: 'Corée du Sud', flag: '🇰🇷' },
  { code: 'TW', name: 'Taïwan', flag: '🇹🇼' },
  { code: 'US', name: 'États-Unis', flag: '🇺🇸' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦' }
];

const BY_CODE = new Map<string, CountryOption>(
  COUNTRY_OPTIONS.map((c) => [c.code.toUpperCase(), c])
);
const BY_FLAG = new Map<string, CountryOption>(
  COUNTRY_OPTIONS.map((c) => [c.flag, c])
);
const BY_NAME = new Map<string, CountryOption>(
  COUNTRY_OPTIONS.map((c) => [
    c.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(),
    c
  ])
);

export function resolveCountryMeta(input?: {
  countryCode?: string;
  flag?: string;
  country?: string;
}): CountryOption | null {
  if (!input) return null;
  const code = (input.countryCode || '').trim().toUpperCase();
  if (code && BY_CODE.has(code)) return BY_CODE.get(code)!;

  const flag = (input.flag || '').trim();
  if (flag && BY_FLAG.has(flag)) return BY_FLAG.get(flag)!;

  const nameNorm = (input.country || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (nameNorm && BY_NAME.has(nameNorm)) return BY_NAME.get(nameNorm)!;

  if (code && /^[A-Z]{2}$/.test(code)) {
    return {
      code,
      name: (input.country || code).trim(),
      flag: flag || String.fromCodePoint(...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65))
    };
  }
  return null;
}

export function getCountryByCode(code?: string): CountryOption | null {
  if (!code) return null;
  return BY_CODE.get(code.trim().toUpperCase()) || null;
}
