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
  createUser,
  createUserSession,
  deleteInvestorPasswordReset,
  findInvestorByEmail,
  findInvestorBySession,
  findInvestorPasswordReset,
  incrementInvestorPasswordResetAttempts,
  initializeUserStore,
  issueInvestorPasswordResetToken,
  saveInvestorPasswordResetOtp
} from './investorStore.ts';
import {
  initializeApplicationStore,
  writeApplicationData
} from './applicationStore.ts';
import { generateSecureOtpCode, hashOtpCode, verifyOtpCodeConstantTime } from './security.ts';
import {
  BREVO_API_URL,
  BREVO_SENDER,
  dispatchTransactionalEmailInBackground,
  ELECTROMEN_EMAIL_LOGO_URL,
  EmailDeliveryError,
  EmailDeliveryNotConfiguredError,
  flushPendingEmailNotifications,
  getEmailConfigurationStatus,
  getLastEmailDeliveryDiagnostic,
  isEmailDeliveryConfigured,
  resetLastEmailDeliveryDiagnostic,
  sendAccountWelcomeEmail,
  sendClientVerificationOtpEmail,
  sendEmailsInControlledBatches,
  sendFundOperationStatusEmail,
  sendInvestorAnnouncementOrTermsEmail,
  sendInvestorOfferNotificationEmail,
  sendInvestorPasswordResetOtpEmail,
  sendInvestorProfitDistributionEmail,
  sendInvestorStatusUpdateEmail,
  sendInvestorWalletAdjustmentEmail,
  sendOrderConfirmationEmail,
  sendOrderStatusUpdateEmail,
  sendPasswordChangedNotificationEmail,
  trySendTransactionalEmail
} from './emailService.ts';
import app, { computeOperationClauseDigest, ensureServerInitialized, hasValidOperationClause } from '../server.ts';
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

    await ensureServerInitialized();
    await initializeUserStore({
      legacyInvestorFile: 'data/__nonexistent_investors_http_reset__.json',
      legacyClientFile: 'data/__nonexistent_clients_http_reset__.json',
      legacyAdmins: () => []
    });
    await clearUserOtps();

    const email = 'continuous.reset@electromen.bf';
    const oldPassword = 'OldContinuousPass123!';
    const newPassword = 'B0bo#M7k!9Z2';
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

