import { describe, expect, it } from 'vitest';
import { EMPTY_BUSINESS_PROFILE, hasAnyBusinessProfileContent } from '../data/mockData.ts';
import { sanitizePlainText, validateSafeUrlOrPath } from '../../server/security.ts';

describe('BusinessProfileConfig defaults & sanitization', () => {
  it('starts completely empty with zero prefilled fake data', () => {
    for (const value of Object.values(EMPTY_BUSINESS_PROFILE)) {
      expect(value).toBe('');
    }
    expect(hasAnyBusinessProfileContent(EMPTY_BUSINESS_PROFILE)).toBe(false);
    expect(hasAnyBusinessProfileContent(null)).toBe(false);
    expect(hasAnyBusinessProfileContent(undefined)).toBe(false);
  });

  it('detects content only when at least one field has non-whitespace text', () => {
    expect(
      hasAnyBusinessProfileContent({ ...EMPTY_BUSINESS_PROFILE, zone: '   ' })
    ).toBe(false);
    expect(
      hasAnyBusinessProfileContent({ ...EMPTY_BUSINESS_PROFILE, youtubeUrl: 'https://youtube.com/@example' })
    ).toBe(true);
    expect(
      hasAnyBusinessProfileContent({ ...EMPTY_BUSINESS_PROFILE, faq: 'Question ? Réponse.' })
    ).toBe(true);
  });

  it('validates social URLs strictly and rejects dangerous schemes', () => {
    expect(validateSafeUrlOrPath('', 512)).toBe('');
    expect(validateSafeUrlOrPath('https://www.youtube.com/@electromen', 512)).toBe('https://www.youtube.com/@electromen');
    expect(validateSafeUrlOrPath('javascript:alert(1)', 512)).toBeNull();
    expect(validateSafeUrlOrPath('data:text/html,<script>alert(1)</script>', 512)).toBeNull();
  });

  it('preserves multiline French info text while stripping HTML/script tags', () => {
    const cleaned = sanitizePlainText(
      'Ligne 1\n<script>alert(1)</script>Ligne 2 éàç',
      { maxLength: 4000, allowNewlines: true }
    );
    expect(cleaned).toBe('Ligne 1\nLigne 2 éàç');
  });
});
