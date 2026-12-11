import { describe, expect, it } from 'vitest';
import {
  type InvestorPasswordRecord,
  decryptInvestorEscrowPassword,
  encryptInvestorEscrowPassword,
  hashInvestorPassword,
  verifyInvestorPassword,
  withInvestorPassword
} from './investorAuth.ts';

describe('investor password credentials', () => {
  it('hashes credentials and verifies only the matching password', () => {
    const { hash, salt } = hashInvestorPassword('VerySecurePassword123!');
    const investor = {
      passwordHash: hash,
      passwordSalt: salt,
      passwordAlgorithm: 'pbkdf2-sha512-v2'
    };

    expect(verifyInvestorPassword('VerySecurePassword123!', investor)).toBe(true);
    expect(verifyInvestorPassword('wrong-password', investor)).toBe(false);
  });

  it('replaces legacy credentials without changing investor identity or portfolio data', () => {
    const original = {
      id: 'legacy-investor-42',
      email: 'investor@example.com',
      sharesCount: 17,
      totalInvested: 850000,
      assignedPassword: 'old-password',
      assignedPasswordPlainText: 'old-password'
    };

    const updated = withInvestorPassword(original, 'NewSecurePassword123!');

    expect(updated).toMatchObject({
      id: original.id,
      email: original.email,
      sharesCount: original.sharesCount,
      totalInvested: original.totalInvested,
      passwordAlgorithm: 'pbkdf2-sha512-v2'
    });
    expect(updated).not.toHaveProperty('assignedPassword');
    expect(updated).not.toHaveProperty('assignedPasswordPlainText');
    expect(verifyInvestorPassword('NewSecurePassword123!', updated)).toBe(true);
  }, 20000);

  it('encrypts and decrypts escrow passwords and rejects tampered payloads', () => {
    const escrow = encryptInvestorEscrowPassword('InvestPass2026!');
    expect(escrow.alg).toBe('aes-256-gcm');
    expect(escrow.ciphertext).not.toContain('InvestPass2026!');
    expect(decryptInvestorEscrowPassword(escrow)).toBe('InvestPass2026!');
    expect(decryptInvestorEscrowPassword({ ...escrow, tag: '00'.repeat(16) })).toBeNull();
  });

  it('stores admin-generated provisional password cleanly and verifies trimmed investor input', () => {
    const generated = 'AbCdEf234567';
    const cleanPassword = generated.trim();
    const baseInvestor: InvestorPasswordRecord & {
      id: string;
      email: string;
      totalInvested: number;
      sharesCount: number;
    } = {
      id: 'inv-gen-1',
      email: '  Investor.Test@Example.COM '.trim().toLowerCase(),
      totalInvested: 150000,
      sharesCount: 3
    };
    const record = {
      ...withInvestorPassword(baseInvestor, cleanPassword),
      passwordEscrow: encryptInvestorEscrowPassword(cleanPassword)
    };

    expect(record.email).toBe('investor.test@example.com');
    expect(verifyInvestorPassword(generated, record)).toBe(true);
    expect(verifyInvestorPassword(` ${generated} `.trim(), record)).toBe(true);
    expect(decryptInvestorEscrowPassword(record.passwordEscrow)).toBe(generated);
  });
});

import crypto from 'node:crypto';
import {
  type StoredUser,
  clearUserOtps,
  consumeInvestorPasswordResetAndUpdatePassword,
  createInvestor,
  createInvestorSession,
  deleteInvestorPasswordReset,
  findInvestorByEmail,
  findInvestorBySession,
  findInvestorPasswordReset,
  incrementInvestorPasswordResetAttempts,
  initializeUserStore,
  issueInvestorPasswordResetToken,
  saveInvestorPasswordResetOtp
} from './investorStore.ts';
import { generateSecureOtpCode, hashOtpCode, verifyOtpCodeConstantTime } from './security.ts';
import {
  BREVO_API_URL,
  BREVO_SENDER,
  dispatchTransactionalEmailInBackground,
  ELECTROMEN_EMAIL_LOGO_URL,
  EmailDeliveryError,
  EmailDeliveryNotConfiguredError,
  getEmailConfigurationStatus,
  isEmailDeliveryConfigured,
  sendAccountWelcomeEmail,
  sendClientVerificationOtpEmail,
  sendInvestorPasswordResetOtpEmail,
  sendOrderConfirmationEmail,
  sendOrderStatusUpdateEmail,
  sendPasswordChangedNotificationEmail,
  trySendTransactionalEmail
} from './emailService.ts';
import app, { computeOperationClauseDigest, hasValidOperationClause } from '../server.ts';
import { generateClausePdfBlob } from '../src/utils/clausePdf.ts';

