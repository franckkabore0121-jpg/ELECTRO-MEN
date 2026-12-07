import nodemailer from 'nodemailer';

export class EmailDeliveryNotConfiguredError extends Error {
  constructor(message = 'Service d’envoi d’e-mails non configuré sur le serveur.') {
    super(message);
    this.name = 'EmailDeliveryNotConfiguredError';
  }
}

export class EmailDeliveryError extends Error {
  constructor(message = 'Impossible d’envoyer l’e-mail de vérification pour le moment.') {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}

export interface PasswordResetOtpEmailParams {
  to: string;
  recipientName?: string;
  code: string;
  expiresMinutes: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isEmailDeliveryConfigured(): boolean {
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS?.trim()
  );
  return hasResend || hasSmtp;
}

function buildResetOtpEmailContent(params: PasswordResetOtpEmailParams): {
  subject: string;
  text: string;
  html: string;
} {
  const safeName = params.recipientName?.trim() || 'Investisseur';
  const escapedName = escapeHtml(safeName);
  const escapedCode = escapeHtml(params.code);
  const minutes = Math.max(1, Math.round(params.expiresMinutes));

  const subject = 'ELECTRO-MEN — Code de réinitialisation de votre mot de passe';
  const text = [
    `Bonjour ${safeName},`,
    '',
    'Vous avez demandé la réinitialisation du mot de passe de votre espace investisseur ELECTRO-MEN.',
    `Votre code de vérification à usage unique est : ${params.code}`,
    '',
    `Ce code est valable pendant ${minutes} minutes.`,
    'Ne partagez jamais ce code avec qui que ce soit.',
    '',
    'Si vous n’êtes pas à l’origine de cette demande, vous pouvez ignorer cet e-mail en toute sécurité.'
  ].join('\n');

  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
</head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:#0f172a;color:#ffffff;">
        <div style="font-size:18px;font-weight:800;letter-spacing:0.04em;">ELECTRO-MEN</div>
        <div style="font-size:12px;color:#fbbf24;margin-top:2px;">Portail des Investisseurs</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">Bonjour <strong>${escapedName}</strong>,</p>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#334155;">
          Voici votre code de vérification à usage unique pour réinitialiser le mot de passe de votre compte investisseur :
        </p>
        <div style="margin:0 0 18px;padding:16px;background:#fffbeb;border:2px solid #f59e0b;border-radius:12px;text-align:center;">
          <span style="font-family:'Courier New',monospace;font-size:30px;font-weight:800;letter-spacing:8px;color:#0f172a;">${escapedCode}</span>
        </div>
        <p style="margin:0 0 10px;font-size:13px;line-height:1.5;color:#475569;">
          Ce code expire dans <strong>${minutes} minutes</strong>. Par mesure de sécurité, ne le communiquez à personne.
        </p>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
          Si vous n’avez pas demandé cette réinitialisation, ignorez simplement ce message : votre mot de passe actuel reste inchangé.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export async function sendInvestorPasswordResetOtpEmail(
  params: PasswordResetOtpEmailParams
): Promise<void> {
  const { subject, text, html } = buildResetOtpEmailContent(params);
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const configuredFrom = process.env.EMAIL_FROM?.trim();

  if (resendApiKey) {
    const from = configuredFrom || 'ELECTRO-MEN <onboarding@resend.dev>';
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject,
        text,
        html
      })
    });

    if (!response.ok) {
      const details = await response.text().catch(() => '');
      console.error('[ELECTRO-MEN Email] Échec envoi Resend:', response.status, details.slice(0, 200));
      throw new EmailDeliveryError('L’envoi de l’e-mail via Resend a échoué.');
    }
    return;
  }

  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  if (smtpHost && smtpUser && smtpPass) {
    const parsedPort = Number(process.env.SMTP_PORT?.trim() || '465');
    const port = Number.isSafeInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 465;
    const secure = process.env.SMTP_SECURE?.trim()
      ? process.env.SMTP_SECURE.trim().toLowerCase() === 'true'
      : port === 465;
    const from = configuredFrom || `ELECTRO-MEN <${smtpUser}>`;

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port,
      secure,
      auth: {
        user: smtpUser,
        pass: smtpPass
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000
    });

    try {
      await transporter.sendMail({
        from,
        to: params.to,
        subject,
        text,
        html
      });
    } catch (error) {
      console.error('[ELECTRO-MEN Email] Échec envoi SMTP:', error instanceof Error ? error.message : String(error));
      throw new EmailDeliveryError('L’envoi de l’e-mail via SMTP a échoué.');
    }
    return;
  }

  throw new EmailDeliveryNotConfiguredError();
}