describe('investor notification templates and controlled batch delivery', () => {
  it('renders mobile-responsive gold/black/white investor templates with official logo, zero blue, CTA button, and XSS escaping', async () => {
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevFetch = globalThis.fetch;
    process.env.BREVO_API_KEY = 'xkeysib-test-templates';

    const sentPayloads: Array<{ to: Array<{ email: string }>; subject: string; htmlContent: string; textContent: string }> = [];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      sentPayloads.push(JSON.parse(String(init?.body || '{}')));
      return new Response(JSON.stringify({ messageId: '<notif-test>' }), { status: 201 });
    }) as typeof fetch;

    try {
      await sendInvestorProfitDistributionEmail({
        to: 'investor.one@electromen.bf',
        investorName: '<script>alert(1)</script>Koffi',
        amountFcfa: 75000,
        operationTitle: 'Atelier Solaire',
        sector: 'Électrotechnique',
        period: 'T2 2026',
        distributedAt: '11/12/2026 10:00',
        newWalletBalance: 225000,
        totalDividendsEarned: 150000,
        notes: 'Versement <b>trimestriel</b>'
      });

      await sendInvestorOfferNotificationEmail({
        to: 'investor.one@electromen.bf',
        investorName: 'Koffi',
        eventKind: 'published',
        operationTitle: 'Stock Onduleurs PRO',
        sector: 'Électronique',
        sharePrice: 50000,
        yieldRate: '18%',
        duration: '12 Mois',
        offerStatusLabel: 'Ouvert',
        summaryNote: 'Nouvelle opération ouverte.'
      });

      await sendInvestorAnnouncementOrTermsEmail({
        to: 'investor.one@electromen.bf',
        investorName: 'Koffi',
        category: 'conditions_generales',
        title: 'Mise à jour CGU <img src=x onerror=alert(2)>',
        message: 'Article 1 : Nouvelles modalités.\nArticle 2 : Délai de traitement.',
        publishedBy: 'Direction'
      });

      await sendInvestorWalletAdjustmentEmail({
        to: 'investor.one@electromen.bf',
        investorName: 'Koffi',
        deltaFcfa: 25000,
        newWalletBalance: 250000,
        reason: 'Régularisation',
        adjustedAt: '11/12/2026 11:00'
      });

      await sendFundOperationStatusEmail({
        to: 'investor.one@electromen.bf',
        investorName: 'Koffi',
        reference: 'REQ-888',
        operationType: 'retrait',
        amountFcfa: 30000,
        approved: false,
        statusLabel: 'En cours de traitement'
      });

      await sendInvestorStatusUpdateEmail({
        to: 'franckjumeau29@gmail.com',
        investorName: 'Franck',
        statusLabel: 'Approuvé',
        reason: 'Compte formellement approuvé et validé par l’administrateur.'
      });

      expect(sentPayloads).toHaveLength(6);

      for (const payload of sentPayloads) {
        expect(payload.htmlContent).toContain(ELECTROMEN_EMAIL_LOGO_URL);
        expect(payload.htmlContent).not.toContain('font-size:20px;font-weight:800">E</div>');
        expect(payload.htmlContent).toContain('background-color:#ffffff;color:#111111;');
        expect(payload.htmlContent).toContain('<meta name="color-scheme" content="light only">');
        expect(payload.htmlContent).toContain('<meta name="supported-color-schemes" content="light only">');
        expect(payload.htmlContent).toContain('color-scheme:light only;supported-color-schemes:light only;');
        expect(payload.htmlContent).toContain('#d4af37');
        expect(payload.htmlContent).toContain('@media only screen and (max-width:600px)');
        expect(payload.htmlContent).toContain('.em-cta-btn');
        expect(payload.htmlContent).toContain('Accéder à mon espace investisseur');
        // Entire email must remain black on pure white (never dark #111111 / #000000 backgrounds)
        expect(payload.htmlContent).not.toMatch(/background-color:#(?:111111|000000|0f172a|1e293b)/i);
        // No blue colors anywhere in template
        expect(payload.htmlContent).not.toMatch(/#(?:0000ff|1d4ed8|2563eb|3b82f6|0284c7|0ea5e9|1e40af|1e3a8a)\b/i);
        // XSS escaped cleanly
        expect(payload.htmlContent).not.toContain('<script>');
        expect(payload.htmlContent).not.toContain('<img src=x');
      }

      expect(sentPayloads[0].htmlContent).toContain('+75');
      expect(sentPayloads[0].htmlContent).toContain('225');
      expect(sentPayloads[0].htmlContent).toContain('150');
      expect(sentPayloads[0].htmlContent).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(sentPayloads[2].htmlContent).toContain('&lt;img src=x onerror=alert(2)&gt;');
      expect(sentPayloads[4].htmlContent).toContain('En cours de traitement');
      expect(sentPayloads[5].htmlContent).toContain('Situation du compte');
      expect(sentPayloads[5].htmlContent).toContain('bgcolor="#ffffff"');
      expect(sentPayloads[5].htmlContent).toContain('color:#000000;font-weight:700');
    } finally {
      globalThis.fetch = prevFetch;
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
      else delete process.env.BREVO_API_KEY;
    }
  });

  it('sends controlled batches and isolates partial recipient errors cleanly', async () => {
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevFetch = globalThis.fetch;
    const prevConsoleError = console.error;
    process.env.BREVO_API_KEY = 'xkeysib-test-batch';
    console.error = () => {};

    const deliveredTo: string[] = [];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as { to: Array<{ email: string }> };
      const email = body.to[0]?.email || '';
      if (email === 'bad.recipient@electromen.bf') {
        return new Response(JSON.stringify({ code: 'invalid_parameter', message: 'rejected address' }), { status: 400 });
      }
      deliveredTo.push(email);
      return new Response(JSON.stringify({ messageId: `<ok-${email}>` }), { status: 201 });
    }) as typeof fetch;

    try {
      const recipients = [
        { email: 'inv1@electromen.bf', name: 'Inv 1' },
        { email: 'bad.recipient@electromen.bf', name: 'Bad' },
        { email: 'inv2@electromen.bf', name: 'Inv 2' },
        { email: 'inv3@electromen.bf', name: 'Inv 3' }
      ];

      const result = await sendEmailsInControlledBatches(
        'test-batch-isolation',
        recipients,
        (r) =>
          sendInvestorOfferNotificationEmail({
            to: r.email,
            investorName: r.name,
            eventKind: 'updated',
            operationTitle: 'Opération Test',
            offerStatusLabel: 'Ouvert'
          }),
        { batchSize: 2 }
      );

      expect(result.total).toBe(4);
      expect(result.sentCount).toBe(3);
      expect(result.failedCount).toBe(1);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].email).toBe('bad.recipient@electromen.bf');
      expect(deliveredTo).toEqual(['inv1@electromen.bf', 'inv2@electromen.bf', 'inv3@electromen.bf']);
    } finally {
      console.error = prevConsoleError;
      globalThis.fetch = prevFetch;
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
      else delete process.env.BREVO_API_KEY;
    }
  });
});