type TestInvestorUser = StoredUser &
  InvestorPasswordRecord & {
    status: string;
    role: 'investor';
    passwordEscrow?: ReturnType<typeof encryptInvestorEscrowPassword>;
  };

function buildTestInvestor(id: string, email: string, phone: string, status: string, password: string): TestInvestorUser {
  const base: TestInvestorUser = {
    id,
    email,
    phone,
    status,
    role: 'investor'
  };
  return withInvestorPassword(base, password);
}

describe('investor 3-step OTP password reset flow', () => {
  it('completes OTP generation, verification, single-use reset token consumption, session revocation, and login verification', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;

    try {
      await initializeUserStore({
        legacyInvestorFile: 'data/__nonexistent_investors_reset__.json',
        legacyClientFile: 'data/__nonexistent_clients_reset__.json',
        legacyAdmins: () => []
      });
      await clearUserOtps();

      const email = 'reset.investor@electromen.bf';
      const oldPassword = 'OldSecurePassword123!';
      const newPassword = 'NewSecurePassword456!';

      await createInvestor(buildTestInvestor('inv-reset-1', email, '+22670001122', 'approuve', oldPassword));

      const activeSessionTokenHash = crypto.createHash('sha256').update('old-session-token').digest('hex');
      await createInvestorSession(activeSessionTokenHash, 'inv-reset-1', new Date(Date.now() + 3600_000));
      expect(await findInvestorBySession(activeSessionTokenHash)).toBeDefined();

      // Step 1: Generate & store hashed 6-digit OTP (never plaintext)
      const otpCode = generateSecureOtpCode();
      expect(otpCode).toMatch(/^\d{6}$/);
      const otpHash = hashOtpCode(email, otpCode);
      expect(otpHash).not.toContain(otpCode);

      await saveInvestorPasswordResetOtp(email, otpHash, new Date(Date.now() + 10 * 60 * 1000));
      const storedReset = await findInvestorPasswordReset(email);
      expect(storedReset).toBeDefined();
      expect(storedReset?.otpHash).toBe(otpHash);

      // Wrong OTP fails constant-time check and increments attempts
      const wrongCode = otpCode === '123456' ? '654321' : '123456';
      expect(verifyOtpCodeConstantTime(email, wrongCode, storedReset!.otpHash)).toBe(false);
      expect(await incrementInvestorPasswordResetAttempts(email)).toBe(1);

      // Step 2: Correct OTP verifies and issues single-use resetToken while invalidating the OTP
      expect(verifyOtpCodeConstantTime(email, otpCode, storedReset!.otpHash)).toBe(true);
      const rawResetToken = crypto.randomBytes(32).toString('hex');
      const resetTokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
      const issued = await issueInvestorPasswordResetToken(
        email,
        resetTokenHash,
        new Date(Date.now() + 10 * 60 * 1000)
      );
      expect(issued).toBe(true);

      // OTP cannot be verified a second time
      const afterTokenIssue = await findInvestorPasswordReset(email);
      expect(afterTokenIssue?.otpHash).toBe('');
      expect(await issueInvestorPasswordResetToken(email, 'another-hash', new Date(Date.now() + 60_000))).toBe(false);

      // Step 3: Wrong resetToken fails
      const wrongTokenOutcome = await consumeInvestorPasswordResetAndUpdatePassword<TestInvestorUser>({
        email,
        resetTokenHash: crypto.createHash('sha256').update('wrong-token').digest('hex'),
        buildUpdatedInvestor: (current) => withInvestorPassword(current, newPassword)
      });
      expect(wrongTokenOutcome).toEqual({ ok: false, reason: 'invalid_or_expired' });

      // Valid resetToken succeeds, updates password hash, deletes reset entry, and revokes old sessions
      const successOutcome = await consumeInvestorPasswordResetAndUpdatePassword<TestInvestorUser>({
        email,
        resetTokenHash,
        buildUpdatedInvestor: (current) => ({
          ...withInvestorPassword(current, newPassword),
          passwordEscrow: encryptInvestorEscrowPassword(newPassword)
        })
      });
      expect(successOutcome.ok).toBe(true);
      expect(await findInvestorPasswordReset(email)).toBeUndefined();
      expect(await findInvestorBySession(activeSessionTokenHash)).toBeUndefined();

      // Replaying the same resetToken fails (strictly single-use)
      const replayOutcome = await consumeInvestorPasswordResetAndUpdatePassword<TestInvestorUser>({
        email,
        resetTokenHash,
        buildUpdatedInvestor: (current) => withInvestorPassword(current, 'AnotherPass789!')
      });
      expect(replayOutcome).toEqual({ ok: false, reason: 'invalid_or_expired' });

      // Updated investor logs in immediately with new password and old password is rejected
      const updatedInvestor = await findInvestorByEmail<TestInvestorUser>(email);
      expect(updatedInvestor).toBeDefined();
      expect(verifyInvestorPassword(newPassword, updatedInvestor!)).toBe(true);
      expect(verifyInvestorPassword(oldPassword, updatedInvestor!)).toBe(false);
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    }
  }, 20000);

  it('rejects reset token consumption for blocked accounts and expired tokens', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;

    try {
      await initializeUserStore({
        legacyInvestorFile: 'data/__nonexistent_investors_reset2__.json',
        legacyClientFile: 'data/__nonexistent_clients_reset2__.json',
        legacyAdmins: () => []
      });
      await clearUserOtps();

      const email = 'blocked.investor@electromen.bf';
      await createInvestor(buildTestInvestor('inv-reset-blocked', email, '+22670003344', 'bloque', 'InitialPass123!'));

      const otpHash = hashOtpCode(email, '123456');
      await saveInvestorPasswordResetOtp(email, otpHash, new Date(Date.now() + 60_000));
      const tokenHash = crypto.createHash('sha256').update('blocked-token').digest('hex');
      await issueInvestorPasswordResetToken(email, tokenHash, new Date(Date.now() + 60_000));

      const blockedResult = await consumeInvestorPasswordResetAndUpdatePassword<TestInvestorUser>({
        email,
        resetTokenHash: tokenHash,
        buildUpdatedInvestor: (current) => withInvestorPassword(current, 'ShouldNotWork123!')
      });
      expect(blockedResult).toEqual({ ok: false, reason: 'account_unavailable' });

      // Expired reset token is rejected
      const activeEmail = 'expired.token@electromen.bf';
      await createInvestor(
        buildTestInvestor('inv-reset-expired', activeEmail, '+22670005566', 'approuve', 'InitialPass123!')
      );
      await saveInvestorPasswordResetOtp(activeEmail, hashOtpCode(activeEmail, '654321'), new Date(Date.now() + 60_000));
      const expiredTokenHash = crypto.createHash('sha256').update('expired-token').digest('hex');
      await issueInvestorPasswordResetToken(activeEmail, expiredTokenHash, new Date(Date.now() - 1000));

      const expiredResult = await consumeInvestorPasswordResetAndUpdatePassword<TestInvestorUser>({
        email: activeEmail,
        resetTokenHash: expiredTokenHash,
        buildUpdatedInvestor: (current) => withInvestorPassword(current, 'ShouldNotWork123!')
      });
      expect(expiredResult).toEqual({ ok: false, reason: 'invalid_or_expired' });
      await deleteInvestorPasswordReset(activeEmail);
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    }
  });

  it('uses Brevo HTTP v3 API exclusively with exact sender and propagates exact Brevo errors', async () => {
    const envKeys = ['BREVO_API_KEY'] as const;
    const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
    const prevFetch = globalThis.fetch;
    const prevConsoleError = console.error;
    const loggedErrors: string[] = [];

    try {
      console.error = (...args: unknown[]) => {
        loggedErrors.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      };

      const missingStatus = getEmailConfigurationStatus({} as NodeJS.ProcessEnv);
      expect(missingStatus.configured).toBe(false);
      expect(missingStatus.missingFields).toEqual(['BREVO_API_KEY']);
      expect(missingStatus.errorMessage).toContain('BREVO_API_KEY');

      const smtpKeyStatus = getEmailConfigurationStatus({
        BREVO_API_KEY: 'xsmtpsib-wrong-key-type'
      } as unknown as NodeJS.ProcessEnv);
      expect(smtpKeyStatus.configured).toBe(false);
      expect(smtpKeyStatus.incomplete).toBe(true);
      expect(smtpKeyStatus.errorMessage).toContain('xkeysib-');

      const validBrevoStatus = getEmailConfigurationStatus({
        BREVO_API_KEY: '"xkeysib-test-token"'
      } as unknown as NodeJS.ProcessEnv);
      expect(validBrevoStatus).toMatchObject({
        configured: true,
        incomplete: false,
        provider: 'brevo',
        missingFields: []
      });

      delete process.env.BREVO_API_KEY;
      expect(isEmailDeliveryConfigured()).toBe(false);
      await expect(
        sendInvestorPasswordResetOtpEmail({
          to: 'inv@electromen.bf',
          recipientName: 'Aminata',
          code: '482910',
          expiresMinutes: 10
        })
      ).rejects.toBeInstanceOf(EmailDeliveryNotConfiguredError);

      const missingKeyOutcome = await trySendTransactionalEmail('test-missing-key', () =>
        sendClientVerificationOtpEmail({
          to: 'client@electromen.bf',
          recipientName: 'Koffi',
          code: '654321'
        })
      );
      expect(missingKeyOutcome.sent).toBe(false);
      expect(missingKeyOutcome.warning).toContain('BREVO_API_KEY');

      process.env.BREVO_API_KEY = '"xkeysib-test-token"';
      expect(isEmailDeliveryConfigured()).toBe(true);

      const calls: Array<{ url: string; method?: string; headers: Record<string, string>; body: string }> = [];
      globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({
          url: String(url),
          method: init?.method,
          headers: (init?.headers || {}) as Record<string, string>,
          body: String(init?.body || '')
        });
        return new Response(JSON.stringify({ messageId: '<brevo-123@relay>' }), { status: 201 });
      }) as typeof fetch;

      await sendInvestorPasswordResetOtpEmail({
        to: 'inv@electromen.bf',
        recipientName: 'Aminata <script>alert(1)</script>',
        code: '739104',
        expiresMinutes: 10
      });
      await sendAccountWelcomeEmail({
        to: 'investor@electromen.bf',
        recipientName: 'Aminata {{test}} <img src=x onerror=alert(1)>',
        accountKind: 'investor',
        phone: '+226 65 48 47 38'
      });
      await sendOrderConfirmationEmail({
        to: 'client@electromen.bf',
        customerName: 'Moussa',
        reference: 'PAN-102030',
        itemsSummary: 'Oscilloscope numérique 100MHz',
        quantity: 2,
        amountFcfa: 250000,
        domainLabel: 'Boutique Électronique'
      });
      await sendPasswordChangedNotificationEmail({
        to: 'inv@electromen.bf',
        recipientName: 'Salif',
        methodLabel: 'Réinitialisation par code OTP'
      });
      await sendOrderStatusUpdateEmail({
        to: 'client@electromen.bf',
        customerName: 'Moussa',
        reference: 'PAN-102030',
        articleTitle: 'Oscilloscope numérique 100MHz',
        statusLabel: 'Traitée / Finalisée',
        adminNote: 'Disponible en boutique'
      });

      expect(calls).toHaveLength(5);
      for (const call of calls) {
        expect(call.url).toBe(BREVO_API_URL);
        expect(call.url).toBe('https://api.brevo.com/v3/smtp/email');
        expect(call.method).toBe('POST');
        expect(call.headers).toMatchObject({
          'api-key': 'xkeysib-test-token',
          'Content-Type': 'application/json',
          Accept: 'application/json'
        });
        const payload = JSON.parse(call.body) as {
          sender: { name: string; email: string };
          to: Array<{ email: string; name?: string }>;
          subject: string;
          htmlContent: string;
          textContent: string;
        };
        expect(payload.sender).toEqual(BREVO_SENDER);
        expect(payload.sender).toEqual({
          name: 'ELECTRO-MEN',
          email: 'franckkabore0121@gmail.com'
        });
        expect(payload.htmlContent).toContain('ELECTRO-MEN');
        expect(payload.htmlContent).toContain(`src="${ELECTROMEN_EMAIL_LOGO_URL}"`);
        expect(payload.htmlContent).toContain('#d4af37');
        expect(payload.htmlContent).toContain('background-color:#ffffff;color:#111111');
        expect(payload.htmlContent).not.toMatch(/#(?:1e293b|0f172a|334155|475569|64748b|cbd5e1|e2e8f0|f8fafc)/i);
        expect(payload.htmlContent).not.toContain('<script>');
        expect(payload.htmlContent).not.toContain('<img src=x');
        expect(payload.htmlContent).not.toMatch(/\{\{[^}]*\}\}/);
        expect(payload.textContent).not.toMatch(/\{\{[^}]*\}\}/);
      }

      const otpPayload = JSON.parse(calls[0].body) as { htmlContent: string; textContent: string };
      expect(otpPayload.htmlContent).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(otpPayload.htmlContent).toContain('739104');
      expect(otpPayload.htmlContent).toContain('border:2px solid #d4af37');
      expect(otpPayload.textContent).toContain('739104');

      const investorWelcomePayload = JSON.parse(calls[1].body) as { htmlContent: string; textContent: string };
      expect(investorWelcomePayload.htmlContent).toContain('color:#000000;font-weight:700');
      expect(investorWelcomePayload.htmlContent).toContain('color:#111111');
      expect(investorWelcomePayload.htmlContent).toContain('&lt;img src=x onerror=alert(1)&gt;');

      // Exact Brevo HTTP 401 error message returned and logged without exposing API key
      loggedErrors.length = 0;
      globalThis.fetch = (async () => {
        return new Response(JSON.stringify({ code: 'unauthorized', message: 'Key not found xkeysib-test-token' }), {
          status: 401
        });
      }) as typeof fetch;

      await expect(
        sendInvestorPasswordResetOtpEmail({
          to: 'inv@electromen.bf',
          recipientName: 'Aminata',
          code: '739104',
          expiresMinutes: 10
        })
      ).rejects.toThrow(/Erreur Brevo \(401\) : Key not found \[REDACTED\] \(unauthorized\)/);
      expect(loggedErrors.some((entry) => entry.includes('Key not found') && !entry.includes('xkeysib-test-token'))).toBe(true);

      // Exact Brevo HTTP 400 error returned via trySendTransactionalEmail warning
      globalThis.fetch = (async () => {
        return new Response(JSON.stringify({ code: 'invalid_parameter', message: 'sender email is invalid' }), {
          status: 400
        });
      }) as typeof fetch;

      const failedOutcome = await trySendTransactionalEmail('test-brevo-400', () =>
        sendClientVerificationOtpEmail({
          to: 'client@electromen.bf',
          recipientName: 'Koffi',
          code: '123456'
        })
      );
      expect(failedOutcome.sent).toBe(false);
      expect(failedOutcome.warning).toContain('Erreur Brevo (400) : sender email is invalid (invalid_parameter)');

      // Background dispatch returns synchronously and executes Brevo call cleanly
      let delayedCompleted = false;
      globalThis.fetch = (async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
        delayedCompleted = true;
        return new Response(JSON.stringify({ messageId: 'bg-ok' }), { status: 201 });
      }) as typeof fetch;

      const dispatched = dispatchTransactionalEmailInBackground('test-bg', () =>
        sendAccountWelcomeEmail({
          to: 'client@electromen.bf',
          recipientName: 'Background',
          accountKind: 'client'
        })
      );
      expect(dispatched).toBe(true);
      expect(delayedCompleted).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(delayedCompleted).toBe(true);
    } finally {
      console.error = prevConsoleError;
      globalThis.fetch = prevFetch;
      for (const k of envKeys) {
        if (savedEnv[k] !== undefined) process.env[k] = savedEnv[k];
        else delete process.env[k];
      }
    }
  });
});

