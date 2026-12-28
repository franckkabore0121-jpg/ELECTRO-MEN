export const ELECTROMEN_EMAIL_LOGO_URL =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuCYQK9PHK1gxPYmsjSpM_WzArRpu3_NpauDk6vI_qVevEsnKANKxumB_VZQl8HRRqW4P8Od5XOJ4Fux7G9O8CMLXh1671NfdLfV5pZ-qOYBY6-qkri1HLIefnkxFKYsWA06s6Xix5hj26MVCs-Cl28xSDEgbcuWJCnF6dni86E2RzGgdv6JgPzsJp8LN3x78yez4MqF6EOf5-k0VknrCJB_xjbzW43R2NnrApiO3dc1z8mWQ5vQDcc50XM16IymZEbat4M';

export interface EmailSummaryRow {
  label: string;
  value: string;
}

export interface EmailTemplateInput {
  subtitle?: string;
  greeting: string;
  intro: string;
  highlightCode?: {
    label: string;
    code: string;
    expiresNote?: string;
    securityNotice?: string;
  };
  summaryTitle?: string;
  summaryRows?: EmailSummaryRow[];
  bodyParagraphs?: string[];
  ctaButton?: {
    label: string;
    url: string;
  };
  closingNote?: string;
  contactEmail?: string;
}

export function sanitizeEmailText(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\{\{[^}]*\}\}/g, '')
    .trim();
  return cleaned || fallback;
}

