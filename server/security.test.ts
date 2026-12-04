import { describe, expect, it } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import {
  SlidingWindowRateLimiter,
  buildContentSecurityPolicy,
  createRateLimitMiddleware,
  generateSecureOtpCode,
  hasUnsafeObjectKeys,
  hashOtpCode,
  isActiveAdminRoutePath,
  isRetiredAdminRoutePath,
  isSameOriginMutationAllowed,
  normalizeAdminRoutePath,
  sanitizePlainText,
  securityHeadersMiddleware,
  validateEmailInput,
  validateNewAdminRoutePath,
  validatePhoneInput,
  validateSafeId,
  validateSafePositiveInt,
  validateSafeUrlOrPath,
  verifyOtpCodeConstantTime
} from './security.ts';
import { formatTechnicalErrorMessage } from '../server.ts';
import { hashInvestorPassword, verifyInvestorPassword } from './investorAuth.ts';
import {
  InsufficientBalanceError,
  adjustInvestorWalletBalance,
  clearArchiveRecords,
  createArchiveRecord,
  createInvestor,
  deleteArchiveRecord,
  findAdminByRole,
  getAdminSecuritySettings,
  initializeAdminSecurity,
  initializeUserStore,
  listArchiveRecords,
  listArchiveRecordsWithPayloads,
  updateAdminSecuritySettings
} from './investorStore.ts';
import {
  FundRequestRuleError,
  createFundRequestAtomic,
  initializeApplicationStore
} from './applicationStore.ts';

