import { waitUntil } from '@vercel/functions';

export const RESEND_API_URL = 'https://api.resend.com/emails';
export const DEFAULT_SENDER_NAME = 'ELECTRO-MEN';

const RESEND_API_TIMEOUT_MS = 8000;

export type EmailErrorCode =
  | 'EMAIL_NOT_CONFIGURED'
  | 'EMAIL_INVALID_KEY_TYPE'
  | 'EMAIL_SENDER_INVALID'
  | 'EMAIL_RECIPIENT_INVALID'
  | 'EMAIL_TIMEOUT'
  | 'EMAIL_NETWORK_ERROR'
  | 'EMAIL_PROVIDER_AUTH_FAILED'
  | 'EMAIL_PROVIDER_REJECTED';

export interface EmailDeliveryDiagnostic {
  ok: boolean;
  context: string;
  code?: EmailErrorCode;
  statusCode?: number;
  messageId?: string;
  message: string;
  at: string;
}

let lastEmailDeliveryDiagnostic: EmailDeliveryDiagnostic | null = null;

function recordEmailDeliveryDiagnostic(entry: Omit<EmailDeliveryDiagnostic, 'at'>): void {
  lastEmailDeliveryDiagnostic = {
    ...entry,
    at: new Date().toISOString()
  };
}

export function getLastEmailDeliveryDiagnostic(): EmailDeliveryDiagnostic | null {
  return lastEmailDeliveryDiagnostic ? { ...lastEmailDeliveryDiagnostic } : null;
}

export function resetLastEmailDeliveryDiagnostic(): void {
  lastEmailDeliveryDiagnostic = null;
}

export class EmailDeliveryNotConfiguredError extends Error {
  readonly code: EmailErrorCode;

  constructor(
    message = 'Clé API Resend manquante : RESEND_API_KEY non configurée sur le serveur.',
    code: EmailErrorCode = 'EMAIL_NOT_CONFIGURED'
  ) {
    super(message);
    this.name = 'EmailDeliveryNotConfiguredError';
    this.code = code;
  }
}

export class EmailDeliveryError extends Error {
  readonly code: EmailErrorCode;
  readonly statusCode?: number;

  constructor(
    message = 'Impossible d’envoyer l’e-mail via Resend pour le moment.',
    options: { code?: EmailErrorCode; statusCode?: number } = {}
  ) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.code = options.code ?? 'EMAIL_PROVIDER_REJECTED';
    this.statusCode = options.statusCode;
  }
}

export interface EmailConfigurationStatus {
  configured: boolean;
  incomplete: boolean;
  provider: 'resend' | null;
  code: EmailErrorCode | 'OK';
  missingFields: string[];
  senderEmail: string;
  senderName: string;
  senderSource: 'env' | 'default';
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
    /^<[^>]+>$/.test(value)
  );
}

function looksLikeEmailAddress(value: string): boolean {
  const extracted = value.includes('<') && value.includes('>')
    ? value.slice(value.indexOf('<') + 1, value.indexOf('>')).trim()
    : value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(extracted);
}

function sanitizeEmailErrorText(raw: string, secretToRedact?: string): string {
  let cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (secretToRedact && secretToRedact.length >= 6) {
    cleaned = cleaned.split(secretToRedact).join('[REDACTED]');
  }
  return cleaned.slice(0, 500);
}

