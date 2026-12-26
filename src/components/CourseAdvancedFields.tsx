import React, { useState } from 'react';
import {
  AcademyActionType,
  AcademyButtonConfig,
  CourseModule
} from '../data/mockData.ts';
import { isSafeExternalOrRelativeUrl } from '../utils/validation.ts';

interface CourseAdvancedFieldsProps {
  summary: string;
  onChangeSummary: (val: string) => void;
  currency: string;
  onChangeCurrency: (val: string) => void;
  level: string;
  onChangeLevel: (val: string) => void;
  displayOrder: number | '';
  onChangeDisplayOrder: (val: number | '') => void;
  isActive: boolean;
  onChangeIsActive: (val: boolean) => void;
  prerequisites: string[];
  onChangePrerequisites: (list: string[]) => void;
  deliverables: string[];
  onChangeDeliverables: (list: string[]) => void;
  modules: CourseModule[];
  onChangeModules: (list: CourseModule[]) => void;
  cta: AcademyButtonConfig;
  onChangeCta: (next: AcademyButtonConfig) => void;
  section?: 'all' | 'details' | 'modules' | 'cta';
}

const CTA_ACTIONS: Array<{ id: AcademyActionType; label: string }> = [
  { id: 'whatsapp', label: 'WhatsApp (paiement / inscription recommandé)' },
  { id: 'enroll', label: 'Inscription (routée vers WhatsApp)' },
  { id: 'payment', label: 'Paiement (routé vers WhatsApp)' },
  { id: 'external', label: 'Lien externe (référence)' },
  { id: 'form', label: 'Formulaire externe (référence)' }
];

