import React, { useEffect, useRef, useState } from 'react';
import {
  AcademyActionType,
  AcademyButtonConfig,
  AcademyConfig,
  AcademyDomainConfig,
  AcademyHeroAnimation,
  DEFAULT_ACADEMY_CONFIG,
  DEFAULT_ACADEMY_DOMAINS
} from '../data/mockData.ts';
import {
  getAcademyConfigSignature,
  type AcademySaveOptions,
  type AcademySaveResult
} from '../utils/academyPersistence.ts';
import { extractYouTubeVideoId } from '../utils/youtube.ts';
import { isSafeExternalOrRelativeUrl } from '../utils/validation.ts';

interface AcademyHeroAdminPanelProps {
  academyConfig: AcademyConfig;
  canManage: boolean;
  isOnline: boolean;
  onSaveAcademyConfig: (
    nextConfig: AcademyConfig,
    options?: AcademySaveOptions
  ) => Promise<AcademySaveResult | void>;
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
  { id: 'whatsapp', label: 'Contacter / Payer sur WhatsApp (recommandé)' },
  { id: 'enroll', label: 'Inscription (routée vers WhatsApp)' },
  { id: 'payment', label: 'Paiement (routé vers WhatsApp)' },
  { id: 'external', label: 'Lien externe (référence)' },
  { id: 'form', label: 'Formulaire externe (référence)' }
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

function normalizeDomains(raw?: AcademyDomainConfig[]): AcademyDomainConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_ACADEMY_DOMAINS;
  const byId = new Map(raw.map((d) => [d.id, d]));
  return DEFAULT_ACADEMY_DOMAINS.map((def) => {
    const incoming = byId.get(def.id);
    if (!incoming) return { ...def, categories: [...def.categories] };
    return {
      id: def.id,
      label: incoming.label || def.label,
      description: incoming.description ?? def.description,
      isActive: incoming.isActive !== false,
      categories: Array.isArray(incoming.categories) ? [...incoming.categories] : [...def.categories]
    };
  });
}

