import React from 'react';

export type AccountRoleVariant = 'principal' | 'secondaire' | 'gestion';

export interface AccountRoleCardProps {
  name: string;
  email: string;
  roleLabel: string;
  roleVariant: AccountRoleVariant;
  permissionsCount: number;
  permissionsTotal: number;
  metadata?: Array<string | null | undefined>;
  statusNotice?: string | null;
  statusTone?: 'amber' | 'emerald' | 'rose';
  actions?: React.ReactNode;
  children?: React.ReactNode;
}

function getInitials(name: string, email: string): string {
  const source = (name || email || 'EM').trim();
  const words = source.split(/[\s._@-]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

const VARIANT_STYLES: Record<
  AccountRoleVariant,
  { avatar: string; badge: string }
> = {
  principal: {
    avatar: 'bg-slate-900 text-[#F2CE5E] border border-[#D4AF37]/60',
    badge: 'bg-[#FBF7EC] text-[#7A5403] border border-[#D4AF37]/60'
  },
  secondaire: {
    avatar: 'bg-slate-100 text-slate-800 border border-slate-300',
    badge: 'bg-slate-100 text-slate-800 border border-slate-200'
  },
  gestion: {
    avatar: 'bg-slate-800 text-white border border-slate-700',
    badge: 'bg-[#FBF7EC] text-[#7A5403] border border-[#E5D29A]'
  }
};

const NOTICE_STYLES: Record<'amber' | 'emerald' | 'rose', string> = {
  amber: 'text-amber-700',
  emerald: 'text-emerald-700',
  rose: 'text-rose-700'
};

export const AccountRoleCard: React.FC<AccountRoleCardProps> = ({
  name,
  email,
  roleLabel,
  roleVariant,
  permissionsCount,
  permissionsTotal,
  metadata = [],
  statusNotice,
  statusTone = 'amber',
  actions,
  children
}) => {
  const style = VARIANT_STYLES[roleVariant];
  const cleanMeta = metadata
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
  const displayName = (name || email).trim();
  const showEmailSub = email && email.trim().toLowerCase() !== displayName.toLowerCase();

  return (
    <article className="px-4 py-3.5 sm:px-5 sm:py-4 bg-white hover:bg-slate-50/40 transition-colors space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            aria-hidden="true"
            className={`w-10 h-10 rounded-xl flex items-center justify-center font-syne font-bold text-xs shrink-0 ${style.avatar}`}
          >
            {getInitials(displayName, email)}
          </div>

          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-syne text-sm font-bold text-slate-900 truncate">
                {displayName}
              </h4>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide uppercase whitespace-nowrap ${style.badge}`}
              >
                {roleLabel}
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                {permissionsCount}/{permissionsTotal} droits
              </span>
              {statusNotice && (
                <span className={`text-[11px] font-semibold ${NOTICE_STYLES[statusTone]}`}>
                  · {statusNotice}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
              {showEmailSub ? (
                <span className="truncate font-medium text-slate-600">{email}</span>
              ) : (
                <span className="truncate font-medium text-slate-600">{email}</span>
              )}
              {cleanMeta.map((item, idx) => (
                <React.Fragment key={`${idx}-${item}`}>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="truncate">{item}</span>
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>

        {actions && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-13 lg:pl-0">
            {actions}
          </div>
        )}
      </div>

      {children}
    </article>
  );
};
