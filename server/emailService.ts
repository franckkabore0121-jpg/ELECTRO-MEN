import crypto from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import { waitUntil } from '@vercel/functions';

export class EmailDeliveryNotConfiguredError extends Error {
  constructor(message = 'Le service d’envoi d’e-mails n’est pas configuré sur le serveur.') {
    super(message);
    this.name = 'EmailDeliveryNotConfiguredError';
  }
}

export class EmailDeliveryError extends Error {
  constructor(message = 'Impossible d’envoyer l’e-mail pour le moment. Veuillez réessayer.') {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}

export interface EmailConfigurationStatus {
  configured: boolean;
  incomplete: boolean;
  provider: 'brevo' | 'resend' | 'smtp' | null;
  missingFields: string[];
  errorMessage: string;
}

function cleanEnvValue(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2)
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function isPlaceholderValue(value: string): boolean {
  if (!value) return true;
  const lower = value.toLowerCase();
  return (
    lower.includes('your_') ||
    lower.includes('your-') ||
    lower.includes('votre_') ||
    lower.includes('placeholder') ||
    lower === 'smtp.example.com' ||
    lower === 'host' ||
    /^<[^>]+>$/.test(value)
  );
}

function parseBooleanFlag(raw: string): boolean | undefined {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return undefined;
  if (['true', '1', 'yes', 'oui', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'non', 'off'].includes(normalized)) return false;
  return undefined;
}

function formatFromHeader(configuredFrom: string, fallbackEmail: string): string {
  const candidate = configuredFrom || fallbackEmail;
  if (!candidate) return '';
  if (candidate.includes('<') && candidate.includes('>')) {
    return candidate;
  }
  return `ELECTRO-MEN <${candidate}>`;
}

function parseSenderIdentity(
  configuredFrom: string,
  fallbackEmail: string
): { name: string; email: string } {
  const candidate = (configuredFrom || fallbackEmail).trim();
  if (!candidate) {
    return { name: 'ELECTRO-MEN', email: '' };
  }
  const ltIdx = candidate.indexOf('<');
  const gtIdx = candidate.lastIndexOf('>');
  if (ltIdx !== -1 && gtIdx > ltIdx) {
    const rawName = candidate.slice(0, ltIdx).replace(/^["']|["']$/g, '').trim();
    const rawEmail = candidate.slice(ltIdx + 1, gtIdx).trim();
    return {
      name: rawName || 'ELECTRO-MEN',
      email: rawEmail
    };
  }
  return {
    name: 'ELECTRO-MEN',
    email: candidate
  };
}

function looksLikeEmailAddress(value: string): boolean {
  const extracted = value.includes('<') && value.includes('>')
    ? value.slice(value.indexOf('<') + 1, value.indexOf('>')).trim()
    : value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(extracted);
}

function isRelayLoginAddress(value: string): boolean {
  const extracted = value.includes('<') && value.includes('>')
    ? value.slice(value.indexOf('<') + 1, value.indexOf('>')).trim()
    : value.trim();
  return extracted.toLowerCase().endsWith('@smtp-brevo.com');
}

export function getEmailConfigurationStatus(env: NodeJS.ProcessEnv = process.env): EmailConfigurationStatus {
  const brevoKey = cleanEnvValue(env.BREVO_API_KEY);
  const emailFrom = cleanEnvValue(env.EMAIL_FROM);
  const smtpUser = cleanEnvValue(env.SMTP_USER);
  const smtpHost = cleanEnvValue(env.SMTP_HOST);
  const smtpPass = cleanEnvValue(env.SMTP_PASS);

  if (brevoKey && !isPlaceholderValue(brevoKey)) {
    const hasCompleteSmtpFallback = Boolean(
      smtpHost &&
      !isPlaceholderValue(smtpHost) &&
      smtpUser &&
      !isPlaceholderValue(smtpUser) &&
      smtpPass &&
      !isPlaceholderValue(smtpPass) &&
      (emailFrom || looksLikeEmailAddress(smtpUser))
    );

    if (brevoKey.startsWith('xsmtpsib-') && !hasCompleteSmtpFallback) {
      return {
        configured: false,
        incomplete: true,
        provider: null,
        missingFields: ['BREVO_API_KEY'],
        errorMessage:
          'BREVO_API_KEY contient une clé SMTP (xsmtpsib-...) au lieu d’une clé API REST v3 (xkeysib-...). Générez une clé API v3 dans Brevo.'
      };
    }

    if (!brevoKey.startsWith('xsmtpsib-')) {
      const senderCandidate =
        emailFrom ||
        (looksLikeEmailAddress(smtpUser) && !isRelayLoginAddress(smtpUser) ? smtpUser : '');
      if (
        !senderCandidate ||
        isPlaceholderValue(senderCandidate) ||
        !looksLikeEmailAddress(senderCandidate) ||
        isRelayLoginAddress(senderCandidate)
      ) {
        return {
          configured: false,
          incomplete: true,
          provider: null,
          missingFields: ['EMAIL_FROM'],
          errorMessage:
            'La configuration d’envoi d’e-mails (Brevo) est incomplète ou invalide (EMAIL_FROM doit être une adresse expéditrice vérifiée sur Brevo).'
        };
      }
      return {
        configured: true,
        incomplete: false,
        provider: 'brevo',
        missingFields: [],
        errorMessage: ''
      };
    }
  }

  const resendKey = cleanEnvValue(env.RESEND_API_KEY);
  if (resendKey && !isPlaceholderValue(resendKey)) {
    return {
      configured: true,
      incomplete: false,
      provider: 'resend',
      missingFields: [],
      errorMessage: ''
    };
  }

  const smtpHost = cleanEnvValue(env.SMTP_HOST);
  const smtpPass = cleanEnvValue(env.SMTP_PASS);
  const smtpPort = cleanEnvValue(env.SMTP_PORT);

  const hasAnySmtp = Boolean(
    (smtpHost && !isPlaceholderValue(smtpHost)) ||
    (smtpUser && !isPlaceholderValue(smtpUser)) ||
    (smtpPass && !isPlaceholderValue(smtpPass)) ||
    smtpPort
  );

  if (hasAnySmtp) {
    const missingFields: string[] = [];
    if (!smtpHost || isPlaceholderValue(smtpHost)) missingFields.push('SMTP_HOST');
    if (!smtpUser || isPlaceholderValue(smtpUser)) missingFields.push('SMTP_USER');
    if (!smtpPass || isPlaceholderValue(smtpPass)) missingFields.push('SMTP_PASS');
    if (!emailFrom && (!smtpUser || !looksLikeEmailAddress(smtpUser))) {
      missingFields.push('EMAIL_FROM');
    }

    if (missingFields.length === 0) {
      return {
        configured: true,
        incomplete: false,
        provider: 'smtp',
        missingFields: [],
        errorMessage: ''
      };
    }

    return {
      configured: false,
      incomplete: true,
      provider: null,
      missingFields,
      errorMessage: `La configuration d’envoi d’e-mails (SMTP) est incomplète (${missingFields.join(', ')}). Contactez l’administrateur.`
    };
  }

  return {
    configured: false,
    incomplete: false,
    provider: null,
    missingFields: ['BREVO_API_KEY'],
    errorMessage: 'Le service d’envoi d’e-mails n’est pas encore configuré sur le serveur.'
  };
}

export function isEmailDeliveryConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getEmailConfigurationStatus(env).configured;
}

function sanitizeEmailText(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\{\{[^}]*\}\}/g, '')
    .trim();
  return cleaned || fallback;
}

