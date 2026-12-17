import React from 'react';
import { sanitizeSafeNavigationUrl } from '../utils/validation.ts';

interface DatasheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  pdfUrl?: string | null;
  title?: string;
}

export const DatasheetModal: React.FC<DatasheetModalProps> = ({
  isOpen,
  onClose,
  pdfUrl,
  title = 'Document PDF'
}) => {
  const safePdfUrl = sanitizeSafeNavigationUrl(pdfUrl);
  if (!isOpen || !safePdfUrl) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0">
              <span className="material-symbols-outlined text-[20px]">picture_as_pdf</span>
            </div>
            <div className="min-w-0">
              <h3 className="font-syne text-[15px] font-bold text-slate-900 truncate">
                {title}
              </h3>
              <span className="text-[11px] text-slate-500 font-medium block truncate">
                Document réel associé
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-slate-100 text-slate-500 hover:text-slate-900 flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Fermer le document"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </div>

        <div className="flex-1 bg-slate-100 min-h-[380px]">
          <iframe
            src={safePdfUrl}
            title={title}
            className="w-full h-[65vh] border-0 bg-white"
          />
        </div>

        <div className="p-3.5 border-t border-slate-100 bg-white flex flex-wrap gap-2">
          <a
            href={safePdfUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 py-2.5 px-4 rounded-xl btn-gold-prestige font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm"
          >
            <span className="material-symbols-outlined text-sm">open_in_new</span>
            <span>Ouvrir / Télécharger le PDF</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};