export const AcademyHeroAdminPanel: React.FC<AcademyHeroAdminPanelProps> = ({
  academyConfig,
  canManage,
  isOnline,
  onSaveAcademyConfig,
  onUploadImage
}) => {
  // Visible par défaut afin que tout administrateur voie immédiatement les contrôles Hero, Domaines et État vide
  const [activeSection, setActiveSection] = useState<'hero' | 'domains' | 'empty' | null>('hero');
  const [heroTitle, setHeroTitle] = useState(academyConfig.heroTitle || DEFAULT_ACADEMY_CONFIG.heroTitle);
  const [heroSubtitle, setHeroSubtitle] = useState(academyConfig.heroSubtitle || DEFAULT_ACADEMY_CONFIG.heroSubtitle);
  const [heroImageUrl, setHeroImageUrl] = useState(academyConfig.heroImageUrl || '');
  const [heroAnimation, setHeroAnimation] = useState<AcademyHeroAnimation>(academyConfig.heroAnimation || 'none');
  const [heroCta, setHeroCta] = useState<AcademyButtonConfig>({
    enabled: Boolean(academyConfig.heroCta?.enabled),
    label: academyConfig.heroCta?.label || 'Découvrir nos formations',
    actionType: academyConfig.heroCta?.actionType || 'whatsapp',
    targetUrl: academyConfig.heroCta?.targetUrl || '',
    whatsappNumber: academyConfig.heroCta?.whatsappNumber || '+22667314605',
    whatsappMessage: academyConfig.heroCta?.whatsappMessage || 'Bonjour ELECTRO-MEN, je souhaite des informations sur vos formations.'
  });
  const [domains, setDomains] = useState<AcademyDomainConfig[]>(() => normalizeDomains(academyConfig.domains));
  const [newCategoryDrafts, setNewCategoryDrafts] = useState<Record<string, string>>({});
  const [emptyStateTitle, setEmptyStateTitle] = useState(
    academyConfig.emptyStateTitle || DEFAULT_ACADEMY_CONFIG.emptyStateTitle || 'Aucune formation publiée pour le moment'
  );
  const [emptyStateMessage, setEmptyStateMessage] = useState(
    academyConfig.emptyStateMessage ||
      DEFAULT_ACADEMY_CONFIG.emptyStateMessage ||
      'Nos prochains programmes pratiques en Informatique, Électronique et Électrotechnique seront publiés ici très bientôt.'
  );

  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [clearHeroImagePending, setClearHeroImagePending] = useState(false);
  const [clearHeroImageConfirmed, setClearHeroImageConfirmed] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);
  const lastSyncedSignatureRef = useRef<string>(getAcademyConfigSignature(academyConfig));

  const markDirty = () => {
    setHasUnsavedEdits(true);
  };

  useEffect(() => {
    // Ne JAMAIS écraser un brouillon en cours d'édition, d'upload ou de sauvegarde
    if (isUploading || isSaving || hasUnsavedEdits) {
      return;
    }
    const incomingSig = getAcademyConfigSignature(academyConfig);
    if (incomingSig === lastSyncedSignatureRef.current) {
      return;
    }
    lastSyncedSignatureRef.current = incomingSig;
    setHeroTitle(academyConfig.heroTitle || DEFAULT_ACADEMY_CONFIG.heroTitle);
    setHeroSubtitle(academyConfig.heroSubtitle || DEFAULT_ACADEMY_CONFIG.heroSubtitle);
    setHeroImageUrl(academyConfig.heroImageUrl || '');
    setHeroAnimation(academyConfig.heroAnimation || 'none');
    setHeroCta({
      enabled: Boolean(academyConfig.heroCta?.enabled),
      label: academyConfig.heroCta?.label || 'Découvrir nos formations',
      actionType: academyConfig.heroCta?.actionType || 'whatsapp',
      targetUrl: academyConfig.heroCta?.targetUrl || '',
      whatsappNumber: academyConfig.heroCta?.whatsappNumber || '+22667314605',
      whatsappMessage: academyConfig.heroCta?.whatsappMessage || 'Bonjour ELECTRO-MEN, je souhaite des informations sur vos formations.'
    });
    setDomains(normalizeDomains(academyConfig.domains));
    setEmptyStateTitle(
      academyConfig.emptyStateTitle || DEFAULT_ACADEMY_CONFIG.emptyStateTitle || 'Aucune formation publiée pour le moment'
    );
    setEmptyStateMessage(
      academyConfig.emptyStateMessage ||
        DEFAULT_ACADEMY_CONFIG.emptyStateMessage ||
        'Nos prochains programmes pratiques en Informatique, Électronique et Électrotechnique seront publiés ici très bientôt.'
    );
    setClearHeroImagePending(false);
    setClearHeroImageConfirmed(false);
  }, [academyConfig, isUploading, isSaving, hasUnsavedEdits]);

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
      const cleanPublicUrl = typeof publicUrl === 'string' ? publicUrl.trim() : '';
      if (!cleanPublicUrl || !isSafeExternalOrRelativeUrl(cleanPublicUrl)) {
        throw new Error('URL publique retournée par le serveur invalide après upload.');
      }
      setHeroImageUrl(cleanPublicUrl);
      setClearHeroImagePending(false);
      setClearHeroImageConfirmed(false);
      setHasUnsavedEdits(true);
      setFeedback({
        type: 'info',
        message: 'Affiche importée et verrouillée dans le formulaire. Cliquez sur « Enregistrer la page Académie » pour la persister en base.'
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Échec de l’import de l’image.';
      setFeedback({
        type: 'error',
        message: rawMsg
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleAddCategory = (domainId: AcademyDomainConfig['id']) => {
    const draft = (newCategoryDrafts[domainId] || '').trim();
    if (!draft) return;
    setDomains((prev) =>
      prev.map((dom) => {
        if (dom.id !== domainId) return dom;
        if (dom.categories.some((c) => c.toLowerCase() === draft.toLowerCase())) return dom;
        return { ...dom, categories: [...dom.categories, draft] };
      })
    );
    setNewCategoryDrafts((prev) => ({ ...prev, [domainId]: '' }));
    markDirty();
  };

  const handleRemoveCategory = (domainId: AcademyDomainConfig['id'], index: number) => {
    setDomains((prev) =>
      prev.map((dom) =>
        dom.id === domainId
          ? { ...dom, categories: dom.categories.filter((_, idx) => idx !== index) }
          : dom
      )
    );
    markDirty();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setFeedback({ type: 'error', message: 'Connexion Internet requise pour enregistrer la page Académie.' });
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
    if (cleanImg && !isSafeExternalOrRelativeUrl(cleanImg)) {
      setFeedback({ type: 'error', message: 'L’URL de l’image du Hero est invalide. Utilisez une URL http:// ou https:// (ou importez un fichier).' });
      return;
    }
    if (heroCta.enabled && (heroCta.actionType === 'external' || heroCta.actionType === 'form') && !heroCta.targetUrl?.trim()) {
      setFeedback({ type: 'error', message: 'Renseignez l’URL cible pour ce bouton d’action externe ou formulaire.' });
      return;
    }
    if (
      heroCta.enabled &&
      heroCta.targetUrl?.trim() &&
      !isSafeExternalOrRelativeUrl(heroCta.targetUrl)
    ) {
      setFeedback({
        type: 'error',
        message: 'URL cible refusée : seuls les liens http:// ou https:// valides sont autorisés.'
      });
      return;
    }

    const nextPayload: AcademyConfig = {
      heroTitle: cleanTitle,
      heroSubtitle: heroSubtitle.trim(),
      heroImageUrl: cleanImg,
      heroAnimation,
      heroCta: {
        ...heroCta,
        label: heroCta.label.trim() || 'Découvrir nos formations',
        targetUrl: (heroCta.targetUrl || '').trim(),
        whatsappNumber: (heroCta.whatsappNumber || '').trim() || '+22667314605',
        whatsappMessage: (heroCta.whatsappMessage || '').trim()
      },
      domains,
      emptyStateTitle: emptyStateTitle.trim() || DEFAULT_ACADEMY_CONFIG.emptyStateTitle,
      emptyStateMessage: emptyStateMessage.trim() || DEFAULT_ACADEMY_CONFIG.emptyStateMessage
    };

    const explicitClear = !cleanImg && clearHeroImageConfirmed;
    if (!cleanImg && (academyConfig.heroImageUrl || '').trim() && !explicitClear) {
      setFeedback({
        type: 'error',
        message: 'Le champ image est vide alors qu’une affiche est enregistrée. Cliquez sur « Retirer » puis « Confirmer le retrait » pour l’effacer explicitement.'
      });
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      const result = await onSaveAcademyConfig(nextPayload, {
        clearHeroImage: explicitClear
      });
      const verifiedCfg = result?.savedConfig || nextPayload;
      if (result?.missingSiteTable) {
        setFeedback({
          type: 'error',
          message:
            'Échec de synchronisation vers Supabase (public.academy_settings introuvable ou colonne manquante). Exécutez supabase/migrations/20261222_persist_academy_app_contents.sql puis rechargez le cache PostgREST.'
        });
      } else if (result?.siteError) {
        setFeedback({
          type: 'error',
          message: `Enregistré sur l’API principale, MAIS échec de persistance Supabase public.academy_settings : ${result.siteError}`
        });
      } else {
        lastSyncedSignatureRef.current = getAcademyConfigSignature(verifiedCfg);
        setHeroImageUrl(verifiedCfg.heroImageUrl || '');
        setHasUnsavedEdits(false);
        setClearHeroImagePending(false);
        setClearHeroImageConfirmed(false);
        setFeedback({
          type: 'success',
          message: result?.siteSynced
            ? 'Page Académie enregistrée, relue et confirmée (API + Supabase public.academy_settings).'
            : 'Page Académie enregistrée, relue et confirmée sur le serveur principal.'
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde de la page Académie.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const previewAnimClass = heroAnimation === 'gold-shimmer' ? 'academy-hero-gold-shimmer' : '';
  const previewImgAnimClass =
    heroAnimation === 'floating'
      ? 'academy-hero-floating'
      : heroAnimation === 'parallax'
      ? 'academy-hero-parallax'
      : '';

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs overflow-hidden">
      {/* Header & onglets internes */}
      <div className="p-4 sm:p-5 space-y-3 border-b border-[#F0E8D2]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-[#FFF8E1] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-lg">auto_awesome</span>
              </span>
              <h3 className="text-sm sm:text-base font-bold text-[#2C1C00]">
                Configuration de la page Académie &amp; Formations
              </h3>
            </div>
            <p className="text-xs text-[#6B5A34] mt-1">
              Pilotez en direct l’en-tête (Hero), les 3 domaines et leurs catégories, ainsi que le message affiché lorsqu’aucune formation n’est publiée.
            </p>
            {(academyConfig.updatedBy || academyConfig.updatedAt) && (
              <p className="text-[11px] text-[#8A733E] mt-1">
                Dernière modification : {academyConfig.updatedBy ? <strong>{academyConfig.updatedBy}</strong> : 'Admin'}
                {academyConfig.updatedAt ? ` · ${formatAuditDate(academyConfig.updatedAt)}` : ''}
              </p>
            )}
            {hasUnsavedEdits && (
              <p className="text-[11px] font-semibold text-amber-800 mt-1 flex items-center gap-1">
                <span className="material-symbols-outlined text-xs">edit_note</span>
                <span>Modifications non enregistrées — protégées contre les actualisations automatiques.</span>
              </p>
            )}
          </div>

          {canManage && (
            <button
              type="submit"
              disabled={isSaving || isUploading}
              className="px-4 py-2.5 rounded-xl admin-gold-cta text-[#3B2600] font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-sm">
                {isSaving ? 'progress_activity' : 'save'}
              </span>
              <span>{isSaving ? 'Enregistrement...' : 'Enregistrer la page Académie'}</span>
            </button>
          )}
        </div>

        {/* Sélecteur de section */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'hero', label: 'En-tête (Hero)', icon: 'web' },
              { id: 'domains', label: 'Domaines & Catégories (3)', icon: 'category' },
              { id: 'empty', label: 'Message État Vide', icon: 'speaker_notes' }
            ] as const
          ).map((tab) => {
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(active ? null : tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#FFF3CC] border border-[#D4AF37] text-[#3B2600]'
                    : 'bg-[#FFFDF7] border border-[#E6DEC8] text-[#6B5A34] hover:bg-[#FFF8E1]'
                }`}
              >
                <span className="material-symbols-outlined text-sm text-[#9A6F07]">{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1 : HERO */}
      {activeSection === 'hero' && (
        <div className="bg-[#FFFDF7] p-4 sm:p-5 space-y-4 text-xs">
          {/* Aperçu en direct */}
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
                <span className="text-[10px] mt-1">Image principale optionnelle</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3.5">
            <div>
              <label className="text-[11px] font-bold text-[#3B2600] block mb-1">Titre principal du Hero *</label>
              <input
                type="text"
                required
                disabled={!canManage}
                value={heroTitle}
                onChange={(e) => {
                  setHeroTitle(e.target.value);
                  markDirty();
                }}
                placeholder="ELECTRO-MEN ACADÉMIQUE"
                className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs font-semibold text-[#2C1C00] focus:border-[#B8860B] outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-[#3B2600] block mb-1">Sous-titre / Accroche</label>
              <textarea
                rows={2}
                disabled={!canManage}
                value={heroSubtitle}
                onChange={(e) => {
                  setHeroSubtitle(e.target.value);
                  markDirty();
                }}
                placeholder="Formation pratique : apprendre avec des livrables et des compétences concrètes."
                className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] focus:border-[#B8860B] outline-none"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-white border border-[#E6DEC8] space-y-2">
            <label className="text-[11px] font-bold text-[#3B2600] block">
              Image principale du Hero (upload fichier ou URL directe)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                disabled={!canManage}
                value={heroImageUrl}
                onChange={(e) => {
                  setHeroImageUrl(e.target.value);
                  setClearHeroImagePending(false);
                  setClearHeroImageConfirmed(false);
                  markDirty();
                }}
                placeholder="https://... (laisser vide pour conserver l’affiche actuelle)"
                className="flex-1 min-w-0 rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] focus:border-[#B8860B] outline-none"
              />
              <label className="px-3.5 py-2 rounded-xl border border-[#DFC98A] bg-[#FFF8E1] hover:bg-[#FFF0BD] text-[#3B2600] font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0">
                <span className={`material-symbols-outlined text-sm text-[#9A6F07] ${isUploading ? 'animate-spin' : ''}`}>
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
              {heroImageUrl.trim() && canManage && !clearHeroImagePending && (
                <button
                  type="button"
                  onClick={() => setClearHeroImagePending(true)}
                  className="px-3 py-2 rounded-xl border border-[#E6DEC8] bg-white hover:bg-[#FAF6E8] text-[#6B5A34] font-semibold cursor-pointer shrink-0"
                >
                  Retirer
                </button>
              )}
              {clearHeroImagePending && canManage && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setHeroImageUrl('');
                      setClearHeroImagePending(false);
                      setClearHeroImageConfirmed(true);
                      markDirty();
                    }}
                    className="px-3 py-2 rounded-xl border border-red-300 bg-red-50 hover:bg-red-100 text-red-700 font-bold cursor-pointer"
                  >
                    Confirmer le retrait
                  </button>
                  <button
                    type="button"
                    onClick={() => setClearHeroImagePending(false)}
                    className="px-2.5 py-2 rounded-xl border border-[#E6DEC8] bg-white text-[#6B5A34] font-semibold cursor-pointer"
                  >
                    Annuler
                  </button>
                </div>
              )}
            </div>
            {heroImageUrl.trim() && (
              <p className="text-[10px] font-mono text-[#6B5A34] break-all">
                URL active : {heroImageUrl.trim()}
              </p>
            )}
            {clearHeroImageConfirmed && (
              <p className="text-[10px] font-semibold text-amber-800">
                Retrait confirmé — cliquez sur « Enregistrer la page Académie » pour supprimer définitivement cette affiche du Hero.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-[11px] font-bold text-[#3B2600] block">
              Animation du Hero (l’image d’ouverture reste fixe et nette sur la vue acheteur)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {ANIMATION_OPTIONS.map((opt) => {
                const active = heroAnimation === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!canManage}
                    onClick={() => {
                      setHeroAnimation(opt.id);
                      markDirty();
                    }}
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
                  onChange={(e) => {
                    setHeroCta((prev) => ({ ...prev, enabled: e.target.checked }));
                    markDirty();
                  }}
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
                    onChange={(e) => {
                      setHeroCta((prev) => ({ ...prev, label: e.target.value }));
                      markDirty();
                    }}
                    placeholder="Ex: S'inscrire maintenant"
                    className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] outline-none focus:border-[#B8860B]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#5E4E2B] block mb-1">Action au clic</label>
                  <select
                    disabled={!canManage}
                    value={heroCta.actionType}
                    onChange={(e) => {
                      setHeroCta((prev) => ({ ...prev, actionType: e.target.value as AcademyActionType }));
                      markDirty();
                    }}
                    className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] font-semibold outline-none focus:border-[#B8860B]"
                  >
                    {ACTION_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                {(heroCta.actionType === 'external' || heroCta.actionType === 'form' || heroCta.actionType === 'payment') && (
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-semibold text-[#5E4E2B] block">
                      URL cible (http:// ou https://) {heroCta.actionType === 'payment' ? '(optionnel — redirigé vers WhatsApp)' : '*'}
                    </label>
                    <input
                      type="url"
                      disabled={!canManage}
                      value={heroCta.targetUrl || ''}
                      onChange={(e) => {
                        setHeroCta((prev) => ({ ...prev, targetUrl: e.target.value }));
                        markDirty();
                      }}
                      placeholder="https://..."
                      className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-mono text-[#2C1C00] outline-none focus:border-[#B8860B] ${
                        heroCta.targetUrl?.trim() && !isSafeExternalOrRelativeUrl(heroCta.targetUrl)
                          ? 'border-red-400 bg-red-50/40'
                          : 'border-[#DFD2B0]'
                      }`}
                    />
                    {heroCta.targetUrl?.trim() && !isSafeExternalOrRelativeUrl(heroCta.targetUrl) && (
                      <p className="text-[10px] font-semibold text-red-700">
                        URL refusée : seuls les liens http:// ou https:// valides sont autorisés.
                      </p>
                    )}
                    <p className="text-[10px] text-[#6B5A34]">
                      Par sécurité, tous les boutons d’achat / inscription côté Académie ouvrent WhatsApp.
                    </p>
                  </div>
                )}
                {heroCta.actionType === 'whatsapp' && (
                  <>
                    <div>
                      <label className="text-[11px] font-semibold text-[#5E4E2B] block mb-1">
                        Numéro WhatsApp (avec indicatif)
                      </label>
                      <input
                        type="tel"
                        disabled={!canManage}
                        value={heroCta.whatsappNumber || ''}
                        onChange={(e) => {
                          setHeroCta((prev) => ({ ...prev, whatsappNumber: e.target.value }));
                          markDirty();
                        }}
                        placeholder="+22667314605"
                        className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] outline-none focus:border-[#B8860B]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[#5E4E2B] block mb-1">
                        Message WhatsApp pré-rempli
                      </label>
                      <input
                        type="text"
                        disabled={!canManage}
                        value={heroCta.whatsappMessage || ''}
                        onChange={(e) => {
                          setHeroCta((prev) => ({ ...prev, whatsappMessage: e.target.value }));
                          markDirty();
                        }}
                        placeholder="Bonjour ELECTRO-MEN, je souhaite des informations..."
                        className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] outline-none focus:border-[#B8860B]"
                      />
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2 : DOMAINES & SOUS-CATÉGORIES */}
      {activeSection === 'domains' && (
        <div className="bg-[#FFFDF7] p-4 sm:p-5 space-y-4 text-xs">
          <p className="text-[#5E4E2B]">
            Personnalisez le libellé, la description, l’activation et les grandes catégories (ex. <em>Réseaux &amp; Télécoms</em>, <em>Développement Web</em>) de chacun des 3 domaines. Les formations existantes restent intactes.
          </p>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
            {domains.map((dom) => (
              <div
                key={dom.id}
                className="rounded-2xl bg-white border border-[#E6DEC8] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#F0E8D2] pb-2">
                  <input
                    type="text"
                    disabled={!canManage}
                    value={dom.label}
                    onChange={(e) => {
                      setDomains((prev) =>
                        prev.map((item) => (item.id === dom.id ? { ...item, label: e.target.value } : item))
                      );
                      markDirty();
                    }}
                    className="font-bold text-sm text-[#2C1C00] bg-transparent border-b border-transparent focus:border-[#C99714] outline-none flex-1 min-w-0"
                  />
                  <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5E4E2B] cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={dom.isActive}
                      onChange={(e) => {
                        setDomains((prev) =>
                          prev.map((item) => (item.id === dom.id ? { ...item, isActive: e.target.checked } : item))
                        );
                        markDirty();
                      }}
                      className="rounded accent-[#9A6F07]"
                    />
                    <span>{dom.isActive ? 'Actif' : 'Masqué'}</span>
                  </label>
                </div>

                <div>
                  <label className="text-[10px] font-semibold text-[#6B5A34] block mb-1">Description du domaine</label>
                  <textarea
                    rows={2}
                    disabled={!canManage}
                    value={dom.description || ''}
                    onChange={(e) => {
                      setDomains((prev) =>
                        prev.map((item) => (item.id === dom.id ? { ...item, description: e.target.value } : item))
                      );
                      markDirty();
                    }}
                    className="w-full rounded-xl border border-[#DFD2B0] bg-[#FFFDF7] px-2.5 py-1.5 text-[11px] text-[#2C1C00] outline-none focus:border-[#B8860B]"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-[#3B2600] block">
                    Grandes catégories ({dom.categories.length})
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {dom.categories.map((cat, idx) => (
                      <span
                        key={`${dom.id}-${cat}-${idx}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFF6D6] border border-[#E5D29A] text-[#3B2600] text-[11px] font-semibold"
                      >
                        <span>{cat}</span>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCategory(dom.id, idx)}
                            aria-label={`Retirer ${cat}`}
                            className="text-[#8A6304] hover:text-red-600 cursor-pointer leading-none"
                          >
                            <span className="material-symbols-outlined text-xs">close</span>
                          </button>
                        )}
                      </span>
                    ))}
                    {dom.categories.length === 0 && (
                      <span className="text-[11px] text-[#8A733E] italic">Aucune catégorie définie.</span>
                    )}
                  </div>

                  {canManage && (
                    <div className="flex gap-1.5 pt-1">
                      <input
                        type="text"
                        value={newCategoryDrafts[dom.id] || ''}
                        onChange={(e) =>
                          setNewCategoryDrafts((prev) => ({ ...prev, [dom.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCategory(dom.id);
                          }
                        }}
                        placeholder="Ex: Réseaux & Télécoms"
                        className="flex-1 min-w-0 rounded-lg border border-[#DFD2B0] bg-white px-2.5 py-1.5 text-[11px] text-[#2C1C00] outline-none focus:border-[#B8860B]"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddCategory(dom.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#FFF6D6] border border-[#DFC98A] text-[#3B2600] font-bold text-[11px] cursor-pointer shrink-0"
                      >
                        + Ajouter
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 3 : ÉTAT VIDE */}
      {activeSection === 'empty' && (
        <div className="bg-[#FFFDF7] p-4 sm:p-5 space-y-3.5 text-xs">
          <div className="rounded-2xl bg-white border border-[#E6DEC8] p-5 text-center space-y-1.5">
            <span className="material-symbols-outlined text-3xl text-[#C99714]">school</span>
            <h4 className="font-bold text-sm text-[#2C1C00]">
              {emptyStateTitle || DEFAULT_ACADEMY_CONFIG.emptyStateTitle}
            </h4>
            <p className="text-xs text-[#6B5A34] max-w-lg mx-auto">
              {emptyStateMessage || DEFAULT_ACADEMY_CONFIG.emptyStateMessage}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="text-[11px] font-bold text-[#3B2600] block mb-1">
                Titre affiché quand aucune formation n’est publiée
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={emptyStateTitle}
                onChange={(e) => {
                  setEmptyStateTitle(e.target.value);
                  markDirty();
                }}
                placeholder="Aucune formation publiée pour le moment"
                className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] outline-none focus:border-[#B8860B]"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-[#3B2600] block mb-1">
                Message d’accompagnement (état vide)
              </label>
              <textarea
                rows={2}
                disabled={!canManage}
                value={emptyStateMessage}
                onChange={(e) => {
                  setEmptyStateMessage(e.target.value);
                  markDirty();
                }}
                placeholder="Nos prochains programmes seront publiés ici très bientôt."
                className="w-full rounded-xl border border-[#DFD2B0] bg-white px-3 py-2 text-xs text-[#2C1C00] outline-none focus:border-[#B8860B]"
              />
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div className="px-4 sm:px-5 pb-4 bg-[#FFFDF7]">
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold border flex items-start gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : feedback.type === 'info'
                ? 'bg-[#FFF8E1] border-[#E5D29A] text-[#5E4100]'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            <span className="material-symbols-outlined text-base shrink-0 mt-0.5">
              {feedback.type === 'success' ? 'check_circle' : feedback.type === 'info' ? 'info' : 'error'}
            </span>
            <span className="min-w-0 flex-1 break-words whitespace-pre-wrap leading-relaxed">{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Fermer le message"
              className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <span className="material-symbols-outlined text-sm">close</span>
            </button>
          </div>
        </div>
      )}
    </form>
  );
};