function sanitizeSingleLineEmailText(value: unknown, fallback = ''): string {
  const cleaned = sanitizeEmailText(value, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface SummaryRow {
  label: string;
  value: string;
}

interface ClassicEmailTemplateInput {
  subtitle?: string;
  greeting: string;
  intro: string;
  highlightCode?: {
    label: string;
    code: string;
  };
  summaryTitle?: string;
  summaryRows?: SummaryRow[];
  bodyParagraphs?: string[];
  closingNote?: string;
}

function buildClassicEmailContent(
  subject: string,
  template: ClassicEmailTemplateInput
): { subject: string; text: string; html: string } {
  const cleanSubject = sanitizeSingleLineEmailText(subject, 'Notification ELECTRO-MEN');
  const cleanSubtitle = sanitizeSingleLineEmailText(template.subtitle, 'ELECTRO-MEN • Ouagadougou');
  const cleanGreeting = sanitizeSingleLineEmailText(template.greeting, 'Bonjour,');
  const cleanIntro = sanitizeEmailText(template.intro);
  const cleanRows = (template.summaryRows || [])
    .map((row) => ({
      label: sanitizeSingleLineEmailText(row.label),
      value: sanitizeSingleLineEmailText(row.value)
    }))
    .filter((row) => row.label && row.value);
  const cleanParagraphs = (template.bodyParagraphs || [])
    .map((p) => sanitizeEmailText(p))
    .filter(Boolean);
  const cleanClosing = sanitizeEmailText(
    template.closingNote,
    'Merci de votre confiance. L’équipe ELECTRO-MEN.'
  );

  const textLines: string[] = [cleanGreeting, '', cleanIntro];
  if (template.highlightCode?.code) {
    textLines.push('', `${sanitizeSingleLineEmailText(template.highlightCode.label)} : ${sanitizeSingleLineEmailText(template.highlightCode.code)}`);
  }
  if (cleanRows.length > 0) {
    if (template.summaryTitle) {
      textLines.push('', `${sanitizeSingleLineEmailText(template.summaryTitle)} :`);
    } else {
      textLines.push('');
    }
    for (const row of cleanRows) {
      textLines.push(`- ${row.label} : ${row.value}`);
    }
  }
  if (cleanParagraphs.length > 0) {
    textLines.push('', ...cleanParagraphs);
  }
  textLines.push('', cleanClosing, '', 'ELECTRO-MEN — Message automatique.');

  const highlightHtml = template.highlightCode?.code
    ? `
      <div style="margin:20px 0;padding:16px 18px;background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;text-align:center;">
        <div style="font-size:12px;color:#475569;font-weight:600;margin-bottom:8px;">
          ${escapeHtml(sanitizeEmailText(template.highlightCode.label))}
        </div>
        <div style="font-family:'Courier New',Courier,monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:#0f172a;">
          ${escapeHtml(sanitizeEmailText(template.highlightCode.code))}
        </div>
      </div>`
    : '';

  const summaryHtml =
    cleanRows.length > 0
      ? `
      <div style="margin:18px 0;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
        ${
          template.summaryTitle
            ? `<div style="padding:10px 14px;background-color:#f8fafc;border-bottom:1px solid #e2e8f0;font-size:12px;font-weight:700;color:#334155;">
                 ${escapeHtml(sanitizeEmailText(template.summaryTitle))}
               </div>`
            : ''
        }
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
          ${cleanRows
            .map(
              (row, idx) => `
              <tr>
                <td style="padding:9px 14px;font-size:13px;color:#64748b;width:42%;${
                  idx < cleanRows.length - 1 ? 'border-bottom:1px solid #f1f5f9;' : ''
                }">
                  ${escapeHtml(row.label)}
                </td>
                <td style="padding:9px 14px;font-size:13px;color:#0f172a;font-weight:600;${
                  idx < cleanRows.length - 1 ? 'border-bottom:1px solid #f1f5f9;' : ''
                }">
                  ${escapeHtml(row.value)}
                </td>
              </tr>`
            )
            .join('')}
        </table>
      </div>`
      : '';

  const paragraphsHtml = cleanParagraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(paragraph)}</p>`
    )
    .join('');

  const compactHtml = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    `<title>${escapeHtml(cleanSubject)}</title></head>`,
    '<body style="margin:0;padding:20px 12px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;"><tr><td align="center">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">',
    '<tr><td style="padding:16px 22px;background:#1e293b;color:#fff;border-bottom:3px solid #d97706;">',
    `<div style="font-size:16px;font-weight:700;letter-spacing:0.04em;">ELECTRO-MEN</div><div style="font-size:12px;color:#cbd5e1;margin-top:2px;">${escapeHtml(cleanSubtitle)}</div>`,
    '</td></tr><tr><td style="padding:22px;">',
    `<p style="margin:0 0 12px 0;font-size:14px;line-height:1.5;color:#0f172a;font-weight:600;">${escapeHtml(cleanGreeting)}</p>`,
    `<p style="margin:0 0 12px 0;font-size:14px;line-height:1.5;color:#334155;">${escapeHtml(cleanIntro)}</p>`,
    highlightHtml.replace(/\n\s+/g, ''),
    summaryHtml.replace(/\n\s+/g, ''),
    paragraphsHtml,
    `<p style="margin:16px 0 0 0;font-size:13px;line-height:1.5;color:#475569;">${escapeHtml(cleanClosing)}</p>`,
    '</td></tr><tr><td style="padding:12px 22px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;line-height:1.4;color:#64748b;">',
    'ELECTRO-MEN — Message automatique, merci de ne pas y répondre directement.',
    '</td></tr></table></td></tr></table></body></html>'
  ].join('');

  return {
    subject: cleanSubject,
    text: textLines.join('\n'),
    html: compactHtml
  };
}

function mapSmtpDeliveryError(error: unknown): EmailDeliveryError {
  const errObj = typeof error === 'object' && error !== null
    ? (error as { code?: unknown; responseCode?: unknown; message?: unknown })
    : undefined;
  const code = typeof errObj?.code === 'string' ? errObj.code.toUpperCase() : '';
  const responseCode = typeof errObj?.responseCode === 'number' ? errObj.responseCode : 0;

  if (code === 'EAUTH' || responseCode === 535 || responseCode === 534) {
    return new EmailDeliveryError(
      'L’authentification au serveur d’e-mails (SMTP) a échoué. Vérifiez la configuration SMTP.'
    );
  }
  if (responseCode === 550 || responseCode === 553 || responseCode === 554) {
    return new EmailDeliveryError(
      'L’envoi de l’e-mail a été refusé par le serveur de messagerie. Vérifiez l’adresse expéditrice (EMAIL_FROM) ou destinataire.'
    );
  }
  if (['ECONNECTION', 'ETIMEDOUT', 'ENOTFOUND', 'ESOCKET', 'ECONNREFUSED'].includes(code)) {
    return new EmailDeliveryError(
      'Le serveur de messagerie est momentanément injoignable. Veuillez réessayer dans quelques instants.'
    );
  }
  return new EmailDeliveryError('L’envoi de l’e-mail a échoué momentanément. Veuillez réessayer.');
}

const BREVO_API_TIMEOUT_MS = 4500;
const RESEND_REQUEST_TIMEOUT_MS = 5000;
const SMTP_CONNECTION_TIMEOUT_MS = 3000;
const SMTP_GREETING_TIMEOUT_MS = 3000;
const SMTP_SOCKET_TIMEOUT_MS = 4000;

interface CachedSmtpTransporter {
  configKey: string;
  transporter: Transporter;
}

let cachedSmtpTransporter: CachedSmtpTransporter | null = null;

export function resetSmtpTransporterCache(): void {
  if (!cachedSmtpTransporter) return;
  const previous = cachedSmtpTransporter.transporter;
  cachedSmtpTransporter = null;
  try {
    previous.close?.();
  } catch {
    // Ignore close errors from already-closed sockets
  }
}

function getOrCreateSmtpTransporter(config: {
  smtpHost: string;
  port: number;
  secure: boolean;
  smtpUser: string;
  smtpPass: string;
}): { transporter: Transporter; reused: boolean } {
  const passDigest = crypto.createHash('sha256').update(config.smtpPass).digest('hex');
  const configKey = `${config.smtpHost}|${config.port}|${config.secure}|${config.smtpUser}|${passDigest}`;

  if (cachedSmtpTransporter && cachedSmtpTransporter.configKey === configKey) {
    return { transporter: cachedSmtpTransporter.transporter, reused: true };
  }

  resetSmtpTransporterCache();

  const transporter = nodemailer.createTransport({
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    host: config.smtpHost,
    port: config.port,
    secure: config.secure,
    ...(config.port === 587 && !config.secure ? { requireTLS: true } : {}),
    tls: { minVersion: 'TLSv1.2' },
    auth: {
      user: config.smtpUser,
      pass: config.smtpPass
    },
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS
  });

  cachedSmtpTransporter = { configKey, transporter };
  return { transporter, reused: false };
}

function isTransientSocketError(error: unknown): boolean {
  const code = typeof (error as { code?: unknown })?.code === 'string'
    ? String((error as { code?: unknown }).code).toUpperCase()
    : '';
  return ['ECONNRESET', 'EPIPE', 'ESOCKET', 'ETIMEDOUT', 'ECONNECTION'].includes(code);
}

async function sendEmailMessage(params: {
  to: string;
  recipientName?: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const status = getEmailConfigurationStatus();
  if (!status.configured) {
    throw new EmailDeliveryNotConfiguredError(status.errorMessage);
  }

  const cleanRecipient = sanitizeSingleLineEmailText(params.to);
  if (!cleanRecipient || /[<>\r\n]/.test(cleanRecipient) || !looksLikeEmailAddress(cleanRecipient)) {
    throw new EmailDeliveryError('Adresse e-mail destinataire invalide.');
  }
  const cleanSubjectHeader = sanitizeSingleLineEmailText(params.subject, 'Notification ELECTRO-MEN');

  const startedAt = Date.now();
  const configuredFrom = cleanEnvValue(process.env.EMAIL_FROM);

  if (status.provider === 'brevo') {
    const brevoApiKey = cleanEnvValue(process.env.BREVO_API_KEY);
    const rawSmtpUser = cleanEnvValue(process.env.SMTP_USER);
    const rawSender = parseSenderIdentity(
      configuredFrom,
      isRelayLoginAddress(rawSmtpUser) ? '' : rawSmtpUser
    );
    const sender = {
      name: sanitizeSingleLineEmailText(rawSender.name, 'ELECTRO-MEN'),
      email: sanitizeSingleLineEmailText(rawSender.email)
    };
    const cleanToName = sanitizeSingleLineEmailText(params.recipientName, '');

    let response: Response;
    try {
      response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        signal: AbortSignal.timeout(BREVO_API_TIMEOUT_MS),
        headers: {
          'api-key': brevoApiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          sender,
          to: [
            {
              email: cleanRecipient,
              ...(cleanToName ? { name: cleanToName } : {})
            }
          ],
          subject: cleanSubjectHeader,
          htmlContent: params.html,
          textContent: params.text
        })
      });
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      console.error(
        `[ELECTRO-MEN Email] Erreur réseau API Brevo (${durationMs}ms):`,
        error instanceof Error ? error.message : String(error)
      );
      throw new EmailDeliveryError('Impossible de joindre le service d’envoi d’e-mails. Veuillez réessayer.');
    }

    if (!response.ok) {
      const durationMs = Date.now() - startedAt;
      const details = await response.text().catch(() => '');
      let parsedCode = '';
      let parsedMessage = '';
      try {
        const parsed = JSON.parse(details) as { code?: unknown; message?: unknown };
        parsedCode = typeof parsed.code === 'string' ? parsed.code : '';
        parsedMessage = typeof parsed.message === 'string' ? parsed.message : '';
      } catch {
        // Raw text logging fallback below
      }
      console.error(
        `[ELECTRO-MEN Email] Échec API Brevo (${durationMs}ms):`,
        response.status,
        parsedCode || '',
        (parsedMessage || details).slice(0, 200)
      );
      if (response.status === 401 || response.status === 403) {
        throw new EmailDeliveryError('L’authentification à l’API d’e-mails Brevo a échoué (vérifiez BREVO_API_KEY ou les IP autorisées).');
      }
      if (/sender|valid|verified/i.test(`${parsedCode} ${parsedMessage} ${details}`)) {
        throw new EmailDeliveryError(
          'L’adresse expéditrice EMAIL_FROM n’est pas encore validée dans Brevo (Senders & IP).'
        );
      }
      throw new EmailDeliveryError('L’envoi de l’e-mail via Brevo a échoué momentanément.');
    }

    console.info(`[ELECTRO-MEN Email] Envoi réussi via API Brevo en ${Date.now() - startedAt}ms`);
    return;
  }

  if (status.provider === 'resend') {
    const resendApiKey = cleanEnvValue(process.env.RESEND_API_KEY);
    const from = formatFromHeader(configuredFrom, 'onboarding@resend.dev');
    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(RESEND_REQUEST_TIMEOUT_MS),
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: sanitizeSingleLineEmailText(from),
          to: [cleanRecipient],
          subject: cleanSubjectHeader,
          text: params.text,
          html: params.html
        })
      });
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      console.error(
        `[ELECTRO-MEN Email] Erreur réseau Resend (${durationMs}ms):`,
        error instanceof Error ? error.message : String(error)
      );
      throw new EmailDeliveryError('Impossible de joindre le service d’envoi d’e-mails. Veuillez réessayer.');
    }

    if (!response.ok) {
      const durationMs = Date.now() - startedAt;
      const details = await response.text().catch(() => '');
      console.error(`[ELECTRO-MEN Email] Échec envoi Resend (${durationMs}ms):`, response.status, details.slice(0, 200));
      throw new EmailDeliveryError('L’envoi de l’e-mail via le service de messagerie a échoué.');
    }

    console.info(`[ELECTRO-MEN Email] Envoi réussi via Resend en ${Date.now() - startedAt}ms`);
    return;
  }

  const smtpHost = cleanEnvValue(process.env.SMTP_HOST);
  const smtpUser = cleanEnvValue(process.env.SMTP_USER);
  const smtpPass = cleanEnvValue(process.env.SMTP_PASS);
  const explicitSecure = parseBooleanFlag(cleanEnvValue(process.env.SMTP_SECURE));
  const rawPort = cleanEnvValue(process.env.SMTP_PORT);
  const parsedPort = Number(rawPort || (explicitSecure === false ? '587' : '465'));
  const port = Number.isSafeInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
  const secure = explicitSecure !== undefined ? explicitSecure : port === 465;
  const from = sanitizeSingleLineEmailText(formatFromHeader(configuredFrom, smtpUser));

  const smtpConfig = { smtpHost, port, secure, smtpUser, smtpPass };
  const mailPayload = {
    from,
    to: cleanRecipient,
    subject: cleanSubjectHeader,
    text: params.text,
    html: params.html
  };

  const { transporter, reused } = getOrCreateSmtpTransporter(smtpConfig);

  try {
    await transporter.sendMail(mailPayload);
    console.info(`[ELECTRO-MEN Email] Envoi réussi via SMTP en ${Date.now() - startedAt}ms`);
  } catch (error) {
    resetSmtpTransporterCache();
    if (reused && isTransientSocketError(error)) {
      try {
        const fresh = getOrCreateSmtpTransporter(smtpConfig);
        await fresh.transporter.sendMail(mailPayload);
        console.info(`[ELECTRO-MEN Email] Envoi réussi via SMTP (reprise) en ${Date.now() - startedAt}ms`);
        return;
      } catch (retryError) {
        resetSmtpTransporterCache();
        const retryCode = (retryError as { code?: unknown })?.code;
        console.error(
          `[ELECTRO-MEN Email] Échec envoi SMTP (après reprise, ${Date.now() - startedAt}ms):`,
          retryCode || '',
          retryError instanceof Error ? retryError.message : String(retryError)
        );
        throw mapSmtpDeliveryError(retryError);
      }
    }
    const errCode = (error as { code?: unknown })?.code;
    console.error(
      `[ELECTRO-MEN Email] Échec envoi SMTP (${Date.now() - startedAt}ms):`,
      errCode || '',
      error instanceof Error ? error.message : String(error)
    );
    throw mapSmtpDeliveryError(error);
  }
}

export function registerBackgroundWork(task: Promise<unknown>): void {
  const safeTask = task.catch((error) => {
    console.warn('[ELECTRO-MEN Background] Tâche asynchrone interrompue:', error instanceof Error ? error.message : String(error));
  });
  try {
    waitUntil(safeTask);
  } catch {
    // Fallback to standard Node async execution outside Vercel runtime
  }
}

export async function trySendTransactionalEmail(
  context: string,
  sendFn: () => Promise<void>
): Promise<{ sent: boolean; warning?: string }> {
  if (!isEmailDeliveryConfigured()) {
    return { sent: false };
  }
  const startedAt = Date.now();
  try {
    await sendFn();
    return { sent: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[ELECTRO-MEN Email] Envoi non bloquant échoué (${context}, ${Date.now() - startedAt}ms):`, message);
    return { sent: false, warning: message };
  }
}