function parseSenderParts(rawValue: string, fallbackName: string): {
  name: string;
  email: string;
  from: string;
  valid: boolean;
} {
  const trimmed = rawValue.trim();
  const angleMatch = /^([^<>]*)<([^<>]+)>$/.exec(trimmed);
  if (angleMatch) {
    const parsedName = angleMatch[1].replace(/["']/g, '').replace(/[\r\n]+/g, ' ').trim() || fallbackName;
    const parsedEmail = angleMatch[2].trim().toLowerCase();
    const valid = looksLikeEmailAddress(parsedEmail);
    return {
      name: parsedName,
      email: parsedEmail,
      from: parsedName ? `${parsedName} <${parsedEmail}>` : parsedEmail,
      valid
    };
  }
  const cleanEmail = trimmed.toLowerCase();
  const valid = looksLikeEmailAddress(cleanEmail);
  return {
    name: fallbackName,
    email: cleanEmail,
    from: fallbackName ? `${fallbackName} <${cleanEmail}>` : cleanEmail,
    valid
  };
}

export function resolveResendSender(env: NodeJS.ProcessEnv = process.env): {
  name: string;
  email: string;
  from: string;
  source: 'env' | 'default';
  valid: boolean;
} {
  const rawEmail = cleanEnvValue(env.RESEND_SENDER_EMAIL);
  const rawName = cleanEnvValue(env.RESEND_SENDER_NAME);
  const senderName =
    rawName && !isPlaceholderValue(rawName)
      ? rawName.replace(/[\r\n]+/g, ' ').trim()
      : DEFAULT_SENDER_NAME;

  if (!rawEmail || isPlaceholderValue(rawEmail)) {
    return {
      name: senderName || DEFAULT_SENDER_NAME,
      email: '',
      from: '',
      source: 'default',
      valid: false
    };
  }

  const parsed = parseSenderParts(rawEmail, senderName || DEFAULT_SENDER_NAME);
  return {
    ...parsed,
    source: 'env'
  };
}

export function getEmailConfigurationStatus(env: NodeJS.ProcessEnv = process.env): EmailConfigurationStatus {
  const resendKey = cleanEnvValue(env.RESEND_API_KEY);
  const sender = resolveResendSender(env);
  const missingFields: string[] = [];

  if (!resendKey || isPlaceholderValue(resendKey)) {
    missingFields.push('RESEND_API_KEY');
  }
  if (!sender.email) {
    missingFields.push('RESEND_SENDER_EMAIL');
  }

  if (!resendKey || isPlaceholderValue(resendKey)) {
    return {
      configured: false,
      incomplete: Boolean(sender.email),
      provider: null,
      code: 'EMAIL_NOT_CONFIGURED',
      missingFields,
      senderEmail: sender.email,
      senderName: sender.name,
      senderSource: sender.source,
      errorMessage:
        missingFields.length > 1
          ? 'Configuration Resend manquante : les variables serveur RESEND_API_KEY et RESEND_SENDER_EMAIL ne sont pas configurées.'
          : 'Clé API Resend manquante : la variable d’environnement serveur RESEND_API_KEY n’est pas configurée.'
    };
  }

  if (!resendKey.startsWith('re_')) {
    return {
      configured: false,
      incomplete: true,
      provider: null,
      code: 'EMAIL_INVALID_KEY_TYPE',
      missingFields: ['RESEND_API_KEY'],
      senderEmail: sender.email,
      senderName: sender.name,
      senderSource: sender.source,
      errorMessage:
        'Format de RESEND_API_KEY invalide : une clé API Resend officielle doit commencer par "re_".'
    };
  }

  if (!sender.email || !sender.valid) {
    return {
      configured: false,
      incomplete: true,
      provider: 'resend',
      code: 'EMAIL_SENDER_INVALID',
      missingFields: ['RESEND_SENDER_EMAIL'],
      senderEmail: sender.email,
      senderName: sender.name,
      senderSource: sender.source,
      errorMessage: !sender.email
        ? 'Adresse expéditeur manquante : configurez la variable d’environnement serveur RESEND_SENDER_EMAIL avec une adresse d’un domaine vérifié dans Resend.'
        : 'Adresse expéditeur invalide : vérifiez la variable d’environnement serveur RESEND_SENDER_EMAIL.'
    };
  }

  return {
    configured: true,
    incomplete: false,
    provider: 'resend',
    code: 'OK',
    missingFields: [],
    senderEmail: sender.email,
    senderName: sender.name,
    senderSource: sender.source,
    errorMessage: ''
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

export const ELECTROMEN_EMAIL_LOGO_URL =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuCYQK9PHK1gxPYmsjSpM_WzArRpu3_NpauDk6vI_qVevEsnKANKxumB_VZQl8HRRqW4P8Od5XOJ4Fux7G9O8CMLXh1671NfdLfV5pZ-qOYBY6-qkri1HLIefnkxFKYsWA06s6Xix5hj26MVCs-Cl28xSDEgbcuWJCnF6dni86E2RzGgdv6JgPzsJp8LN3x78yez4MqF6EOf5-k0VknrCJB_xjbzW43R2NnrApiO3dc1z8mWQ5vQDcc50XM16IymZEbat4M';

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
  ctaButton?: {
    label: string;
    url: string;
  };
  closingNote?: string;
}

function sanitizeHttpsActionUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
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
  const cleanCtaUrl = template.ctaButton ? sanitizeHttpsActionUrl(template.ctaButton.url) : '';
  const cleanCtaLabel = template.ctaButton ? sanitizeSingleLineEmailText(template.ctaButton.label) : '';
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
  if (cleanCtaUrl && cleanCtaLabel) {
    textLines.push('', `${cleanCtaLabel} : ${cleanCtaUrl}`);
  }
  textLines.push('', cleanClosing, '', 'ELECTRO-MEN — Message automatique.');

  const highlightHtml = template.highlightCode?.code
    ? `
      <div class="em-otp-box" style="margin:20px 0;padding:18px 20px;background-color:#ffffff;border:2px solid #d4af37;border-radius:8px;text-align:center;">
        <div style="font-size:12px;color:#111111;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">
          ${escapeHtml(sanitizeEmailText(template.highlightCode.label))}
        </div>
        <div style="font-family:'Courier New',Courier,monospace;font-size:30px;font-weight:800;letter-spacing:8px;color:#000000;">
          ${escapeHtml(sanitizeEmailText(template.highlightCode.code))}
        </div>
      </div>`
    : '';

  const summaryHtml =
    cleanRows.length > 0
      ? `
      <div class="em-summary-box" style="margin:18px 0;border:1.5px solid #d4af37;border-radius:8px;overflow:hidden;background-color:#ffffff;color:#000000;">
        ${
          template.summaryTitle
            ? `<div class="em-summary-head" style="padding:10px 14px;background-color:#ffffff;border-bottom:2px solid #d4af37;font-size:12px;font-weight:800;color:#000000;text-transform:uppercase;letter-spacing:0.04em;">
                 ${escapeHtml(sanitizeEmailText(template.summaryTitle))}
               </div>`
            : ''
        }
        <table class="em-summary-table" role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="border-collapse:collapse;background-color:#ffffff;color:#000000;">
          ${cleanRows
            .map(
              (row, idx) => `
              <tr class="em-summary-row" bgcolor="#ffffff" style="background-color:#ffffff;">
                <td class="em-summary-label" bgcolor="#ffffff" style="padding:10px 14px;font-size:13px;color:#111111;font-weight:600;width:42%;vertical-align:top;background-color:#ffffff;${
                  idx < cleanRows.length - 1 ? 'border-bottom:1px solid #e5dcc5;' : ''
                }">
                  ${escapeHtml(row.label)}
                </td>
                <td class="em-summary-value" bgcolor="#ffffff" style="padding:10px 14px;font-size:13px;color:#000000;font-weight:700;vertical-align:top;word-break:break-word;background-color:#ffffff;${
                  idx < cleanRows.length - 1 ? 'border-bottom:1px solid #e5dcc5;' : ''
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
        `<p class="em-text" style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#111111;word-break:break-word;">${escapeHtml(paragraph)}</p>`
    )
    .join('');

  const ctaHtml =
    cleanCtaUrl && cleanCtaLabel
      ? `<div style="margin:22px 0 8px 0;text-align:center;">
           <a class="em-cta-btn" href="${escapeHtml(cleanCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 24px;background-color:#d4af37;border:1.5px solid #9a720e;border-radius:8px;color:#000000 !important;font-size:14px;font-weight:800;text-decoration:none !important;letter-spacing:0.02em;">
             ${escapeHtml(cleanCtaLabel)}
           </a>
         </div>`
      : '';

  const compactHtml = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1.0">',
    '<meta name="color-scheme" content="light only">',
    '<meta name="supported-color-schemes" content="light only">',
    '<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">',
    `<title>${escapeHtml(cleanSubject)}</title>`,
    '<style type="text/css">',
    ':root{color-scheme:light only;supported-color-schemes:light only;}',
    'a,a:link,a:visited{color:#111111 !important;text-decoration:none !important;}',
    '.em-summary-value a,.em-summary-value a:link,.em-summary-value a:visited{color:#000000 !important;text-decoration:none !important;}',
    '.em-cta-btn,.em-cta-btn:link,.em-cta-btn:visited{color:#000000 !important;background-color:#d4af37 !important;border:1.5px solid #9a720e !important;text-decoration:none !important;}',
    '[data-ogsc] .em-body,[data-ogsb] .em-body,[data-ogsc] .em-outer,[data-ogsb] .em-outer,[data-ogsc] .em-card,[data-ogsb] .em-card,[data-ogsc] .em-header,[data-ogsb] .em-header,[data-ogsc] .em-content,[data-ogsb] .em-content,[data-ogsc] .em-summary-box,[data-ogsb] .em-summary-box,[data-ogsc] .em-summary-head,[data-ogsb] .em-summary-head,[data-ogsc] .em-summary-label,[data-ogsb] .em-summary-label,[data-ogsc] .em-summary-value,[data-ogsb] .em-summary-value,[data-ogsc] .em-otp-box,[data-ogsb] .em-otp-box,[data-ogsc] .em-footer,[data-ogsb] .em-footer,[data-ogsc] .em-text,[data-ogsb] .em-text{background-color:#ffffff !important;color:#000000 !important;}',
    '@media (prefers-color-scheme: dark){',
    'body,.em-body,.em-outer,.em-card,.em-header,.em-content,.em-summary-box,.em-summary-head,.em-summary-table,.em-summary-row,.em-summary-label,.em-summary-value,.em-otp-box,.em-footer,.em-text{background-color:#ffffff !important;color:#000000 !important;}',
    '.em-cta-btn,.em-cta-btn:link,.em-cta-btn:visited{background-color:#d4af37 !important;color:#000000 !important;}',
    '}',
    '@media only screen and (max-width:600px){',
    '.em-outer-pad{padding:10px 6px !important;}',
    '.em-header-pad{padding:16px 16px !important;}',
    '.em-body-pad{padding:18px 16px !important;}',
    '.em-footer-pad{padding:12px 16px !important;}',
    '.em-summary-row td{display:block !important;width:100% !important;box-sizing:border-box !important;}',
    '.em-summary-label{padding:10px 12px 2px 12px !important;border-bottom:none !important;font-size:12px !important;}',
    '.em-summary-value{padding:2px 12px 10px 12px !important;font-size:14px !important;}',
    '.em-cta-btn{display:block !important;width:100% !important;box-sizing:border-box !important;text-align:center !important;padding:14px 16px !important;font-size:15px !important;}',
    '}',
    '</style>',
    '</head>',
    '<body class="em-body" bgcolor="#ffffff" style="margin:0;padding:0;background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#111111;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">',
    '<table class="em-outer" role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="border-collapse:collapse;background-color:#ffffff;"><tr><td class="em-outer em-outer-pad" align="center" bgcolor="#ffffff" style="padding:20px 12px;background-color:#ffffff;">',
    '<table class="em-card" role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="max-width:560px;background-color:#ffffff;color:#111111;border:2px solid #d4af37;border-radius:10px;overflow:hidden;">',
    '<tr><td class="em-header em-header-pad" bgcolor="#ffffff" style="padding:18px 24px;background-color:#ffffff;color:#000000;border-bottom:3px solid #d4af37;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="border-collapse:collapse;background-color:#ffffff;"><tr>',
    `<td width="64" valign="middle" bgcolor="#ffffff" style="width:64px;padding-right:12px;background-color:#ffffff;"><img src="${ELECTROMEN_EMAIL_LOGO_URL}" alt="ELECTRO-MEN" width="52" height="52" style="display:block;width:52px;height:52px;border-radius:10px;border:2px solid #d4af37;background-color:#ffffff;object-fit:cover;"></td>`,
    `<td valign="middle" bgcolor="#ffffff" style="background-color:#ffffff;"><div style="font-size:17px;font-weight:800;letter-spacing:0.06em;color:#000000;line-height:1.2;">ELECTRO<span style="color:#9a720e;">-MEN</span></div><div style="font-size:12px;color:#111111;font-weight:600;margin-top:3px;line-height:1.3;">${escapeHtml(cleanSubtitle)}</div></td>`,
    '</tr></table>',
    '</td></tr><tr><td class="em-content em-body-pad" bgcolor="#ffffff" style="padding:24px;background-color:#ffffff;color:#111111;">',
    `<p class="em-text" style="margin:0 0 12px 0;font-size:15px;line-height:1.5;color:#000000;font-weight:700;">${escapeHtml(cleanGreeting)}</p>`,
    `<p class="em-text" style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#111111;">${escapeHtml(cleanIntro)}</p>`,
    highlightHtml.replace(/\n\s+/g, ''),
    summaryHtml.replace(/\n\s+/g, ''),
    paragraphsHtml,
    ctaHtml.replace(/\n\s+/g, ''),
    `<p class="em-text" style="margin:18px 0 0 0;font-size:13px;line-height:1.5;color:#000000;font-weight:600;">${escapeHtml(cleanClosing)}</p>`,
    '</td></tr><tr><td class="em-footer em-footer-pad" bgcolor="#ffffff" style="padding:14px 24px;background-color:#ffffff;border-top:2px solid #d4af37;font-size:11px;line-height:1.5;color:#111111;">',
    '<strong style="color:#000000;">ELECTRO<span style="color:#9a720e;">-MEN</span></strong> — Message automatique, merci de ne pas y répondre directement.',
    '</td></tr></table></td></tr></table></body></html>'
  ].join('');

  return {
    subject: cleanSubject,
    text: textLines.join('\n'),
    html: compactHtml
  };
}