export const CourseAdvancedFields: React.FC<CourseAdvancedFieldsProps> = ({
  summary,
  onChangeSummary,
  currency,
  onChangeCurrency,
  level,
  onChangeLevel,
  displayOrder,
  onChangeDisplayOrder,
  isActive,
  onChangeIsActive,
  prerequisites,
  onChangePrerequisites,
  deliverables,
  onChangeDeliverables,
  modules,
  onChangeModules,
  cta,
  onChangeCta,
  section = 'all'
}) => {
  const [newPrereq, setNewPrereq] = useState('');
  const [newDeliverable, setNewDeliverable] = useState('');
  const [newModTitle, setNewModTitle] = useState('');
  const [newModDuration, setNewModDuration] = useState('');
  const [newModDesc, setNewModDesc] = useState('');

  const addPrerequisite = () => {
    const clean = newPrereq.trim();
    if (!clean) return;
    onChangePrerequisites([...prerequisites, clean]);
    setNewPrereq('');
  };

  const addDeliverable = () => {
    const clean = newDeliverable.trim();
    if (!clean) return;
    onChangeDeliverables([...deliverables, clean]);
    setNewDeliverable('');
  };

  const addModule = () => {
    const cleanTitle = newModTitle.trim();
    if (!cleanTitle) return;
    const mod: CourseModule = {
      id: `mod-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      title: cleanTitle,
      duration: newModDuration.trim(),
      ...(newModDesc.trim() ? { description: newModDesc.trim() } : {})
    };
    onChangeModules([...modules, mod]);
    setNewModTitle('');
    setNewModDuration('');
    setNewModDesc('');
  };

  const moveModule = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= modules.length) return;
    const next = [...modules];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChangeModules(next);
  };

  const showDetails = section === 'all' || section === 'details';
  const showModules = section === 'all' || section === 'modules';
  const showCta = section === 'all' || section === 'cta';

  return (
    <div className="space-y-3 rounded-xl bg-[#FFFDF7] border border-[#E6DEC8] p-3.5 text-xs">
      {section === 'all' && (
        <div className="flex items-center gap-2 border-b border-[#EFE7D0] pb-2">
          <span className="material-symbols-outlined text-base text-[#9A6F07]">menu_book</span>
          <span className="font-bold text-[#2C1C00]">
            Contenu pédagogique, visibilité &amp; bouton d’action
          </span>
        </div>
      )}

      {/* Résumé court, Niveau, Devise, Ordre, Activation */}
      {showDetails && (
        <>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="sm:col-span-2">
          <label className="text-[11px] font-bold text-[#3B2600] block mb-1">
            Résumé court (carte formation)
          </label>
          <input
            type="text"
            value={summary}
            onChange={(e) => onChangeSummary(e.target.value)}
            placeholder="Accroche en 1 phrase affichée sur la carte..."
            className="w-full rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-2 text-[#2C1C00] outline-none focus:border-[#B8860B]"
          />
        </div>

        <div>
          <label className="text-[11px] font-bold text-[#3B2600] block mb-1">Niveau</label>
          <input
            type="text"
            value={level}
            onChange={(e) => onChangeLevel(e.target.value)}
            placeholder="Débutant, Intermédiaire..."
            className="w-full rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-2 text-[#2C1C00] outline-none focus:border-[#B8860B]"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[11px] font-bold text-[#3B2600] block mb-1">Devise</label>
            <input
              type="text"
              value={currency}
              onChange={(e) => onChangeCurrency(e.target.value)}
              placeholder="FCFA"
              className="w-full rounded-lg border border-[#DFD2B0] bg-white px-2 py-2 text-[#2C1C00] outline-none focus:border-[#B8860B] font-semibold"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-[#3B2600] block mb-1">Ordre</label>
            <input
              type="number"
              min={0}
              value={displayOrder}
              onChange={(e) =>
                onChangeDisplayOrder(e.target.value === '' ? '' : Math.max(0, Math.floor(Number(e.target.value) || 0)))
              }
              placeholder="1"
              className="w-full rounded-lg border border-[#DFD2B0] bg-white px-2 py-2 text-[#2C1C00] outline-none focus:border-[#B8860B] tabular-nums"
            />
          </div>
        </div>
      </div>

      <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-[#3B2600]">
        <input
          type="checkbox"
          checked={isActive}
          onChange={(e) => onChangeIsActive(e.target.checked)}
          className="rounded accent-[#9A6F07]"
        />
        <span>Formation active (visible sur la page Académie si son statut est « Publiée »)</span>
      </label>

      {/* Prérequis & Livrables */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="space-y-2 p-3 rounded-xl bg-white border border-[#E6DEC8]">
          <label className="text-[11px] font-bold text-[#3B2600] block">Prérequis</label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={newPrereq}
              onChange={(e) => setNewPrereq(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addPrerequisite();
                }
              }}
              placeholder="Ajouter un prérequis..."
              className="flex-1 min-w-0 rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[#2C1C00] outline-none focus:border-[#B8860B]"
            />
            <button
              type="button"
              onClick={addPrerequisite}
              className="px-2.5 py-1.5 rounded-lg bg-[#FFF6D6] border border-[#DFC98A] text-[#3B2600] font-bold cursor-pointer shrink-0"
            >
              + Ajouter
            </button>
          </div>
          {prerequisites.length > 0 && (
            <ul className="space-y-1">
              {prerequisites.map((item, idx) => (
                <li key={`${item}-${idx}`} className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#FFFDF7] border border-[#F0E8D2]">
                  <span className="text-[#3B2600] break-words">{item}</span>
                  <button
                    type="button"
                    onClick={() => onChangePrerequisites(prerequisites.filter((_, i) => i !== idx))}
                    className="text-red-600 hover:text-red-800 cursor-pointer shrink-0"
                    aria-label="Retirer ce prérequis"
                  >
                    <span className="material-symbols-outlined text-sm">close</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-2 p-3 rounded-xl bg-white border border-[#E6DEC8]">
          <label className="text-[11px] font-bold text-[#3B2600] block">Livrables / Compétences acquises</label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={newDeliverable}
              onChange={(e) => setNewDeliverable(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addDeliverable();
                }
              }}
              placeholder="Ajouter un livrable..."
              className="flex-1 min-w-0 rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[#2C1C00] outline-none focus:border-[#B8860B]"
            />
            <button
              type="button"
              onClick={addDeliverable}
              className="px-2.5 py-1.5 rounded-lg bg-[#FFF6D6] border border-[#DFC98A] text-[#3B2600] font-bold cursor-pointer shrink-0"
            >
              + Ajouter
            </button>
          </div>
          {deliverables.length > 0 && (
            <ul className="space-y-1">
              {deliverables.map((item, idx) => (
                <li key={`${item}-${idx}`} className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#FFFDF7] border border-[#F0E8D2]">
                  <span className="text-[#3B2600] break-words">{item}</span>
                  <button
                    type="button"
                    onClick={() => onChangeDeliverables(deliverables.filter((_, i) => i !== idx))}
                    className="text-red-600 hover:text-red-800 cursor-pointer shrink-0"
                    aria-label="Retirer ce livrable"
                  >
                    <span className="material-symbols-outlined text-sm">close</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
        </>
      )}

      {/* Programme / Modules */}
      {showModules && (
      <div className="space-y-2.5 p-3 rounded-xl bg-white border border-[#E6DEC8]">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-bold text-[#3B2600]">
            Programme / Modules ({modules.length})
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={newModTitle}
            onChange={(e) => setNewModTitle(e.target.value)}
            placeholder="Titre du module..."
            className="sm:col-span-5 rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[#2C1C00] outline-none focus:border-[#B8860B]"
          />
          <input
            type="text"
            value={newModDuration}
            onChange={(e) => setNewModDuration(e.target.value)}
            placeholder="Durée (ex: 2h)"
            className="sm:col-span-2 rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[#2C1C00] outline-none focus:border-[#B8860B]"
          />
          <input
            type="text"
            value={newModDesc}
            onChange={(e) => setNewModDesc(e.target.value)}
            placeholder="Détails (optionnel)"
            className="sm:col-span-3 rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[#2C1C00] outline-none focus:border-[#B8860B]"
          />
          <button
            type="button"
            onClick={addModule}
            className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-[#FFF6D6] border border-[#DFC98A] text-[#3B2600] font-bold cursor-pointer"
          >
            + Module
          </button>
        </div>

        {modules.length > 0 && (
          <div className="space-y-1.5">
            {modules.map((mod, idx) => (
              <div
                key={mod.id}
                className="flex items-start justify-between gap-2 p-2 rounded-lg bg-[#FFFDF7] border border-[#F0E8D2]"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-bold text-[#8A6304] bg-[#FFF4CC] px-1.5 py-0.5 rounded tabular-nums">
                      #{idx + 1}
                    </span>
                    <input
                      type="text"
                      value={mod.title}
                      onChange={(e) => {
                        const next = [...modules];
                        next[idx] = { ...next[idx], title: e.target.value };
                        onChangeModules(next);
                      }}
                      className="flex-1 min-w-[140px] bg-transparent border-b border-transparent focus:border-[#C99714] text-[#2C1C00] font-semibold outline-none"
                    />
                    <input
                      type="text"
                      value={mod.duration || ''}
                      onChange={(e) => {
                        const next = [...modules];
                        next[idx] = { ...next[idx], duration: e.target.value };
                        onChangeModules(next);
                      }}
                      placeholder="Durée"
                      className="w-20 bg-transparent border-b border-transparent focus:border-[#C99714] text-[#6B5A34] text-[11px] outline-none"
                    />
                  </div>
                  {mod.description !== undefined && (
                    <input
                      type="text"
                      value={mod.description}
                      onChange={(e) => {
                        const next = [...modules];
                        next[idx] = { ...next[idx], description: e.target.value };
                        onChangeModules(next);
                      }}
                      placeholder="Description du module"
                      className="w-full bg-transparent text-[11px] text-[#6B5A34] outline-none"
                    />
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveModule(idx, -1)}
                    className="p-1 rounded hover:bg-[#FFF4CC] text-[#7A5403] disabled:opacity-30 cursor-pointer"
                    aria-label="Monter le module"
                  >
                    <span className="material-symbols-outlined text-sm">arrow_upward</span>
                  </button>
                  <button
                    type="button"
                    disabled={idx === modules.length - 1}
                    onClick={() => moveModule(idx, 1)}
                    className="p-1 rounded hover:bg-[#FFF4CC] text-[#7A5403] disabled:opacity-30 cursor-pointer"
                    aria-label="Descendre le module"
                  >
                    <span className="material-symbols-outlined text-sm">arrow_downward</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeModules(modules.filter((_, i) => i !== idx))}
                    className="p-1 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                    aria-label="Supprimer ce module"
                  >
                    <span className="material-symbols-outlined text-sm">delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      {/* Bouton d'action configurable de la formation */}
      {showCta && (
      <div className="space-y-2.5 p-3 rounded-xl bg-white border border-[#E6DEC8]">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-bold text-[#3B2600]">
            Bouton d’action personnalisé de la formation
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-[#3B2600]">
            <input
              type="checkbox"
              checked={cta.enabled}
              onChange={(e) => onChangeCta({ ...cta, enabled: e.target.checked })}
              className="rounded accent-[#9A6F07]"
            />
            <span>{cta.enabled ? 'Personnalisé' : 'Standard (S’inscrire)'}</span>
          </label>
        </div>

        {cta.enabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-[10px] font-semibold text-[#5E4E2B] block mb-1">Libellé du bouton</label>
              <input
                type="text"
                value={cta.label}
                onChange={(e) => onChangeCta({ ...cta, label: e.target.value })}
                placeholder="Ex: Réserver ma place"
                className="w-full rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[#2C1C00] outline-none focus:border-[#B8860B]"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-[#5E4E2B] block mb-1">Type d’action</label>
              <select
                value={cta.actionType}
                onChange={(e) => onChangeCta({ ...cta, actionType: e.target.value as AcademyActionType })}
                className="w-full rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[#2C1C00] font-semibold outline-none focus:border-[#B8860B]"
              >
                {CTA_ACTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>
            {(cta.actionType === 'external' || cta.actionType === 'form' || cta.actionType === 'payment') && (
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[10px] font-semibold text-[#5E4E2B] block">URL cible (http:// ou https://)</label>
                <input
                  type="url"
                  value={cta.targetUrl || ''}
                  onChange={(e) => onChangeCta({ ...cta, targetUrl: e.target.value })}
                  placeholder="https://..."
                  className={`w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#2C1C00] outline-none focus:border-[#B8860B] ${
                    cta.targetUrl?.trim() && !isSafeExternalOrRelativeUrl(cta.targetUrl)
                      ? 'border-red-400 bg-red-50/40'
                      : 'border-[#DFD2B0]'
                  }`}
                />
                {cta.targetUrl?.trim() && !isSafeExternalOrRelativeUrl(cta.targetUrl) && (
                  <p className="text-[10px] font-semibold text-red-700">
                    URL refusée : utilisez uniquement un lien http:// ou https:// valide.
                  </p>
                )}
                <p className="text-[10px] text-[#6B5A34]">
                  Par sécurité, le bouton d’achat côté Académie redirige toujours vers WhatsApp.
                </p>
              </div>
            )}
            {cta.actionType === 'whatsapp' && (
              <>
                <div>
                  <label className="text-[10px] font-semibold text-[#5E4E2B] block mb-1">
                    Numéro WhatsApp (avec indicatif)
                  </label>
                  <input
                    type="tel"
                    value={cta.whatsappNumber || ''}
                    onChange={(e) => onChangeCta({ ...cta, whatsappNumber: e.target.value })}
                    placeholder="+22667314605"
                    className="w-full rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[#2C1C00] outline-none focus:border-[#B8860B]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-[#5E4E2B] block mb-1">Message WhatsApp</label>
                  <input
                    type="text"
                    value={cta.whatsappMessage || ''}
                    onChange={(e) => onChangeCta({ ...cta, whatsappMessage: e.target.value })}
                    placeholder="Bonjour, je souhaite m'inscrire à cette formation..."
                    className="w-full rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[#2C1C00] outline-none focus:border-[#B8860B]"
                  />
                </div>
              </>
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
};