describe('investment contract clauses and PDF export', () => {
  it('validates mandatory clauses and computes normalized SHA-256 digests', () => {
    expect(hasValidOperationClause(null, null)).toBe(false);
    expect(hasValidOperationClause({ contractClauseText: '   ', contractClausePdfUrl: '' })).toBe(false);
    expect(
      hasValidOperationClause({
        contractClauseText: 'Article 1 - Objet du financement participatif.',
        contractClausePdfUrl: ''
      })
    ).toBe(true);
    expect(
      hasValidOperationClause({
        contractClauseText: '',
        contractClausePdfUrl: '/uploads/clause-officielle.pdf'
      })
    ).toBe(true);

    const digestA = computeOperationClauseDigest({
      id: 'op-42',
      contractClauseText: 'Article 1\r\nEngagement investisseur.',
      contractClausePdfUrl: ''
    });
    const digestB = computeOperationClauseDigest({
      id: 'op-42',
      contractClauseText: '  Article 1\nEngagement investisseur.  ',
      contractClausePdfUrl: ''
    });
    const digestChanged = computeOperationClauseDigest({
      id: 'op-42',
      contractClauseText: 'Article 1\nEngagement modifié.',
      contractClausePdfUrl: ''
    });

    expect(digestA).toMatch(/^[a-f0-9]{64}$/);
    expect(digestA).toBe(digestB);
    expect(digestChanged).not.toBe(digestA);
  });

  it('generates a readable A4 PDF blob containing the clause text', async () => {
    const blob = generateClausePdfBlob({
      operationTitle: 'Extension Unité Solaire',
      offerTitle: 'Parts Ordinaires',
      category: 'Électrotechnique',
      sharePrice: 50000,
      investorName: 'Aminata Ouédraogo',
      clauseText: 'Article 1 : Les fonds sont affectés au développement des kits solaires.\nArticle 2 : Répartition semestrielle.'
    });

    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBeGreaterThan(400);
    const content = await blob.text();
    expect(content.startsWith('%PDF-1.4')).toBe(true);
    expect(content).toContain('%%EOF');
    expect(content).toContain('Extension Unit');
  });
});