async function sendEmailMessage(params: {
  to: string;
  recipientName?: string;
  subject: string;
  text: string;
  html: string;
  context?: string;
}): Promise<{ messageId?: string; statusCode: number }> {
  const diagContext = params.context || 'transactional-email';
  const status = getEmailConfigurationStatus();
  if (!status.configured) {
    console.error(`[ELECTRO-MEN Email][Resend] Configuration invalide [${status.code}] (${diagContext}) : ${status.errorMessage}`);
    recordEmailDeliveryDiagnostic({
      ok: false,
      context: diagContext,
      code: status.code === 'OK' ? 'EMAIL_NOT_CONFIGURED' : status.code,
      message: status.errorMessage
    });
    throw new EmailDeliveryNotConfiguredError(
      status.errorMessage,
      status.code === 'OK' ? 'EMAIL_NOT_CONFIGURED' : status.code
    );
  }

  const cleanRecipient = sanitizeSingleLineEmailText(params.to);
  if (!cleanRecipient || /[<>\r\n]/.test(cleanRecipient) || !looksLikeEmailAddress(cleanRecipient)) {
    const msg = 'Adresse e-mail destinataire invalide.';
    recordEmailDeliveryDiagnostic({
      ok: false,
      context: diagContext,
      code: 'EMAIL_RECIPIENT_INVALID',
      message: msg
    });
    throw new EmailDeliveryError(msg, { code: 'EMAIL_RECIPIENT_INVALID' });
  }
  const cleanSubjectHeader = sanitizeSingleLineEmailText(params.subject, 'Notification ELECTRO-MEN');
  const sender = resolveResendSender();
  const resendApiKey = cleanEnvValue(process.env.RESEND_API_KEY);
  const startedAt = Date.now();

  let response: Response;
  try {
    response = await fetch(RESEND_API_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(RESEND_API_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        from: sender.from,
        to: [cleanRecipient],
        subject: cleanSubjectHeader,
        html: params.html,
        text: params.text
      })
    });
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const isTimeout =
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError' || /timeout|aborted/i.test(error.message));
    const rawMsg = error instanceof Error ? error.message : String(error);
    const safeMsg = sanitizeEmailErrorText(rawMsg, resendApiKey) || 'Erreur réseau inconnue';
    const errCode: EmailErrorCode = isTimeout ? 'EMAIL_TIMEOUT' : 'EMAIL_NETWORK_ERROR';
    const fullMsg = isTimeout
      ? `Délai dépassé lors de la connexion à l’API Resend (${RESEND_API_TIMEOUT_MS}ms).`
      : `Impossible de joindre l’API Resend : ${safeMsg}`;
    console.error(`[ELECTRO-MEN Email][Resend] Erreur réseau (${diagContext}) [${errCode}] (${durationMs}ms):`, safeMsg);
    recordEmailDeliveryDiagnostic({
      ok: false,
      context: diagContext,
      code: errCode,
      message: fullMsg
    });
    throw new EmailDeliveryError(fullMsg, { code: errCode });
  }

  if (!response.ok) {
    const durationMs = Date.now() - startedAt;
    const rawDetails = await response.text().catch(() => '');
    let parsedName = '';
    let parsedMessage = '';
    try {
      const parsed = JSON.parse(rawDetails) as { name?: unknown; code?: unknown; message?: unknown };
      parsedName =
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim()
          : typeof parsed.code === 'string'
            ? parsed.code.trim()
            : '';
      parsedMessage = typeof parsed.message === 'string' ? parsed.message.trim() : '';
    } catch {
      // Fallback to raw response text below
    }

    const resendExactMessage = parsedMessage
      ? parsedName
        ? `${parsedMessage} (${parsedName})`
        : parsedMessage
      : rawDetails.trim() || response.statusText || 'Réponse d’erreur vide';

    const safeExactMessage = sanitizeEmailErrorText(resendExactMessage, resendApiKey);
    const errCode: EmailErrorCode =
      response.status === 401 || response.status === 403
        ? 'EMAIL_PROVIDER_AUTH_FAILED'
        : 'EMAIL_PROVIDER_REJECTED';
    const fullErrorMessage = `Erreur Resend (${response.status}) : ${safeExactMessage}`;

    console.error(
      `[ELECTRO-MEN Email][Resend] Échec API (${diagContext}) [${errCode}] HTTP ${response.status} (${durationMs}ms):`,
      sanitizeEmailErrorText(rawDetails || safeExactMessage, resendApiKey)
    );
    recordEmailDeliveryDiagnostic({
      ok: false,
      context: diagContext,
      code: errCode,
      statusCode: response.status,
      message: fullErrorMessage
    });
    throw new EmailDeliveryError(fullErrorMessage, { code: errCode, statusCode: response.status });
  }

  const rawSuccessBody = await response.text().catch(() => '');
  let messageId: string | undefined;
  try {
    const parsedSuccess = rawSuccessBody
      ? (JSON.parse(rawSuccessBody) as { id?: unknown; messageId?: unknown })
      : null;
    if (parsedSuccess && typeof parsedSuccess.id === 'string' && parsedSuccess.id.trim()) {
      messageId = parsedSuccess.id.trim();
    } else if (parsedSuccess && typeof parsedSuccess.messageId === 'string' && parsedSuccess.messageId.trim()) {
      messageId = parsedSuccess.messageId.trim();
    }
  } catch {
    // Non-JSON 2xx response is still considered accepted by Resend
  }

  const elapsedMs = Date.now() - startedAt;
  recordEmailDeliveryDiagnostic({
    ok: true,
    context: diagContext,
    statusCode: response.status,
    ...(messageId ? { messageId } : {}),
    message: messageId
      ? `E-mail accepté par Resend HTTP ${response.status} (id: ${messageId}, ${elapsedMs}ms).`
      : `E-mail accepté par Resend HTTP ${response.status} (${elapsedMs}ms).`
  });
  console.info(
    `[ELECTRO-MEN Email][Resend] Envoi accepté (${diagContext}) HTTP ${response.status}${messageId ? ` id=${messageId}` : ''} en ${elapsedMs}ms`
  );
  return { ...(messageId ? { messageId } : {}), statusCode: response.status };
}

