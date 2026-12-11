import { waitUntil } from '@vercel/functions';

export const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
export const BREVO_SENDER = {
  name: 'ELECTRO-MEN',
  email: 'franckkabore0121@gmail.com'
} as const;

const BREVO_API_TIMEOUT_MS = 8000;

export class EmailDeliveryNotConfiguredError extends Error {
  constructor(message = 'Clé API Brevo manquante : BREVO_API_KEY non configurée sur le serveur.') {
    super(message);
    this.name = 'EmailDeliveryNotConfiguredError';
  }
}

export class EmailDeliveryError extends Error {
  constructor(message = 'Impossible d’envoyer l’e-mail via Brevo pour le moment.') {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}

export interface EmailConfigurationStatus {
  configured: boolean;
  incomplete: boolean;
  provider: 'brevo' | null;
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

export function getEmailConfigurationStatus(env: NodeJS.ProcessEnv = process.env): EmailConfigurationStatus {
  const brevoKey = cleanEnvValue(env.BREVO_API_KEY);

  if (!brevoKey || isPlaceholderValue(brevoKey)) {
    return {
      configured: false,
      incomplete: false,
      provider: null,
      missingFields: ['BREVO_API_KEY'],
      errorMessage:
        'Clé API Brevo manquante : la variable d’environnement serveur BREVO_API_KEY n’est pas configurée.'
    };
  }

  if (brevoKey.startsWith('xsmtpsib-')) {
    return {
      configured: false,
      incomplete: true,
      provider: null,
      missingFields: ['BREVO_API_KEY'],
      errorMessage:
        'BREVO_API_KEY contient une clé SMTP (xsmtpsib-...) au lieu d’une clé API REST Brevo v3 (xkeysib-...).'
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
      <div style="margin:20px 0;padding:18px 20px;background-color:#fffdf5;border:2px solid #d4af37;border-radius:8px;text-align:center;">
        <div style="font-size:12px;color:#785706;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">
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
      <div style="margin:18px 0;border:1px solid #d4af37;border-radius:8px;overflow:hidden;background-color:#ffffff;">
        ${
          template.summaryTitle
            ? `<div style="padding:10px 14px;background-color:#faf6ea;border-bottom:1px solid #e5dcc5;font-size:12px;font-weight:700;color:#111111;text-transform:uppercase;letter-spacing:0.04em;">
                 ${escapeHtml(sanitizeEmailText(template.summaryTitle))}
               </div>`
            : ''
        }
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background-color:#ffffff;">
          ${cleanRows
            .map(
              (row, idx) => `
              <tr>
                <td style="padding:10px 14px;font-size:13px;color:#222222;font-weight:600;width:42%;background-color:#ffffff;${
                  idx < cleanRows.length - 1 ? 'border-bottom:1px solid #efe9d8;' : ''
                }">
                  ${escapeHtml(row.label)}
                </td>
                <td style="padding:10px 14px;font-size:13px;color:#000000;font-weight:700;background-color:#ffffff;${
                  idx < cleanRows.length - 1 ? 'border-bottom:1px solid #efe9d8;' : ''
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
        `<p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#111111;">${escapeHtml(paragraph)}</p>`
    )
    .join('');

  const ctaHtml =
    cleanCtaUrl && cleanCtaLabel
      ? `<div style="margin:20px 0 8px 0;text-align:center;">
           <a href="${escapeHtml(cleanCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;background-color:#b8860b;border:1px solid #9a720e;border-radius:8px;color:#ffffff !important;font-size:14px;font-weight:700;text-decoration:none !important;letter-spacing:0.02em;">
             ${escapeHtml(cleanCtaLabel)}
           </a>
         </div>`
      : '';

  const compactHtml = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1.0">',
    '<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">',
    `<title>${escapeHtml(cleanSubject)}</title>`,
    '<style type="text/css">a,a:link,a:visited{color:#9a720e !important;text-decoration:none !important;}</style>',
    '</head>',
    '<body style="margin:0;padding:20px 12px;background-color:#f7f5ef;font-family:Arial,Helvetica,sans-serif;color:#111111;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background-color:#f7f5ef;"><tr><td align="center">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1.5px solid #d4af37;border-radius:10px;overflow:hidden;">',
    '<tr><td style="padding:18px 24px;background-color:#111111;color:#ffffff;border-bottom:3px solid #d4af37;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;"><tr>',
    `<td width="64" valign="middle" style="width:64px;padding-right:12px;"><img src="${ELECTROMEN_EMAIL_LOGO_URL}" alt="ELECTRO-MEN" width="52" height="52" style="display:block;width:52px;height:52px;border-radius:10px;border:1.5px solid #d4af37;background-color:#111111;object-fit:cover;"></td>`,
    `<td valign="middle"><div style="font-size:17px;font-weight:800;letter-spacing:0.06em;color:#ffffff;line-height:1.2;">ELECTRO<span style="color:#d4af37;">-MEN</span></div><div style="font-size:12px;color:#e7dec8;margin-top:3px;line-height:1.3;">${escapeHtml(cleanSubtitle)}</div></td>`,
    '</tr></table>',
    '</td></tr><tr><td style="padding:24px;background-color:#ffffff;color:#111111;">',
    `<p style="margin:0 0 12px 0;font-size:15px;line-height:1.5;color:#000000;font-weight:700;">${escapeHtml(cleanGreeting)}</p>`,
    `<p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#111111;">${escapeHtml(cleanIntro)}</p>`,
    highlightHtml.replace(/\n\s+/g, ''),
    summaryHtml.replace(/\n\s+/g, ''),
    paragraphsHtml,
    ctaHtml.replace(/\n\s+/g, ''),
    `<p style="margin:18px 0 0 0;font-size:13px;line-height:1.5;color:#111111;font-weight:600;">${escapeHtml(cleanClosing)}</p>`,
    '</td></tr><tr><td style="padding:14px 24px;background-color:#faf6ea;border-top:1px solid #e5dcc5;font-size:11px;line-height:1.5;color:#222222;">',
    '<strong style="color:#9a720e;">ELECTRO-MEN</strong> — Message automatique, merci de ne pas y répondre directement.',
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
}): Promise<void> {
  const status = getEmailConfigurationStatus();
  if (!status.configured) {
    console.error(`[ELECTRO-MEN Email] Configuration Brevo invalide : ${status.errorMessage}`);
    throw new EmailDeliveryNotConfiguredError(status.errorMessage);
  }

  const cleanRecipient = sanitizeSingleLineEmailText(params.to);
  if (!cleanRecipient || /[<>\r\n]/.test(cleanRecipient) || !looksLikeEmailAddress(cleanRecipient)) {
    throw new EmailDeliveryError('Adresse e-mail destinataire invalide.');
  }
  const cleanSubjectHeader = sanitizeSingleLineEmailText(params.subject, 'Notification ELECTRO-MEN');
  const cleanToName = sanitizeSingleLineEmailText(params.recipientName, '');
  const brevoApiKey = cleanEnvValue(process.env.BREVO_API_KEY);
  const startedAt = Date.now();

  let response: Response;
  try {
    response = await fetch(BREVO_API_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(BREVO_API_TIMEOUT_MS),
      headers: {
        'api-key': brevoApiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        sender: {
          name: BREVO_SENDER.name,
          email: BREVO_SENDER.email
        },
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
    const rawMsg = error instanceof Error ? error.message : String(error);
    const safeMsg = sanitizeEmailErrorText(rawMsg, brevoApiKey) || 'Erreur réseau inconnue';
    console.error(`[ELECTRO-MEN Email] Erreur réseau API Brevo (${durationMs}ms):`, safeMsg);
    throw new EmailDeliveryError(`Impossible de joindre l’API Brevo : ${safeMsg}`);
  }

  if (!response.ok) {
    const durationMs = Date.now() - startedAt;
    const rawDetails = await response.text().catch(() => '');
    let parsedCode = '';
    let parsedMessage = '';
    try {
      const parsed = JSON.parse(rawDetails) as { code?: unknown; message?: unknown };
      parsedCode = typeof parsed.code === 'string' ? parsed.code.trim() : '';
      parsedMessage = typeof parsed.message === 'string' ? parsed.message.trim() : '';
    } catch {
      // Fallback to raw response text below
    }

    const brevoExactMessage = parsedMessage
      ? parsedCode
        ? `${parsedMessage} (${parsedCode})`
        : parsedMessage
      : rawDetails.trim() || response.statusText || 'Réponse d’erreur vide';

    const safeExactMessage = sanitizeEmailErrorText(brevoExactMessage, brevoApiKey);
    const fullErrorMessage = `Erreur Brevo (${response.status}) : ${safeExactMessage}`;

    console.error(
      `[ELECTRO-MEN Email] Échec API Brevo HTTP ${response.status} (${durationMs}ms):`,
      sanitizeEmailErrorText(rawDetails || safeExactMessage, brevoApiKey)
    );
    throw new EmailDeliveryError(fullErrorMessage);
  }

  console.info(`[ELECTRO-MEN Email] Envoi réussi via API HTTP Brevo v3 en ${Date.now() - startedAt}ms`);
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
  const status = getEmailConfigurationStatus();
  if (!status.configured) {
    console.error(`[ELECTRO-MEN Email] Envoi impossible (${context}) :`, status.errorMessage);
    return { sent: false, warning: status.errorMessage };
  }
  const startedAt = Date.now();
  try {
    await sendFn();
    return { sent: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[ELECTRO-MEN Email] Échec envoi (${context}, ${Date.now() - startedAt}ms):`, message);
    return { sent: false, warning: message };
  }
}

export function dispatchTransactionalEmailInBackground(
  context: string,
  sendFn: () => Promise<void>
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
