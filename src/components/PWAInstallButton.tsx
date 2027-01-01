import React, { useState } from 'react';
import { usePWAInstall } from '../utils/pwa.ts';

export interface PWAInstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  isIOS: boolean;
  lang?: 'FR' | 'EN';
}

/**
 * Guide visuel concis affiché UNIQUEMENT sur iPhone / iPad (Safari),
 * car iOS ne supporte pas beforeinstallprompt.
 * Charte stricte ELECTRO-MEN : noir, blanc, doré (aucun bleu).
 */
export const PWAInstallGuideModal: React.FC<PWAInstallGuideModalProps> = ({
  isOpen,
  onClose,
  isIOS,
  lang = 'FR'
}) => {
  if (!isOpen || !isIOS) return null;

  const isFr = lang === 'FR';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-install-modal-title"
    >
      <div
        className="w-full max-w-md rounded-3xl bg-white border-2 border-[#d4af37]/50 shadow-2xl p-6 space-y-5 animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-neutral-200 pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl overflow-hidden border-2 border-[#d4af37] bg-[#111111] p-0.5 shrink-0 shadow-sm">
              <img
                src="/assets/aistudio/Image_1_397aca35.jpeg"
                alt="Logo officiel ELECTRO-MEN"
                className="w-full h-full object-cover rounded-xl"
              />
            </div>
            <div className="min-w-0">
              <h3
                id="pwa-install-modal-title"
                className="font-syne text-base font-extrabold text-[#111111] uppercase tracking-tight"
              >
                {isFr ? 'Installer ' : 'Install '}
                <span>ELECTRO</span>
                <span className="text-[#b48c1e]">-MEN</span>
              </h3>
              <p className="text-xs text-neutral-600">
                {isFr
                  ? 'Ajoutez ELECTRO-MEN à votre écran d’accueil iOS'
                  : 'Add ELECTRO-MEN to your iOS home screen'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isFr ? 'Fermer' : 'Close'}
            className="w-8 h-8 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </div>

        <div className="space-y-3 text-xs sm:text-sm text-neutral-800">
          <p className="font-bold text-[#111111] flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#d4af37] shrink-0" />
            <span>
              {isFr
                ? 'Sur iPhone / iPad (Safari) :'
                : 'On iPhone / iPad (Safari):'}
            </span>
          </p>

          <ol className="space-y-2.5">
            <li className="flex items-start gap-3 p-3 rounded-xl bg-neutral-50 border border-neutral-200">
              <span className="w-6 h-6 rounded-full bg-[#111111] text-[#d4af37] border border-[#d4af37]/60 text-xs font-black flex items-center justify-center shrink-0">
                1
              </span>
              <span className="leading-relaxed">
                {isFr ? 'Appuyez sur ' : 'Tap '}
                <strong className="text-[#111111] inline-flex items-center gap-1">
                  <span className="material-symbols-outlined text-sm align-middle text-[#b48c1e]">
                    ios_share
                  </span>
                  {isFr ? 'Partager' : 'Share'}
                </strong>
                {isFr ? ' dans Safari.' : ' in Safari.'}
              </span>
            </li>

            <li className="flex items-start gap-3 p-3 rounded-xl bg-neutral-50 border border-neutral-200">
              <span className="w-6 h-6 rounded-full bg-[#111111] text-[#d4af37] border border-[#d4af37]/60 text-xs font-black flex items-center justify-center shrink-0">
                2
              </span>
              <span className="leading-relaxed">
                {isFr ? 'Sélectionnez ' : 'Select '}
                <strong className="text-[#111111] inline-flex items-center gap-1">
                  <span className="material-symbols-outlined text-sm align-middle text-[#b48c1e]">
                    add_box
                  </span>
                  {isFr ? '« Sur l’écran d’accueil »' : '“Add to Home Screen”'}
                </strong>
                .
              </span>
            </li>

            <li className="flex items-start gap-3 p-3 rounded-xl bg-neutral-50 border border-neutral-200">
              <span className="w-6 h-6 rounded-full bg-[#111111] text-[#d4af37] border border-[#d4af37]/60 text-xs font-black flex items-center justify-center shrink-0">
                3
              </span>
              <span className="leading-relaxed">
                {isFr ? 'Confirmez avec ' : 'Confirm with '}
                <strong className="text-[#111111]">{isFr ? 'Ajouter' : 'Add'}</strong>.
              </span>
            </li>
          </ol>
        </div>

        <div className="flex items-center justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-neutral-900 text-[#d4af37] border border-[#d4af37]/60 text-xs font-extrabold cursor-pointer transition-colors"
          >
            {isFr ? 'Compris' : 'Got it'}
          </button>
        </div>
      </div>
    </div>
  );
};