describe('HTTP admin action triggers for automatic investor Brevo emails', () => {
  it('enforces admin auth and sends Brevo notifications on profit sharing, offer lifecycle, fund confirmation, and official announcements', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevFetch = globalThis.fetch;
    delete process.env.DATABASE_URL;
    process.env.BREVO_API_KEY = 'xkeysib-test-admin-triggers';

    await ensureServerInitialized();
    await initializeUserStore({
      legacyInvestorFile: 'data/__nonexistent_investors_notif_triggers__.json',
      legacyClientFile: 'data/__nonexistent_clients_notif_triggers__.json',
      legacyAdmins: () => []
    });
    await initializeApplicationStore('data/__nonexistent_app_store_notif_triggers__', {});

    // Seed clean admin session
    const adminId = 'admin-notif-test-1';
    const adminUser: StoredUser & { name: string } = {
      id: adminId,
      email: 'superadmin.notif@electromen.bf',
      phone: '+22656283526',
      name: 'Super Admin Test',
      role: 'admin_principal'
    };
    await createUser(adminUser);
    const rawAdminToken = 'admin-session-token-notif-test';
    const adminTokenHash = crypto.createHash('sha256').update(rawAdminToken).digest('hex');
    await createUserSession(adminTokenHash, adminId, new Date(Date.now() + 3600_000));
    const adminCookie = `electromen_admin_session=${rawAdminToken}`;

    type ExtraTestInvestor = TestInvestorUser & {
      firstName?: string;
      lastName?: string;
      name?: string;
      walletBalance?: number;
      dividendsEarned?: number;
      sharesCount?: number;
      totalInvested?: number;
      shareAllocations?: Array<{
        sector: string;
        operationId: string;
        operationTitle: string;
        shares: number;
        amount: number;
      }>;
    };

    // Seed two investors: 1 active approved + 1 pending registered + 1 blocked (should never receive announcements or offers)
    await createInvestor(
      withInvestorPassword<ExtraTestInvestor>(
        {
          id: 'inv-active-notif-1',
          email: 'active.investor@electromen.bf',
          firstName: 'Salif',
          lastName: 'Kaboré',
          name: 'Salif Kaboré',
          phone: '+22670112233',
          status: 'approuve',
          role: 'investor',
          walletBalance: 100000,
          dividendsEarned: 20000,
          sharesCount: 2,
          totalInvested: 100000,
          shareAllocations: [
            {
              sector: 'Électronique',
              operationId: 'op-notif-1',
              operationTitle: 'Lot Onduleurs 2026',
              shares: 2,
              amount: 100000
            }
          ]
        },
        'InvestorPass123!'
      )
    );
    await createInvestor(
      withInvestorPassword<ExtraTestInvestor>(
        {
          id: 'inv-pending-notif-2',
          email: 'pending.investor@electromen.bf',
          firstName: 'Awa',
          lastName: 'Traoré',
          name: 'Awa Traoré',
          phone: '+22670445566',
          status: 'en_attente',
          role: 'investor',
          walletBalance: 0,
          dividendsEarned: 0
        },
        'InvestorPass123!'
      )
    );
    await createInvestor(
      withInvestorPassword<ExtraTestInvestor>(
        {
          id: 'inv-blocked-notif-3',
          email: 'blocked.investor@electromen.bf',
          firstName: 'Bloqué',
          lastName: 'Test',
          name: 'Bloqué Test',
          phone: '+22670998877',
          status: 'bloque',
          role: 'investor'
        },
        'InvestorPass123!'
      )
    );

    await writeApplicationData('operations', [
      {
        id: 'op-notif-1',
        ref: 'OP-NOTIF-1',
        title: 'Lot Onduleurs 2026',
        sector: 'Électronique',
        category: 'Électronique',
        yield: '18%',
        duration: '12 Mois',
        sharePrice: 50000,
        availableShares: 20,
        subscribedShares: 2,
        offerStatus: 'Ouvert',
        isPublished: true,
        contractClauseText: 'Clause contractuelle Lot Onduleurs 2026.'
      }
    ]);
    await writeApplicationData('fund-requests', [
      {
        id: 'fr-notif-1',
        investorId: 'inv-active-notif-1',
        investorName: 'Salif Kaboré',
        investorEmail: 'active.investor@electromen.bf',
        investorPhone: '+22670112233',
        type: 'retrait',
        amount: 25000,
        paymentMethod: 'Orange Money',
        status: 'En attente',
        reference: 'RET-NOTIF-1',
        createdAt: new Date().toISOString()
      }
    ]);
    await writeApplicationData('subscriptions', []);
    await writeApplicationData('profit-distributions', []);
    await writeApplicationData('wallet-transactions', []);
    await writeApplicationData('investor-messages', []);

    const sentEmails: Array<{ to: string; subject: string; htmlContent: string }> = [];
    const originalFetch = prevFetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url) === BREVO_API_URL) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          sender?: { name: string; email: string };
          to: Array<{ email: string }>;
          subject: string;
          htmlContent: string;
        };
        expect(body.sender).toEqual(BREVO_SENDER);
        sentEmails.push({
          to: body.to[0]?.email || '',
          subject: body.subject,
          htmlContent: body.htmlContent
        });
        return new Response(JSON.stringify({ messageId: `<msg-${sentEmails.length}>` }), { status: 201 });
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
      // Unauthenticated call to /api/admin/announcements is blocked
      const unauthRes = await originalFetch(`${baseUrl}/api/admin/announcements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          category: 'annonce',
          title: 'Test non autorisé',
          message: 'Ce message ne doit pas passer.'
        })
      });
      expect(unauthRes.status).toBe(401);

      // 1. Profit distribution triggers email to active investor with new wallet balance and cumulative dividends
      const distRes = await originalFetch(`${baseUrl}/api/admin/profits/distribute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.71'
        },
        body: JSON.stringify({
          sector: 'Électronique',
          operationId: 'op-notif-1',
          investorsAmount: 40000,
          companyAmount: 10000,
          period: 'T3 2026',
          notes: 'Distribution officielle T3'
        })
      });
      expect(distRes.status).toBe(200);
      await flushPendingEmailNotifications();
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].to).toBe('active.investor@electromen.bf');
      expect(sentEmails[0].subject).toContain('Bénéfices crédités');
      expect(sentEmails[0].htmlContent).toContain('140');
      expect(sentEmails[0].htmlContent).toContain('60');

      // 2. Fund request processing + confirmation sends targeted emails
      sentEmails.length = 0;
      const procRes = await originalFetch(`${baseUrl}/api/admin/fund-requests/fr-notif-1/processing`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.71'
        }
      });
      expect(procRes.status).toBe(200);
      await flushPendingEmailNotifications();
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].subject).toContain('En cours de traitement');

      sentEmails.length = 0;
      const confirmRes = await originalFetch(`${baseUrl}/api/admin/fund-requests/fr-notif-1/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.71'
        }
      });
      expect(confirmRes.status).toBe(200);
      await flushPendingEmailNotifications();
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].subject).toContain('Confirmé');
      expect(sentEmails[0].htmlContent).toContain('115');

      // 3. Closing an operation notifies ONLY active approved investors (not pending or blocked)
      sentEmails.length = 0;
      const closeOpRes = await originalFetch(`${baseUrl}/api/admin/operations/op-notif-1/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.71'
        },
        body: JSON.stringify({ offerStatus: 'Fermé' })
      });
      expect(closeOpRes.status).toBe(200);
      await flushPendingEmailNotifications();
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].to).toBe('active.investor@electromen.bf');
      expect(sentEmails[0].subject).toContain('Clôture');

      // 4. Official announcement / terms update notifies all registered non-blocked investors (active + pending, not blocked)
      sentEmails.length = 0;
      const annRes = await originalFetch(`${baseUrl}/api/admin/announcements`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.71'
        },
        body: JSON.stringify({
          category: 'clauses_investisseurs',
          title: 'Nouvelle clause 2026',
          message: 'Les clauses investisseurs ont été actualisées pour le second semestre.'
        })
      });
      expect(annRes.status).toBe(201);
      const annData = (await annRes.json()) as { recipientCount?: number };
      expect(annData.recipientCount).toBe(2);
      await flushPendingEmailNotifications();
      expect(sentEmails.map((e) => e.to).sort()).toEqual([
        'active.investor@electromen.bf',
        'pending.investor@electromen.bf'
      ]);
      expect(sentEmails[0].subject).toContain('Modification des Clauses Investisseurs');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      globalThis.fetch = prevFetch;
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
      else delete process.env.BREVO_API_KEY;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    }
  });

  it('keeps visitor reset errors safe while exposing structured diagnostics to Admin only', async () => {
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevSenderEmail = process.env.BREVO_SENDER_EMAIL;
    const prevDbUrl = process.env.DATABASE_URL;
    const prevFetch = globalThis.fetch;
    delete process.env.DATABASE_URL;
    delete process.env.BREVO_API_KEY;
    delete process.env.BREVO_SENDER_EMAIL;
    resetLastEmailDeliveryDiagnostic();

    const invalidSenderStatus = getEmailConfigurationStatus({
      BREVO_API_KEY: 'xkeysib-test-token',
      BREVO_SENDER_EMAIL: 'not-an-email'
    } as unknown as NodeJS.ProcessEnv);
    expect(invalidSenderStatus.configured).toBe(false);
    expect(invalidSenderStatus.code).toBe('EMAIL_SENDER_INVALID');
    expect(invalidSenderStatus.missingFields).toEqual(['BREVO_SENDER_EMAIL']);

    const validSenderStatus = getEmailConfigurationStatus({
      BREVO_API_KEY: 'xkeysib-test-token',
      BREVO_SENDER_EMAIL: 'no-reply@electromen.bf'
    } as unknown as NodeJS.ProcessEnv);
    expect(validSenderStatus.configured).toBe(true);
    expect(validSenderStatus.senderEmail).toBe('no-reply@electromen.bf');
    expect(validSenderStatus.senderSource).toBe('env');

    await initializeUserStore({
      legacyInvestorFile: 'data/__nonexistent_inv_diag__.json',
      legacyClientFile: 'data/__nonexistent_cli_diag__.json',
      legacyAdmins: () => []
    });
    const diagEmail = 'diag.investor@electromen.bf';
    await createInvestor(buildTestInvestor('inv-diag-1', diagEmail, '+22670112233', 'approuve', 'StrongPass123!'));
    const adminToken = 'diag-admin-raw-session-token';
    const adminHash = crypto.createHash('sha256').update(adminToken).digest('hex');
    await createUser({
      id: 'adm-diag-1',
      role: 'admin_principal',
      email: 'admin.diag@electromen.bf',
      phone: '+22670000000',
      name: 'Admin Diag',
      status: 'actif'
    } as StoredUser);
    await createUserSession(adminHash, 'adm-diag-1', new Date(Date.now() + 3600_000));

    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1) Missing BREVO_API_KEY returns safe 503 to visitor (does not leak env var name)
      const unconfiguredRes = await prevFetch(`${baseUrl}/api/investor/password-reset/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.88'
        },
        body: JSON.stringify({ email: diagEmail })
      });
      expect(unconfiguredRes.status).toBe(503);
      const unconfiguredBody = (await unconfiguredRes.json()) as { code?: string; error?: string };
      expect(unconfiguredBody.code).toBe('EMAIL_SERVICE_UNAVAILABLE');
      expect(unconfiguredBody.error || '').not.toContain('BREVO_API_KEY');
      expect(unconfiguredBody.error || '').not.toContain('xkeysib');

      // 2) Unauthenticated /api/admin/email-status is rejected with 401
      const unauthAdminRes = await prevFetch(`${baseUrl}/api/admin/email-status`, {
        headers: { Origin: baseUrl, 'X-Forwarded-For': '198.51.100.88' }
      });
      expect(unauthAdminRes.status).toBe(401);

      // 3) Authenticated Admin sees exact configuration error without secrets
      const authAdminRes = await prevFetch(`${baseUrl}/api/admin/email-status`, {
        headers: {
          Origin: baseUrl,
          Authorization: `Bearer ${adminToken}`,
          'X-Forwarded-For': '198.51.100.88'
        }
      });
      expect(authAdminRes.status).toBe(200);
      const authAdminBody = (await authAdminRes.json()) as {
        success: boolean;
        emailStatus: { configured: boolean; code: string; missingFields: string[] };
      };
      expect(authAdminBody.success).toBe(true);
      expect(authAdminBody.emailStatus.configured).toBe(false);
      expect(authAdminBody.emailStatus.code).toBe('EMAIL_NOT_CONFIGURED');
      expect(authAdminBody.emailStatus.missingFields).toEqual(['BREVO_API_KEY']);

      // 4) Brevo 401 auth failure records diagnostic and returns safe 502 to visitor
      process.env.BREVO_API_KEY = 'xkeysib-bad-key';
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ code: 'unauthorized', message: 'Invalid api key xkeysib-bad-key' }), {
          status: 401
        })) as typeof fetch;

      const failedSendRes = await prevFetch(`${baseUrl}/api/investor/password-reset/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': '198.51.100.89'
        },
        body: JSON.stringify({ email: diagEmail })
      });
      expect(failedSendRes.status).toBe(502);
      const failedSendBody = (await failedSendRes.json()) as { code?: string; error?: string };
      expect(failedSendBody.code).toBe('EMAIL_DELIVERY_FAILED');
      expect(failedSendBody.error || '').not.toContain('xkeysib-bad-key');
      expect(failedSendBody.error || '').not.toContain('unauthorized');

      const lastDiag = getLastEmailDeliveryDiagnostic();
      expect(lastDiag?.ok).toBe(false);
      expect(lastDiag?.code).toBe('EMAIL_PROVIDER_AUTH_FAILED');
      expect(lastDiag?.statusCode).toBe(401);
      expect(lastDiag?.message).not.toContain('xkeysib-bad-key');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      globalThis.fetch = prevFetch;
      resetLastEmailDeliveryDiagnostic();
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
      else delete process.env.BREVO_API_KEY;
      if (prevSenderEmail !== undefined) process.env.BREVO_SENDER_EMAIL = prevSenderEmail;
      else delete process.env.BREVO_SENDER_EMAIL;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
    }
  });

  it('rejects non-xkeysib keys, records Brevo messageId, and exposes POST /api/admin/email-test safely', async () => {
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevDbUrl = process.env.DATABASE_URL;
    const prevFetch = globalThis.fetch;

    delete process.env.DATABASE_URL;
    resetLastEmailDeliveryDiagnostic();

    const malformedStatus = getEmailConfigurationStatus({
      BREVO_API_KEY: 'not-a-valid-brevo-key'
    });
    expect(malformedStatus.configured).toBe(false);
    expect(malformedStatus.code).toBe('EMAIL_INVALID_KEY_TYPE');
    expect(malformedStatus.errorMessage).toContain('xkeysib-');

    const { default: app, ensureServerInitialized } = await import('../server.ts');
    await ensureServerInitialized();
    await initializeUserStore({
      legacyInvestorFile: 'data/__nonexistent_inv_email_test__.json',
      legacyClientFile: 'data/__nonexistent_cli_email_test__.json',
      legacyAdmins: () => []
    });

    const adminToken = 'adm-email-test-tok';
    const adminHash = crypto.createHash('sha256').update(adminToken).digest('hex');
    await createUser({
      id: 'adm-email-test-1',
      name: 'Admin Email Test',
      email: 'admin-email-test@electromen.bf',
      phone: '+22670000088',
      role: 'admin_principal',
      status: 'actif'
    } as StoredUser);
    await createUserSession(adminHash, 'adm-email-test-1', new Date(Date.now() + 3600_000));

    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1) Unauthenticated -> 401
      const unauthRes = await prevFetch(`${baseUrl}/api/admin/email-test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '198.51.100.91' },
        body: JSON.stringify({ to: 'dest@electromen.bf' })
      });
      expect(unauthRes.status).toBe(401);

      // 2) Missing BREVO_API_KEY -> 503
      delete process.env.BREVO_API_KEY;
      const missingRes = await prevFetch(`${baseUrl}/api/admin/email-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Authorization: `Bearer ${adminToken}`,
          'X-Forwarded-For': '198.51.100.92'
        },
        body: JSON.stringify({ to: 'dest@electromen.bf' })
      });
      expect(missingRes.status).toBe(503);
      const missingBody = (await missingRes.json()) as { accepted?: boolean; code?: string };
      expect(missingBody.accepted).toBe(false);
      expect(missingBody.code).toBe('EMAIL_NOT_CONFIGURED');

      // 3) Valid Brevo 201 acceptance -> 200 with messageId captured
      process.env.BREVO_API_KEY = 'xkeysib-live-test-key';
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ messageId: '<msg-test-123@smtp-relay.mailin.fr>' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })) as typeof fetch;

      const okRes = await prevFetch(`${baseUrl}/api/admin/email-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Authorization: `Bearer ${adminToken}`,
          'X-Forwarded-For': '198.51.100.93'
        },
        body: JSON.stringify({ to: 'dest@electromen.bf' })
      });
      expect(okRes.status).toBe(200);
      const okBody = (await okRes.json()) as { accepted?: boolean; messageId?: string; statusCode?: number };
      expect(okBody.accepted).toBe(true);
      expect(okBody.statusCode).toBe(201);
      expect(okBody.messageId).toBe('<msg-test-123@smtp-relay.mailin.fr>');

      const lastOkDiag = getLastEmailDeliveryDiagnostic();
      expect(lastOkDiag?.ok).toBe(true);
      expect(lastOkDiag?.context).toBe('admin-diagnostic-test');
      expect(lastOkDiag?.messageId).toBe('<msg-test-123@smtp-relay.mailin.fr>');

      // 4) Brevo 403 rejection -> 502 with exact redacted error
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ code: 'permission_denied', message: 'Sender not verified xkeysib-live-test-key' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' }
        })) as typeof fetch;

      const failRes = await prevFetch(`${baseUrl}/api/admin/email-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Authorization: `Bearer ${adminToken}`,
          'X-Forwarded-For': '198.51.100.94'
        },
        body: JSON.stringify({ to: 'dest@electromen.bf' })
      });
      expect(failRes.status).toBe(502);
      const failBody = (await failRes.json()) as { accepted?: boolean; statusCode?: number; error?: string };
      expect(failBody.accepted).toBe(false);
      expect(failBody.statusCode).toBe(403);
      expect(failBody.error || '').toContain('Sender not verified');
      expect(failBody.error || '').not.toContain('xkeysib-live-test-key');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      globalThis.fetch = prevFetch;
      resetLastEmailDeliveryDiagnostic();
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
      else delete process.env.BREVO_API_KEY;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
    }
  });
});