describe('server security helpers', () => {
  it('blocks prototype pollution and NoSQL operator keys recursively', () => {
    expect(hasUnsafeObjectKeys({ email: { $gt: '' } })).toBe(true);
    expect(hasUnsafeObjectKeys({ nested: [{ $ne: null }] })).toBe(true);
    expect(hasUnsafeObjectKeys(JSON.parse('{"__proto__":{"isAdmin":true}}'))).toBe(true);
    expect(hasUnsafeObjectKeys({ constructor: { prototype: {} } })).toBe(true);
    expect(hasUnsafeObjectKeys({ email: 'investor@electromen.bf', amount: 15000 })).toBe(false);
  });

  it('sanitizes XSS/HTML/control characters and enforces length limits', () => {
    expect(sanitizePlainText('<script>alert(1)</script>Bonjour <b>Ouaga</b>', { required: true })).toBe('Bonjour Ouaga');
    expect(sanitizePlainText('javascript:alert(1)', { required: true })).toBe('alert(1)');
    expect(sanitizePlainText(12345 as unknown as string, { required: true })).toBeNull();
    expect(sanitizePlainText('trop court', { minLength: 20, required: true })).toBeNull();
  });

  it('validates emails, phones, IDs, URLs, and safe positive integers strictly', () => {
    expect(validateEmailInput('  Investor@Electromen.BF ')).toBe('investor@electromen.bf');
    expect(validateEmailInput('bad<script>@test.com')).toBeNull();
    expect(validatePhoneInput('+226 65 48 47 38')).toBe('+226 65 48 47 38');
    expect(validatePhoneInput('123')).toBeNull();

    expect(validateSafeId('req-fund-12345')).toBe('req-fund-12345');
    expect(validateSafeId('../../etc/passwd')).toBeNull();

    expect(validateSafePositiveInt(25000, { min: 500, max: 5_000_000 })).toBe(25000);
    expect(validateSafePositiveInt(-500, { min: 500, max: 5_000_000 })).toBeNull();
    expect(validateSafePositiveInt(0, { min: 500, max: 5_000_000 })).toBeNull();
    expect(validateSafePositiveInt(5_000_001, { min: 500, max: 5_000_000 })).toBeNull();
    expect(validateSafePositiveInt('250.5', { min: 1 })).toBeNull();

    expect(validateSafeUrlOrPath('/uploads/photo.jpg')).toBe('/uploads/photo.jpg');
    expect(validateSafeUrlOrPath('javascript:alert(1)')).toBeNull();
    expect(validateSafeUrlOrPath('data:text/html,<script>alert(1)</script>')).toBeNull();
  });

  it('enforces sliding-window rate limits, rapid duplicate cooldown, and onBlocked alerts', () => {
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 3,
      windowMs: 60_000,
      minIntervalMs: 5_000,
      blockDurationMs: 60_000
    });

    expect(limiter.checkAndRecord('inv-1', 1_000).allowed).toBe(true);
    // Cooldown triggers on immediate duplicate submission
    const tooFast = limiter.checkAndRecord('inv-1', 2_000);
    expect(tooFast.allowed).toBe(false);
    expect(tooFast.reason).toBe('cooldown');

    expect(limiter.checkAndRecord('inv-1', 7_000).allowed).toBe(true);
    expect(limiter.checkAndRecord('inv-1', 13_000).allowed).toBe(true);
    // 4th request inside window triggers limit
    const overLimit = limiter.checkAndRecord('inv-1', 19_000);
    expect(overLimit.allowed).toBe(false);
    expect(overLimit.reason).toBe('limit');

    const blockedEvents: string[] = [];
    const middleware = createRateLimitMiddleware({
      maxRequests: 1,
      windowMs: 60_000,
      blockDurationMs: 60_000,
      keyFn: () => 'test-key',
      onBlocked: (info) => blockedEvents.push(info.reason)
    });

    let statusCode = 200;
    const req = { headers: {}, socket: { remoteAddress: '127.0.0.1' } } as unknown as Request;
    const res = {
      setHeader: () => res,
      status: (code: number) => {
        statusCode = code;
        return res;
      },
      json: () => res
    } as unknown as Response;
    let nextCount = 0;
    const next: NextFunction = () => {
      nextCount += 1;
    };

    middleware(req, res, next);
    middleware(req, res, next);
    middleware(req, res, next);
    expect(nextCount).toBe(1);
    expect(statusCode).toBe(429);
    expect(blockedEvents).toEqual(['limit']);
  });

  it('rejects oversized or non-string passwords in investorAuth', () => {
    expect(() => hashInvestorPassword('x'.repeat(200))).toThrow();
    expect(verifyInvestorPassword('x'.repeat(200), {})).toBe(false);
    expect(verifyInvestorPassword(null as unknown as string, {})).toBe(false);
  });

  it('enforces atomic server-side balance checks, pending withdrawal reservations, parallel locking, and idempotency', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;

    try {
      const defaultPhone = process.env.ADMIN_INITIAL_PHONE?.trim() || '+22656283526';
      await initializeUserStore({
        legacyInvestorFile: 'data/__nonexistent_investors__.json',
        legacyClientFile: 'data/__nonexistent_clients__.json',
        legacyAdmins: () => [],
        bootstrapAdmin: {
          id: 'admin-test-bootstrap',
          email: 'admin-bootstrap@electromen.test',
          phone: defaultPhone,
          role: 'admin_principal'
        }
      });
      await initializeApplicationStore('__nonexistent_test_data__', {});

      const principal = await findAdminByRole('admin_principal');
      expect(principal?.phone).toBe('+22656283526');

      await createInvestor({
        id: 'inv-wallet-test-1',
        email: 'wallet-test@electromen.test',
        phone: '+22670000001',
        walletBalance: 10000
      });

      await expect(adjustInvestorWalletBalance('inv-wallet-test-1', -15000)).rejects.toBeInstanceOf(
        InsufficientBalanceError
      );

      const debited = await adjustInvestorWalletBalance('inv-wallet-test-1', -4000);
      expect(debited?.previousBalance).toBe(10000);
      expect(debited?.newBalance).toBe(6000);

      const credited = await adjustInvestorWalletBalance('inv-wallet-test-1', 2500);
      expect(credited?.newBalance).toBe(8500);

      // Direct overdraft withdrawal fails atomically
      await expect(
        createFundRequestAtomic({
          investorId: 'inv-wallet-test-1',
          investorEmail: 'wallet-test@electromen.test',
          todayDateKey: '2026-11-22',
          maxDailyWithdrawal: 500_000,
          maxPendingWithdrawals: 3,
          buildRequest: () => ({
            id: 'req-overdraft',
            reference: 'RET-10001',
            type: 'retrait',
            amount: 9000,
            investorId: 'inv-wallet-test-1',
            investorName: 'Test Investor',
            investorEmail: 'wallet-test@electromen.test',
            investorPhone: '+22670000001',
            adminWhatsApp: '+22665484738',
            status: 'En attente',
            requestedAt: '22/11/2026 06:00',
            requestedDateKey: '2026-11-22'
          })
        })
      ).rejects.toBeInstanceOf(FundRequestRuleError);

      // Concurrent 5000 + 5000 withdrawals against 8500 real balance: only first succeeds
      const parallelResults = await Promise.allSettled([
        createFundRequestAtomic({
          investorId: 'inv-wallet-test-1',
          investorEmail: 'wallet-test@electromen.test',
          idempotencyKey: 'idem-ret-first',
          todayDateKey: '2026-11-22',
          maxDailyWithdrawal: 500_000,
          maxPendingWithdrawals: 3,
          buildRequest: () => ({
            id: 'req-first',
            reference: 'RET-10002',
            idempotencyKey: 'idem-ret-first',
            type: 'retrait',
            amount: 5000,
            investorId: 'inv-wallet-test-1',
            investorName: 'Test Investor',
            investorEmail: 'wallet-test@electromen.test',
            investorPhone: '+22670000001',
            adminWhatsApp: '+22665484738',
            status: 'En attente',
            requestedAt: '22/11/2026 06:01',
            requestedDateKey: '2026-11-22'
          })
        }),
        createFundRequestAtomic({
          investorId: 'inv-wallet-test-1',
          investorEmail: 'wallet-test@electromen.test',
          idempotencyKey: 'idem-ret-second',
          todayDateKey: '2026-11-22',
          maxDailyWithdrawal: 500_000,
          maxPendingWithdrawals: 3,
          buildRequest: () => ({
            id: 'req-second',
            reference: 'RET-10003',
            idempotencyKey: 'idem-ret-second',
            type: 'retrait',
            amount: 5000,
            investorId: 'inv-wallet-test-1',
            investorName: 'Test Investor',
            investorEmail: 'wallet-test@electromen.test',
            investorPhone: '+22670000001',
            adminWhatsApp: '+22665484738',
            status: 'En attente',
            requestedAt: '22/11/2026 06:01',
            requestedDateKey: '2026-11-22'
          })
        })
      ]);

      expect(parallelResults[0].status).toBe('fulfilled');
      expect(parallelResults[1].status).toBe('rejected');

      // Exact idempotency replay returns the existing request cleanly without creating a second debit
      const replay = await createFundRequestAtomic({
        investorId: 'inv-wallet-test-1',
        investorEmail: 'wallet-test@electromen.test',
        idempotencyKey: 'idem-ret-first',
        todayDateKey: '2026-11-22',
        maxDailyWithdrawal: 500_000,
        maxPendingWithdrawals: 3,
        buildRequest: () => ({
          id: 'req-duplicate-should-not-insert',
          reference: 'RET-99999',
          idempotencyKey: 'idem-ret-first',
          type: 'retrait',
          amount: 5000,
          investorId: 'inv-wallet-test-1',
          investorName: 'Test Investor',
          investorEmail: 'wallet-test@electromen.test',
          investorPhone: '+22670000001',
          adminWhatsApp: '+22665484738',
          status: 'En attente',
          requestedAt: '22/11/2026 06:02',
          requestedDateKey: '2026-11-22'
        })
      });
      expect(replay.duplicate).toBe(true);
      expect(replay.request.id).toBe('req-first');
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    }
  });

  it('generates 6-digit CSPRNG OTPs, hashes with HMAC-SHA256 bound to email, and verifies in constant time', () => {
    const code = generateSecureOtpCode();
    expect(code).toMatch(/^\d{6}$/);

    const hashed = hashOtpCode('Client@Electromen.BF', code);
    expect(hashed.startsWith('hmac-sha256:')).toBe(true);
    expect(hashed).not.toContain(code);

    expect(verifyOtpCodeConstantTime('client@electromen.bf', code, hashed)).toBe(true);
    expect(verifyOtpCodeConstantTime('other@electromen.bf', code, hashed)).toBe(false);
    expect(verifyOtpCodeConstantTime('client@electromen.bf', '000000', hashed)).toBe(code === '000000');
    expect(verifyOtpCodeConstantTime('client@electromen.bf', 'abc123', hashed)).toBe(false);
  });

  it('sets strict HTTP security headers and isolates X-Frame-Options to Vercel edge', () => {
    const prevVercel = process.env.VERCEL;
    try {
      delete process.env.VERCEL;
      const previewHeaders: Record<string, string> = {};
      const previewRes = {
        setHeader: (name: string, val: string) => {
          previewHeaders[name] = val;
        }
      } as unknown as Response;
      securityHeadersMiddleware(
        { headers: {}, secure: false } as unknown as Request,
        previewRes,
        () => {}
      );
      expect(previewHeaders['X-Content-Type-Options']).toBe('nosniff');
      expect(previewHeaders['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
      expect(previewHeaders['X-Frame-Options']).toBeUndefined();
      expect(previewHeaders['Content-Security-Policy']).toContain('https://aistudio.google.com');

      process.env.VERCEL = '1';
      const vercelHeaders: Record<string, string> = {};
      const vercelRes = {
        setHeader: (name: string, val: string) => {
          vercelHeaders[name] = val;
        }
      } as unknown as Response;
      securityHeadersMiddleware(
        { headers: { 'x-forwarded-proto': 'https' }, secure: false } as unknown as Request,
        vercelRes,
        () => {}
      );
      expect(vercelHeaders['X-Frame-Options']).toBe('SAMEORIGIN');
      expect(vercelHeaders['Strict-Transport-Security']).toContain('max-age=31536000');
      expect(buildContentSecurityPolicy({ isVercel: true })).toContain("frame-ancestors 'self'");
    } finally {
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
      else delete process.env.VERCEL;
    }
  });

  it('blocks cross-site cookie mutations based on Sec-Fetch-Site, Origin, and Referer', () => {
    expect(
      isSameOriginMutationAllowed({
        headers: {
          host: 'electro-men-six.vercel.app',
          'sec-fetch-site': 'cross-site',
          origin: 'https://evil.example'
        }
      } as unknown as Request)
    ).toBe(false);

    expect(
      isSameOriginMutationAllowed({
        headers: {
          host: 'electro-men-six.vercel.app',
          origin: 'https://attacker.example'
        }
      } as unknown as Request)
    ).toBe(false);

    expect(
      isSameOriginMutationAllowed({
        headers: {
          host: 'electro-men-six.vercel.app',
          referer: 'https://attacker.example/csrf.html'
        }
      } as unknown as Request)
    ).toBe(false);

    expect(
      isSameOriginMutationAllowed({
        headers: {
          'x-forwarded-host': 'electro-men-six.vercel.app',
          'sec-fetch-site': 'same-origin',
          origin: 'https://electro-men-six.vercel.app'
        }
      } as unknown as Request)
    ).toBe(true);
  });

  it('redacts Neon DB hostnames and internal database error details in formatTechnicalErrorMessage', () => {
    const formatted = formatTechnicalErrorMessage({
      code: '28P01',
      message: 'password authentication failed for user "neondb_owner" at ep-cool-sky.aws.neon.tech'
    });
    expect(formatted.code).toBe('28P01');
    expect(formatted.message).not.toContain('neondb_owner');
    expect(formatted.message).not.toContain('neon.tech');

    const generic = formatTechnicalErrorMessage(
      new Error('connect ECONNREFUSED 10.0.0.5:5432 postgresql://user:pass@ep-hidden.neon.tech/neondb')
    );
    expect(generic.message).not.toContain('ep-hidden');
    expect(generic.message).not.toContain('pass');
  });

  it('lists, deletes individually, and clears trash archives safely while hiding sensitive investor payloads', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;

    try {
      await initializeUserStore({
        legacyInvestorFile: 'data/__nonexistent_investors__.json',
        legacyClientFile: 'data/__nonexistent_clients__.json',
        legacyAdmins: () => []
      });
      await clearArchiveRecords();

      await createArchiveRecord({
        id: 'arch-prod-1',
        entityType: 'product',
        entityId: 'prod-1',
        label: 'Multimètre Fluke',
        archivedAt: '2026-12-04T10:00:00.000Z',
        payload: {
          id: 'prod-1',
          name: 'Multimètre Fluke',
          image: 'https://electromen.supabase.co/storage/v1/object/public/electromen-image/uploads/m.webp'
        }
      });

      await createArchiveRecord({
        id: 'arch-inv-1',
        entityType: 'investor',
        entityId: 'inv-1',
        label: 'Investisseur Secret',
        archivedAt: '2026-12-04T10:05:00.000Z',
        payload: {
          id: 'inv-1',
          email: 'secret@electromen.bf',
          image: 'https://should-not-leak/avatar.png'
        }
      });

      const listed = await listArchiveRecords();
      expect(listed).toHaveLength(2);
      expect(listed.find((a) => a.id === 'arch-prod-1')?.previewImage).toContain('uploads/m.webp');
      expect(listed.find((a) => a.id === 'arch-inv-1')?.previewImage).toBeUndefined();
      expect(listed.find((a) => a.id === 'arch-inv-1')?.payload).toBeUndefined();

      const withPayloads = await listArchiveRecordsWithPayloads();
      expect(withPayloads).toHaveLength(2);
      expect(withPayloads.find((a) => a.id === 'arch-prod-1')?.payload).toBeDefined();

      await deleteArchiveRecord('arch-prod-1');
      expect(await listArchiveRecords()).toHaveLength(1);

      const clearedCount = await clearArchiveRecords();
      expect(clearedCount).toBe(1);
      expect(await listArchiveRecords()).toEqual([]);
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    }
  });

  it('validates new admin URLs, permanently blocks retired/reserved paths, and increments adminUrlVersion', async () => {
    expect(normalizeAdminRoutePath(' /Mon-Nouvel-Admin/ ')).toBe('/mon-nouvel-admin');

    const current = {
      customAdminUrl: '/gestion-v2',
      previousAdminUrls: ['/electromen-gestion', '/gestion-v1']
    };

    // Empty, invalid, reserved, duplicate active, or retired paths must fail cleanly
    expect(validateNewAdminRoutePath('', current).valid).toBe(false);
    expect(validateNewAdminRoutePath('/', current).valid).toBe(false);
    expect(validateNewAdminRoutePath('/api/secret', current).valid).toBe(false);
    expect(validateNewAdminRoutePath('/admin', current).valid).toBe(false);
    expect(validateNewAdminRoutePath('/electromenG', current).valid).toBe(false);
    expect(validateNewAdminRoutePath('/gestion-v2', current).valid).toBe(false);

    const reuseRetired = validateNewAdminRoutePath('/Electromen-Gestion/', current);
    expect(reuseRetired.valid).toBe(false);
    if (!reuseRetired.valid) expect(reuseRetired.status).toBe(409);

    const validNext = validateNewAdminRoutePath('/Portail-Prive-V3/', current);
    expect(validNext).toEqual({ valid: true, normalizedPath: '/portail-prive-v3' });

    // Active vs retired checks
    expect(isActiveAdminRoutePath('/GESTION-V2/', current)).toBe(true);
    expect(isActiveAdminRoutePath('/electromen-gestion', current)).toBe(false);
    expect(isRetiredAdminRoutePath('/electromen-gestion', current)).toBe(true);
    expect(isRetiredAdminRoutePath('/gestion-v1', current)).toBe(true);
    expect(isRetiredAdminRoutePath('/admin', current)).toBe(true);
    expect(isRetiredAdminRoutePath('/electromenG', current)).toBe(true);
    expect(isRetiredAdminRoutePath('/gestion-v2', current)).toBe(false);
    expect(isRetiredAdminRoutePath('/boutiques', current)).toBe(false);

    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      await initializeUserStore({
        legacyInvestorFile: 'data/__nonexistent_investors__.json',
        legacyClientFile: 'data/__nonexistent_clients__.json',
        legacyAdmins: () => []
      });
      await initializeAdminSecurity({
        customAdminUrl: '/electromen-gestion',
        masterPasswordHash: 'hash',
        masterPasswordSalt: 'salt',
        previousAdminUrls: [],
        adminUrlVersion: 1
      });
      const initial = await getAdminSecuritySettings();
      expect(initial?.adminUrlVersion).toBe(1);

      await updateAdminSecuritySettings({
        ...initial!,
        customAdminUrl: '/portail-prive-v2',
        previousAdminUrls: ['/electromen-gestion'],
        adminUrlVersion: 2
      });
      const updated = await getAdminSecuritySettings();
      expect(updated?.customAdminUrl).toBe('/portail-prive-v2');
      expect(updated?.previousAdminUrls).toContain('/electromen-gestion');
      expect(updated?.adminUrlVersion).toBe(2);
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    }
  });
});


