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
import nodemailer from 'nodemailer';
import {
  dispatchTransactionalEmailInBackground,
  EmailDeliveryError,
  EmailDeliveryNotConfiguredError,
  getEmailConfigurationStatus,
  isEmailDeliveryConfigured,
  resetSmtpTransporterCache,
  sendAccountWelcomeEmail,
  sendInvestorPasswordResetOtpEmail,
  sendOrderConfirmationEmail,
  sendOrderStatusUpdateEmail,
  sendPasswordChangedNotificationEmail,
  trySendTransactionalEmail
} from './emailService.ts';
import { computeOperationClauseDigest, hasValidOperationClause } from '../server.ts';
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

  it('prioritizes Brevo HTTP API when BREVO_API_KEY is configured and detects incomplete sender configuration', async () => {
    const envKeys = ['BREVO_API_KEY', 'RESEND_API_KEY', 'EMAIL_FROM', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'] as const;
    const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
    const prevFetch = globalThis.fetch;

    try {
      const missingSenderStatus = getEmailConfigurationStatus({
        BREVO_API_KEY: 'xkeysib-test-token'
      } as unknown as NodeJS.ProcessEnv);
      expect(missingSenderStatus.configured).toBe(false);
      expect(missingSenderStatus.incomplete).toBe(true);
      expect(missingSenderStatus.missingFields).toContain('EMAIL_FROM');

      const validBrevoStatus = getEmailConfigurationStatus({
        BREVO_API_KEY: 'xkeysib-test-token',
        EMAIL_FROM: 'ELECTRO-MEN <noreply@electromen.bf>',
        SMTP_HOST: 'smtp-relay.brevo.com',
        SMTP_USER: 'smtp-user@brevo.com',
        SMTP_PASS: 'smtp-pass'
      } as unknown as NodeJS.ProcessEnv);
      expect(validBrevoStatus).toMatchObject({
        configured: true,
        incomplete: false,
        provider: 'brevo',
        missingFields: []
      });

      process.env.BREVO_API_KEY = '"xkeysib-test-token"';
      process.env.EMAIL_FROM = '"ELECTRO-MEN <noreply@electromen.bf>"';
      process.env.SMTP_HOST = 'smtp-relay.brevo.com';
      process.env.SMTP_USER = 'smtp-user@brevo.com';
      process.env.SMTP_PASS = 'smtp-pass';

      let capturedUrl = '';
      let capturedHeaders: Record<string, string> = {};
      let capturedBody = '';

      globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url);
        capturedHeaders = (init?.headers || {}) as Record<string, string>;
        capturedBody = String(init?.body || '');
        return new Response(JSON.stringify({ messageId: '<brevo-123@relay>' }), { status: 201 });
      }) as typeof fetch;

      await sendInvestorPasswordResetOtpEmail({
        to: 'inv@electromen.bf',
        recipientName: 'Aminata <script>alert(1)</script>',
        code: '739104',
        expiresMinutes: 10
      });

      expect(capturedUrl).toBe('https://api.brevo.com/v3/smtp/email');
      expect(capturedHeaders['api-key']).toBe('xkeysib-test-token');
      const payload = JSON.parse(capturedBody) as {
        sender: { name: string; email: string };
        to: Array<{ email: string; name?: string }>;
        subject: string;
        htmlContent: string;
        textContent: string;
      };
      expect(payload.sender).toEqual({ name: 'ELECTRO-MEN', email: 'noreply@electromen.bf' });
      expect(payload.to[0].email).toBe('inv@electromen.bf');
      expect(payload.htmlContent).toContain('739104');
      expect(payload.htmlContent).not.toContain('<script>');
      expect(payload.htmlContent).not.toMatch(/valable\s*10\s*minutes|10\s*minutes/i);
      expect(payload.textContent).toContain('739104');
      expect(payload.textContent).not.toMatch(/valable\s*10\s*minutes|10\s*minutes/i);

      // Maps Brevo 401 cleanly to EmailDeliveryError
      globalThis.fetch = (async () => {
        return new Response(JSON.stringify({ message: 'Key not found' }), { status: 401 });
      }) as typeof fetch;

      await expect(
        sendInvestorPasswordResetOtpEmail({
          to: 'inv@electromen.bf',
          recipientName: 'Aminata',
          code: '739104',
          expiresMinutes: 10
        })
      ).rejects.toBeInstanceOf(EmailDeliveryError);
    } finally {
      globalThis.fetch = prevFetch;
      for (const k of envKeys) {
        if (savedEnv[k] !== undefined) process.env[k] = savedEnv[k];
        else delete process.env[k];
      }
    }
  });

  it('detects missing email configuration and HTML-escapes recipient data when sending via Resend', async () => {
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevResend = process.env.RESEND_API_KEY;
    const prevSmtpHost = process.env.SMTP_HOST;
    const prevSmtpUser = process.env.SMTP_USER;
    const prevSmtpPass = process.env.SMTP_PASS;
    const prevFetch = globalThis.fetch;

    try {
      delete process.env.BREVO_API_KEY;
      delete process.env.RESEND_API_KEY;
      delete process.env.SMTP_HOST;
      delete process.env.SMTP_USER;
      delete process.env.SMTP_PASS;

      expect(isEmailDeliveryConfigured()).toBe(false);
      await expect(
        sendInvestorPasswordResetOtpEmail({
          to: 'inv@electromen.bf',
          recipientName: 'Aminata',
          code: '482910',
          expiresMinutes: 10
        })
      ).rejects.toBeInstanceOf(EmailDeliveryNotConfiguredError);

      process.env.RESEND_API_KEY = 're_test_dummy_key';
      expect(isEmailDeliveryConfigured()).toBe(true);

      let sentBody = '';
      globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        sentBody = String(init?.body || '');
        return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
      }) as typeof fetch;

      await sendInvestorPasswordResetOtpEmail({
        to: 'inv@electromen.bf',
        recipientName: '<script>alert(1)</script>',
        code: '482910',
        expiresMinutes: 10
      });

      const parsed = JSON.parse(sentBody) as { html: string; text: string; to: string[] };
      expect(parsed.to).toEqual(['inv@electromen.bf']);
      expect(parsed.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(parsed.html).not.toContain('<script>');
      expect(parsed.html).toContain('482910');
      expect(parsed.text).toContain('482910');
    } finally {
      globalThis.fetch = prevFetch;
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
      else delete process.env.BREVO_API_KEY;
      if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
      else delete process.env.RESEND_API_KEY;
      if (prevSmtpHost !== undefined) process.env.SMTP_HOST = prevSmtpHost;
      else delete process.env.SMTP_HOST;
      if (prevSmtpUser !== undefined) process.env.SMTP_USER = prevSmtpUser;
      else delete process.env.SMTP_USER;
      if (prevSmtpPass !== undefined) process.env.SMTP_PASS = prevSmtpPass;
      else delete process.env.SMTP_PASS;
    }
  });

  it('detects incomplete or placeholder SMTP configurations and parses quoted env values', () => {
    const emptyStatus = getEmailConfigurationStatus({} as NodeJS.ProcessEnv);
    expect(emptyStatus.configured).toBe(false);
    expect(emptyStatus.incomplete).toBe(false);

    const incompleteStatus = getEmailConfigurationStatus({
      SMTP_HOST: 'smtp-relay.brevo.com',
      SMTP_PORT: '587',
      SMTP_USER: 'user@smtp-brevo.com',
      EMAIL_FROM: 'noreply@electromen.bf'
    } as unknown as NodeJS.ProcessEnv);
    expect(incompleteStatus.configured).toBe(false);
    expect(incompleteStatus.incomplete).toBe(true);
    expect(incompleteStatus.missingFields).toContain('SMTP_PASS');
    expect(incompleteStatus.errorMessage).toContain('SMTP_PASS');

    const placeholderStatus = getEmailConfigurationStatus({
      SMTP_HOST: 'smtp.example.com',
      SMTP_USER: 'your_user',
      SMTP_PASS: 'your_pass'
    } as unknown as NodeJS.ProcessEnv);
    expect(placeholderStatus.configured).toBe(false);

    const validQuotedStatus = getEmailConfigurationStatus({
      EMAIL_FROM: '"noreply@electromen.bf"',
      SMTP_HOST: '"smtp-relay.brevo.com"',
      SMTP_PORT: '"587"',
      SMTP_SECURE: '"false"',
      SMTP_USER: '"c729cf001@smtp-brevo.com"',
      SMTP_PASS: '"real-smtp-secret-value"'
    } as unknown as NodeJS.ProcessEnv);
    expect(validQuotedStatus).toMatchObject({
      configured: true,
      incomplete: false,
      provider: 'smtp',
      missingFields: []
    });
  });

  it('sends classic, clean, placeholder-free transactional emails via SMTP and maps delivery errors cleanly', async () => {
    const envKeys = ['BREVO_API_KEY', 'RESEND_API_KEY', 'EMAIL_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS'] as const;
    const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
    const originalCreateTransport = nodemailer.createTransport;

    const sentMailCalls: Array<Record<string, unknown>> = [];
    const transportConfigs: Array<Record<string, unknown>> = [];

    try {
      delete process.env.BREVO_API_KEY;
      delete process.env.RESEND_API_KEY;
      process.env.EMAIL_FROM = '"franck@electromen.bf"';
      process.env.SMTP_HOST = '"smtp-relay.brevo.com"';
      process.env.SMTP_PORT = '587';
      process.env.SMTP_SECURE = 'false';
      process.env.SMTP_USER = 'smtp-user@brevo.com';
      process.env.SMTP_PASS = 'super-secret-pass';

      (nodemailer as unknown as { createTransport: typeof nodemailer.createTransport }).createTransport = ((
        config: Record<string, unknown>
      ) => {
        transportConfigs.push(config);
        return {
          sendMail: async (mail: Record<string, unknown>) => {
            sentMailCalls.push(mail);
            return { messageId: 'msg-1' };
          }
        } as unknown as ReturnType<typeof nodemailer.createTransport>;
      }) as typeof nodemailer.createTransport;

      await sendAccountWelcomeEmail({
        to: 'client@electromen.bf',
        recipientName: 'Aminata {{test}} <img src=x onerror=alert(1)>',
        accountKind: 'client',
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

      expect(sentMailCalls).toHaveLength(4);
      expect(transportConfigs).toHaveLength(1);
      expect(transportConfigs[0]).toMatchObject({
        pool: true,
        host: 'smtp-relay.brevo.com',
        port: 587,
        secure: false,
        requireTLS: true,
        connectionTimeout: 3000,
        greetingTimeout: 3000,
        socketTimeout: 4000
      });

      for (const mail of sentMailCalls) {
        const html = String(mail.html || '');
        const text = String(mail.text || '');
        expect(html).toContain('ELECTRO-MEN');
        expect(html).not.toMatch(/\{\{[^}]*\}\}/);
        expect(text).not.toMatch(/\{\{[^}]*\}\}/);
        expect(html).not.toContain('<img src=x');
      }

      // Transient socket drop on reused transporter resets cache and retries once cleanly
      let createCountForRetry = 0;
      (nodemailer as unknown as { createTransport: typeof nodemailer.createTransport }).createTransport = (() => {
        createCountForRetry += 1;
        return {
          sendMail: async (mail: Record<string, unknown>) => {
            if (createCountForRetry === 1) {
              throw Object.assign(new Error('Socket reset'), { code: 'ECONNRESET' });
            }
            sentMailCalls.push(mail);
            return { messageId: 'msg-retry' };
          }
        } as unknown as ReturnType<typeof nodemailer.createTransport>;
      }) as typeof nodemailer.createTransport;

      // Seed cache with first createTransport then trigger ECONNRESET on reused socket
      resetSmtpTransporterCache();
      await expect(
        sendOrderConfirmationEmail({
          to: 'client@electromen.bf',
          customerName: 'Initial',
          reference: 'PAN-111111',
          itemsSummary: 'Test',
          quantity: 1
        })
      ).rejects.toBeInstanceOf(EmailDeliveryError);

      // Reused transporter that drops with ECONNRESET recovers on retry
      createCountForRetry = 0;
      resetSmtpTransporterCache();
      let retrySendAttempts = 0;
      (nodemailer as unknown as { createTransport: typeof nodemailer.createTransport }).createTransport = (() => {
        const instanceIndex = ++createCountForRetry;
        return {
          sendMail: async (mail: Record<string, unknown>) => {
            retrySendAttempts += 1;
            if (instanceIndex === 1 && retrySendAttempts === 2) {
              throw Object.assign(new Error('Connection reset'), { code: 'ECONNRESET' });
            }
            sentMailCalls.push(mail);
            return { messageId: `msg-${retrySendAttempts}` };
          }
        } as unknown as ReturnType<typeof nodemailer.createTransport>;
      }) as typeof nodemailer.createTransport;

      await sendAccountWelcomeEmail({
        to: 'client@electromen.bf',
        recipientName: 'WarmUser',
        accountKind: 'client'
      });
      await sendAccountWelcomeEmail({
        to: 'client@electromen.bf',
        recipientName: 'ReusedRecovered',
        accountKind: 'client'
      });
      expect(createCountForRetry).toBe(2);
      expect(retrySendAttempts).toBe(3);

      // Map SMTP auth errors clearly and verify trySendTransactionalEmail stays non-blocking
      resetSmtpTransporterCache();
      (nodemailer as unknown as { createTransport: typeof nodemailer.createTransport }).createTransport = (() => ({
        sendMail: async () => {
          const authErr = Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 });
          throw authErr;
        }
      })) as unknown as typeof nodemailer.createTransport;

      await expect(
        sendInvestorPasswordResetOtpEmail({
          to: 'inv@electromen.bf',
          recipientName: 'Salif',
          code: '123456',
          expiresMinutes: 10
        })
      ).rejects.toBeInstanceOf(EmailDeliveryError);

      const nonBlocking = await trySendTransactionalEmail('test-non-blocking', () =>
        sendAccountWelcomeEmail({
          to: 'client@electromen.bf',
          recipientName: 'Salif',
          accountKind: 'client'
        })
      );
      expect(nonBlocking.sent).toBe(false);
      expect(nonBlocking.warning).toContain('SMTP');

      // Background dispatch returns synchronously and never blocks or throws
      let delayedCompleted = false;
      (nodemailer as unknown as { createTransport: typeof nodemailer.createTransport }).createTransport = (() => ({
        sendMail: async () => {
          await new Promise((resolve) => setTimeout(resolve, 35));
          delayedCompleted = true;
          return { messageId: 'bg-ok' };
        }
      })) as unknown as typeof nodemailer.createTransport;

      resetSmtpTransporterCache();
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
      resetSmtpTransporterCache();
      (nodemailer as unknown as { createTransport: typeof nodemailer.createTransport }).createTransport = originalCreateTransport;
      for (const k of envKeys) {
        if (savedEnv[k] !== undefined) process.env[k] = savedEnv[k];
        else delete process.env[k];
      }
    }
  });

  it('rejects @smtp-brevo.com relay logins as EMAIL_FROM and detects xsmtpsib SMTP keys vs REST xkeysib keys', () => {
    const relayAsSender = getEmailConfigurationStatus({
      BREVO_API_KEY: 'xkeysib-valid-api-key',
      SMTP_USER: 'a1b2c3001@smtp-brevo.com'
    } as unknown as NodeJS.ProcessEnv);
    expect(relayAsSender.configured).toBe(false);
    expect(relayAsSender.incomplete).toBe(true);
    expect(relayAsSender.missingFields).toContain('EMAIL_FROM');

    const smtpKeyInApiSlot = getEmailConfigurationStatus({
      BREVO_API_KEY: 'xsmtpsib-wrong-key-type',
      EMAIL_FROM: 'ELECTRO-MEN <noreply@electromen.bf>'
    } as unknown as NodeJS.ProcessEnv);
    expect(smtpKeyInApiSlot.configured).toBe(false);
    expect(smtpKeyInApiSlot.incomplete).toBe(true);
    expect(smtpKeyInApiSlot.missingFields).toContain('BREVO_API_KEY');
    expect(smtpKeyInApiSlot.errorMessage).toContain('xkeysib-');

    const smtpFallbackWhenSmtpKeyProvided = getEmailConfigurationStatus({
      BREVO_API_KEY: 'xsmtpsib-smtp-secret',
      EMAIL_FROM: 'noreply@electromen.bf',
      SMTP_HOST: 'smtp-relay.brevo.com',
      SMTP_USER: 'a1b2c3001@smtp-brevo.com',
      SMTP_PASS: 'xsmtpsib-smtp-secret'
    } as unknown as NodeJS.ProcessEnv);
    expect(smtpFallbackWhenSmtpKeyProvided).toMatchObject({
      configured: true,
      incomplete: false,
      provider: 'smtp',
      missingFields: []
    });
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