const pendingEmailWork = new Set<Promise<unknown>>();

export function registerBackgroundWork(task: Promise<unknown>): void {
  const safeTask = task
    .catch((error) => {
      console.warn('[ELECTRO-MEN Background] Tâche asynchrone interrompue:', error instanceof Error ? error.message : String(error));
    })
    .finally(() => {
      pendingEmailWork.delete(safeTask);
    });
  pendingEmailWork.add(safeTask);
  try {
    waitUntil(safeTask);
  } catch {
    // Fallback to standard Node async execution outside Vercel runtime
  }
}

export async function flushPendingEmailNotifications(): Promise<void> {
  while (pendingEmailWork.size > 0) {
    await Promise.allSettled(Array.from(pendingEmailWork));
  }
}

export async function trySendTransactionalEmail(
  context: string,
  sendFn: () => Promise<{ messageId?: string; statusCode: number } | void>
): Promise<{ sent: boolean; messageId?: string; statusCode?: number; warning?: string }> {
  const status = getEmailConfigurationStatus();
  if (!status.configured) {
    console.error(`[ELECTRO-MEN Email] Envoi impossible (${context}) :`, status.errorMessage);
    return { sent: false, warning: status.errorMessage };
  }
  const startedAt = Date.now();
  try {
    const result = await sendFn();
    return {
      sent: true,
      ...(result && typeof result === 'object' && result.messageId ? { messageId: result.messageId } : {}),
      ...(result && typeof result === 'object' && typeof result.statusCode === 'number'
        ? { statusCode: result.statusCode }
        : {})
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[ELECTRO-MEN Email] Échec envoi (${context}, ${Date.now() - startedAt}ms):`, message);
    return { sent: false, warning: message };
  }
}

export function dispatchTransactionalEmailInBackground(
  context: string,
  sendFn: () => Promise<{ messageId?: string; statusCode: number } | void>
): boolean {
  const status = getEmailConfigurationStatus();
  if (!status.configured) {
    console.error(`[ELECTRO-MEN Email] Envoi différé impossible (${context}) :`, status.errorMessage);
    return false;
  }
  const backgroundPromise = trySendTransactionalEmail(context, sendFn);
  registerBackgroundWork(backgroundPromise);
  return true;
}

export interface BatchEmailResult {
  total: number;
  sentCount: number;
  failedCount: number;
  errors: Array<{ email: string; error: string }>;
}

export async function sendEmailsInControlledBatches<T extends { email: string }>(
  context: string,
  recipients: readonly T[],
  sendForRecipient: (recipient: T) => Promise<void>,
  options: { batchSize?: number } = {}
): Promise<BatchEmailResult> {
  const batchSize = Math.max(1, Math.min(10, Math.floor(options.batchSize ?? 5)));
  const status = getEmailConfigurationStatus();
  if (!status.configured) {
    console.error(`[ELECTRO-MEN Email] Diffusion impossible (${context}) :`, status.errorMessage);
    return {
      total: recipients.length,
      sentCount: 0,
      failedCount: recipients.length,
      errors: recipients.map((r) => ({ email: r.email, error: status.errorMessage }))
    };
  }

  let sentCount = 0;
  let failedCount = 0;
  const errors: Array<{ email: string; error: string }> = [];

  for (let i = 0; i < recipients.length; i += batchSize) {
    const chunk = recipients.slice(i, i + batchSize);
    const outcomes = await Promise.allSettled(
      chunk.map(async (recipient) => {
        await sendForRecipient(recipient);
      })
    );

    outcomes.forEach((outcome, idx) => {
      const recipientEmail = chunk[idx]?.email || 'inconnu';
      if (outcome.status === 'fulfilled') {
        sentCount += 1;
      } else {
        failedCount += 1;
        const msg = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
        errors.push({ email: recipientEmail, error: msg });
        console.error(`[ELECTRO-MEN Email] Échec diffusion (${context} -> ${recipientEmail}) :`, msg);
      }
    });
  }

  console.info(
    `[ELECTRO-MEN Email] Lot (${context}) terminé : ${sentCount}/${recipients.length} envoyé(s), ${failedCount} échec(s).`
  );

  return {
    total: recipients.length,
    sentCount,
    failedCount,
    errors
  };
}

export function dispatchBatchEmailsInBackground<T extends { email: string }>(
  context: string,
  recipients: readonly T[],
  sendForRecipient: (recipient: T) => Promise<void>,
  options: { batchSize?: number } = {}
): { queued: boolean; total: number; warning?: string } {
  const status = getEmailConfigurationStatus();
  if (!status.configured) {
    console.error(`[ELECTRO-MEN Email] Diffusion différée impossible (${context}) :`, status.errorMessage);
    return { queued: false, total: recipients.length, warning: status.errorMessage };
  }
  if (recipients.length === 0) {
    return { queued: false, total: 0 };
  }
  const batchPromise = sendEmailsInControlledBatches(context, recipients, sendForRecipient, options);
  registerBackgroundWork(batchPromise);
  return { queued: true, total: recipients.length };
}

export const DEFAULT_INVESTOR_SPACE_URL = 'https://electromen.bf/?tab=profil';
export const DEFAULT_INVESTOR_OFFERS_URL = 'https://electromen.bf/?tab=bourse';

function resolveInvestorCtaUrl(customUrl?: string, fallbackUrl = DEFAULT_INVESTOR_SPACE_URL): string {
  return sanitizeHttpsActionUrl(customUrl) || fallbackUrl;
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
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'investor-password-reset-otp', ...content });
}

export async function sendClientVerificationOtpEmail(params: {
  to: string;
  recipientName?: string;
  code: string;
  expiresMinutes?: number;
}): Promise<{ messageId?: string; statusCode: number }> {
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
  return sendEmailMessage({ to: params.to, recipientName: safeName, context: 'client-verification-otp', ...content });
}

export async function sendAccountWelcomeEmail(params: {
  to: string;
  recipientName: string;
  accountKind: 'client' | 'investor';
  phone?: string;
  statusLabel?: string;
  investorSpaceUrl?: string;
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
      ...(isInvestor
        ? {
            ctaButton: {
              label: 'Accéder à mon espace investisseur',
              url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_SPACE_URL)
            }
          }
        : {}),
      closingNote: 'Bienvenue chez ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: isInvestor ? 'investor-welcome' : 'client-welcome', ...content });
}

export async function sendPasswordChangedNotificationEmail(params: {
  to: string;
  recipientName?: string;
  methodLabel: string;
  changedAt?: string;
  investorSpaceUrl?: string;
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
      ctaButton: {
        label: 'Accéder à mon espace investisseur',
        url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_SPACE_URL)
      },
      closingNote: 'Cordialement, La sécurité ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'password-changed', ...content });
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
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'order-confirmation', ...content });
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
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'order-status-update', ...content });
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
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'course-enrollment', ...content });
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
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'course-status-update', ...content });
}

export async function sendInvestorStatusUpdateEmail(params: {
  to: string;
  investorName: string;
  statusLabel: string;
  reason?: string;
  investorSpaceUrl?: string;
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
        'Vous pouvez consulter les détails de votre dossier directement depuis votre espace investisseur.'
      ],
      ctaButton: {
        label: 'Accéder à mon espace investisseur',
        url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_SPACE_URL)
      },
      closingNote: 'Cordialement, L’administration ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'investor-status-update', ...content });
}

export async function sendSubscriptionStatusUpdateEmail(params: {
  to: string;
  investorName: string;
  operationTitle: string;
  shares: number;
  amountFcfa: number;
  statusLabel: string;
  note?: string;
  investorSpaceUrl?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.investorName, 'Investisseur');
  const content = buildClassicEmailContent(
    `ELECTRO-MEN - Suivi de souscription (${params.operationTitle})`,
    {
      subtitle: 'Espace Investisseur • Souscriptions',
      greeting: `Bonjour ${safeName},`,
      intro: 'Votre dossier d’investissement a été mis à jour par l’administration ELECTRO-MEN.',
      summaryTitle: 'Détails de l’investissement',
      summaryRows: [
        { label: 'Offre / Opération', value: params.operationTitle },
        { label: 'Nombre de parts', value: String(params.shares) },
        { label: 'Montant total', value: `${params.amountFcfa.toLocaleString('fr-FR')} FCFA` },
        { label: 'Nouveau statut', value: params.statusLabel },
        ...(params.note ? [{ label: 'Précision', value: params.note }] : [])
      ],
      bodyParagraphs: [
        'Consultez votre tableau de bord investisseur pour suivre l’état complet de votre portefeuille.'
      ],
      ctaButton: {
        label: 'Accéder à mon espace investisseur',
        url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_SPACE_URL)
      },
      closingNote: 'Cordialement, La Direction ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'subscription-status-update', ...content });
}

export async function sendFundOperationStatusEmail(params: {
  to: string;
  investorName: string;
  reference: string;
  operationType: 'depot' | 'retrait';
  amountFcfa: number;
  approved: boolean;
  statusLabel?: string;
  newWalletBalance?: number;
  reason?: string;
  investorSpaceUrl?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.investorName, 'Investisseur');
  const opLabel = params.operationType === 'depot' ? 'Dépôt sur portefeuille' : 'Demande de retrait';
  const resolvedStatus = params.statusLabel || (params.approved ? 'Confirmé' : 'Refusé');
  const isProcessing = resolvedStatus === 'En cours de traitement';

  const intro = isProcessing
    ? `Votre ${params.operationType === 'retrait' ? 'demande de retrait' : 'demande de dépôt'} (${params.reference}) est actuellement en cours de traitement par l’administration ELECTRO-MEN.`
    : params.approved
      ? `Votre ${params.operationType === 'retrait' ? 'demande de retrait' : 'dépôt'} (${params.reference}) a été validé et appliqué à votre portefeuille.`
      : `Votre ${params.operationType === 'retrait' ? 'demande de retrait' : 'demande de dépôt'} (${params.reference}) a été refusé par l’administration.`;

  const content = buildClassicEmailContent(
    `ELECTRO-MEN - ${opLabel} : ${resolvedStatus} (${params.reference})`,
    {
      subtitle: 'Espace Investisseur • Portefeuille',
      greeting: `Bonjour ${safeName},`,
      intro,
      summaryTitle: 'Récapitulatif de l’opération',
      summaryRows: [
        { label: 'Référence', value: params.reference },
        { label: 'Opération', value: opLabel },
        { label: 'Montant', value: `${params.amountFcfa.toLocaleString('fr-FR')} FCFA` },
        { label: 'Statut', value: resolvedStatus },
        ...(typeof params.newWalletBalance === 'number'
          ? [{ label: 'Nouveau solde portefeuille', value: `${params.newWalletBalance.toLocaleString('fr-FR')} FCFA` }]
          : []),
        ...(params.reason ? [{ label: params.approved ? 'Note' : 'Motif', value: params.reason }] : [])
      ],
      bodyParagraphs: [
        'Votre historique financier reste consultable à tout moment depuis votre espace investisseur.'
      ],
      ctaButton: {
        label: 'Accéder à mon espace investisseur',
        url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_SPACE_URL)
      },
      closingNote: 'Cordialement, L’administration ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'fund-operation-status', ...content });
}

export async function sendInvestorProfitDistributionEmail(params: {
  to: string;
  investorName: string;
  amountFcfa: number;
  operationTitle: string;
  sector: string;
  period: string;
  distributedAt: string;
  newWalletBalance: number;
  totalDividendsEarned: number;
  notes?: string;
  investorSpaceUrl?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.investorName, 'Investisseur');
  const content = buildClassicEmailContent(
    `ELECTRO-MEN - Bénéfices crédités (+${params.amountFcfa.toLocaleString('fr-FR')} FCFA)`,
    {
      subtitle: 'Espace Investisseur • Distribution de Bénéfices',
      greeting: `Bonjour ${safeName},`,
      intro: 'Une nouvelle distribution de bénéfices vient d’être validée par l’administration ELECTRO-MEN et créditée sur votre portefeuille.',
      summaryTitle: 'Détail de votre versement',
      summaryRows: [
        { label: 'Montant crédité', value: `+${params.amountFcfa.toLocaleString('fr-FR')} FCFA` },
        { label: 'Offre concernée', value: `${params.operationTitle} (${params.sector})` },
        { label: 'Période', value: params.period },
        { label: 'Date', value: params.distributedAt },
        { label: 'Nouveau solde portefeuille', value: `${params.newWalletBalance.toLocaleString('fr-FR')} FCFA` },
        { label: 'Cumul total des gains', value: `${params.totalDividendsEarned.toLocaleString('fr-FR')} FCFA` }
      ],
      bodyParagraphs: [
        ...(params.notes ? [`Note officielle : ${params.notes}`] : []),
        'Ce montant est disponible immédiatement dans votre portefeuille investisseur.'
      ],
      ctaButton: {
        label: 'Accéder à mon espace investisseur',
        url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_SPACE_URL)
      },
      closingNote: 'Merci pour votre confiance. La Direction ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'profit-distribution', ...content });
}

export async function sendInvestorOfferNotificationEmail(params: {
  to: string;
  investorName: string;
  eventKind: 'published' | 'updated' | 'closed' | 'global_status';
  operationTitle: string;
  sector?: string;
  sharePrice?: number;
  yieldRate?: string;
  duration?: string;
  offerStatusLabel: string;
  summaryNote?: string;
  investorSpaceUrl?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.investorName, 'Investisseur');
  const subjectByKind: Record<typeof params.eventKind, string> = {
    published: `ELECTRO-MEN - Nouvelle offre d’investissement disponible (${params.operationTitle})`,
    updated: `ELECTRO-MEN - Mise à jour de l’offre d’investissement (${params.operationTitle})`,
    closed: `ELECTRO-MEN - Clôture / modification d’offre (${params.operationTitle})`,
    global_status: `ELECTRO-MEN - ${params.offerStatusLabel} des investissements`
  };
  const introByKind: Record<typeof params.eventKind, string> = {
    published: 'Une nouvelle opportunité d’investissement vient d’être publiée dans votre espace investisseur ELECTRO-MEN.',
    updated: 'Les caractéristiques d’une offre d’investissement ELECTRO-MEN viennent d’être mises à jour par l’administration.',
    closed: 'Le statut d’une offre d’investissement ELECTRO-MEN vient d’être modifié par l’administration.',
    global_status: 'L’administration ELECTRO-MEN vient de mettre à jour l’ouverture générale des souscriptions investisseurs.'
  };

  const content = buildClassicEmailContent(subjectByKind[params.eventKind], {
    subtitle: 'Espace Investisseur • Offres & Opérations',
    greeting: `Bonjour ${safeName},`,
    intro: introByKind[params.eventKind],
    summaryTitle: 'Informations sur l’offre',
    summaryRows: [
      { label: 'Offre / Opération', value: params.operationTitle },
      ...(params.sector ? [{ label: 'Secteur', value: params.sector }] : []),
      { label: 'Statut actuel', value: params.offerStatusLabel },
      ...(typeof params.sharePrice === 'number' && params.sharePrice > 0
        ? [{ label: 'Prix de la part', value: `${params.sharePrice.toLocaleString('fr-FR')} FCFA` }]
        : []),
      ...(params.yieldRate ? [{ label: 'Rendement estimé', value: params.yieldRate }] : []),
      ...(params.duration ? [{ label: 'Durée du cycle', value: params.duration }] : [])
    ],
    bodyParagraphs: [
      ...(params.summaryNote ? [params.summaryNote] : []),
      'Connectez-vous à votre espace investisseur pour consulter les détails complets et la clause contractuelle associée.'
    ],
    ctaButton: {
      label: 'Accéder à mon espace investisseur',
      url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_OFFERS_URL)
    },
    closingNote: 'Cordialement, La Direction ELECTRO-MEN.'
  });
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: `investor-offer-${params.eventKind}`, ...content });
}

export async function sendInvestorAnnouncementOrTermsEmail(params: {
  to: string;
  investorName: string;
  category: 'annonce' | 'conditions_generales' | 'clauses_investisseurs';
  title: string;
  message: string;
  publishedBy?: string;
  publishedAt?: string;
  investorSpaceUrl?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.investorName, 'Investisseur');
  const categoryLabels: Record<typeof params.category, string> = {
    annonce: 'Annonce importante',
    conditions_generales: 'Mise à jour des Conditions Générales',
    clauses_investisseurs: 'Modification des Clauses Investisseurs'
  };
  const categoryLabel = categoryLabels[params.category];
  const timestamp = params.publishedAt || new Date().toLocaleDateString('fr-FR', { timeZone: 'Africa/Ouagadougou' });
  const messageLines = params.message
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const content = buildClassicEmailContent(`ELECTRO-MEN - ${categoryLabel} : ${params.title}`, {
    subtitle: `Espace Investisseur • ${categoryLabel}`,
    greeting: `Bonjour ${safeName},`,
    intro:
      params.category === 'annonce'
        ? 'L’administration ELECTRO-MEN vous transmet une communication officielle importante concernant votre espace investisseur.'
        : 'L’administration ELECTRO-MEN a publié une mise à jour des conditions générales ou des clauses applicables aux investisseurs.',
    summaryTitle: 'Détails de la publication',
    summaryRows: [
      { label: 'Type', value: categoryLabel },
      { label: 'Objet', value: params.title },
      { label: 'Date', value: timestamp },
      ...(params.publishedBy ? [{ label: 'Publié par', value: params.publishedBy }] : [])
    ],
    bodyParagraphs:
      messageLines.length > 0
        ? messageLines
        : ['Consultez votre espace investisseur pour prendre connaissance des derniers documents officiels.'],
    ctaButton: {
      label: 'Accéder à mon espace investisseur',
      url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_SPACE_URL)
    },
    closingNote: 'Cordialement, L’administration ELECTRO-MEN.'
  });
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: `announcement-${params.category}`, ...content });
}

export async function sendInvestorWalletAdjustmentEmail(params: {
  to: string;
  investorName: string;
  deltaFcfa: number;
  newWalletBalance: number;
  reason: string;
  adjustedAt: string;
  investorSpaceUrl?: string;
}): Promise<void> {
  const safeName = sanitizeEmailText(params.investorName, 'Investisseur');
  const signedDelta = `${params.deltaFcfa >= 0 ? '+' : '-'}${Math.abs(params.deltaFcfa).toLocaleString('fr-FR')} FCFA`;
  const content = buildClassicEmailContent(
    `ELECTRO-MEN - Mise à jour de votre portefeuille (${signedDelta})`,
    {
      subtitle: 'Espace Investisseur • Portefeuille',
      greeting: `Bonjour ${safeName},`,
      intro: 'Votre solde portefeuille investisseur vient d’être ajusté par l’administration ELECTRO-MEN.',
      summaryTitle: 'Récapitulatif de l’opération',
      summaryRows: [
        { label: 'Mouvement', value: signedDelta },
        { label: 'Nouveau solde portefeuille', value: `${params.newWalletBalance.toLocaleString('fr-FR')} FCFA` },
        { label: 'Date', value: params.adjustedAt },
        { label: 'Motif', value: params.reason }
      ],
      bodyParagraphs: [
        'Votre relevé de portefeuille a été mis à jour dans votre espace investisseur.'
      ],
      ctaButton: {
        label: 'Accéder à mon espace investisseur',
        url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_SPACE_URL)
      },
      closingNote: 'Cordialement, L’administration ELECTRO-MEN.'
    }
  );
  await sendEmailMessage({ to: params.to, recipientName: safeName, context: 'wallet-adjustment', ...content });
}

export async function sendAccountProfileUpdatedEmail(params: {
  to: string;
  recipientName?: string;
  changedFields: string[];
  updatedBy?: 'self' | 'admin';
  oldEmail?: string;
  newEmail?: string;
  isPreviousEmailAlert?: boolean;
  investorSpaceUrl?: string;
}): Promise<{ messageId?: string; statusCode: number }> {
  const safeName = sanitizeEmailText(params.recipientName, 'Utilisateur');
  const fieldsLabel = params.changedFields.length > 0 ? params.changedFields.join(', ') : 'Informations du compte';
  const timestamp = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Ouagadougou' });
  const isOldAlert = Boolean(params.isPreviousEmailAlert);
  const actorText = params.updatedBy === 'admin' ? 'l’administration ELECTRO-MEN' : 'vous-même depuis votre espace';

  const content = buildClassicEmailContent(
    isOldAlert
      ? 'ELECTRO-MEN - Alerte : modification de votre adresse e-mail'
      : 'ELECTRO-MEN - Confirmation de mise à jour de votre compte',
    {
      subtitle: isOldAlert ? 'Alerte de sécurité du compte' : 'Espace Membre • Mise à jour du profil',
      greeting: `Bonjour ${safeName},`,
      intro: isOldAlert
        ? `L’adresse e-mail associée à votre compte ELECTRO-MEN a été modifiée par ${actorText}.`
        : `Les informations de votre compte ELECTRO-MEN ont bien été mises à jour par ${actorText}.`,
      summaryTitle: 'Récapitulatif de la modification',
      summaryRows: [
        { label: 'Champs modifiés', value: fieldsLabel },
        ...(params.oldEmail && params.newEmail && params.oldEmail !== params.newEmail
          ? [
              { label: 'Ancienne adresse', value: params.oldEmail },
              { label: 'Nouvelle adresse', value: params.newEmail }
            ]
          : [{ label: 'Compte concerné', value: params.to }]),
        { label: 'Date et heure', value: timestamp }
      ],
      bodyParagraphs: [
        'Si vous n’êtes pas à l’origine de cette modification, contactez immédiatement l’administration ELECTRO-MEN afin de sécuriser votre compte.'
      ],
      ...(params.investorSpaceUrl
        ? {
            ctaButton: {
              label: 'Accéder à mon espace',
              url: resolveInvestorCtaUrl(params.investorSpaceUrl, DEFAULT_INVESTOR_SPACE_URL)
            }
          }
        : {}),
      closingNote: 'Cordialement, La sécurité ELECTRO-MEN.'
    }
  );
  return sendEmailMessage({
    to: params.to,
    recipientName: safeName,
    context: isOldAlert ? 'account-email-changed-alert' : 'account-profile-updated',
    ...content
  });
}

export async function sendAdminDiagnosticTestEmail(params: {
  to: string;
  requestedBy: string;
}): Promise<{ messageId?: string; statusCode: number; senderEmail: string; senderName: string }> {
  const status = getEmailConfigurationStatus();
  const safeName = sanitizeEmailText(params.requestedBy, 'Administrateur');
  const content = buildClassicEmailContent(
    'ELECTRO-MEN - Test de réception e-mail Resend',
    {
      subtitle: 'Diagnostic d’envoi e-mail • Administration',
      greeting: `Bonjour ${safeName},`,
      intro: 'Cet e-mail de test confirme que l’API officielle Resend accepte bien les envois depuis le serveur ELECTRO-MEN.',
      summaryTitle: 'Détails techniques du test',
      summaryRows: [
        { label: 'Destinataire', value: params.to },
        { label: 'Expéditeur', value: `${status.senderName} <${status.senderEmail}>` },
        { label: 'Date', value: new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Ouagadougou' }) }
      ],
      bodyParagraphs: [
        'Si vous recevez ce message dans votre boîte de réception (et non dans les spams), la configuration Resend est opérationnelle.'
      ],
      closingNote: 'ELECTRO-MEN — Test de diagnostic automatique.'
    }
  );
  const result = await sendEmailMessage({
    to: params.to,
    recipientName: safeName,
    context: 'admin-diagnostic-test',
    ...content
  });
  return {
    ...result,
    senderEmail: status.senderEmail,
    senderName: status.senderName
  };
}
