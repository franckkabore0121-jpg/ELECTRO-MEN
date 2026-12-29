import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AcademyButtonConfig,
  AcademyConfig,
  Course,
  CourseEnrollment,
  DEFAULT_ACADEMY_CONFIG,
  DEFAULT_ACADEMY_DOMAINS,
  WHATSAPP_CONTACTS
} from '../data/mockData.ts';
import { extractYouTubeVideoId, isYouTubeShortsUrl } from '../utils/youtube.ts';
import { buildSafeWhatsAppUrl, sanitizeSafeNavigationUrl } from '../utils/validation.ts';
import { YouTubeCleanPlayer } from './YouTubeCleanPlayer.tsx';
import {
  fetchAcademySettingsFromSiteSupabase,
  fetchCoursesFromSiteSupabase,
  isSiteSupabaseConfigured
} from '../utils/siteSupabase.ts';
import {
  mergeAcademyConfigByRecency,
  mergeRowsByUpdatedAt
} from '../utils/academyPersistence.ts';

const AUTO_ADVANCE_MS = 7000;
const SWIPE_THRESHOLD_PX = 45;

interface ScreenSolutionsProps {
  courses?: Course[];
  academyConfig?: AcademyConfig;
  homeHeroImageUrl?: string;
  enrollments?: CourseEnrollment[];
  onOpenEnrollModal: (course: Course) => void;
  onRefreshEnrollments?: () => Promise<void> | void;
}

function parseVideoSource(rawUrl?: string): {
  isEmbed: boolean;
  youtubeId?: string;
  isShorts?: boolean;
  embedUrl?: string;
  cleanUrl: string;
  mimeHint: string;
} {
  const url = (rawUrl || '').trim();
  if (
    !url ||
    url.includes('BigBuckBunny') ||
    url.includes('commondatastorage.googleapis.com') ||
    url.includes('mixkit.co') ||
    url.includes('electromen-hero.mp4')
  ) {
    return { isEmbed: false, cleanUrl: '', mimeHint: 'video/mp4' };
  }

  const youtubeId = extractYouTubeVideoId(url);
  if (youtubeId) {
    return {
      isEmbed: true,
      youtubeId,
      isShorts: isYouTubeShortsUrl(url),
      cleanUrl: url,
      mimeHint: 'text/html'
    };
  }

  const vimeoMatch = url.match(
    /vimeo\.com\/(?:channels\/(?:\w+\/)?|groups\/([^/]*)\/videos\/|album\/(\d+)\/video\/|video\/|)(\d+)/i
  );
  if (vimeoMatch && vimeoMatch[3]) {
    return {
      isEmbed: true,
      embedUrl: `https://player.vimeo.com/video/${vimeoMatch[3]}?title=0&byline=0&portrait=0`,
      cleanUrl: url,
      mimeHint: 'text/html'
    };
  }

  const lower = url.toLowerCase().split('?')[0];
  const mimeHint = lower.endsWith('.webm')
    ? 'video/webm'
    : lower.endsWith('.mov')
    ? 'video/quicktime'
    : 'video/mp4';

  return { isEmbed: false, cleanUrl: url, mimeHint };
}

function parseOptionalExcerptVideo(rawUrl?: string) {
  const url = (rawUrl || '').trim();
  if (!url) {
    return { hasVideo: false, isEmbed: false, cleanUrl: '', mimeHint: 'video/mp4' };
  }
  const parsed = parseVideoSource(url);
  if (!parsed.cleanUrl) {
    return { hasVideo: false, isEmbed: false, cleanUrl: '', mimeHint: 'video/mp4' };
  }
  return { hasVideo: true, ...parsed };
}

function getLatestEnrollmentForCourse(
  enrollments: CourseEnrollment[],
  courseId: string
): CourseEnrollment | null {
  const matching = enrollments.filter((e) => e.courseId === courseId);
  if (matching.length === 0) return null;
  const confirmed = matching.find((e) => e.status === 'Confirmé');
  if (confirmed) return confirmed;
  const pending = matching.find((e) => e.status === 'En attente');
  if (pending) return pending;
  return matching[0];
}

function formatCoursePrice(course: Course): string | null {
  if (course.isFree || course.price === 0) return 'Gratuit';
  if (typeof course.price === 'number' && Number.isFinite(course.price) && course.price > 0) {
    const currency = course.currency?.trim() || 'FCFA';
    return `${course.price.toLocaleString('fr-FR')} ${currency}`;
  }
  return null;
}

function getSafeImageUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (extractYouTubeVideoId(trimmed)) return '';
  if (/^blob:/i.test(trimmed)) return '';
  return trimmed;
}

function buildWhatsAppUrl(message: string, customNumber?: string): string {
  return buildSafeWhatsAppUrl(
    customNumber,
    message,
    WHATSAPP_CONTACTS.general.number
  );
}

function getDomainDisplayLabel(
  courseDomain: Course['domain'],
  domains: typeof DEFAULT_ACADEMY_DOMAINS
): string {
  const found = domains.find((d) => d.id === courseDomain);
  if (found?.label) return found.label;
  if (courseDomain === 'electronique') return 'Électronique';
  if (courseDomain === 'electrotechnique') return 'Électrotechnique';
  return 'Informatique';
}

