import { describe, expect, it } from 'vitest';
import { isKnownPublicRoutePath, resolvePublicTabFromLocation } from './publicRoute.ts';

describe('resolvePublicTabFromLocation', () => {
  it('routes /investissement and trailing slash / aliases directly to bourse', () => {
    expect(resolvePublicTabFromLocation({ pathname: '/investissement' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/investissement/' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/INVESTISSEMENT' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/investissements' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/investir' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/bourse' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/bourse-ir' })).toBe('bourse');
  });

  it('routes #investissement, #/investissement, and #bourse hashes to bourse', () => {
    expect(resolvePublicTabFromLocation({ pathname: '/', hash: '#investissement' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/', hash: '#/investissement' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/', hash: '#investissements' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/', hash: '#bourse' })).toBe('bourse');
  });

  it('routes ?tab=investissement and ?tab=bourse to bourse', () => {
    expect(resolvePublicTabFromLocation({ pathname: '/', search: '?tab=investissement' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/', search: '?tab=bourse' })).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/', search: '?tab=solutions' })).toBe('solutions');
  });

  it('gives pathname priority over query param and ignores unrelated admin/reset hashes', () => {
    expect(
      resolvePublicTabFromLocation({
        pathname: '/investissement',
        search: '?tab=accueil',
        hash: '#solutions'
      })
    ).toBe('bourse');
    expect(resolvePublicTabFromLocation({ pathname: '/gestion-secrete-999' })).toBeNull();
    expect(resolvePublicTabFromLocation({ pathname: '/', hash: '#reset-password' })).toBeNull();
    expect(resolvePublicTabFromLocation({ pathname: '/' })).toBeNull();
  });

  it('identifies known public route paths accurately', () => {
    expect(isKnownPublicRoutePath('/investissement')).toBe(true);
    expect(isKnownPublicRoutePath('/bourse')).toBe(true);
    expect(isKnownPublicRoutePath('/solutions')).toBe(true);
    expect(isKnownPublicRoutePath('/admin-secret-xyz')).toBe(false);
  });
});