export interface PWAInstallButtonProps {
  variant?: 'header-desktop' | 'header-mobile' | 'menu-item';
  lang?: 'FR' | 'EN';
  onOpenGuideModal?: () => void;
  onActionDone?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header-desktop',
  lang = 'FR',
  onOpenGuideModal,
  onActionDone
}) => {
  const { canNativeInstall, isInstalled, isIOS, install } = usePWAInstall();
  const [internalGuideOpen, setInternalGuideOpen] = useState(false);

  // Masquer si déjà installée ou si ni l'installation native ni le guide iOS ne sont disponibles
  if (isInstalled || (!canNativeInstall && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (canNativeInstall) {
      await install();
      onActionDone?.();
      return;
    }

    if (isIOS) {
      onActionDone?.();
      if (onOpenGuideModal) {
        onOpenGuideModal();
      } else {
        setInternalGuideOpen(true);
      }
    }
  };

  const label =
    lang === 'FR'
      ? variant === 'header-mobile'
        ? 'App'
        : 'Installer'
      : variant === 'header-mobile'
      ? 'App'
      : 'Install';

  if (variant === 'menu-item') {
    return (
      <>
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full px-3 py-2.5 rounded-xl bg-[#111111] hover:bg-neutral-900 active:bg-black text-white border border-[#d4af37]/70 flex items-center justify-between text-left text-xs font-semibold shadow-sm transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-base text-[#d4af37]">
              install_mobile
            </span>
            <span>{lang === 'FR' ? "Installer l'application" : 'Install App'}</span>
          </div>
          <span className="px-1.5 py-0.5 rounded bg-[#d4af37] text-[#111111] text-[10px] font-black">
            PWA
          </span>
        </button>

        {!onOpenGuideModal && isIOS && (
          <PWAInstallGuideModal
            isOpen={internalGuideOpen}
            onClose={() => setInternalGuideOpen(false)}
            isIOS={isIOS}
            lang={lang}
          />
        )}
      </>
    );
  }

  if (variant === 'header-mobile') {
    return (
      <>
        <button
          type="button"
          onClick={() => void handleClick()}
          aria-label={lang === 'FR' ? "Installer l'application ELECTRO-MEN" : 'Install ELECTRO-MEN App'}
          title={lang === 'FR' ? "Installer l'application" : 'Install App'}
          className="md:hidden h-8 px-2.5 rounded-xl bg-[#111111] hover:bg-neutral-900 active:bg-black text-white border border-[#d4af37] shadow-sm flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-colors font-semibold"
        >
          <span className="material-symbols-outlined text-[15px] text-[#d4af37]">
            download
          </span>
          <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap text-white">
            {label}
          </span>
        </button>

        {!onOpenGuideModal && isIOS && (
          <PWAInstallGuideModal
            isOpen={internalGuideOpen}
            onClose={() => setInternalGuideOpen(false)}
            isIOS={isIOS}
            lang={lang}
          />
        )}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label={lang === 'FR' ? "Installer l'application ELECTRO-MEN" : 'Install ELECTRO-MEN App'}
        title={lang === 'FR' ? "Installer l'application" : 'Install App'}
        className="hidden md:inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-[#111111] hover:bg-neutral-900 active:bg-black text-white border border-[#d4af37] shadow-sm text-[11px] font-semibold cursor-pointer active:scale-95 transition-colors whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[15px] text-[#d4af37]">
          download
        </span>
        <span>{label}</span>
      </button>

      {!onOpenGuideModal && isIOS && (
        <PWAInstallGuideModal
          isOpen={internalGuideOpen}
          onClose={() => setInternalGuideOpen(false)}
          isIOS={isIOS}
          lang={lang}
        />
      )}
    </>
  );
};

export interface PWAInstallBannerProps {
  hidden?: boolean;
  lang?: 'FR' | 'EN';
}

const PWA_BANNER_DISMISSED_KEY = 'electromen_pwa_banner_dismissed';

export const PWAInstallBanner: React.FC<PWAInstallBannerProps> = ({
  hidden = false,
  lang = 'FR'
}) => {
  const { canNativeInstall, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.sessionStorage.getItem(PWA_BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (hidden || dismissed || isInstalled || (!canNativeInstall && !isIOS)) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(PWA_BANNER_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage restrictions
    }
  };

  const handleInstallClick = async () => {
    const outcome = await install();
    if (outcome === 'accepted') {
      handleDismiss();
    }
  };

  return (
    <>
      <aside
        role="region"
        aria-label={lang === 'FR' ? "Installation de l'application ELECTRO-MEN" : 'Install ELECTRO-MEN App'}
        className="fixed bottom-20 left-3 right-3 sm:left-auto sm:right-4 sm:bottom-5 sm:max-w-sm z-40 rounded-2xl bg-white border border-[#d4af37]/60 shadow-[0_12px_32px_rgba(17,17,17,0.16)] p-3 flex items-center gap-3 animate-fadeIn"
      >
        <div className="w-10 h-10 rounded-xl overflow-hidden border border-[#d4af37] bg-[#111111] p-0.5 shrink-0">
          <img
            src="/assets/aistudio/Image_1_397aca35.jpeg"
            alt="ELECTRO-MEN"
            className="w-full h-full object-cover rounded-lg"
          />
        </div>

        <div className="min-w-0 flex-1">
          <p className="font-syne text-xs font-extrabold text-[#111111] leading-tight truncate">
            ELECTRO-MEN
          </p>
          {canNativeInstall ? (
            <p className="text-[11px] text-neutral-600 leading-snug mt-0.5">
              {lang === 'FR'
                ? 'Accès rapide depuis votre écran d’accueil'
                : 'Quick access from your home screen'}
            </p>
          ) : (
            <p className="text-[11px] text-neutral-700 leading-snug mt-0.5">
              {lang === 'FR'
                ? "Appuyez sur Partager puis Sur l'écran d'accueil"
                : 'Tap Share then Add to Home Screen'}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canNativeInstall ? (
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="px-3 py-2 rounded-xl bg-[#111111] hover:bg-neutral-900 active:scale-95 text-[#d4af37] border border-[#d4af37] text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors"
            >
              {lang === 'FR' ? "Installer l'application" : 'Install App'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="px-2.5 py-1.5 rounded-xl bg-[#111111] hover:bg-neutral-900 text-[#d4af37] border border-[#d4af37]/70 text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors"
            >
              {lang === 'FR' ? 'Aide' : 'Help'}
            </button>
          )}

          <button
            type="button"
            onClick={handleDismiss}
            aria-label={lang === 'FR' ? 'Fermer' : 'Close'}
            className="w-7 h-7 rounded-lg text-neutral-500 hover:text-[#111111] hover:bg-neutral-100 flex items-center justify-center cursor-pointer transition-colors"
          >
            <span className="material-symbols-outlined text-base">close</span>
          </button>
        </div>
      </aside>

      {isIOS && (
        <PWAInstallGuideModal
          isOpen={guideOpen}
          onClose={() => setGuideOpen(false)}
          isIOS={isIOS}
          lang={lang}
        />
      )}
    </>
  );
};