export const ScreenSolutions: React.FC<ScreenSolutionsProps> = ({
  courses = [],
  academyConfig,
  homeHeroImageUrl,
  enrollments = [],
  onOpenEnrollModal,
  onRefreshEnrollments
}) => {
  // Lecture directe depuis siteSupabase (academy_settings / app_contents + courses)
  const [liveSiteConfig, setLiveSiteConfig] = useState<AcademyConfig | null>(null);
  const [liveSiteCourses, setLiveSiteCourses] = useState<Course[] | null>(null);
  const [isLoadingSiteHero, setIsLoadingSiteHero] = useState<boolean>(() =>
    isSiteSupabaseConfigured()
  );

  useEffect(() => {
    if (!isSiteSupabaseConfigured()) {
      setIsLoadingSiteHero(false);
      return;
    }
    let active = true;
    const loadFromSiteSupabase = async () => {
      try {
        const [siteCfg, siteRows] = await Promise.all([
          fetchAcademySettingsFromSiteSupabase().catch((err) => {
            console.error('[ScreenSolutions] Erreur lecture academy_settings (siteSupabase) :', err);
            return null;
          }),
          fetchCoursesFromSiteSupabase().catch((err) => {
            console.error('[ScreenSolutions] Erreur lecture courses (siteSupabase) :', err);
            return null;
          })
        ]);
        if (!active) return;
        if (siteCfg) {
          setLiveSiteConfig((prev) =>
            prev
              ? mergeAcademyConfigByRecency(prev, siteCfg, { source: 'poll' })
              : siteCfg
          );
        }
        if (Array.isArray(siteRows)) {
          setLiveSiteCourses(siteRows);
        }
      } finally {
        if (active) setIsLoadingSiteHero(false);
      }
    };
    void loadFromSiteSupabase();
    return () => {
      active = false;
    };
  }, []);

  const resolvedHero = useMemo<AcademyConfig>(() => {
    const base: AcademyConfig = {
      ...DEFAULT_ACADEMY_CONFIG,
      ...(academyConfig || {})
    };
    if (!liveSiteConfig) return base;
    return mergeAcademyConfigByRecency(base, liveSiteConfig, { source: 'poll' });
  }, [academyConfig, liveSiteConfig]);

  const safeCourses = useMemo(() => {
    const propList = Array.isArray(courses) ? courses : [];
    if (liveSiteCourses === null) return propList;
    if (liveSiteCourses.length === 0 && propList.length === 0) return [];
    return mergeRowsByUpdatedAt(propList, liveSiteCourses);
  }, [courses, liveSiteCourses]);
  const safeEnrollments = useMemo(
    () => (Array.isArray(enrollments) ? enrollments : []),
    [enrollments]
  );

  const publishedCourses = useMemo(
    () =>
      safeCourses
        .filter(
          (c) =>
            c &&
            (!c.status || c.status === 'published') &&
            (c as { isPublished?: boolean }).isPublished !== false &&
            c.isActive !== false
        )
        .sort((a, b) => {
          const orderA =
            typeof a.displayOrder === 'number' && Number.isFinite(a.displayOrder)
              ? a.displayOrder
              : 9999;
          const orderB =
            typeof b.displayOrder === 'number' && Number.isFinite(b.displayOrder)
              ? b.displayOrder
              : 9999;
          return orderA - orderB;
        }),
    [safeCourses]
  );

  const activeDomains = useMemo(
    () =>
      (Array.isArray(resolvedHero.domains) && resolvedHero.domains.length > 0
        ? resolvedHero.domains
        : DEFAULT_ACADEMY_DOMAINS
      ).filter((d) => d.isActive !== false),
    [resolvedHero.domains]
  );

  const [domainFilter, setDomainFilter] = useState<
    'all' | 'informatique' | 'electronique' | 'electrotechnique'
  >('all');

  const filteredCourses = useMemo(
    () =>
      domainFilter === 'all'
        ? publishedCourses
        : publishedCourses.filter((c) => c.domain === domainFilter),
    [publishedCourses, domainFilter]
  );

  // Source unique : uniquement l'affiche enregistrée par l'Admin (zéro image par défaut qui masque l'affiche)
  const dedicatedAcademyImage = getSafeImageUrl(resolvedHero.heroImageUrl);
  const explicitHomeHeroImage = getSafeImageUrl(homeHeroImageUrl);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  useEffect(() => {
    setHeroImgFailed(false);
  }, [dedicatedAcademyImage, explicitHomeHeroImage]);

  const openingImageSrc = dedicatedAcademyImage || explicitHomeHeroImage;

  // Respect prefers-reduced-motion
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setPrefersReducedMotion(mq.matches);
    apply();
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, []);

  // 1-by-1 Editorial Carousel State
  const [activeIndex, setActiveIndex] = useState(0);
  const [isAutoPlayEnabled, setIsAutoPlayEnabled] = useState(true);
  const [isHovered, setIsHovered] = useState(false);
  const [userInteracted, setUserInteracted] = useState(false);
  const [detailCourseId, setDetailCourseId] = useState<string | null>(null);
  const [copiedCourseId, setCopiedCourseId] = useState<string | null>(null);
  const [refreshingCourseId, setRefreshingCourseId] = useState<string | null>(null);
  const [failedPosterIds, setFailedPosterIds] = useState<Record<string, boolean>>({});
  const [isMarqueePaused, setIsMarqueePaused] = useState(false);
  const [isBottomMarqueePaused, setIsBottomMarqueePaused] = useState(false);

  const carouselSectionRef = useRef<HTMLElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchDeltaXRef = useRef<number>(0);

  // Keep active index valid when courses or filters change
  useEffect(() => {
    setActiveIndex(0);
  }, [domainFilter]);

  useEffect(() => {
    if (activeIndex >= filteredCourses.length) {
      setActiveIndex(Math.max(0, filteredCourses.length - 1));
    }
  }, [filteredCourses.length, activeIndex]);

  useEffect(() => {
    if (detailCourseId && !publishedCourses.some((c) => c.id === detailCourseId)) {
      setDetailCourseId(null);
    }
  }, [publishedCourses, detailCourseId]);

  const totalSlides = filteredCourses.length;
  const shouldAutoAdvance =
    totalSlides > 1 &&
    isAutoPlayEnabled &&
    !isHovered &&
    !userInteracted &&
    !detailCourseId &&
    !prefersReducedMotion;

  useEffect(() => {
    if (!shouldAutoAdvance) return;
    const id = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % totalSlides);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(id);
  }, [shouldAutoAdvance, totalSlides]);

  // Close syllabus drawer on Escape
  useEffect(() => {
    if (!detailCourseId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailCourseId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailCourseId]);

  const goToIndex = useCallback(
    (next: number, isManual = true) => {
      if (totalSlides <= 0) return;
      const wrapped = ((next % totalSlides) + totalSlides) % totalSlides;
      setActiveIndex(wrapped);
      if (isManual) {
        setUserInteracted(true);
      }
    },
    [totalSlides]
  );

  const handleTouchStart = (e: React.TouchEvent) => {
    if (totalSlides <= 1) return;
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
    touchDeltaXRef.current = 0;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const currentX = e.touches[0]?.clientX ?? touchStartXRef.current;
    touchDeltaXRef.current = currentX - touchStartXRef.current;
  };

  const handleTouchEnd = () => {
    if (touchStartXRef.current === null) return;
    const delta = touchDeltaXRef.current;
    touchStartXRef.current = null;
    touchDeltaXRef.current = 0;
    if (Math.abs(delta) >= SWIPE_THRESHOLD_PX) {
      if (delta < 0) goToIndex(activeIndex + 1, true);
      else goToIndex(activeIndex - 1, true);
    }
  };

  const handleCarouselKeyDown = (e: React.KeyboardEvent) => {
    if (totalSlides <= 1) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goToIndex(activeIndex + 1, true);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goToIndex(activeIndex - 1, true);
    }
  };

  const handleToggleAutoPlay = () => {
    if (isAutoPlayEnabled && !userInteracted) {
      setIsAutoPlayEnabled(false);
    } else {
      setUserInteracted(false);
      setIsAutoPlayEnabled(true);
    }
  };

  const handleCopyAccessUrl = async (courseId: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCourseId(courseId);
      window.setTimeout(() => {
        setCopiedCourseId((prev) => (prev === courseId ? null : prev));
      }, 2500);
    } catch {
      // Ignore clipboard denials
    }
  };

  const handleRefreshSingle = async (courseId: string) => {
    if (!onRefreshEnrollments || refreshingCourseId === courseId) return;
    setRefreshingCourseId(courseId);
    try {
      await onRefreshEnrollments();
    } finally {
      setRefreshingCourseId((prev) => (prev === courseId ? null : prev));
    }
  };

  const getCourseWhatsAppUrl = useCallback(
    (course: Course, cta?: AcademyButtonConfig): string => {
      const domainLabel = getDomainDisplayLabel(course.domain, activeDomains);
      const priceLabel = formatCoursePrice(course);
      const customMsg = cta?.whatsappMessage?.trim();
      const defaultMsg = [
        `Bonjour ELECTRO-MEN, je souhaite m'inscrire / payer la formation « ${course.title} » (${domainLabel}).`,
        priceLabel ? `Tarif affiché : ${priceLabel}.` : '',
        'Merci de me communiquer les modalités de paiement et d’accès.'
      ]
        .filter(Boolean)
        .join('\n');
      const phone =
        cta?.whatsappNumber?.trim() ||
        resolvedHero.heroCta?.whatsappNumber?.trim() ||
        WHATSAPP_CONTACTS.general.number;
      return buildWhatsAppUrl(customMsg || defaultMsg, phone);
    },
    [activeDomains, resolvedHero.heroCta?.whatsappNumber]
  );

  const getHeroWhatsAppUrl = useCallback((): string => {
    const msg =
      resolvedHero.heroCta?.whatsappMessage?.trim() ||
      'Bonjour ELECTRO-MEN, je souhaite des informations et les modalités d’inscription à vos formations.';
    const phone =
      resolvedHero.heroCta?.whatsappNumber?.trim() || WHATSAPP_CONTACTS.general.number;
    return buildWhatsAppUrl(msg, phone);
  }, [resolvedHero.heroCta?.whatsappMessage, resolvedHero.heroCta?.whatsappNumber]);

  const detailCourse = useMemo(
    () => publishedCourses.find((c) => c.id === detailCourseId) || null,
    [publishedCourses, detailCourseId]
  );

  const activeUserEnrollments = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ course: Course; enrollment: CourseEnrollment }> = [];
    for (const course of publishedCourses) {
      const enr = getLatestEnrollmentForCourse(safeEnrollments, course.id);
      if (
        enr &&
        (enr.status === 'Confirmé' || enr.status === 'En attente') &&
        !seen.has(course.id)
      ) {
        seen.add(course.id);
        list.push({ course, enrollment: enr });
      }
    }
    return list;
  }, [publishedCourses, safeEnrollments]);

  // Même logique de duplication que le carrousel « Ventes flash » de l'accueil mobile
  const bottomPosterCourses = useMemo(() => {
    if (publishedCourses.length === 0) return [];
    if (publishedCourses.length < 2 || prefersReducedMotion) return publishedCourses;
    if (publishedCourses.length < 5) {
      return [
        ...publishedCourses,
        ...publishedCourses,
        ...publishedCourses,
        ...publishedCourses
      ];
    }
    return [...publishedCourses, ...publishedCourses];
  }, [publishedCourses, prefersReducedMotion]);

  const filterOptions: Array<{
    id: 'all' | 'informatique' | 'electronique' | 'electrotechnique';
    label: string;
    count: number;
  }> = useMemo(
    () => [
      { id: 'all', label: 'Tous', count: publishedCourses.length },
      ...activeDomains.map((d) => ({
        id: d.id,
        label: d.label,
        count: publishedCourses.filter((c) => c.domain === d.id).length
      }))
    ],
    [activeDomains, publishedCourses]
  );

  return (
    <div className="max-w-5xl mx-auto px-1 sm:px-0 space-y-8 sm:space-y-10 pb-16 bg-white text-[#111215] font-sans">
      {/* =====================================================================
          1. EN-TÊTE ÉDITORIAL (SOBRE, ÉQUILIBRÉ, SANS COMMENTAIRE PARASITE)
          ===================================================================== */}
      <header className="pt-2 sm:pt-4 space-y-5">
        <div className="text-center max-w-2xl mx-auto space-y-2.5">
          <p className="font-syne text-[11px] font-bold uppercase tracking-[0.18em] text-[#9A720E]">
            ELECTRO-MEN Academy
          </p>
          <h1 className="font-syne text-2xl sm:text-3xl md:text-[34px] font-bold tracking-tight leading-[1.14] text-[#111215]">
            {resolvedHero.heroTitle || DEFAULT_ACADEMY_CONFIG.heroTitle}
          </h1>
          <div className="h-[2px] w-14 mx-auto rounded-full bg-gradient-to-r from-[#C99B23] via-[#F3D06B] to-[#D4AF37]" aria-hidden="true" />
          {(resolvedHero.heroSubtitle || DEFAULT_ACADEMY_CONFIG.heroSubtitle) && (
            <p className="text-sm sm:text-[15px] text-[#57534E] leading-relaxed">
              {resolvedHero.heroSubtitle || DEFAULT_ACADEMY_CONFIG.heroSubtitle}
            </p>
          )}
          {resolvedHero.heroCta?.enabled && (
            <div className="pt-2">
              <a
                href={getHeroWhatsAppUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#C99B23] via-[#F3D06B] to-[#D4AF37] text-[#1E1603] text-xs sm:text-sm font-bold tracking-tight shadow-[0_6px_18px_rgba(212,175,55,0.28)] hover:brightness-[1.03] transition-all"
              >
                <span>{resolvedHero.heroCta.label || 'S’inscrire via WhatsApp'}</span>
                <span className="material-symbols-outlined text-base">arrow_forward</span>
              </a>
            </div>
          )}
        </div>

        {/* IMAGE D'OUVERTURE : UNIQUEMENT L'AFFICHE ENREGISTRÉE PAR L'ADMIN (AUCUN FALLBACK D'AFFICHE PAR DÉFAUT) */}
        {openingImageSrc && !heroImgFailed ? (
          <div className="w-full rounded-xl overflow-hidden shadow-[0_14px_38px_rgba(17,18,21,0.08)] border border-[#ECEAE4] bg-[#F7F6F2] aspect-[16/9] sm:aspect-[21/9] flex items-center justify-center p-1 sm:p-2">
            <img
              src={openingImageSrc}
              alt={resolvedHero.heroTitle || 'ELECTRO-MEN ACADÉMIQUE'}
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full object-contain object-center"
            />
          </div>
        ) : heroImgFailed && openingImageSrc ? (
          <div className="w-full rounded-xl border border-red-200 bg-red-50/70 aspect-[16/9] sm:aspect-[21/9] flex flex-col items-center justify-center p-6 text-center gap-2">
            <span className="material-symbols-outlined text-3xl text-red-500">broken_image</span>
            <p className="text-xs sm:text-sm font-semibold text-red-800">
              Impossible de charger l’affiche enregistrée pour l’Académie.
            </p>
            <p className="text-[11px] text-red-700/80 break-all max-w-xl">
              {openingImageSrc}
            </p>
          </div>
        ) : isLoadingSiteHero ? (
          <div className="w-full rounded-xl border border-[#ECEAE4] bg-[#F7F6F2] aspect-[16/9] sm:aspect-[21/9] flex items-center justify-center p-6">
            <div className="w-6 h-6 rounded-full border-2 border-[#111215]/20 border-t-[#111215] animate-spin" />
          </div>
        ) : null}
      </header>

      {/* =====================================================================
          1B. BANDEAU DÉFILANT DE FORMATIONS (TEXTE EN VERRE DÉPOLI TRANSPARENT)
              Clic direct sur une image -> ouverture immédiate de la fiche détaillée
          ===================================================================== */}
      {publishedCourses.length > 0 && (
        <section
          aria-label="Aperçu défilant des formations"
          className="space-y-3"
          onTouchStart={() => setIsMarqueePaused(true)}
          onTouchEnd={() => setIsMarqueePaused(false)}
          onTouchCancel={() => setIsMarqueePaused(false)}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-syne text-xs sm:text-sm font-bold uppercase tracking-[0.12em] text-[#57534E]">
              Formations à la une
            </h2>
            <span className="text-[11px] text-[#8B8477]">
              Touchez une affiche pour voir le détail
            </span>
          </div>

          <div
            className={`overflow-hidden ${
              prefersReducedMotion || publishedCourses.length < 2
                ? 'overflow-x-auto no-scrollbar'
                : ''
            }`}
          >
            {(() => {
              const shouldMarquee = publishedCourses.length >= 2 && !prefersReducedMotion;
              const trackCourses = shouldMarquee
                ? [...publishedCourses, ...publishedCourses]
                : publishedCourses;

              return (
                <div
                  className={
                    shouldMarquee
                      ? `animate-poster-marquee gap-4 py-1 ${isMarqueePaused ? 'is-paused' : ''}`
                      : 'flex gap-4 py-1'
                  }
                  style={
                    shouldMarquee
                      ? { animationDuration: `${Math.max(22, publishedCourses.length * 7)}s` }
                      : undefined
                  }
                >
                  {trackCourses.map((course, idx) => {
                    const posterUrl = failedPosterIds[course.id]
                      ? ''
                      : getSafeImageUrl(course.imageUrl);
                    const isClone = shouldMarquee && idx >= publishedCourses.length;
                    const priceLabel = formatCoursePrice(course);

                    return (
                      <button
                        key={`${course.id}-${idx}`}
                        type="button"
                        tabIndex={isClone ? -1 : 0}
                        aria-hidden={isClone || undefined}
                        aria-label={`Voir la formation ${course.title}`}
                        onClick={() => {
                          setUserInteracted(true);
                          setDetailCourseId(course.id);
                        }}
                        className="group w-[248px] sm:w-[290px] shrink-0 rounded-xl overflow-hidden border border-[#EAE6DC] bg-white shadow-[0_6px_20px_rgba(17,18,21,0.05)] hover:shadow-[0_10px_28px_rgba(17,18,21,0.1)] hover:border-[#D4AF37]/70 transition-all duration-300 cursor-pointer text-left flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                      >
                        <div className="w-full aspect-[16/10] bg-[#FAF9F6] flex items-center justify-center overflow-hidden p-1.5">
                          {posterUrl ? (
                            <img
                              src={posterUrl}
                              alt={isClone ? '' : course.title}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              onError={() =>
                                setFailedPosterIds((prev) => ({ ...prev, [course.id]: true }))
                              }
                              className="w-full h-full object-contain object-center transition-transform duration-300 group-hover:scale-[1.02]"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-[#FAF9F6] text-[#B89B54]">
                              <span className="material-symbols-outlined text-4xl">school</span>
                            </div>
                          )}
                        </div>
                        <div className="px-3 py-2 border-t border-[#F0ECE2] bg-white space-y-0.5">
                          <p className="font-syne text-xs sm:text-[13px] font-bold text-[#111215] leading-snug line-clamp-1">
                            {course.title}
                          </p>
                          {priceLabel && (
                            <span className="block text-[11px] font-semibold text-[#8A6D22] tabular-nums">
                              {priceLabel}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {/* =====================================================================
          2. CARROUSEL ÉDITORIAL « UN À UN » DES FORMATIONS PUBLIÉES
          ===================================================================== */}
      <section
        ref={carouselSectionRef}
        aria-label="Formations disponibles"
        tabIndex={totalSlides > 1 ? 0 : undefined}
        onKeyDown={handleCarouselKeyDown}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onFocus={() => setIsHovered(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsHovered(false);
          }
        }}
        className="space-y-5 focus:outline-none"
      >
        {/* Barre sobre de filtrage par domaine */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE6DC] pb-3">
          <nav
            aria-label="Filtrer par domaine"
            className="flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar max-w-full"
          >
            {filterOptions.map((opt) => {
              const active = domainFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDomainFilter(opt.id)}
                  className={`relative pb-2 -mb-[13px] text-xs sm:text-[13px] whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'font-bold text-[#111215] border-b-2 border-[#D4AF37]'
                      : 'font-medium text-[#6B655B] hover:text-[#111215] border-b-2 border-transparent'
                  }`}
                >
                  <span>{opt.label}</span>
                  {opt.count > 0 && (
                    <span className="ml-1.5 text-[11px] font-normal text-[#8B8477] tabular-nums">
                      {opt.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Indicateurs discrets + flèches précédent / suivant */}
          {totalSlides > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-medium text-[#57534E] tabular-nums min-w-[44px] text-right">
                {activeIndex + 1} / {totalSlides}
              </span>

              {totalSlides > 1 && (
                <>
                  {!prefersReducedMotion && (
                    <button
                      type="button"
                      onClick={handleToggleAutoPlay}
                      aria-label={
                        isAutoPlayEnabled && !userInteracted
                          ? 'Mettre en pause le défilement'
                          : 'Relancer le défilement automatique'
                      }
                      title={
                        isAutoPlayEnabled && !userInteracted
                          ? 'Pause'
                          : 'Lecture automatique'
                      }
                      className="w-8 h-8 rounded-full border border-[#E5E0D5] bg-white text-[#57534E] hover:text-[#111215] hover:border-[#D4AF37] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">
                        {isAutoPlayEnabled && !userInteracted ? 'pause' : 'play_arrow'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => goToIndex(activeIndex - 1, true)}
                    aria-label="Formation précédente"
                    className="w-9 h-9 rounded-full border border-[#E5E0D5] bg-white text-[#111215] hover:border-[#D4AF37] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]">chevron_left</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToIndex(activeIndex + 1, true)}
                    aria-label="Formation suivante"
                    className="w-9 h-9 rounded-full border border-[#E5E0D5] bg-white text-[#111215] hover:border-[#D4AF37] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* État vide minimaliste & rassurant si aucune formation publiée */}
        {totalSlides === 0 ? (
          <div className="rounded-xl border border-[#EAE6DC] bg-[#FAF9F6] px-6 py-14 text-center space-y-2">
            <span className="material-symbols-outlined text-3xl text-[#C89B2B]">school</span>
            <h2 className="font-syne text-base sm:text-lg font-semibold text-[#111215]">
              {resolvedHero.emptyStateTitle || DEFAULT_ACADEMY_CONFIG.emptyStateTitle}
            </h2>
            <p className="text-xs sm:text-sm text-[#6B655B] max-w-md mx-auto leading-relaxed">
              {resolvedHero.emptyStateMessage || DEFAULT_ACADEMY_CONFIG.emptyStateMessage}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Piste de défilement : exactement 1 carte vedette par vue */}
            <div
              className="overflow-hidden rounded-2xl"
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchEnd}
            >
              <div
                className={`flex ${
                  prefersReducedMotion ? '' : 'transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]'
                }`}
                style={{ transform: `translateX(-${activeIndex * 100}%)` }}
              >
                {filteredCourses.map((course) => {
                  const posterUrl = failedPosterIds[course.id]
                    ? ''
                    : getSafeImageUrl(course.imageUrl);
                  const domainLabel = getDomainDisplayLabel(course.domain, activeDomains);
                  const priceLabel = formatCoursePrice(course);
                  const deliverables = Array.isArray(course.deliverables)
                    ? course.deliverables.filter(Boolean).slice(0, 3)
                    : [];
                  const syllabusList = Array.isArray(course.syllabus)
                    ? course.syllabus.filter(Boolean)
                    : [];
                  const modulesCount =
                    course.coursesCount || course.modulesCount || syllabusList.length;
                  const courseEnr = getLatestEnrollmentForCourse(safeEnrollments, course.id);
                  const ctaLabel =
                    course.cta?.enabled && course.cta.label?.trim()
                      ? course.cta.label.trim()
                      : 'S’inscrire';

                  return (
                    <article
                      key={course.id}
                      aria-label={course.title}
                      className="card-mirror-sheen w-full shrink-0 bg-white border border-[#EAE6DC] rounded-2xl overflow-hidden shadow-[0_6px_26px_rgba(17,18,21,0.04)] grid grid-cols-1 lg:grid-cols-12"
                    >
                      {/* Affiche 100 % visible sans recadrage ni superposition */}
                      <div className="lg:col-span-5 bg-[#FAF9F6] aspect-[4/3] lg:aspect-auto lg:min-h-[340px] flex items-center justify-center overflow-hidden p-2">
                        {posterUrl ? (
                          <img
                            src={posterUrl}
                            alt={course.title}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedPosterIds((prev) => ({ ...prev, [course.id]: true }))
                            }
                            className="w-full h-full object-contain object-center"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-[#B89B54] p-8">
                            <span className="material-symbols-outlined text-4xl">school</span>
                          </div>
                        )}
                      </div>

                      {/* Contenu éditorial respirant & orienté décision */}
                      <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
                        <div className="space-y-4">
                          {/* Ligne domaine / catégorie */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8A6D22]">
                              {domainLabel}
                              {course.category?.trim() ? ` · ${course.category.trim()}` : ''}
                            </span>
                            {courseEnr?.status === 'Confirmé' && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                <span className="material-symbols-outlined text-sm">
                                  check_circle
                                </span>
                                Accès validé
                              </span>
                            )}
                          </div>

                          {/* Titre */}
                          <h2 className="font-syne text-xl sm:text-2xl font-bold tracking-tight text-[#111215] leading-snug">
                            {course.title}
                          </h2>

                          {/* Résumé sobre */}
                          {(course.summary || course.description) && (
                            <p className="text-sm text-[#57534E] leading-relaxed line-clamp-3">
                              {course.summary || course.description}
                            </p>
                          )}

                          {/* Métadonnées de format */}
                          {(course.duration || course.level || modulesCount > 0) && (
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[#57534E]">
                              {course.duration?.trim() && (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="material-symbols-outlined text-[15px] text-[#B89B54]">
                                    schedule
                                  </span>
                                  <span>{course.duration.trim()}</span>
                                </span>
                              )}
                              {course.level?.trim() && (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="material-symbols-outlined text-[15px] text-[#B89B54]">
                                    signal_cellular_alt
                                  </span>
                                  <span>{course.level.trim()}</span>
                                </span>
                              )}
                              {modulesCount > 0 && (
                                <span className="inline-flex items-center gap-1.5 tabular-nums">
                                  <span className="material-symbols-outlined text-[15px] text-[#B89B54]">
                                    menu_book
                                  </span>
                                  <span>
                                    {modulesCount} module{modulesCount > 1 ? 's' : ''}
                                  </span>
                                </span>
                              )}
                            </div>
                          )}

                          {/* Livrables clés */}
                          {deliverables.length > 0 && (
                            <ul className="space-y-1.5 pt-1">
                              {deliverables.map((item, i) => (
                                <li
                                  key={i}
                                  className="flex items-start gap-2 text-xs sm:text-[13px] text-[#292524]"
                                >
                                  <span className="material-symbols-outlined text-[15px] text-[#C89B2B] mt-0.5 shrink-0">
                                    check
                                  </span>
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        {/* Pied de carte : tarif + CTA dynamique + programme */}
                        <div className="pt-5 border-t border-[#F0ECE2] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          {priceLabel ? (
                            <div className="space-y-0.5">
                              <span className="text-[10px] uppercase tracking-wider text-[#8B8477] block">
                                Tarif
                              </span>
                              <span
                                className={`font-syne text-lg sm:text-xl font-bold tabular-nums ${
                                  course.isFree || course.price === 0
                                    ? 'text-emerald-700'
                                    : 'text-[#111215]'
                                }`}
                              >
                                {priceLabel}
                              </span>
                            </div>
                          ) : (
                            <div />
                          )}

                          <div className="flex flex-wrap items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setUserInteracted(true);
                                setDetailCourseId(course.id);
                              }}
                              className="px-4 py-2.5 rounded-lg border border-[#E5E0D5] bg-white text-[#111215] text-xs font-semibold hover:border-[#D4AF37] transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Voir le programme
                            </button>

                            {courseEnr?.status === 'Confirmé' ? (
                              (() => {
                                const safeUrl = sanitizeSafeNavigationUrl(courseEnr.accessUrl);
                                return safeUrl ? (
                                  <a
                                    href={safeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn-gold-prestige px-5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <span>Suivre la formation</span>
                                    <span className="material-symbols-outlined text-sm">
                                      open_in_new
                                    </span>
                                  </a>
                                ) : (
                                  <span className="px-4 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                                    Accès validé
                                  </span>
                                );
                              })()
                            ) : courseEnr?.status === 'En attente' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setUserInteracted(true);
                                  onOpenEnrollModal(course);
                                }}
                                className="btn-gold-secondary px-5 py-2.5 rounded-lg text-xs font-semibold text-[#8A6304] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-sm">
                                  hourglass_top
                                </span>
                                <span>En attente · Suivi</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setUserInteracted(true);
                                  onOpenEnrollModal(course);
                                }}
                                className="btn-gold-prestige px-5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                              >
                                <span>{ctaLabel}</span>
                                <span className="material-symbols-outlined text-sm">
                                  arrow_forward
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>

            {/* Indicateurs de progression discrets */}
            {totalSlides > 1 && (
              <div
                role="tablist"
                aria-label="Choisir une formation"
                className="flex items-center justify-center gap-2 pt-1"
              >
                {filteredCourses.map((course, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={course.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Formation ${idx + 1} sur ${totalSlides} : ${course.title}`}
                      onClick={() => goToIndex(idx, true)}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        isActive
                          ? 'w-7 bg-[#D4AF37]'
                          : 'w-2 bg-[#DFD9CC] hover:bg-[#C8BFA9]'
                      }`}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* =====================================================================
          2B. CARROUSEL DÉFILANT DES AFFICHES DE FORMATIONS (BAS DE PAGE)
              Même style et même défilement continu que « Ventes flash » accueil
              Données 100 % issues de la base publiée (aucun mock)
          ===================================================================== */}
      {publishedCourses.length > 0 && (
        <section
          aria-label="Affiches des formations publiées"
          className="pt-4 border-t border-[#EAE6DC] space-y-3"
          onTouchStart={() => setIsBottomMarqueePaused(true)}
          onTouchEnd={() => setIsBottomMarqueePaused(false)}
          onTouchCancel={() => setIsBottomMarqueePaused(false)}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[#d4af37] text-lg">
                school
              </span>
              <h2 className="font-syne text-xs sm:text-sm font-extrabold text-slate-950 uppercase tracking-wider">
                Toutes nos formations
              </h2>
            </div>
            <span className="text-[11px] text-[#8B8477]">
              {publishedCourses.length} formation{publishedCourses.length > 1 ? 's' : ''}
            </span>
          </div>

          <div
            className={`relative overflow-hidden w-full pb-2 ${
              prefersReducedMotion || publishedCourses.length < 2
                ? 'overflow-x-auto no-scrollbar'
                : ''
            }`}
          >
            <div
              className={
                publishedCourses.length >= 2 && !prefersReducedMotion
                  ? `animate-flash-scroll flex items-stretch gap-3 ${
                      isBottomMarqueePaused ? 'is-paused' : ''
                    }`
                  : 'flex items-stretch gap-3'
              }
            >
              {bottomPosterCourses.map((course, idx) => {
                const posterUrl = failedPosterIds[course.id]
                  ? ''
                  : getSafeImageUrl(course.imageUrl);
                const isClone =
                  publishedCourses.length >= 2 &&
                  !prefersReducedMotion &&
                  idx >= publishedCourses.length;
                const priceLabel = formatCoursePrice(course);
                const courseEnr = getLatestEnrollmentForCourse(safeEnrollments, course.id);
                const safeAccessUrl = sanitizeSafeNavigationUrl(courseEnr?.accessUrl);
                const isConfirmed = courseEnr?.status === 'Confirmé';
                const isPending = courseEnr?.status === 'En attente';

                return (
                  <article
                    key={`${course.id}-poster-${idx}`}
                    aria-hidden={isClone || undefined}
                    className="boutique-card-hover relative w-40 sm:w-48 shrink-0 rounded-2xl bg-white border border-[#E6DEC8] p-2.5 shadow-[0_2px_10px_rgba(184,134,11,0.06)] flex flex-col justify-between gap-2.5 group"
                  >
                    <button
                      type="button"
                      tabIndex={isClone ? -1 : 0}
                      onClick={() => {
                        setUserInteracted(true);
                        setDetailCourseId(course.id);
                      }}
                      className="text-left space-y-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-xl"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#FAF9F6] border border-[#F0ECE2] flex items-center justify-center p-1.5">
                        {posterUrl ? (
                          <img
                            src={posterUrl}
                            alt={isClone ? '' : course.title}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            onError={() =>
                              setFailedPosterIds((prev) => ({ ...prev, [course.id]: true }))
                            }
                            className="w-full h-full object-contain object-center transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <span className="material-symbols-outlined text-3xl text-[#B89B54]">
                            school
                          </span>
                        )}
                      </div>

                      {priceLabel && (
                        <div className="text-[11px] font-bold font-mono tabular-nums text-[#9A6F07]">
                          {priceLabel}
                        </div>
                      )}

                      <h3 className="font-syne text-[11px] sm:text-xs font-bold text-slate-900 group-hover:text-[#9A6F07] transition-colors line-clamp-2 leading-snug min-h-[2.4em]">
                        {course.title}
                      </h3>
                    </button>

                    {isConfirmed && safeAccessUrl ? (
                      <a
                        href={safeAccessUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        tabIndex={isClone ? -1 : 0}
                        className="w-full py-2 px-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold inline-flex items-center justify-center gap-1 hover:bg-emerald-100 transition-colors"
                      >
                        <span className="material-symbols-outlined text-sm">check_circle</span>
                        <span>Suivre</span>
                      </a>
                    ) : isConfirmed ? (
                      <span className="w-full py-2 px-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold inline-flex items-center justify-center gap-1">
                        <span className="material-symbols-outlined text-sm">check_circle</span>
                        <span>Accès validé</span>
                      </span>
                    ) : isPending ? (
                      <button
                        type="button"
                        tabIndex={isClone ? -1 : 0}
                        onClick={() => {
                          setUserInteracted(true);
                          onOpenEnrollModal(course);
                        }}
                        className="btn-gold-secondary w-full py-2 px-2.5 rounded-xl text-[#8A6304] text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-sm">hourglass_top</span>
                        <span>Suivi</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        tabIndex={isClone ? -1 : 0}
                        onClick={() => {
                          setUserInteracted(true);
                          onOpenEnrollModal(course);
                        }}
                        className="btn-gold-prestige w-full py-2 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <span>S’inscrire</span>
                        <span className="material-symbols-outlined text-sm">arrow_forward</span>
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          3. MES INSCRIPTIONS (AFFICHÉ UNIQUEMENT SI L'ACHETEUR EST INSCRIT)
          ===================================================================== */}
      {activeUserEnrollments.length > 0 && (
        <section
          aria-label="Mes inscriptions"
          className="pt-4 border-t border-[#EAE6DC] space-y-3"
        >
          <h2 className="font-syne text-sm sm:text-base font-bold text-[#111215]">
            Mes inscriptions
          </h2>

          <div className="space-y-2.5">
            {activeUserEnrollments.map(({ course, enrollment }) => {
              const safeAccessUrl = sanitizeSafeNavigationUrl(enrollment.accessUrl);
              return (
                <div
                  key={enrollment.id}
                  className="p-4 rounded-xl bg-[#FAF9F6] border border-[#EAE6DC] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#111215] truncate">
                        {course.title}
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          enrollment.status === 'Confirmé'
                            ? 'text-emerald-700'
                            : 'text-[#8A6D22]'
                        }`}
                      >
                        {enrollment.status}
                      </span>
                    </div>
                    {enrollment.status === 'Confirmé' && safeAccessUrl && (
                      <p className="font-mono text-[11px] text-[#6B655B] break-all">
                        {safeAccessUrl}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {enrollment.status === 'Confirmé' && safeAccessUrl ? (
                      <>
                        <a
                          href={safeAccessUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-gold-prestige px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <span className="material-symbols-outlined text-sm">open_in_new</span>
                          <span>Suivre</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyAccessUrl(course.id, safeAccessUrl)}
                          className="px-3.5 py-2 rounded-lg border border-[#E5E0D5] bg-white text-[#111215] text-xs font-semibold hover:border-[#D4AF37] cursor-pointer whitespace-nowrap"
                        >
                          {copiedCourseId === course.id ? 'Copié' : 'Copier le lien'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenEnrollModal(course)}
                          className="btn-gold-prestige px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-sm">receipt_long</span>
                          <span>Voir le suivi</span>
                        </button>
                        <a
                          href={getCourseWhatsAppUrl(course, course.cta)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-4 py-2 rounded-lg bg-[#111215] text-white text-xs font-semibold hover:bg-[#27272A] inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <span className="material-symbols-outlined text-sm">chat</span>
                          <span>Finaliser sur WhatsApp</span>
                        </a>
                        {onRefreshEnrollments && (
                          <button
                            type="button"
                            onClick={() => handleRefreshSingle(course.id)}
                            disabled={refreshingCourseId === course.id}
                            className="px-3.5 py-2 rounded-lg border border-[#E5E0D5] bg-white text-[#111215] text-xs font-semibold hover:border-[#D4AF37] cursor-pointer whitespace-nowrap"
                          >
                            {refreshingCourseId === course.id ? 'Actualisation...' : 'Actualiser'}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          4. TIROIR / MODALE DE DÉTAIL DU PROGRAMME (SANS QUITTER LE CARROUSEL)
          ===================================================================== */}
      {detailCourse &&
        (() => {
          const posterUrl = failedPosterIds[detailCourse.id]
            ? ''
            : getSafeImageUrl(detailCourse.imageUrl);
          const excerpt = parseOptionalExcerptVideo(detailCourse.videoUrl);
          const domainLabel = getDomainDisplayLabel(detailCourse.domain, activeDomains);
          const priceLabel = formatCoursePrice(detailCourse);
          const prereqs = Array.isArray(detailCourse.prerequisites)
            ? detailCourse.prerequisites.filter(Boolean)
            : [];
          const deliverables = Array.isArray(detailCourse.deliverables)
            ? detailCourse.deliverables.filter(Boolean)
            : [];
          const syllabusList = Array.isArray(detailCourse.syllabus)
            ? detailCourse.syllabus.filter(Boolean)
            : [];
          const enr = getLatestEnrollmentForCourse(safeEnrollments, detailCourse.id);
          const safeEnrUrl = sanitizeSafeNavigationUrl(enr?.accessUrl);
          const ctaLabel =
            detailCourse.cta?.enabled && detailCourse.cta.label?.trim()
              ? detailCourse.cta.label.trim()
              : 'S’inscrire';

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="academy-detail-title"
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#111215]/45 backdrop-blur-[2px] p-0 sm:p-4"
              onClick={() => setDetailCourseId(null)}
            >
              <div
                className="w-full sm:max-w-2xl max-h-[90vh] bg-white rounded-t-2xl sm:rounded-2xl border border-[#EAE6DC] shadow-2xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="px-5 sm:px-6 py-4 border-b border-[#EAE6DC] flex items-start justify-between gap-4 shrink-0">
                  <div className="min-w-0 space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8A6D22] block">
                      {domainLabel}
                      {detailCourse.category?.trim() ? ` · ${detailCourse.category.trim()}` : ''}
                    </span>
                    <h2
                      id="academy-detail-title"
                      className="font-syne text-lg sm:text-xl font-bold text-[#111215] leading-snug"
                    >
                      {detailCourse.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailCourseId(null)}
                    aria-label="Fermer le programme"
                    className="w-9 h-9 rounded-full border border-[#E5E0D5] bg-white text-[#57534E] hover:text-[#111215] hover:border-[#D4AF37] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-lg">close</span>
                  </button>
                </div>

                {/* Body */}
                <div className="overflow-y-auto px-5 sm:px-6 py-5 space-y-5 text-sm text-[#292524]">
                  {excerpt.hasVideo ? (
                    <div className="aspect-video w-full rounded-xl overflow-hidden bg-[#FAF9F6] border border-[#EAE6DC]">
                      {excerpt.isEmbed && excerpt.youtubeId ? (
                        <YouTubeCleanPlayer
                          videoId={excerpt.youtubeId}
                          title={`Extrait - ${detailCourse.title}`}
                          mode="locked"
                          isShorts={Boolean(excerpt.isShorts)}
                          fitMode="cover-shorts-in-landscape"
                        />
                      ) : excerpt.isEmbed && excerpt.embedUrl ? (
                        <iframe
                          src={excerpt.embedUrl}
                          title={`Extrait - ${detailCourse.title}`}
                          className="w-full h-full border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      ) : (
                        <video
                          key={excerpt.cleanUrl}
                          src={excerpt.cleanUrl}
                          poster={posterUrl || undefined}
                          controls
                          playsInline
                          preload="metadata"
                          controlsList="nodownload"
                          className="w-full h-full object-contain"
                        >
                          <source src={excerpt.cleanUrl} type={excerpt.mimeHint} />
                        </video>
                      )}
                    </div>
                  ) : posterUrl ? (
                    <div className="aspect-[16/9] w-full rounded-xl overflow-hidden bg-[#FAF9F6] border border-[#EAE6DC] flex items-center justify-center p-1.5">
                      <img
                        src={posterUrl}
                        alt={detailCourse.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain object-center"
                      />
                    </div>
                  ) : null}

                  {(detailCourse.description || detailCourse.summary) && (
                    <p className="text-sm text-[#57534E] leading-relaxed">
                      {detailCourse.description || detailCourse.summary}
                    </p>
                  )}

                  {/* Format facts */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-[#FAF9F6] border border-[#EAE6DC] text-xs">
                    <div>
                      <span className="text-[#8B8477] block mb-0.5">Durée</span>
                      <span className="font-semibold text-[#111215]">
                        {detailCourse.duration?.trim() || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8B8477] block mb-0.5">Niveau</span>
                      <span className="font-semibold text-[#111215]">
                        {detailCourse.level?.trim() || '—'}
                      </span>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className="text-[#8B8477] block mb-0.5">Tarif</span>
                      <span
                        className={`font-bold tabular-nums ${
                          detailCourse.isFree || detailCourse.price === 0
                            ? 'text-emerald-700'
                            : 'text-[#111215]'
                        }`}
                      >
                        {priceLabel || '—'}
                      </span>
                    </div>
                  </div>

                  {/* Prérequis & Livrables */}
                  {(prereqs.length > 0 || deliverables.length > 0) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {prereqs.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-[#111215]">
                            Prérequis
                          </h3>
                          <ul className="space-y-1.5 text-xs text-[#57534E]">
                            {prereqs.map((item, i) => (
                              <li key={i} className="flex items-start gap-2">
                                <span className="text-[#B89B54] mt-0.5">•</span>
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {deliverables.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-[#111215]">
                            Livrables concrets
                          </h3>
                          <ul className="space-y-1.5 text-xs text-[#292524]">
                            {deliverables.map((item, i) => (
                              <li key={i} className="flex items-start gap-2">
                                <span className="material-symbols-outlined text-[15px] text-[#C89B2B] mt-0.5 shrink-0">
                                  check
                                </span>
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Syllabus complet */}
                  {syllabusList.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#111215]">
                        Programme ({syllabusList.length} module
                        {syllabusList.length > 1 ? 's' : ''})
                      </h3>
                      <ol className="divide-y divide-[#F0ECE2] border border-[#EAE6DC] rounded-xl bg-white">
                        {syllabusList.map((mod, idx) => (
                          <li
                            key={mod.id || idx}
                            className="p-3.5 flex items-start justify-between gap-3"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="text-xs sm:text-[13px] font-semibold text-[#111215]">
                                <span className="text-[#B89B54] font-mono mr-2 tabular-nums">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <span>{mod.title}</span>
                              </div>
                              {mod.description && (
                                <p className="text-xs text-[#6B655B] pl-7 leading-relaxed">
                                  {mod.description}
                                </p>
                              )}
                            </div>
                            {mod.duration && (
                              <span className="text-[11px] text-[#8B8477] whitespace-nowrap shrink-0 tabular-nums">
                                {mod.duration}
                              </span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>

                {/* Sticky Footer Action */}
                <div className="px-5 sm:px-6 py-4 border-t border-[#EAE6DC] bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
                  {priceLabel ? (
                    <span
                      className={`font-syne text-base sm:text-lg font-bold tabular-nums ${
                        detailCourse.isFree || detailCourse.price === 0
                          ? 'text-emerald-700'
                          : 'text-[#111215]'
                      }`}
                    >
                      {priceLabel}
                    </span>
                  ) : (
                    <div />
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailCourseId(null)}
                      className="px-4 py-2.5 rounded-lg border border-[#E5E0D5] bg-white text-[#57534E] text-xs font-semibold hover:text-[#111215] cursor-pointer"
                    >
                      Fermer
                    </button>
                    {enr?.status === 'Confirmé' && safeEnrUrl ? (
                      <a
                        href={safeEnrUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-gold-prestige px-5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <span>Suivre la formation</span>
                        <span className="material-symbols-outlined text-sm">open_in_new</span>
                      </a>
                    ) : enr?.status === 'En attente' ? (
                      <button
                        type="button"
                        onClick={() => {
                          const target = detailCourse;
                          setDetailCourseId(null);
                          onOpenEnrollModal(target);
                        }}
                        className="btn-gold-secondary px-5 py-2.5 rounded-lg text-xs font-semibold text-[#8A6304] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-sm">hourglass_top</span>
                        <span>En attente · Voir le suivi</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const target = detailCourse;
                          setDetailCourseId(null);
                          onOpenEnrollModal(target);
                        }}
                        className="btn-gold-prestige px-5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{ctaLabel}</span>
                        <span className="material-symbols-outlined text-sm">arrow_forward</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
};
