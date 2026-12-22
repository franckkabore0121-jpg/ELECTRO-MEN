import { describe, expect, it } from 'vitest';
import { DEFAULT_ACADEMY_CONFIG, type AcademyConfig } from '../data/mockData.ts';
import {
  extractAcademySchemaDiagnostic,
  getAcademyConfigSignature,
  mergeAcademyConfigByRecency
} from './academyPersistence.ts';

const HERO_URL = 'https://sepxmqhqllkseultseis.supabase.co/storage/v1/object/public/electromen-image/uploads/hero-1.webp';

describe('academyPersistence helpers', () => {
  it('never lets an older polled snapshot overwrite a newer saved Hero poster', () => {
    const current: AcademyConfig = {
      ...DEFAULT_ACADEMY_CONFIG,
      heroImageUrl: HERO_URL,
      updatedAt: '2026-12-22T10:05:00.000Z'
    };
    const stalePoll: AcademyConfig = {
      ...DEFAULT_ACADEMY_CONFIG,
      heroTitle: 'ANCIEN TITRE',
      heroImageUrl: '',
      updatedAt: '2026-12-22T10:00:00.000Z'
    };

    const merged = mergeAcademyConfigByRecency(current, stalePoll, { source: 'poll' });
    expect(merged.heroImageUrl).toBe(HERO_URL);
    expect(merged.heroTitle).toBe(DEFAULT_ACADEMY_CONFIG.heroTitle);
  });

  it('never silently clears a non-empty Hero poster on unversioned bootstrap/poll payloads', () => {
    const current: AcademyConfig = {
      ...DEFAULT_ACADEMY_CONFIG,
      heroImageUrl: HERO_URL,
      updatedAt: '2026-12-22T10:05:00.000Z'
    };
    const emptyUnversioned: Partial<AcademyConfig> = {
      heroTitle: 'ELECTRO-MEN ACADÉMIQUE',
      heroImageUrl: ''
    };

    const merged = mergeAcademyConfigByRecency(current, emptyUnversioned, { source: 'bootstrap' });
    expect(merged.heroImageUrl).toBe(HERO_URL);
  });

  it('clears the Hero poster only when explicitly confirmed on save', () => {
    const current: AcademyConfig = {
      ...DEFAULT_ACADEMY_CONFIG,
      heroImageUrl: HERO_URL,
      updatedAt: '2026-12-22T10:05:00.000Z'
    };
    const withoutClear = mergeAcademyConfigByRecency(
      current,
      { ...current, heroImageUrl: '' },
      { source: 'save', allowClearHeroImage: false }
    );
    expect(withoutClear.heroImageUrl).toBe(HERO_URL);

    const withClear = mergeAcademyConfigByRecency(
      current,
      { ...current, heroImageUrl: '' },
      { source: 'save', allowClearHeroImage: true }
    );
    expect(withClear.heroImageUrl).toBe('');
  });

  it('accepts a strictly newer server commit (Realtime or poll)', () => {
    const current: AcademyConfig = {
      ...DEFAULT_ACADEMY_CONFIG,
      heroImageUrl: '',
      updatedAt: '2026-12-22T10:00:00.000Z'
    };
    const newer: AcademyConfig = {
      ...DEFAULT_ACADEMY_CONFIG,
      heroImageUrl: HERO_URL,
      updatedAt: '2026-12-22T10:10:00.000Z'
    };
    const merged = mergeAcademyConfigByRecency(current, newer, { source: 'realtime' });
    expect(merged.heroImageUrl).toBe(HERO_URL);
    expect(merged.updatedAt).toBe('2026-12-22T10:10:00.000Z');
  });

  it('produces identical signatures when only updatedAt/updatedBy change', () => {
    const a: AcademyConfig = { ...DEFAULT_ACADEMY_CONFIG, heroImageUrl: HERO_URL, updatedAt: '2026-12-22T10:00:00Z', updatedBy: 'Alice' };
    const b: AcademyConfig = { ...DEFAULT_ACADEMY_CONFIG, heroImageUrl: HERO_URL, updatedAt: '2026-12-22T10:05:00Z', updatedBy: 'Bob' };
    expect(getAcademyConfigSignature(a)).toBe(getAcademyConfigSignature(b));
  });

  it('extracts missing table and column details from PostgREST/Postgres errors', () => {
    const diag = extractAcademySchemaDiagnostic({
      code: 'PGRST204',
      message: "Could not find the 'empty_state_title' column of 'academy_settings' in the schema cache"
    });
    expect(diag.isMissingSchema).toBe(true);
    expect(diag.code).toBe('PGRST204');
    expect(diag.column).toBe('empty_state_title');
    expect(diag.table).toBe('academy_settings');
  });
});
