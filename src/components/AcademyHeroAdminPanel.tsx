import React, { useEffect, useState } from 'react';
import {
  AcademyActionType,
  AcademyButtonConfig,
  AcademyConfig,
  AcademyHeroAnimation,
  DEFAULT_ACADEMY_CONFIG
} from '../data/mockData.ts';
import { extractYouTubeVideoId } from '../utils/youtube.ts';

interface AcademyHeroAdminPanelProps {
  academyConfig: AcademyConfig;
  formationsVideoUrl?: string;
  canManage: boolean;
  isOnline: boolean;
  onSaveAcademyConfig: (nextConfig: AcademyConfig) => Promise<void>;
  onUploadImage: (file: File) => Promise<string>;
}

const ANIMATION_OPTIONS: Array<{
  id: AcademyHeroAnimation;
  label: string;
  desc: string;
  icon: string;
}> = [
  { id: 'gold-shimmer', label: 'Reflet or clair', desc: 'Balayage lumineux doux sur le bandeau', icon: 'auto_awesome' },
  { id: 'floating', label: 'Flottement doux', desc: 'Mouvement vertical discret de l’image', icon: 'air' },
  { id: 'parallax', label: 'Respiration parallaxe', desc: 'Zoom et glissement subtil', icon: 'layers' },
  { id: 'none', label: 'Statique', desc: 'Aucune animation', icon: 'pause_circle' }
];

const ACTION_TYPE_OPTIONS: Array<{ id: AcademyActionType; label: string }> = [
  { id: 'enroll', label: 'Inscription (par défaut)' },
  { id: 'payment', label: 'Ouvrir le paiement' },
  { id: 'whatsapp', label: 'Contacter sur WhatsApp' },
  { id: 'external', label: 'Lien externe (URL)' },
  { id: 'form', label: 'Formulaire externe' }
];

function formatAuditDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export const AcademyHeroAdminPanel: React.FC<AcademyHeroAdminPanelProps> = ({
  academyConfig,
  formationsVideoUrl = '',
  canManage,
  isOnline,
  onSaveAcademyConfig,
  onUploadImage
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [heroTitle, setHeroTitle] = useState(academyConfig.heroTitle || DEFAULT_ACADEMY_CONFIG.heroTitle);
  const [heroSubtitle, setHeroSubtitle] = useState(academyConfig.heroSubtitle || DEFAULT_ACADEMY_CONFIG.heroSubtitle);
  const [heroImageUrl, setHeroImageUrl] = useState(academyConfig.heroImageUrl || '');
  const [heroAnimation, setHeroAnimation] = useState<AcademyHeroAnimation>(academyConfig.heroAnimation || 'gold-shimmer');
  const [videoUrl, setVideoUrl] = useState(academyConfig.formationsVideoUrl || formationsVideoUrl || '');
  const [heroCta, setHeroCta] = useState<AcademyButtonConfig>({
    enabled: Boolean(academyConfig.heroCta?.enabled),
    label: academyConfig.heroCta?.label || 'Découvrir nos formations',
    actionType: academyConfig.heroCta?.actionType || 'enroll',
    targetUrl: academyConfig.heroCta?.targetUrl || '',
    whatsappMessage: academyConfig.heroCta?.whatsappMessage || 'Bonjour ELECTRO-MEN, je souhaite des informations sur vos formations.'
  });

  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    setHeroTitle(academyConfig.heroTitle || DEFAULT_ACADEMY_CONFIG.heroTitle);
    setHeroSubtitle(academyConfig.heroSubtitle || DEFAULT_ACADEMY_CONFIG.heroSubtitle);
    setHeroImageUrl(academyConfig.heroImageUrl || '');
    setHeroAnimation(academyConfig.heroAnimation || 'gold-shimmer');
    setVideoUrl(academyConfig.formationsVideoUrl || formationsVideoUrl || '');
    setHeroCta({
      enabled: Boolean(academyConfig.heroCta?.enabled),
      label: academyConfig.heroCta?.label || 'Découvrir nos formations',
      actionType: academyConfig.heroCta?.actionType || 'enroll',
      targetUrl: academyConfig.heroCta?.targetUrl || '',
      whatsappMessage: academyConfig.heroCta?.whatsappMessage || 'Bonjour ELECTRO-MEN, je souhaite des informations sur vos formations.'
    });
  }, [academyConfig, formationsVideoUrl]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', message: 'Veuillez choisir une image valide (JPG, PNG ou WebP).' });
      return;
    }
    setIsUploading(true);
    setFeedback(null);
    try {
      const publicUrl = await onUploadImage(file);
      setHeroImageUrl(publicUrl);
      setFeedback({ type: 'success', message: 'Image du Hero importée. Pensez à enregistrer la configuration.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Échec de l’import de l’image.'
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setFeedback({ type: 'error', message: 'Connexion Internet requise pour enregistrer le Hero Académie.' });
      return;
    }
    const cleanTitle = heroTitle.trim();
    if (!cleanTitle) {
      setFeedback({ type: 'error', message: 'Le titre du Hero Académie est obligatoire.' });
      return;
    }
    const cleanImg = heroImageUrl.trim();
    if (cleanImg && extractYouTubeVideoId(cleanImg)) {
      setFeedback({ type: 'error', message: 'L’image du Hero doit être une image fixe (JPG, PNG ou WebP), pas une vidéo.' });
      return;
    }
    if (heroCta.enabled && (heroCta.actionType === 'external' || heroCta.actionType === 'form') && !heroCta.targetUrl?.trim()) {
      setFeedback({ type: 'error', message: 'Renseignez l’URL cible pour ce bouton d’action externe ou formulaire.' });
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      await onSaveAcademyConfig({
        heroTitle: cleanTitle,
        heroSubtitle: heroSubtitle.trim(),
        heroImageUrl: cleanImg,
        heroAnimation,
        heroCta: {
          ...heroCta,
          label: heroCta.label.trim() || 'Découvrir nos formations',
          targetUrl: (heroCta.targetUrl || '').trim(),
          whatsappMessage: (heroCta.whatsappMessage || '').trim()
        },
        formationsVideoUrl: videoUrl.trim() || formationsVideoUrl || '/assets/videos/electromen-hero.mp4'
      });
      setFeedback({ type: 'success', message: 'Page Académie (Hero & bouton global) mise à jour et synchronisée.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du Hero Académie.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const previewAnimClass =
    heroAnimation === 'gold-shimmer'
      ? 'academy-hero-gold-shimmer'
      : '';
  const previewImgAnimClass =
    heroAnimation === 'floating'
      ? 'academy-hero-floating'
      : heroAnimation === 'parallax'
      ? 'academy-hero-parallax'
      : '';

  return (
    <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs overflow-hidden">
      <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#FFF8E1] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-lg">auto_awesome</span>
            </span>
            <h3 className="text-sm sm:text-base font-bold text-[#2C1C00]">
              Apparence &amp; Hero de la page Académie
            </h3>
          </div>
          <p className="text-xs text-[#6B5A34] mt-1">
            Titre, sous-titre, visuel de couverture, animation lumineuse, vidéo principale et bouton d’action global.
          </p>
          {(academyConfig.updatedBy || academyConfig.updatedAt) && (
            <p className="text-[11px] text-[#8A733E] mt-1">
              Dernière modification : {academyConfig.updatedBy ? <strong>{academyConfig.updatedBy}</strong> : 'Admin'}
              {academyConfig.updatedAt ? ` · ${formatAuditDate(academyConfig.updatedAt)}` : ''}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="px-3.5 py-2 rounded-xl border border-[#E5D29A] bg-[#FFFDF7] hover:bg-[#FFF5D6] text-[#3B2600] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
        >
          <span className="material-symbols-outlined text-sm text-[#9A6F07]">
            {isExpanded ? 'expand_less' : 'tune'}
          </span>
          <span>{isExpanded ? 'Réduire' : 'Configurer le Hero'}</span>
        </button>
      </div>

      {isExpanded && (
        <form onSubmit={handleSubmit} className="border-t border-[#F0E8D2] bg-[#FFFDF7] p-4 sm:p-5 space-y-4 text-xs">
          {/* Live Preview */}
          <div className={`rounded-2xl border border-[#E6DEC8] bg-white p-4 flex flex-col sm:flex-row items-center gap-4 ${previewAnimClass}`}>
            <div className="flex-1 min-w-0 space-y-1.5">
              <span className="inline-block px-2 py-0.5 rounded bg-[#FFF4CC] border border-[#E5D29A] text-[#7A5403] text-[10px] font-bold uppercase tracking-wider">
                Aperçu en direct
              </span>
              <h4 className="font-syne text-base sm:text-lg font-bold text-[#2C1C00] break-words">
                {heroTitle || DEFAULT_ACADEMY_CONFIG.heroTitle}
              </h4>
              <p className="text-xs text-[#5E4E2B] leading-relaxed">
                {heroSubtitle || DEFAULT_ACADEMY_CONFIG.heroSubtitle}
              </p>
              {heroCta.enabled && (
                <div className="pt-1">
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg admin-gold-cta text-[#3B2600] font-semibold text-[11px]">
                    <span className="material-symbols-outlined text-xs">arrow_forward</span>
                    <span>{heroCta.label || 'Découvrir nos formations'}</span>
                  </span>
                </div>
              )}
            </div>
            {heroImageUrl.trim() && !extractYouTubeVideoId(heroImageUrl) ? (
              <div className="w-full sm:w-44 aspect-[16/10] rounded-xl overflow-hidden bg-white border border-[#E6DEC8] shrink-0 flex items-center justify-center">
                <img
                  src={heroImageUrl.trim()}
                  alt="Aperçu Hero Académie"
                  className={`w-full h-full object-contain ${previewImgAnimClass}`}
                />
              </div>
            ) : (
              <div className="w-full sm:w-44 aspect-[16/10] rounded-xl bg-[#FAF6E8] border border-dashed border-[#DFC98A] text-[#8A733E] flex flex-col items-center justify-center p-3 text-center shrink-0">
                <span className="material-symbols-outlined text-2xl text-[#B8860B]">image</span>
                <span className="text-[10px] mt-1">Visuel optionnel</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="text-[11px] font-bold text-[#3B2600] block mb-1">Titre principal du Hero *</label>
              <input
                type="text"
                required
                disabled={!canManage}
                value={heroTitle}
                onChange={(e) => setHeroTitle(e.target.value)}
                placeholder="ELECTRO-MEN ACADÉMIQUE"
                className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs font-semibold text-[#2C1C00] focus:border-[#B8860B] outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-[#3B2600] block mb-1">
                Vidéo principale de la page (YouTube ou MP4)
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="/assets/videos/electromen-hero.mp4 ou lien YouTube"
                className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] focus:border-[#B8860B] outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="text-[11px] font-bold text-[#3B2600] block mb-1">Sous-titre / Accroche</label>
              <textarea
                rows={2}
                disabled={!canManage}
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                placeholder="Formation pratique : apprendre avec des livrables et des compétences concrètes."
                className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] focus:border-[#B8860B] outline-none"
              />
            </div>
          </div>

          {/* Image du Hero */}
          <div className="p-3.5 rounded-xl bg-white border border-[#E6DEC8] space-y-2">
            <label className="text-[11px] font-bold text-[#3B2600] block">
              Image du Hero (import fichier vers Storage ou URL directe)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                disabled={!canManage}
                value={heroImageUrl}
                onChange={(e) => setHeroImageUrl(e.target.value)}
                placeholder="https://... (laisser vide pour masquer)"
                className="flex-1 min-w-0 rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] focus:border-[#B8860B] outline-none"
              />
              <label className="px-3.5 py-2 rounded-xl border border-[#DFC98A] bg-[#FFF8E1] hover:bg-[#FFF0BD] text-[#3B2600] font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0">
                <span className="material-symbols-outlined text-sm text-[#9A6F07]">
                  {isUploading ? 'progress_activity' : 'upload'}
                </span>
                <span>{isUploading ? 'Import...' : 'Importer image'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={!canManage || isUploading}
                  className="hidden"
                  onChange={handleImageUpload}
                />
              </label>
              {heroImageUrl.trim() && canManage && (
                <button
                  type="button"
                  onClick={() => setHeroImageUrl('')}
                  className="px-3 py-2 rounded-xl border border-[#E6DEC8] bg-white hover:bg-[#FAF6E8] text-[#6B5A34] font-semibold cursor-pointer shrink-0"
                >
                  Retirer
                </button>
              )}
            </div>
          </div>

          {/* Animation Selector */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold text-[#3B2600] block">
              Animation du Hero (respecte automatiquement « réduire les animations »)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {ANIMATION_OPTIONS.map((opt) => {
                const active = heroAnimation === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!canManage}
                    onClick={() => setHeroAnimation(opt.id)}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                      active
                        ? 'border-[#C99714] bg-[#FFF6D6] shadow-2xs'
                        : 'border-[#E6DEC8] bg-white hover:bg-[#FFFAEC]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-[#2C1C00]">
                      <span className="material-symbols-outlined text-sm text-[#9A6F07]">{opt.icon}</span>
                      <span>{opt.label}</span>
                    </div>
                    <p className="text-[10px] text-[#6B5A34] mt-0.5 leading-snug">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Global Hero CTA Button */}
          <div className="p-3.5 rounded-xl bg-white border border-[#E6DEC8] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold text-[#3B2600]">Bouton d’action global du Hero</p>
                <p className="text-[10px] text-[#6B5A34]">Affiché sous le sous-titre sur Web &amp; Mobile.</p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-[#3B2600]">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={heroCta.enabled}
                  onChange={(e) => setHeroCta((prev) => ({ ...prev, enabled: e.target.checked }))}
                  className="rounded accent-[#9A6F07]"
                />
                <span>{heroCta.enabled ? 'Activé' : 'Masqué'}</span>
              </label>
            </div>

            {heroCta.enabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="text-[11px] font-semibold text-[#5E4E2B] block mb-1">Libellé du bouton</label>
                  <input
                    type="text"
                    disabled={!canManage}
                    value={heroCta.label}
                    onChange={(e) => setHeroCta((prev) => ({ ...prev, label: e.target.value }))}
                    placeholder="Ex: S'inscrire maintenant"
                    className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] outline-none focus:border-[#B8860B]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#5E4E2B] block mb-1">Action au clic</label>
                  <select
                    disabled={!canManage}
                    value={heroCta.actionType}
                    onChange={(e) => setHeroCta((prev) => ({ ...prev, actionType: e.target.value as AcademyActionType }))}
                    className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] font-semibold outline-none focus:border-[#B8860B]"
                  >
                    {ACTION_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                {(heroCta.actionType === 'external' || heroCta.actionType === 'form' || heroCta.actionType === 'payment') && (
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-semibold text-[#5E4E2B] block mb-1">
                      URL cible {heroCta.actionType === 'payment' ? '(optionnel si paiement interne)' : '*'}
                    </label>
                    <input
                      type="url"
                      disabled={!canManage}
                      value={heroCta.targetUrl || ''}
                      onChange={(e) => setHeroCta((prev) => ({ ...prev, targetUrl: e.target.value }))}
                      placeholder="https://..."
                      className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs font-mono text-[#2C1C00] outline-none focus:border-[#B8860B]"
                    />
                  </div>
                )}
                {heroCta.actionType === 'whatsapp' && (
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-semibold text-[#5E4E2B] block mb-1">
                      Message WhatsApp pré-rempli
                    </label>
                    <input
                      type="text"
                      disabled={!canManage}
                      value={heroCta.whatsappMessage || ''}
                      onChange={(e) => setHeroCta((prev) => ({ ...prev, whatsappMessage: e.target.value }))}
                      placeholder="Bonjour ELECTRO-MEN, je souhaite des informations..."
                      className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] outline-none focus:border-[#B8860B]"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {feedback && (
            <div
              role="status"
              className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold border flex items-center gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              <span className="material-symbols-outlined text-base">
                {feedback.type === 'success' ? 'check_circle' : 'error'}
              </span>
              <span>{feedback.message}</span>
            </div>
          )}

          {canManage && (
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="submit"
                disabled={isSaving || isUploading}
                className="px-4 py-2 rounded-xl admin-gold-cta text-[#3B2600] font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-sm">
                  {isSaving ? 'progress_activity' : 'save'}
                </span>
                <span>{isSaving ? 'Enregistrement...' : 'Enregistrer le Hero Académie'}</span>
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
};