describe('HTTP password-reset OTP continuous session flow', () => {
  it('consumes OTP once, opens an authenticated session on confirm, revokes prior sessions, and blocks OTP/token replay', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevFetch = globalThis.fetch;
    delete process.env.DATABASE_URL;
    process.env.BREVO_API_KEY = 'xkeysib-test-token';

    await initializeUserStore({
      legacyInvestorFile: 'data/__nonexistent_investors_http_reset__.json',
      legacyClientFile: 'data/__nonexistent_clients_http_reset__.json',
      legacyAdmins: () => []
    });
    await clearUserOtps();

    const email = 'continuous.reset@electromen.bf';
    const oldPassword = 'OldContinuousPass123!';
    const newPassword = 'NewContinuousPass456!';
    const investor = buildTestInvestor('inv-http-reset-1', email, '+22670007788', 'approuve', oldPassword);
    await createInvestor(investor);

    const oldRawToken = 'old-raw-investor-token-for-revocation-test';
    const oldTokenHash = crypto.createHash('sha256').update(oldRawToken).digest('hex');
    await createInvestorSession(oldTokenHash, investor.id, new Date(Date.now() + 3600_000));

    let capturedOtpCode = '';
    const originalFetch = prevFetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url) === 'https://api.brevo.com/v3/smtp/email') {
        const body = JSON.parse(String(init?.body || '{}')) as { textContent?: string };
        const match = body.textContent?.match(/\b(\d{6})\b/);
        capturedOtpCode = match?.[1] || '';
        return new Response(JSON.stringify({ messageId: '<otp-msg-1>' }), { status: 201 });
      }
      return originalFetch(url, init);
    }) as typeof fetch;

    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const reqRes = await originalFetch(`${baseUrl}/api/investor/password-reset/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.41'
        },
        body: JSON.stringify({ email })
      });
      expect(reqRes.status).toBe(200);
      expect(capturedOtpCode).toMatch(/^\d{6}$/);

      // Step 2: verify-otp returns single-use resetToken and consumes OTP immediately
      const verifyRes = await originalFetch(`${baseUrl}/api/investor/password-reset/verify-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.41'
        },
        body: JSON.stringify({ email, code: capturedOtpCode })
      });
      expect(verifyRes.status).toBe(200);
      const verifyData = (await verifyRes.json()) as { success: boolean; resetToken?: string };
      expect(verifyData.success).toBe(true);
      expect(verifyData.resetToken).toMatch(/^[a-f0-9]{64}$/);

      // Replaying the same OTP fails immediately
      const replayOtpRes = await originalFetch(`${baseUrl}/api/investor/password-reset/verify-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.41'
        },
        body: JSON.stringify({ email, code: capturedOtpCode })
      });
      expect(replayOtpRes.status).toBe(400);

      // Step 3: confirm consumes resetToken, revokes old session, and issues a fresh session cookie
      const confirmRes = await originalFetch(`${baseUrl}/api/investor/password-reset/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.41'
        },
        body: JSON.stringify({
          email,
          resetToken: verifyData.resetToken,
          newPassword,
          confirmPassword: newPassword
        })
      });
      expect(confirmRes.status).toBe(200);
      const confirmData = (await confirmRes.json()) as {
        success: boolean;
        authenticated?: boolean;
        investor?: { id: string; email: string };
      };
      expect(confirmData.success).toBe(true);
      expect(confirmData.authenticated).toBe(true);
      expect(confirmData.investor?.email).toBe(email);

      const setCookies = typeof confirmRes.headers.getSetCookie === 'function'
        ? confirmRes.headers.getSetCookie()
        : [confirmRes.headers.get('set-cookie') || ''];
      const rawSessionCookie = setCookies.find((c) => c.includes('electromen_investor_session='));
      expect(rawSessionCookie).toBeTruthy();
      const cookiePair = rawSessionCookie!.split(';')[0];

      // New session cookie immediately authenticates /api/investor/me without logging in or re-entering OTP
      const meRes = await originalFetch(`${baseUrl}/api/investor/me`, {
        headers: { Cookie: cookiePair }
      });
      expect(meRes.status).toBe(200);
      const meData = (await meRes.json()) as { success: boolean; investor?: { email: string } };
      expect(meData.success).toBe(true);
      expect(meData.investor?.email).toBe(email);

      // Old session was revoked
      const oldMeRes = await originalFetch(`${baseUrl}/api/investor/me`, {
        headers: { Cookie: `electromen_investor_session=${oldRawToken}` }
      });
      expect(oldMeRes.status).toBe(401);

      // Replaying resetToken fails
      const replayConfirmRes = await originalFetch(`${baseUrl}/api/investor/password-reset/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.41'
        },
        body: JSON.stringify({
          email,
          resetToken: verifyData.resetToken,
          newPassword: 'AnotherPassword789!',
          confirmPassword: 'AnotherPassword789!'
        })
      });
      expect(replayConfirmRes.status).toBe(400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      globalThis.fetch = prevFetch;
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
      else delete process.env.BREVO_API_KEY;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    }
  });
});


