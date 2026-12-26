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
  createInvestorSession,
  deleteArchiveRecord,
  deleteArchiveRecordsByEntityId,
  deleteArchiveRecordsByParentId,
  deleteInvestor,
  deleteOperationInventory,
  findAdminByRole,
  findInvestorByEmail,
  findInvestorBySession,
  findInvestorPasswordReset,
  findUserOtp,
  getAdminSecuritySettings,
  initializeAdminSecurity,
  initializeOperationInventory,
  initializeUserStore,
  listArchiveRecords,
  listArchiveRecordsWithPayloads,
  listOperationInventories,
  purgeUserAuthArtifacts,
  saveInvestorPasswordResetOtp,
  saveUserOtp,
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

  it('returns accurate boolean on deleteUser, purges sessions on investor/client replacement, and resets committed shares and wallets', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const {
        createUser,
        createUserSession,
        deleteUser,
        findInvestorByIdentifier,
        findUserById,
        findUserBySession,
        initializeOperationInventory,
        listOperationInventories,
        replaceInvestors,
        reserveOperationShares,
        resetAllCommittedOperationShares,
        resetAllInvestorWallets,
        resetAllOperationInventories
      } = await import('./investorStore.ts');

      await initializeUserStore({
        legacyInvestorFile: 'data/__nonexistent_investors__.json',
        legacyClientFile: 'data/__nonexistent_clients__.json',
        legacyAdmins: () => []
      });

      await createUser({
        id: 'sec-admin-del-1',
        email: 'sec-del@electromen.test',
        phone: '+22670001122',
        role: 'admin_secondaire',
        name: 'Sec Delete'
      });
      expect(await deleteUser('sec-admin-del-1')).toBe(true);
      expect(await deleteUser('sec-admin-del-1')).toBe(false);
      expect(await findUserById('sec-admin-del-1')).toBeUndefined();

      await createInvestor({
        id: 'inv-purge-1',
        email: 'inv-purge@electromen.test',
        phone: '+22670003344',
        walletBalance: 75000
      });
      await createUserSession('hash-inv-sess-1', 'inv-purge-1', new Date(Date.now() + 60_000));
      expect(await findUserBySession('hash-inv-sess-1')).toBeDefined();

      await initializeOperationInventory([
        { operationId: 'op-purge-1', totalShares: 100, committedShares: 0 }
      ]);
      await reserveOperationShares('op-purge-1', 15);
      await resetAllCommittedOperationShares();
      expect((await listOperationInventories()).find((i) => i.operationId === 'op-purge-1')?.committedShares).toBe(0);

      await resetAllInvestorWallets();
      const wipedWalletInv = await findInvestorByIdentifier<{ id: string; email: string; phone: string; walletBalance?: number }>('inv-purge-1');
      expect(wipedWalletInv?.walletBalance).toBe(0);

      await replaceInvestors([]);
      expect(await findUserBySession('hash-inv-sess-1')).toBeUndefined();
      expect(await findInvestorByIdentifier('inv-purge-1')).toBeUndefined();

      await resetAllOperationInventories();
      expect(await listOperationInventories()).toEqual([]);
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    }
  });

  it('enforces principal RBAC and persists admin deletes and purges across HTTP endpoints', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevVercel = process.env.VERCEL;
    delete process.env.DATABASE_URL;
    delete process.env.VERCEL;

    const http = await import('node:http');
    const crypto = await import('node:crypto');
    const serverModule = await import('../server.ts');
    const app = serverModule.default;
    const {
      createUser,
      createUserSession,
      findAdminByRole,
      initializeOperationInventory
    } = await import('./investorStore.ts');
    const { readApplicationData, writeApplicationData } = await import('./applicationStore.ts');

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      await serverModule.ensureServerInitialized();
      let principal = await findAdminByRole('admin_principal');
      if (!principal) {
        await createUser({
          id: 'adm-principal-http-test',
          email: 'principal-http@electromen.test',
          phone: '+22656283526',
          role: 'admin_principal',
          name: 'Principal HTTP Test'
        });
        principal = await findAdminByRole('admin_principal');
      }

      await createUser({
        id: 'adm-secondary-http-test',
        email: 'secondary-http@electromen.test',
        phone: '+22670998877',
        role: 'admin_secondaire',
        name: 'Secondary HTTP Test',
        permissions: ['delete_products']
      });

      const principalToken = 'tok-principal-http-test';
      const secondaryToken = 'tok-secondary-http-test';
      const principalHash = crypto.createHash('sha256').update(principalToken).digest('hex');
      const secondaryHash = crypto.createHash('sha256').update(secondaryToken).digest('hex');
      await createUserSession(principalHash, principal!.id, new Date(Date.now() + 60_000));
      await createUserSession(secondaryHash, 'adm-secondary-http-test', new Date(Date.now() + 60_000));

      const principalCookie = `electromen_admin_session=${principalToken}`;
      const secondaryCookie = `electromen_admin_session=${secondaryToken}`;

      // 1. Seed a product and fund-request, verify delete persists across subsequent reads
      await writeApplicationData('products', [
        { id: 'prod-http-1', ref: 'REF-1', name: 'Relais Industriel', category: 'relais', categoryLabel: 'Relais', domain: 'electrotechnique', price: 12000, stock: 5, description: 'Test' }
      ]);
      await writeApplicationData('fund-requests', [
        { id: 'req-http-1', reference: 'DEP-100', type: 'depot', amount: 50000, investorId: 'inv-1', investorName: 'Test', investorEmail: 't@e.bf', investorPhone: '+22670000000', adminWhatsApp: '+22665484738', status: 'En attente', requestedAt: '09/12/2026' }
      ]);
      await writeApplicationData('operations', [
        { id: 'op-http-1', title: 'Opération Solaire', sharePrice: 50000, availableShares: 20, subscribedShares: 4, isOpen: true }
      ]);
      await initializeOperationInventory([{ operationId: 'op-http-1', totalShares: 20, committedShares: 4 }]);

      // Unauthenticated DELETE -> 401
      const unauthRes = await fetch(`${baseUrl}/api/admin/products/prod-http-1`, { method: 'DELETE' });
      expect(unauthRes.status).toBe(401);

      // Secondary admin cannot call principal-only /api/admin/purge -> 403
      const secPurgeRes = await fetch(`${baseUrl}/api/admin/purge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: secondaryCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.10'
        },
        body: JSON.stringify({ target: 'requests' })
      });
      expect(secPurgeRes.status).toBe(403);

      // Delete product with authorized admin session -> stays deleted in bootstrap
      const delProdRes = await fetch(`${baseUrl}/api/admin/products/prod-http-1`, {
        method: 'DELETE',
        headers: {
          Cookie: secondaryCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.11'
        }
      });
      expect(delProdRes.status).toBe(200);
      expect(await readApplicationData<unknown[]>('products', [])).toEqual([]);

      const bootstrapRes = await fetch(`${baseUrl}/api/catalog-bootstrap`);
      const bootstrapJson = (await bootstrapRes.json()) as { products: unknown[] };
      expect(bootstrapJson.products).toEqual([]);

      // Delete fund request with principal session -> stays deleted
      const delFundRes = await fetch(`${baseUrl}/api/admin/fund-requests/req-http-1`, {
        method: 'DELETE',
        headers: {
          Cookie: principalCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.12'
        }
      });
      expect(delFundRes.status).toBe(200);
      expect(await readApplicationData<unknown[]>('fund-requests', [])).toEqual([]);

      // Purge requests as principal -> resets subscribedShares & stays cleared
      const purgeRes = await fetch(`${baseUrl}/api/admin/purge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: principalCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.13'
        },
        body: JSON.stringify({ target: 'requests' })
      });
      expect(purgeRes.status).toBe(200);
      const opsAfterPurge = await readApplicationData<Array<{ subscribedShares: number }>>('operations', []);
      expect(opsAfterPurge[0]?.subscribedShares).toBe(0);

      // Total reset clears remaining collections
      const resetRes = await fetch(`${baseUrl}/api/admin/total-reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: principalCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.14'
        },
        body: JSON.stringify({})
      });
      expect(resetRes.status).toBe(200);
      expect(await readApplicationData<unknown[]>('operations', [])).toEqual([]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
      else delete process.env.VERCEL;
    }
  });

  it('reconciles/upserts operations on PUT, locks investor financial fields server-side, caps exit shares, and strips cross-account message emails', async () => {
    const crypto = await import('node:crypto');
    const http = await import('node:http');
    const prevDbUrl = process.env.DATABASE_URL;
    const prevVercel = process.env.VERCEL;
    delete process.env.DATABASE_URL;
    delete process.env.VERCEL;

    const serverModule = await import('../server.ts');
    const app = serverModule.default;
    const {
      createInvestor,
      createInvestorSession,
      createUser,
      createUserSession,
      findAdminByRole,
      findInvestorByIdentifier
    } = await import('./investorStore.ts');
    const { writeApplicationData } = await import('./applicationStore.ts');

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      await serverModule.ensureServerInitialized();
      let principal = await findAdminByRole('admin_principal');
      if (!principal) {
        await createUser({
          id: 'adm-principal-audit-test',
          email: 'principal-audit@electromen.test',
          phone: '+22656283526',
          role: 'admin_principal',
          name: 'Principal Audit'
        });
        principal = await findAdminByRole('admin_principal');
      }
      const principalToken = 'tok-principal-audit-test';
      await createUserSession(
        crypto.createHash('sha256').update(principalToken).digest('hex'),
        principal!.id,
        new Date(Date.now() + 60_000)
      );
      const principalCookie = `electromen_admin_session=${principalToken}`;

      // Seed investor with strict financial state
      await createInvestor({
        id: 'inv-lock-1',
        firstName: 'Jean',
        lastName: 'Ouedraogo',
        name: 'Jean Ouedraogo',
        email: 'jean.lock@electromen.test',
        phone: '+22670001122',
        status: 'approuve',
        sharesCount: 3,
        totalInvested: 150_000,
        dividendsEarned: 15_000,
        walletBalance: 25_000,
        createdAt: '01/12/2026'
      });
      const invToken = 'tok-inv-lock-1';
      await createInvestorSession(
        crypto.createHash('sha256').update(invToken).digest('hex'),
        'inv-lock-1',
        new Date(Date.now() + 60_000)
      );
      const invCookie = `electromen_investor_session=${invToken}`;

      // 1. PUT missing operation with valid title/clause/price -> clean upsert (200, no 404)
      const siteUuid = '550e8400-e29b-41d4-a716-446655440000';
      const upsertRes = await fetch(`${baseUrl}/api/admin/operations/${siteUuid}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: principalCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.30'
        },
        body: JSON.stringify({
          id: siteUuid,
          ref: 'OP-SITE-2026',
          title: 'Boutique Électronique Bobo',
          sector: 'Électronique',
          sharePrice: 50_000,
          availableShares: 100,
          offerStatus: 'Ouvert',
          isPublished: true,
          publishedOnMobile: true,
          publishedOnWebsite: true,
          contractClauseText: 'Clause contractuelle officielle de test.'
        })
      });
      expect(upsertRes.status).toBe(200);
      const upsertJson = (await upsertRes.json()) as {
        success: boolean;
        created?: boolean;
        operation: { id: string; ref: string; publishedOnMobile: boolean; publishedOnWebsite: boolean };
      };
      expect(upsertJson.success).toBe(true);
      expect(upsertJson.created).toBe(true);
      expect(upsertJson.operation.ref).toBe('OP-SITE-2026');
      expect(upsertJson.operation.publishedOnMobile).toBe(true);
      expect(upsertJson.operation.publishedOnWebsite).toBe(true);

      // 2. PUT using a different UUID but matching ref -> reconciles cleanly to existing operation (no 404)
      const otherUuid = '660e8400-e29b-41d4-a716-446655440001';
      const reconcileRes = await fetch(`${baseUrl}/api/admin/operations/${otherUuid}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: principalCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.31'
        },
        body: JSON.stringify({
          ref: 'OP-SITE-2026',
          title: 'Boutique Électronique Bobo V2',
          sharePrice: 50_000,
          availableShares: 120
        })
      });
      expect(reconcileRes.status).toBe(200);
      const reconcileJson = (await reconcileRes.json()) as { operation: { id: string; title: string } };
      expect(reconcileJson.operation.id).toBe(siteUuid);
      expect(reconcileJson.operation.title).toBe('Boutique Électronique Bobo V2');

      // 3. Investor PATCH /api/investor/contact: personal fields updated, financial/status/role injection ignored
      const patchRes = await fetch(`${baseUrl}/api/investor/contact`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: invCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.32'
        },
        body: JSON.stringify({
          firstName: 'Jean-Paul',
          lastName: 'Ouedraogo',
          email: 'jean.lock@electromen.test',
          phone: '+22670009988',
          city: 'Bobo-Dioulasso',
          country: 'Burkina Faso',
          sharesCount: 9999,
          walletBalance: 99999999,
          totalInvested: 99999999,
          dividendsEarned: 9999999,
          status: 'bloque',
          role: 'admin_principal'
        })
      });
      expect(patchRes.status).toBe(200);
      const storedAfterPatch = await findInvestorByIdentifier<{
        id: string;
        email: string;
        phone: string;
        firstName?: string;
        sharesCount?: number;
        walletBalance?: number;
        totalInvested?: number;
        dividendsEarned?: number;
        status?: string;
        role?: string;
      }>('inv-lock-1');
      expect(storedAfterPatch?.firstName).toBe('Jean-Paul');
      expect(storedAfterPatch?.phone).toBe('+22670009988');
      expect(storedAfterPatch?.sharesCount).toBe(3);
      expect(storedAfterPatch?.walletBalance).toBe(25_000);
      expect(storedAfterPatch?.totalInvested).toBe(150_000);
      expect(storedAfterPatch?.dividendsEarned).toBe(15_000);
      expect(storedAfterPatch?.status).toBe('approuve');
      expect(storedAfterPatch?.role).not.toBe('admin_principal');

      // 4. Investor cannot claim more shares than held in exit reference
      const badExitRes = await fetch(`${baseUrl}/api/investor/exit-reference`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: invCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.33'
        },
        body: JSON.stringify({
          provider: 'Orange Money',
          accountNumber: '+22670009988',
          accountHolder: 'Jean-Paul Ouedraogo',
          sharesCount: 100,
          reason: 'Tentative dépassement'
        })
      });
      expect(badExitRes.status).toBe(400);

      // 5. Investor cannot access admin operations endpoint
      const invAdminOpRes = await fetch(`${baseUrl}/api/admin/operations/${siteUuid}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: invCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.34'
        },
        body: JSON.stringify({ title: 'Hack' })
      });
      expect(invAdminOpRes.status).toBe(401);

      // 6. GET /api/messages strips senderEmail of other users for non-admin investors
      await writeApplicationData('investor-messages', [
        {
          id: 'msg-own',
          senderId: 'inv-lock-1',
          senderName: 'Jean-Paul Ouedraogo',
          senderEmail: 'jean.lock@electromen.test',
          senderRole: 'investor',
          text: 'Mon message',
          time: '10:00',
          createdAt: new Date().toISOString()
        },
        {
          id: 'msg-other',
          senderId: 'inv-other-2',
          senderName: 'Autre Investisseur',
          senderEmail: 'secret.other@electromen.test',
          senderRole: 'investor',
          text: 'Message tiers',
          time: '10:01',
          createdAt: new Date().toISOString()
        }
      ]);
      const msgRes = await fetch(`${baseUrl}/api/messages`, {
        headers: {
          Cookie: invCookie,
          'X-Forwarded-For': '198.51.100.35'
        }
      });
      expect(msgRes.status).toBe(200);
      const msgJson = (await msgRes.json()) as {
        messages: Array<{ id: string; senderEmail?: string }>;
      };
      const ownMsg = msgJson.messages.find((m) => m.id === 'msg-own');
      const otherMsg = msgJson.messages.find((m) => m.id === 'msg-other');
      expect(ownMsg?.senderEmail).toBe('jean.lock@electromen.test');
      expect(otherMsg?.senderEmail).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
      else delete process.env.VERCEL;
    }
  });

  it('permanently deletes accounts, auth artifacts, archives, and operation inventories allowing immediate re-registration', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;

    try {
      await initializeUserStore({
        legacyInvestorFile: 'data/__nonexistent_investors__.json',
        legacyClientFile: 'data/__nonexistent_clients__.json',
        legacyAdmins: () => []
      });

      const email = 'recreate@electromen.test';
      const phone = '+22670001122';
      await createInvestor({
        id: 'inv-delete-1',
        email,
        phone,
        walletBalance: 5000
      });
      await createInvestorSession('tok-hash-delete-1', 'inv-delete-1', new Date(Date.now() + 60_000));
      await saveUserOtp(email, '123456', new Date(Date.now() + 60_000));
      await saveInvestorPasswordResetOtp(email, 'otp-hash', new Date(Date.now() + 60_000));
      await createArchiveRecord({
        id: 'arch-del-inv',
        entityType: 'investor',
        entityId: 'inv-delete-1',
        label: 'Test Delete',
        archivedAt: new Date().toISOString(),
        payload: { id: 'inv-delete-1', email }
      });
      await createArchiveRecord({
        id: 'arch-del-op-offer',
        entityType: 'offer',
        entityId: 'offer-1',
        parentId: 'op-delete-1',
        label: 'Offer 1',
        archivedAt: new Date().toISOString(),
        payload: { id: 'offer-1' }
      });
      await initializeOperationInventory([
        { operationId: 'op-delete-1', totalShares: 100, committedShares: 5 }
      ]);

      expect(await deleteInvestor('inv-delete-1')).toBe(true);
      await purgeUserAuthArtifacts('inv-delete-1', email);
      await deleteArchiveRecordsByEntityId('inv-delete-1');
      await deleteArchiveRecordsByParentId('op-delete-1', ['offer']);
      expect(await deleteOperationInventory('op-delete-1')).toBe(true);

      expect(await findInvestorByEmail(email)).toBeUndefined();
      expect(await findInvestorBySession('tok-hash-delete-1')).toBeUndefined();
      expect(await findUserOtp(email)).toBeUndefined();
      expect(await findInvestorPasswordReset(email)).toBeUndefined();
      expect(await listArchiveRecords()).toEqual([]);
      expect(await listOperationInventories()).toEqual([]);

      // Re-registration with the exact same email and phone succeeds cleanly
      await createInvestor({
        id: 'inv-delete-2',
        email,
        phone,
        walletBalance: 0
      });
      expect((await findInvestorByEmail(email))?.id).toBe('inv-delete-2');
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    }
  });

  it('clears stale deleted-account cookies on /api/investor/me and allows re-registration even alongside an active admin session', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevVercel = process.env.VERCEL;
    delete process.env.DATABASE_URL;
    delete process.env.VERCEL;

    const http = await import('node:http');
    const crypto = await import('node:crypto');
    const serverModule = await import('../server.ts');
    const app = serverModule.default;
    const {
      createInvestor,
      createInvestorSession,
      createUser,
      createUserSession,
      findAdminByRole
    } = await import('./investorStore.ts');

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      await serverModule.ensureServerInitialized();
      let principal = await findAdminByRole('admin_principal');
      if (!principal) {
        await createUser({
          id: 'adm-principal-recreate-test',
          email: 'principal-recreate@electromen.test',
          phone: '+22656283529',
          role: 'admin_principal',
          name: 'Principal Recreate'
        });
        principal = await findAdminByRole('admin_principal');
      }
      const adminToken = 'tok-admin-recreate-http';
      await createUserSession(
        crypto.createHash('sha256').update(adminToken).digest('hex'),
        principal!.id,
        new Date(Date.now() + 60_000)
      );
      const adminCookie = `electromen_admin_session=${adminToken}`;

      const email = 'awa.sawadogo.recreate@gmail.com';
      await createInvestor({
        id: 'inv-reregister-1',
        firstName: 'Awa',
        lastName: 'Sawadogo',
        name: 'Awa Sawadogo',
        email,
        phone: '+22670005566',
        status: 'approuve',
        createdAt: '01/12/2026'
      });
      const oldInvToken = 'tok-inv-reregister-stale';
      await createInvestorSession(
        crypto.createHash('sha256').update(oldInvToken).digest('hex'),
        'inv-reregister-1',
        new Date(Date.now() + 60_000)
      );
      const staleInvCookie = `electromen_investor_session=${oldInvToken}`;

      const delRes = await fetch(`${baseUrl}/api/admin/investors/inv-reregister-1`, {
        method: 'DELETE',
        headers: {
          Cookie: adminCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.70'
        }
      });
      expect(delRes.status).toBe(200);

      // /api/investor/me with deleted account cookie returns 401 and clears the stale cookie
      const meRes = await fetch(`${baseUrl}/api/investor/me`, {
        headers: {
          Cookie: `${staleInvCookie}; ${adminCookie}`,
          'X-Forwarded-For': '198.51.100.71'
        }
      });
      expect(meRes.status).toBe(401);
      const meSetCookie = meRes.headers.get('set-cookie') || '';
      expect(meSetCookie).toContain('electromen_investor_session=');
      expect(meSetCookie.toLowerCase()).toContain('max-age=0');

      // Re-registration succeeds even with the stale deleted cookie AND active admin session cookie
      const regRes = await fetch(`${baseUrl}/api/investor/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${staleInvCookie}; ${adminCookie}`,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.72'
        },
        body: JSON.stringify({
          firstName: 'Awa',
          lastName: 'Sawadogo',
          email,
          phone: '',
          password: 'Franck@012138',
          termsAccepted: true
        })
      });
      const regJson = (await regRes.json()) as { success?: boolean; error?: string; investor?: { email?: string } };
      expect(regRes.status, regJson.error).toBe(201);
      expect(regJson.success).toBe(true);
      expect(regJson.investor?.email).toBe(email);

      // Without any cookie, registering the same now-existing email returns 409 duplicateEmail
      const dupRes = await fetch(`${baseUrl}/api/investor/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.73'
        },
        body: JSON.stringify({
          firstName: 'Awa',
          lastName: 'Sawadogo',
          email,
          phone: '',
          password: 'Franck@012138',
          termsAccepted: true
        })
      });
      expect(dupRes.status).toBe(409);
      const dupJson = (await dupRes.json()) as { duplicateEmail?: boolean };
      expect(dupJson.duplicateEmail).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
      else delete process.env.VERCEL;
    }
  });

  it('prefers valid Admin Bearer token over stale cookie on /api/admin/courses, blocks unauthenticated writes with 401, and refreshes session on /api/auth/verify', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevVercel = process.env.VERCEL;
    delete process.env.DATABASE_URL;
    delete process.env.VERCEL;

    const http = await import('node:http');
    const crypto = await import('node:crypto');
    const serverModule = await import('../server.ts');
    const app = serverModule.default;
    const {
      createUser,
      createUserSession,
      findAdminByRole
    } = await import('./investorStore.ts');

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      await serverModule.ensureServerInitialized();
      let principal = await findAdminByRole('admin_principal');
      if (!principal) {
        await createUser({
          id: 'adm-principal-courses-auth',
          email: 'principal-courses@electromen.test',
          phone: '+22656283530',
          role: 'admin_principal',
          name: 'Principal Courses'
        });
        principal = await findAdminByRole('admin_principal');
      }
      const freshToken = 'tok-admin-courses-fresh';
      await createUserSession(
        crypto.createHash('sha256').update(freshToken).digest('hex'),
        principal!.id,
        new Date(Date.now() + 60_000)
      );

      // 1. Unauthenticated / invalid creds MUST remain strictly 401
      const unauthRes = await fetch(`${baseUrl}/api/admin/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'electromen_admin_session=stale-invalid-cookie',
          Authorization: 'Bearer invalid-bearer-token',
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.80'
        },
        body: JSON.stringify({ title: 'Unauthorized Course', domain: 'informatique' })
      });
      expect(unauthRes.status).toBe(401);

      // 2. Valid Bearer token succeeds even alongside a stale cookie
      const createRes = await fetch(`${baseUrl}/api/admin/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'electromen_admin_session=stale-invalid-cookie',
          Authorization: `Bearer ${freshToken}`,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.81'
        },
        body: JSON.stringify({
          title: 'Automatisme Industriel Test',
          domain: 'electrotechnique',
          category: 'Automates',
          price: 25000,
          isFree: false,
          status: 'published'
        })
      });
      const createJson = (await createRes.json()) as { success?: boolean; course?: { id?: string }; error?: string };
      expect(createRes.status, createJson.error).toBe(200);
      expect(createJson.success).toBe(true);
      expect(createJson.course?.id).toBeTruthy();

      // 3. /api/auth/verify with valid Bearer token refreshes the HttpOnly cookie
      const verifyRes = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'electromen_admin_session=stale-invalid-cookie',
          Authorization: `Bearer ${freshToken}`,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.82'
        },
        body: JSON.stringify({})
      });
      expect(verifyRes.status).toBe(200);
      const verifyJson = (await verifyRes.json()) as { valid?: boolean };
      expect(verifyJson.valid).toBe(true);
      const verifySetCookie = verifyRes.headers.get('set-cookie') || '';
      expect(verifySetCookie).toContain(`electromen_admin_session=${freshToken}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
      else delete process.env.VERCEL;
    }
  });
});