export function dispatchTransactionalEmailInBackground(
  context: string,
  sendFn: () => Promise<void>
): boolean {
  if (!isEmailDeliveryConfigured()) {
    return false;
  }
  const backgroundPromise = trySendTransactionalEmail(context, sendFn);
  registerBackgroundWork(backgroundPromise);
  return true;
}

export interface PasswordResetOtpEmailParams {
  to: string;
  recipientName?: string;
  code: string;
  expiresMinutes: number;
}

export async function sendInvestorPasswordResetOtpEmail(
  params: PasswordResetOtpEmailParams
): Promise<void> {
  const safeName = sanitizeEmailText(params.recipientName, 'Investisseur');
  const content = buildClassicEmailContent(
    'ELECTRO-MEN - Code de réinitialisation de mot de passe',
    {
      subtitle: 'Espace Investisseur • Sécurité du compte',
      greeting: `Bonjour ${safeName},`,
      intro: 'Vous avez demandé la réinitialisation du mot de passe de votre compte investisseur ELECTRO-MEN.',
      highlightCode: {
        label: 'Code de vérification à usage unique',
        code: params.code
      },
      bodyParagraphs: [
        'Ne partagez ce code avec personne.',
        'Si vous n’êtes pas à l’origine de cette demande, vous pouvez ignorer cet e-mail : votre mot de passe actuel reste inchangé.'
      ],
      closingNote: 'Cordialement, L’équipe ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, recipientName: safeName, ...content });
}

export async function sendClientVerificationOtpEmail(params: {
  to: string;
  recipientName?: string;
  code: string;
  expiresMinutes?: number;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.recipientName, 'Client');
  const content = buildClassicEmailContent(
    'ELECTRO-MEN - Vérification de votre adresse e-mail',
    {
      subtitle: 'Espace Client • Activation du compte',
      greeting: `Bonjour ${safeName},`,
      intro: 'Merci pour votre inscription sur ELECTRO-MEN. Utilisez le code ci-dessous pour confirmer votre adresse e-mail et activer votre compte.',
      highlightCode: {
        label: 'Code de vérification à 6 chiffres',
        code: params.code
      },
      bodyParagraphs: [
        'Saisissez ce code dans l’application pour finaliser votre vérification. Ne le partagez avec personne.',
        'Si vous n’avez pas créé de compte sur ELECTRO-MEN, ignorez simplement ce message.'
      ],
      closingNote: 'Cordialement, L’équipe ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, recipientName: safeName, ...content });
}

export async function sendAccountWelcomeEmail(params: {
  to: string;
  recipientName: string;
  accountKind: 'client' | 'investor';
  phone?: string;
  statusLabel?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.recipientName, 'Client');
  const isInvestor = params.accountKind === 'investor';
  const content = buildClassicEmailContent(
    isInvestor
      ? 'ELECTRO-MEN - Bienvenue sur l’espace Investisseur'
      : 'ELECTRO-MEN - Bienvenue sur votre espace Client',
    {
      subtitle: isInvestor ? 'Espace Investisseur • Confirmation d’inscription' : 'Espace Client • Compte activé',
      greeting: `Bonjour ${safeName},`,
      intro: isInvestor
        ? 'Votre compte investisseur ELECTRO-MEN a bien été créé. Vous trouverez ci-dessous le récapitulatif de votre inscription.'
        : 'Votre adresse e-mail a été vérifiée et votre compte client ELECTRO-MEN est désormais actif.',
      summaryTitle: 'Récapitulatif de votre compte',
      summaryRows: [
        { label: 'Titulaire', value: safeName },
        { label: 'Adresse e-mail', value: params.to },
        ...(params.phone ? [{ label: 'Téléphone', value: params.phone }] : []),
        {
          label: 'Statut',
          value: params.statusLabel || (isInvestor ? 'En attente d’approbation administrative' : 'Compte actif et vérifié')
        }
      ],
      bodyParagraphs: [
        isInvestor
          ? 'Vous pouvez suivre l’examen de votre dossier directement depuis votre espace investisseur.'
          : 'Vous pouvez dès maintenant consulter le catalogue, enregistrer vos commandes et suivre vos demandes.'
      ],
      closingNote: 'Bienvenue chez ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, ...content });
}

export async function sendPasswordChangedNotificationEmail(params: {
  to: string;
  recipientName?: string;
  methodLabel: string;
  changedAt?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.recipientName, 'Investisseur');
  const timestamp = params.changedAt || new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Ouagadougou' });
  const content = buildClassicEmailContent(
    'ELECTRO-MEN - Confirmation de modification du mot de passe',
    {
      subtitle: 'Alerte de sécurité du compte',
      greeting: `Bonjour ${safeName},`,
      intro: 'Nous vous confirmons que le mot de passe de votre compte investisseur ELECTRO-MEN vient d’être modifié avec succès.',
      summaryTitle: 'Détails de l’opération',
      summaryRows: [
        { label: 'Compte concerné', value: params.to },
        { label: 'Opération', value: params.methodLabel },
        { label: 'Date et heure', value: timestamp }
      ],
      bodyParagraphs: [
        'Par mesure de sécurité, toutes vos autres sessions actives ont été déconnectées.',
        'Si vous n’êtes pas à l’origine de ce changement, contactez immédiatement l’administration ELECTRO-MEN.'
      ],
      closingNote: 'Cordialement, La sécurité ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, ...content });
}

export async function sendOrderConfirmationEmail(params: {
  to: string;
  customerName: string;
  reference: string;
  itemsSummary: string;
  quantity?: number;
  amountFcfa?: number;
  domainLabel?: string;
  nextStepText?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.customerName, 'Client');
  const rows: SummaryRow[] = [
    { label: 'Référence', value: params.reference },
    { label: 'Article / Demande', value: params.itemsSummary },
    ...(params.quantity ? [{ label: 'Quantité', value: String(params.quantity) }] : []),
    ...(params.domainLabel ? [{ label: 'Rayon', value: params.domainLabel }] : []),
    ...(typeof params.amountFcfa === 'number' && params.amountFcfa > 0
      ? [{ label: 'Montant / Budget', value: `${params.amountFcfa.toLocaleString('fr-FR')} FCFA` }]
      : []),
    { label: 'Statut actuel', value: 'Demande enregistrée' }
  ];

  const content = buildClassicEmailContent(
    `ELECTRO-MEN - Confirmation de commande (${params.reference})`,
    {
      subtitle: 'Suivi de commande client',
      greeting: `Bonjour ${safeName},`,
      intro: 'Votre demande de commande a bien été enregistrée par ELECTRO-MEN. Voici le récapitulatif de votre dossier.',
      summaryTitle: 'Récapitulatif de la commande',
      summaryRows: rows,
      bodyParagraphs: [
        params.nextStepText ||
          'Prochaine étape : un conseiller ELECTRO-MEN vérifie la disponibilité et vous recontacte rapidement pour confirmer les modalités de livraison et de règlement.'
      ],
      closingNote: 'Merci pour votre confiance. L’équipe ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, ...content });
}

export async function sendOrderStatusUpdateEmail(params: {
  to: string;
  customerName: string;
  reference: string;
  articleTitle: string;
  statusLabel: string;
  adminNote?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.customerName, 'Client');
  const content = buildClassicEmailContent(
    `ELECTRO-MEN - Mise à jour de votre commande (${params.reference})`,
    {
      subtitle: 'Suivi de commande client',
      greeting: `Bonjour ${safeName},`,
      intro: `Le statut de votre commande ${params.reference} a été mis à jour.`,
      summaryTitle: 'État actuel de la commande',
      summaryRows: [
        { label: 'Référence', value: params.reference },
        { label: 'Article', value: params.articleTitle },
        { label: 'Nouveau statut', value: params.statusLabel },
        ...(params.adminNote ? [{ label: 'Message de l’équipe', value: params.adminNote }] : [])
      ],
      bodyParagraphs: [
        'Pour toute précision complémentaire, notre service client reste joignable via l’application ou WhatsApp.'
      ],
      closingNote: 'Cordialement, L’équipe ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, ...content });
}

export async function sendCourseEnrollmentEmail(params: {
  to: string;
  studentName: string;
  reference: string;
  courseTitle: string;
  amountFcfa: number;
  paymentMethod: string;
  statusLabel: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.studentName, 'Apprenant');
  const isConfirmed = params.statusLabel === 'Confirmé';
  const content = buildClassicEmailContent(
    `ELECTRO-MEN - Inscription formation (${params.reference})`,
    {
      subtitle: 'Pôle Formations ELECTRO-MEN',
      greeting: `Bonjour ${safeName},`,
      intro: isConfirmed
        ? 'Votre inscription à la formation est confirmée. Votre accès est désormais disponible.'
        : 'Votre demande d’inscription à la formation a bien été enregistrée.',
      summaryTitle: 'Détails de l’inscription',
      summaryRows: [
        { label: 'Référence', value: params.reference },
        { label: 'Formation', value: params.courseTitle },
        {
          label: 'Montant',
          value: params.amountFcfa === 0 ? 'Gratuite' : `${params.amountFcfa.toLocaleString('fr-FR')} FCFA`
        },
        { label: 'Mode de règlement', value: params.paymentMethod },
        { label: 'Statut', value: params.statusLabel }
      ],
      bodyParagraphs: [
        isConfirmed
          ? 'Vous pouvez accéder au contenu directement depuis l’onglet Formations de la plateforme.'
          : 'Dès validation de votre règlement par l’administration, vous recevrez un message de confirmation avec l’ouverture de votre accès.'
      ],
      closingNote: 'Cordialement, L’équipe Formations ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, ...content });
}

export async function sendCourseStatusUpdateEmail(params: {
  to: string;
  studentName: string;
  reference: string;
  courseTitle: string;
  approved: boolean;
  reason?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.studentName, 'Apprenant');
  const content = buildClassicEmailContent(
    params.approved
      ? `ELECTRO-MEN - Accès activé pour votre formation (${params.reference})`
      : `ELECTRO-MEN - Mise à jour de votre inscription (${params.reference})`,
    {
      subtitle: 'Pôle Formations ELECTRO-MEN',
      greeting: `Bonjour ${safeName},`,
      intro: params.approved
        ? 'Votre paiement a été validé par l’administration. Votre accès à la formation est maintenant activé.'
        : 'Votre demande d’inscription à la formation n’a pas pu être validée.',
      summaryTitle: 'Récapitulatif',
      summaryRows: [
        { label: 'Référence', value: params.reference },
        { label: 'Formation', value: params.courseTitle },
        { label: 'Statut', value: params.approved ? 'Confirmé — Accès ouvert' : 'Refusé' },
        ...(!params.approved && params.reason ? [{ label: 'Motif', value: params.reason }] : [])
      ],
      bodyParagraphs: [
        params.approved
          ? 'Connectez-vous à l’application dans la section Formations pour consulter vos cours.'
          : 'Si vous pensez qu’il s’agit d’une erreur, veuillez contacter le support ELECTRO-MEN avec votre référence.'
      ],
      closingNote: 'Cordialement, L’équipe Formations ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, ...content });
}

export async function sendInvestorStatusUpdateEmail(params: {
  to: string;
  investorName: string;
  statusLabel: string;
  reason?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.investorName, 'Investisseur');
  const content = buildClassicEmailContent(
    'ELECTRO-MEN - Mise à jour de votre statut investisseur',
    {
      subtitle: 'Espace Investisseur • Administration',
      greeting: `Bonjour ${safeName},`,
      intro: 'Le statut de votre compte investisseur ELECTRO-MEN a été mis à jour par l’administration.',
      summaryTitle: 'Situation du compte',
      summaryRows: [
        { label: 'Compte', value: params.to },
        { label: 'Nouveau statut', value: params.statusLabel },
        ...(params.reason ? [{ label: 'Information', value: params.reason }] : [])
      ],
      bodyParagraphs: [
        'Vous pouvez consulter les détails directement depuis votre espace investisseur.'
      ],
      closingNote: 'Cordialement, L’administration ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, ...content });
}

export async function sendSubscriptionStatusUpdateEmail(params: {
  to: string;
  investorName: string;
  operationTitle: string;
  shares: number;
  amountFcfa: number;
  statusLabel: string;
  note?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.investorName, 'Investisseur');
  const content = buildClassicEmailContent(
    `ELECTRO-MEN - Suivi de souscription (${params.operationTitle})`,
    {
      subtitle: 'Espace Investisseur • Souscriptions',
      greeting: `Bonjour ${safeName},`,
      intro: 'Votre dossier de souscription d’actions a enregistré une mise à jour importante.',
      summaryTitle: 'Détails de la souscription',
      summaryRows: [
        { label: 'Opération', value: params.operationTitle },
        { label: 'Nombre de parts', value: String(params.shares) },
        { label: 'Montant total', value: `${params.amountFcfa.toLocaleString('fr-FR')} FCFA` },
        { label: 'Statut', value: params.statusLabel },
        ...(params.note ? [{ label: 'Précision', value: params.note }] : [])
      ],
      bodyParagraphs: [
        'Consultez votre tableau de bord investisseur pour suivre l’évolution de votre portefeuille.'
      ],
      closingNote: 'Cordialement, La Direction ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, ...content });
}

export async function sendFundOperationStatusEmail(params: {
  to: string;
  investorName: string;
  reference: string;
  operationType: 'depot' | 'retrait';
  amountFcfa: number;
  approved: boolean;
  reason?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.investorName, 'Investisseur');
  const opLabel = params.operationType === 'depot' ? 'Dépôt sur portefeuille' : 'Retrait de portefeuille';
  const content = buildClassicEmailContent(
    `ELECTRO-MEN - ${opLabel} (${params.reference})`,
    {
      subtitle: 'Espace Investisseur • Portefeuille',
      greeting: `Bonjour ${safeName},`,
      intro: params.approved
        ? `Votre demande (${params.reference}) a été confirmée et appliquée à votre portefeuille.`
        : `Votre demande (${params.reference}) a été refusée par l’administration.`,
      summaryTitle: 'Récapitulatif de l’opération',
      summaryRows: [
        { label: 'Référence', value: params.reference },
        { label: 'Opération', value: opLabel },
        { label: 'Montant', value: `${params.amountFcfa.toLocaleString('fr-FR')} FCFA` },
        { label: 'Statut', value: params.approved ? 'Confirmé' : 'Refusé' },
        ...(!params.approved && params.reason ? [{ label: 'Motif', value: params.reason }] : [])
      ],
      bodyParagraphs: [
        'Votre historique de transactions reste consultable à tout moment dans votre espace investisseur.'
      ],
      closingNote: 'Cordialement, L’administration ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, ...content });
}
