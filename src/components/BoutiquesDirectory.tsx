import React, { useState } from 'react';
import { MarketplaceBoutique } from '../data/mockData.ts';
import { COUNTRY_OPTIONS, resolveCountryMeta } from '../utils/countries.ts';
import { CountryFlagBadge, CountryFlagSvg } from './CountryFlagBadge.tsx';

interface BoutiquesDirectoryProps {
  boutiques?: MarketplaceBoutique[];
  currentBoutique?: 'electronique' | 'electrotechnique' | 'informatique';
  onSelectBoutique: (tabId: string) => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  isAdmin?: boolean;
  onUpdateFlag?: (boutiqueId: string, newFlag: string, countryName?: string) => void;
}

export const BoutiquesDirectory: React.FC<BoutiquesDirectoryProps> = ({
  boutiques = [],
  currentBoutique,
  onSelectBoutique,
  onRefresh,
  isRefreshing = false,
  isAdmin = false,
  onUpdateFlag
}) => {
  // Modal pour modifier le drapeau de la boutique par l'administrateur
  const [editingBoutique, setEditingBoutique] = useState<MarketplaceBoutique | null>(null);
  const [customFlagInput, setCustomFlagInput] = useState('');
  const [customCountryInput, setCustomCountryInput] = useState('');

  const openFlagModal = (e: React.MouseEvent, boutique: MarketplaceBoutique) => {
    e.stopPropagation();
    setEditingBoutique(boutique);
    setCustomFlagInput(boutique.flag || '🇧🇫');
    setCustomCountryInput(boutique.country || 'Burkina Faso');
  };

  const handleApplyFlag = (flag: string, countryName: string) => {
    if (editingBoutique && onUpdateFlag) {
      onUpdateFlag(editingBoutique.id, flag, countryName);
    }
    setEditingBoutique(null);
  };

  const safeBoutiques = Array.isArray(boutiques) ? boutiques : [];

  return (
    <div className="space-y-4 animate-fadeIn pb-12">
      {/* En-tête épuré de la page des boutiques */}
      <div className="flex items-center justify-between border-b border-[#E6DEC8] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[#d4af37] text-xl">
            storefront
          </span>
          <h2 className="font-syne text-sm sm:text-base font-black uppercase tracking-wider text-slate-900">
            LES BOUTIQUES
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              title="Actualiser les données des boutiques et du catalogue"
              aria-label="Actualiser le catalogue"
              className="btn-gold-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <span className={`material-symbols-outlined text-sm text-[#9A6F07] ${isRefreshing ? 'animate-spin' : ''}`}>
                refresh
              </span>
              <span className="hidden sm:inline">Actualiser le catalogue</span>
              <span className="sm:hidden">Actualiser</span>
            </button>
          )}
          {safeBoutiques.length > 0 && (
            <span className="text-[11px] font-mono text-slate-400 font-medium tabular-nums">
              {safeBoutiques.length} boutique{safeBoutiques.length > 1 ? 's' : ''} officielle{safeBoutiques.length > 1 ? 's' : ''}
            </span>
          )}
        </div>
      </div>

      {/* GRILLE 2 COLONNES SUR MOBILE */}
      {safeBoutiques.length === 0 ? (
        <div className="rounded-2xl border border-[#EAE3D2] bg-white px-6 py-10 text-center space-y-1.5">
          <span className="material-symbols-outlined text-3xl text-[#C89B2B]">storefront</span>
          <p className="font-syne text-sm font-bold text-slate-900">
            Aucune boutique publiée pour le moment
          </p>
          <p className="text-xs text-slate-500">
            Les boutiques publiées par l’administration apparaîtront ici automatiquement.
          </p>
        </div>
      ) : (
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
        {safeBoutiques.map((b, idx) => {
          const isSelected = currentBoutique === b.category;
          const cleanName = String(b.name || '').replace(/^ELECTRO-MEN\s*/i, '').trim();

          return (
            <div
              key={b.id}
              onClick={() => onSelectBoutique(b.tabId)}
              style={{ animationDelay: `${Math.min(idx * 75, 360)}ms` }}
              className={`boutique-stagger-item boutique-card-hover card-mirror-sheen group relative rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between text-center cursor-pointer active:scale-95 ${
                isSelected
                  ? 'border-2 border-[#D4AF37] shadow-[0_10px_26px_rgba(212,175,55,0.20)] bg-[#FFFDF7]'
                  : 'border border-[#EAE3D2] shadow-[0_3px_14px_rgba(44,36,16,0.05)] bg-white'
              }`}
            >
              {/* Drapeau Pays en haut à gauche — badge SVG net, discret et aligné */}
              <div className="flex justify-start items-center w-full min-h-[24px] relative z-10">
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={(e) => openFlagModal(e, b)}
                    title={b.flag || b.countryCode ? `Modifier le drapeau (${b.country || b.countryCode || ''})` : "Ajouter le drapeau de cette boutique"}
                    className="group/flag inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-white/95 hover:bg-[#FFFDF7] transition-colors cursor-pointer border border-dashed border-[#E6DEC8] hover:border-[#D4AF37]"
                  >
                    {(b.countryCode || b.flag || b.country) ? (
                      <>
                        <CountryFlagSvg
                          code={resolveCountryMeta({ countryCode: b.countryCode, country: b.country, flag: b.flag })?.code || b.countryCode || ''}
                          className="w-4 h-3"
                        />
                        <span className="material-symbols-outlined text-[10px] text-slate-400 group-hover/flag:text-[#9A6F07]">
                          edit
                        </span>
                      </>
                    ) : (
                      <span className="text-[10px] font-mono text-slate-400 group-hover/flag:text-[#9A6F07] flex items-center gap-0.5">
                        <span className="material-symbols-outlined text-xs text-[#D4AF37]">flag</span>
                        <span>Pays</span>
                      </span>
                    )}
                  </button>
                ) : (
                  (b.countryCode || b.flag || b.country) ? (
                    <CountryFlagBadge
                      countryCode={b.countryCode}
                      country={b.country}
                      flag={b.flag}
                      showCode={false}
                      showName={false}
                    />
                  ) : null
                )}
              </div>

              {/* Logo / Image de profil de la boutique — libre sur fond blanc pur */}
              <div className="my-1.5 flex justify-center relative z-10">
                <div
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl p-1.5 bg-white flex items-center justify-center overflow-hidden transition-transform duration-200 group-hover:scale-105 ${
                    isSelected
                      ? 'shadow-[0_8px_22px_rgba(212,175,55,0.28)]'
                      : 'shadow-[0_6px_18px_rgba(44,36,16,0.06)]'
                  }`}
                >
                  <img
                    src={b.logoUrl || '/assets/aistudio/Image_1_397aca35.jpeg'}
                    alt={cleanName}
                    className="w-full h-full object-contain rounded-xl"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src =
                        '/assets/aistudio/Image_1_397aca35.jpeg';
                    }}
                  />
                </div>
              </div>

              {/* Nom & localisation & activités (UNIQUEMENT LE NOM DE LA BOUTIQUE) */}
              <div className="space-y-1">
                <h3
                  className={`font-syne text-xs sm:text-sm font-black line-clamp-1 transition-colors ${
                    isSelected ? 'text-[#b48c1e]' : 'text-slate-900 group-hover:text-[#b48c1e]'
                  }`}
                >
                  {cleanName}
                </h3>

                {b.location && (
                  <div className="text-[10px] text-slate-500 font-medium flex items-center justify-center gap-0.5">
                    <span className="material-symbols-outlined text-[12px] text-slate-400">
                      location_on
                    </span>
                    <span>{b.location}</span>
                  </div>
                )}

                {/* Catégories d'activités */}
                <p className="text-[10px] text-slate-500 line-clamp-2 leading-tight pt-0.5">
                  {b.activities}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* =========================================================================
          MODAL DE CONFIGURATION DU DRAPEAU PAR L'ADMINISTRATEUR
          ========================================================================= */}
      {isAdmin && editingBoutique && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2C2410]/25 backdrop-blur-xs animate-fadeIn"
          onClick={() => setEditingBoutique(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <CountryFlagSvg
                  code={resolveCountryMeta({ country: customCountryInput, flag: customFlagInput || '🇧🇫' })?.code || 'BF'}
                  className="w-7 h-5"
                />
                <div>
                  <h3 className="font-syne text-sm font-bold text-slate-950">
                    Drapeau de la boutique
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate max-w-[240px]">
                    {editingBoutique.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingBoutique(null)}
                className="btn-gold-secondary w-7 h-7 rounded-full text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            </div>

            {/* Présélections de drapeaux SVG nets */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-mono font-bold text-slate-600 uppercase">
                Choisir un pays :
              </label>
              <div className="grid grid-cols-4 gap-2 max-h-52 overflow-y-auto p-1.5 border border-[#EAE3D2] rounded-xl bg-white">
                {COUNTRY_OPTIONS.map((item) => {
                  const selectedMeta = resolveCountryMeta({ flag: customFlagInput, country: customCountryInput });
                  const isActiveFlag = selectedMeta?.code === item.code || customFlagInput === item.flag;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => {
                        setCustomFlagInput(item.flag);
                        setCustomCountryInput(item.name);
                      }}
                      className={`p-2 rounded-xl border flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                        isActiveFlag
                          ? 'bg-[#FFFDF7] border-[#D4AF37] shadow-xs ring-1 ring-[#D4AF37]'
                          : 'bg-white border-slate-200 hover:border-[#D4AF37]/60'
                      }`}
                    >
                      <CountryFlagSvg
                        code={item.code}
                        className="w-6 h-4"
                      />
                      <span className="text-[9px] font-bold text-slate-700 truncate w-full text-center">
                        {item.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Saisie personnalisée */}
            <div className="space-y-1">
              <label className="text-[11px] font-mono font-bold text-slate-600 uppercase">
                Ou saisir un drapeau / pays personnalisé :
              </label>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={customFlagInput}
                  onChange={(e) => setCustomFlagInput(e.target.value)}
                  placeholder="ex: 🇧🇫 ou BF"
                  className="px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:border-[#d4af37] font-mono text-center"
                />
                <input
                  type="text"
                  value={customCountryInput}
                  onChange={(e) => setCustomCountryInput(e.target.value)}
                  placeholder="Nom du pays"
                  className="col-span-2 px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#d4af37]"
                />
              </div>
            </div>

            {/* Boutons d'action */}
            <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingBoutique(null)}
                className="btn-gold-secondary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => handleApplyFlag(customFlagInput || '🇧🇫', customCountryInput || 'Burkina Faso')}
                className="btn-gold-prestige px-5 py-2 rounded-xl text-xs uppercase tracking-wide cursor-pointer"
              >
                Enregistrer le drapeau
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
