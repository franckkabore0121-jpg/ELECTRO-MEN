import React, { useState } from 'react';
import { BusinessProfileConfig, hasAnyBusinessProfileContent } from '../data/mockData.ts';
import { sanitizeSafeNavigationUrl } from '../utils/validation.ts';
import { buildDirectWhatsAppUrl } from '../utils/whatsapp.ts';

interface BusinessInfoSectionProps {
  businessProfile?: BusinessProfileConfig | null;
}

type InfoKey = 'about' | 'howToOrder' | 'warrantyReturns' | 'faq' | 'legalNotice';

const INFO_ITEMS: Array<{ key: InfoKey; label: string; icon: string }> = [
  { key: 'about', label: 'À propos', icon: 'info' },
  { key: 'howToOrder', label: 'Comment commander / Livraison & retrait', icon: 'local_shipping' },
  { key: 'warrantyReturns', label: 'Garantie / Retours & SAV', icon: 'verified_user' },
  { key: 'faq', label: 'FAQ', icon: 'help' },
  { key: 'legalNotice', label: 'Mentions légales / Confidentialité', icon: 'policy' }
];

export const BusinessInfoSection: React.FC<BusinessInfoSectionProps> = ({ businessProfile }) => {
  const [openInfoKey, setOpenInfoKey] = useState<InfoKey | null>(null);

  if (!businessProfile || !hasAnyBusinessProfileContent(businessProfile)) {
    return null;
  }

  const socialLinks = [
    {
      id: 'youtube',
      label: 'YouTube',
      url: sanitizeSafeNavigationUrl(businessProfile.youtubeUrl),
      icon: 'play_circle'
    },
    {
      id: 'facebook',
      label: 'Facebook',
      url: sanitizeSafeNavigationUrl(businessProfile.facebookUrl),
      icon: 'public'
    },
    {
      id: 'tiktok',
      label: 'TikTok',
      url: sanitizeSafeNavigationUrl(businessProfile.tiktokUrl),
      icon: 'music_note'
    }
  ].filter((item): item is { id: string; label: string; url: string; icon: string } =>
    Boolean(item.url && /^https?:\/\//i.test(item.url))
  );

  const whatsappRaw = businessProfile.whatsappNumber?.trim() || '';
  const whatsappUrl = whatsappRaw ? buildDirectWhatsAppUrl(whatsappRaw) : null;
  const zoneText = businessProfile.zone?.trim() || '';
  const openingHoursText = businessProfile.openingHours?.trim() || '';
  const hasContactRow = Boolean(whatsappRaw || zoneText || openingHoursText);

  const availableInfoItems = INFO_ITEMS.filter((item) => Boolean(businessProfile[item.key]?.trim()));
  const activeInfoItem = availableInfoItems.find((item) => item.key === openInfoKey) || null;

  if (socialLinks.length === 0 && !hasContactRow && availableInfoItems.length === 0) {
    return null;
  }

  return (
    <div className="mb-5 rounded-2xl bg-white border border-[#E6DEC8] shadow-2xs p-4 text-left space-y-3">
      {hasContactRow && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-slate-700">
          {whatsappRaw && (
            whatsappUrl ? (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
              >
                <span className="material-symbols-outlined text-base">chat</span>
                <span>{whatsappRaw}</span>
              </a>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <span className="material-symbols-outlined text-base text-[#8A6304]">call</span>
                <span>{whatsappRaw}</span>
              </span>
            )
          )}
          {zoneText && (
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="material-symbols-outlined text-base text-[#8A6304]">location_on</span>
              <span>{zoneText}</span>
            </span>
          )}
          {openingHoursText && (
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="material-symbols-outlined text-base text-[#8A6304]">schedule</span>
              <span>{openingHoursText}</span>
            </span>
          )}
        </div>
      )}

      {socialLinks.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {socialLinks.map((social) => (
            <a
              key={social.id}
              href={social.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-xs font-semibold hover:bg-[#F5E9C7] transition-colors"
            >
              <span className="material-symbols-outlined text-sm">{social.icon}</span>
              <span>{social.label}</span>
            </a>
          ))}
        </div>
      )}

      {availableInfoItems.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-center gap-2">
            {availableInfoItems.map((item) => {
              const isOpen = openInfoKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setOpenInfoKey((prev) => (prev === item.key ? null : item.key))}
                  aria-expanded={isOpen}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                    isOpen
                      ? 'bg-[#F5E9C7] border-[#D4AF37] text-[#3B2600]'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-[#D4AF37] hover:bg-[#FBF7EC]'
                  }`}
                >
                  <span className="material-symbols-outlined text-sm text-[#8A6304]">{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {activeInfoItem && (
            <div className="rounded-xl bg-[#FBF7EC]/70 border border-[#E6DEC8] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-sm text-[#8A6304]">{activeInfoItem.icon}</span>
                  <span>{activeInfoItem.label}</span>
                </h4>
                <button
                  type="button"
                  onClick={() => setOpenInfoKey(null)}
                  aria-label="Fermer"
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base">close</span>
                </button>
              </div>
              <p className="text-xs text-slate-700 whitespace-pre-line break-words leading-relaxed">
                {businessProfile[activeInfoItem.key]}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
