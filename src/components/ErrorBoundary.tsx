import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scope?: 'app' | 'admin';
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: ''
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Une erreur inattendue est survenue lors du chargement de cette vue.';
    return {
      hasError: true,
      errorMessage: message
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error(`[ELECTRO-MEN ErrorBoundary:${this.props.scope || 'app'}]`, error, info.componentStack);
  }

  private handleReload = async (): Promise<void> => {
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.startsWith('electromen-pwa-') && !k.includes('-media'))
            .map((k) => window.caches.delete(k))
        );
      }
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
    } catch {
      // Ignorer les erreurs de nettoyage du cache navigateur
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isAdminScope = this.props.scope === 'admin';

    return (
      <div
        role="alert"
        className={`${
          isAdminScope ? 'min-h-[60vh]' : 'min-h-screen'
        } w-full bg-[#FAF8F3] text-slate-900 flex items-center justify-center p-4 sm:p-6`}
      >
        <div className="w-full max-w-lg rounded-3xl bg-white border border-[#E5D29A] shadow-[0_14px_40px_rgba(17,18,21,0.08)] overflow-hidden">
          <div className="px-6 py-4 bg-[#121317] border-b border-[#D4AF37]/40 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl border border-[#D4AF37]/70 bg-black p-0.5 shrink-0 overflow-hidden">
              <img
                src="/assets/aistudio/Image_1_397aca35.jpeg"
                alt="Logo officiel ELECTRO-MEN"
                className="w-full h-full object-cover rounded-lg"
              />
            </div>
            <div>
              <p className="font-syne text-sm font-black tracking-tight text-white uppercase">
                ELECTRO<span className="text-[#E6C25A]">-MEN</span>
              </p>
              <p className="text-[11px] text-[#EBC867] font-semibold">
                {isAdminScope
                  ? 'Protection de la Console Administrateur (/adp012)'
                  : 'Récupération Automatique de l’Interface'}
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#FBF7EC] border border-[#E5D29A] text-[#9A6F07] flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-xl">warning</span>
              </div>
              <div className="space-y-1 min-w-0">
                <h2 className="text-base font-extrabold text-slate-900">
                  {isAdminScope
                    ? 'Une erreur a été interceptée dans l’espace administrateur'
                    : 'Une erreur d’affichage a été interceptée'}
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  L’interface a été protégée pour éviter un écran blanc figé. Vous pouvez réessayer immédiatement ou recharger l’application avec les dernières ressources.
                </p>
              </div>
            </div>

            {this.state.errorMessage && (
              <div className="p-3 rounded-xl bg-[#FAF7EF] border border-[#E6DEC8] text-[11px] font-mono text-[#7A5403] break-words">
                {this.state.errorMessage}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={this.handleRetry}
                className="px-4 py-2 rounded-xl bg-white hover:bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-xs font-bold cursor-pointer transition-colors"
              >
                Réessayer
              </button>
              <button
                type="button"
                onClick={() => void this.handleReload()}
                className="px-4 py-2 rounded-xl bg-[#9A6F07] hover:bg-[#7A5403] text-white border border-[#D4AF37]/60 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm transition-colors"
              >
                <span className="material-symbols-outlined text-sm">refresh</span>
                <span>Recharger l’application</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