export function sanitizeSingleLineEmailText(value: unknown, fallback = ''): string {
  const cleaned = sanitizeEmailText(value, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHttpsActionUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function buildElectromenEmailTemplate(
  subject: string,
  template: EmailTemplateInput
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
  const cleanContactEmail = sanitizeSingleLineEmailText(template.contactEmail, '');
  const currentYear = new Date().getUTCFullYear();

  const otpLabel = template.highlightCode?.label
    ? sanitizeSingleLineEmailText(template.highlightCode.label, 'Code de vérification')
    : '';
  const otpCode = template.highlightCode?.code
    ? sanitizeSingleLineEmailText(template.highlightCode.code)
    : '';
  const otpExpiresNote = template.highlightCode?.expiresNote
    ? sanitizeSingleLineEmailText(template.highlightCode.expiresNote)
    : '';
  const otpSecurityNotice = template.highlightCode?.securityNotice
    ? sanitizeEmailText(template.highlightCode.securityNotice)
    : '';

  const textLines: string[] = [cleanGreeting, '', cleanIntro];
  if (otpCode) {
    textLines.push('', `${otpLabel} : ${otpCode}`);
    if (otpExpiresNote) {
      textLines.push(otpExpiresNote);
    }
    if (otpSecurityNotice) {
      textLines.push(otpSecurityNotice);
    }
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
  textLines.push(
    '',
    cleanClosing,
    '',
    '—',
    `ELECTRO-MEN — Message automatique, merci de ne pas répondre à cet e-mail.`,
    cleanContactEmail ? `Administration : ${cleanContactEmail}` : 'Contact administration : depuis votre espace ELECTRO-MEN.',
    `© ${currentYear} ELECTRO-MEN. Tous droits réservés.`
  );

  const highlightHtml = otpCode
    ? `
      <div class="em-otp-box" style="margin:24px 0;padding:24px 20px;background-color:#fdfbf4;border:2px solid #d4af37;border-radius:12px;text-align:center;">
        <div style="font-size:11px;color:#8a6508;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;margin-bottom:12px;">
          ${escapeEmailHtml(otpLabel)}
        </div>
        <div class="em-otp-code" style="display:inline-block;padding:12px 22px;background-color:#ffffff;border:1px solid #e6d7a8;border-radius:10px;font-family:'SFMono-Regular',Consolas,'Liberation Mono','Courier New',monospace;font-size:34px;font-weight:800;letter-spacing:10px;padding-left:32px;color:#000000;line-height:1.15;">
          ${escapeEmailHtml(otpCode)}
        </div>
        ${
          otpExpiresNote
            ? `<div style="margin-top:14px;font-size:12px;color:#4a4332;font-weight:600;">${escapeEmailHtml(otpExpiresNote)}</div>`
            : ''
        }
        ${
          otpSecurityNotice
            ? `<div style="margin-top:8px;font-size:12px;color:#5c5647;line-height:1.5;">${escapeEmailHtml(otpSecurityNotice)}</div>`
            : ''
        }
      </div>`
    : '';

  const summaryHtml =
    cleanRows.length > 0
      ? `
      <div class="em-summary-box" style="margin:22px 0;border:1px solid #e8dfc6;border-radius:12px;overflow:hidden;background-color:#ffffff;color:#000000;">
        ${
          template.summaryTitle
            ? `<div class="em-summary-head" style="padding:11px 16px;background-color:#faf7ee;border-bottom:2px solid #d4af37;font-size:11px;font-weight:800;color:#7a5908;text-transform:uppercase;letter-spacing:0.08em;">
                 ${escapeEmailHtml(sanitizeEmailText(template.summaryTitle))}
               </div>`
            : ''
        }
        <table class="em-summary-table" role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="border-collapse:collapse;background-color:#ffffff;color:#000000;">
          ${cleanRows
            .map(
              (row, idx) => `
              <tr class="em-summary-row" bgcolor="#ffffff" style="background-color:#ffffff;">
                <td class="em-summary-label" bgcolor="#ffffff" style="padding:11px 16px;font-size:13px;color:#4b473d;font-weight:600;width:42%;vertical-align:top;background-color:#ffffff;${
                  idx < cleanRows.length - 1 ? 'border-bottom:1px solid #f0ead8;' : ''
                }">
                  ${escapeEmailHtml(row.label)}
                </td>
                <td class="em-summary-value" bgcolor="#ffffff" style="padding:11px 16px;font-size:13px;color:#000000;font-weight:700;vertical-align:top;word-break:break-word;background-color:#ffffff;${
                  idx < cleanRows.length - 1 ? 'border-bottom:1px solid #f0ead8;' : ''
                }">
                  ${escapeEmailHtml(row.value)}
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
        `<p class="em-text" style="margin:0 0 12px 0;font-size:14px;line-height:1.65;color:#2b2923;word-break:break-word;">${escapeEmailHtml(paragraph)}</p>`
    )
    .join('');

  const ctaHtml =
    cleanCtaUrl && cleanCtaLabel
      ? `<div style="margin:26px 0 8px 0;text-align:center;">
           <a class="em-cta-btn" href="${escapeEmailHtml(cleanCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 28px;background-color:#d4af37;border:1.5px solid #c89b2b;border-radius:10px;color:#111111 !important;font-size:14px;font-weight:800;text-decoration:none !important;letter-spacing:0.02em;box-shadow:0 2px 6px rgba(200,155,43,0.22);">
             ${escapeEmailHtml(cleanCtaLabel)}
           </a>
         </div>`
      : '';

  const contactFooterHtml = cleanContactEmail
    ? `Administration : <a href="mailto:${escapeEmailHtml(cleanContactEmail)}" style="color:#8a6508 !important;text-decoration:none !important;font-weight:600;">${escapeEmailHtml(cleanContactEmail)}</a>`
    : 'Contact administration disponible depuis votre espace ELECTRO-MEN.';

  const compactHtml = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1.0">',
    '<meta name="color-scheme" content="light only">',
    '<meta name="supported-color-schemes" content="light only">',
    '<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">',
    `<title>${escapeEmailHtml(cleanSubject)}</title>`,
    '<style type="text/css">',
    ':root{color-scheme:light only;supported-color-schemes:light only;}',
    'a,a:link,a:visited{color:#111111 !important;text-decoration:none !important;}',
    '.em-summary-value a,.em-summary-value a:link,.em-summary-value a:visited{color:#000000 !important;text-decoration:none !important;}',
    '.em-cta-btn,.em-cta-btn:link,.em-cta-btn:visited{color:#111111 !important;background-color:#d4af37 !important;border:1.5px solid #c89b2b !important;text-decoration:none !important;}',
    '[data-ogsc] .em-body,[data-ogsb] .em-body,[data-ogsc] .em-outer,[data-ogsb] .em-outer{background-color:#f7f7f5 !important;color:#111111 !important;}',
    '[data-ogsc] .em-card,[data-ogsb] .em-card,[data-ogsc] .em-header,[data-ogsb] .em-header,[data-ogsc] .em-content,[data-ogsb] .em-content,[data-ogsc] .em-summary-box,[data-ogsb] .em-summary-box,[data-ogsc] .em-summary-label,[data-ogsb] .em-summary-label,[data-ogsc] .em-summary-value,[data-ogsb] .em-summary-value,[data-ogsc] .em-text,[data-ogsb] .em-text{background-color:#ffffff !important;color:#111111 !important;}',
    '[data-ogsc] .em-otp-box,[data-ogsb] .em-otp-box{background-color:#fdfbf4 !important;color:#111111 !important;}',
    '[data-ogsc] .em-summary-head,[data-ogsb] .em-summary-head,[data-ogsc] .em-footer,[data-ogsb] .em-footer{background-color:#faf7ee !important;color:#4a4332 !important;}',
    '@media (prefers-color-scheme: dark){',
    'body,.em-body,.em-outer{background-color:#f7f7f5 !important;color:#111111 !important;}',
    '.em-card,.em-header,.em-content,.em-summary-box,.em-summary-table,.em-summary-row,.em-summary-label,.em-summary-value,.em-text{background-color:#ffffff !important;color:#111111 !important;}',
    '.em-otp-box{background-color:#fdfbf4 !important;color:#111111 !important;}',
    '.em-summary-head,.em-footer{background-color:#faf7ee !important;color:#4a4332 !important;}',
    '.em-cta-btn,.em-cta-btn:link,.em-cta-btn:visited{background-color:#d4af37 !important;color:#111111 !important;}',
    '}',
    '@media only screen and (max-width:600px){',
    '.em-outer-pad{padding:14px 8px !important;}',
    '.em-header-pad{padding:20px 18px !important;}',
    '.em-body-pad{padding:22px 18px !important;}',
    '.em-footer-pad{padding:16px 18px !important;}',
    '.em-otp-code{font-size:28px !important;letter-spacing:7px !important;padding:10px 14px 10px 21px !important;}',
    '.em-summary-row td{display:block !important;width:100% !important;box-sizing:border-box !important;}',
    '.em-summary-label{padding:10px 14px 2px 14px !important;border-bottom:none !important;font-size:12px !important;}',
    '.em-summary-value{padding:2px 14px 10px 14px !important;font-size:14px !important;}',
    '.em-cta-btn{display:block !important;width:100% !important;box-sizing:border-box !important;text-align:center !important;padding:14px 16px !important;font-size:15px !important;}',
    '}',
    '</style>',
    '</head>',
    '<body class="em-body" bgcolor="#f7f7f5" style="margin:0;padding:0;background-color:#f7f7f5;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,\'Helvetica Neue\',Arial,sans-serif;color:#111111;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">',
    '<table class="em-outer" role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f7f7f5" style="border-collapse:collapse;background-color:#f7f7f5;"><tr><td class="em-outer em-outer-pad" align="center" bgcolor="#f7f7f5" style="padding:32px 14px;background-color:#f7f7f5;">',
    '<table class="em-card" role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="max-width:580px;background-color:#ffffff;color:#111111;border:1px solid #e9e2ce;border-radius:14px;overflow:hidden;box-shadow:0 4px 20px rgba(17,17,17,0.06);">',
    '<tr><td bgcolor="#d4af37" style="height:4px;line-height:4px;font-size:0;background-color:#d4af37;background-image:linear-gradient(90deg,#c89b2b 0%,#d4af37 50%,#c89b2b 100%);">&nbsp;</td></tr>',
    '<tr><td class="em-header em-header-pad" bgcolor="#ffffff" style="padding:24px 28px 20px 28px;background-color:#ffffff;color:#111111;border-bottom:1px solid #efe9d8;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="border-collapse:collapse;background-color:#ffffff;"><tr>',
    `<td width="64" valign="middle" bgcolor="#ffffff" style="width:64px;padding-right:14px;background-color:#ffffff;"><img src="${ELECTROMEN_EMAIL_LOGO_URL}" alt="ELECTRO-MEN" width="52" height="52" style="display:block;width:52px;height:52px;border-radius:12px;border:2px solid #d4af37;background-color:#ffffff;object-fit:cover;"></td>`,
    `<td valign="middle" bgcolor="#ffffff" style="background-color:#ffffff;"><div style="font-size:19px;font-weight:800;letter-spacing:0.06em;color:#111111;line-height:1.15;">ELECTRO<span style="color:#c89b2b;">-MEN</span></div><div style="font-size:12px;color:#5c5647;font-weight:600;margin-top:4px;line-height:1.35;">${escapeEmailHtml(cleanSubtitle)}</div></td>`,
    '</tr></table>',
    '</td></tr><tr><td class="em-content em-body-pad" bgcolor="#ffffff" style="padding:28px;background-color:#ffffff;color:#111111;">',
    `<p class="em-text" style="margin:0 0 12px 0;font-size:16px;line-height:1.45;color:#111111;font-weight:700;">${escapeEmailHtml(cleanGreeting)}</p>`,
    `<p class="em-text" style="margin:0 0 14px 0;font-size:14px;line-height:1.65;color:#2b2923;">${escapeEmailHtml(cleanIntro)}</p>`,
    highlightHtml.replace(/\n\s+/g, ''),
    summaryHtml.replace(/\n\s+/g, ''),
    paragraphsHtml,
    ctaHtml.replace(/\n\s+/g, ''),
    `<p class="em-text" style="margin:22px 0 0 0;font-size:13px;line-height:1.55;color:#111111;font-weight:600;">${escapeEmailHtml(cleanClosing)}</p>`,
    '</td></tr><tr><td class="em-footer em-footer-pad" bgcolor="#faf7ee" style="padding:18px 28px;background-color:#faf7ee;border-top:2px solid #d4af37;font-size:11px;line-height:1.65;color:#4a4332;text-align:center;">',
    '<div style="font-size:12px;font-weight:800;letter-spacing:0.05em;color:#111111;margin-bottom:4px;">ELECTRO<span style="color:#c89b2b;">-MEN</span></div>',
    '<div>Message automatique envoyé par notre service sécurisé — merci de ne pas y répondre directement.</div>',
    `<div style="margin-top:3px;">${contactFooterHtml}</div>`,
    `<div style="margin-top:6px;color:#6e6757;">© ${currentYear} ELECTRO-MEN — Tous droits réservés.</div>`,
    '</td></tr></table></td></tr></table></body></html>'
  ].join('');

  return {
    subject: cleanSubject,
    text: textLines.join('\n'),
    html: compactHtml
  };
}
