import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { sanitizeSafeNavigationUrl } from '../utils/validation.ts';
import { YouTubeCleanPlayer } from './YouTubeCleanPlayer.tsx';

interface ScreenSolutionsProps {
  courses?: Course[];
  formationsVideoUrl?: string;
  academyConfig?: AcademyConfig;
  enrollments?: CourseEnrollment[];
  onOpenEnrollModal: (course: Course) => void;
  onRefreshEnrollments?: () => Promise<void> | void;
}

const DEFAULT_MAIN_VIDEO = '/assets/videos/electromen-hero.mp4';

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
    url.includes('mixkit.co')
  ) {
    return { isEmbed: false, cleanUrl: DEFAULT_MAIN_VIDEO, mimeHint: 'video/mp4' };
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

function parseOptionalExcerptVideo(rawUrl?: string): {
  hasVideo: boolean;
  isEmbed: boolean;
  youtubeId?: string;
  isShorts?: boolean;
  embedUrl?: string;
  cleanUrl: string;
  mimeHint: string;
} {
  const url = (rawUrl || '').trim();
  if (!url) {
    return { hasVideo: false, isEmbed: false, cleanUrl: '', mimeHint: 'video/mp4' };
  }
  const parsed = parseVideoSource(url);
  return {
    hasVideo: true,
    ...parsed
  };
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

function formatCoursePrice(course: Course): string {
  if (course.isFree || course.price === 0) return 'Gratuit';
  if (typeof course.price === 'number' && Number.isFinite(course.price) && course.price > 0) {
    const currency = course.currency?.trim() || 'FCFA';
    return `${course.price.toLocaleString('fr-FR')} ${currency}`;
  }
  return '—';
}

function formatCoursesCount(course: Course): string {
  const raw = course.coursesCount ?? course.modulesCount;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return `${raw} cours`;
  }
  return '—';
}

function buildWhatsAppUrl(message: string, customNumber?: string): string {
  const raw = (customNumber || '').replace(/[^\d]/g, '') || WHATSAPP_CONTACTS.general.number.replace(/[^\d]/g, '');
  const text = encodeURIComponent(message || 'Bonjour ELECTRO-MEN, je souhaite des informations sur vos formations.');
  return `https://wa.me/${raw}?text=${text}`;
}

export const ScreenSolutions: React.FC<ScreenSolutionsProps> = ({
  courses = [],
  formationsVideoUrl = DEFAULT_MAIN_VIDEO,
  academyConfig,
  enrollments = [],
  onOpenEnrollModal,
  onRefreshEnrollments
}) => {
  const resolvedHero = useMemo<AcademyConfig>(() => ({
    ...DEFAULT_ACADEMY_CONFIG,
    ...(academyConfig || {})
  }), [academyConfig]);

  const effectiveMainVideoUrl = resolvedHero.formationsVideoUrl?.trim() || formationsVideoUrl || DEFAULT_MAIN_VIDEO;
  const safeCourses = useMemo(() => (Array.isArray(courses) ? courses : []), [courses]);
  const safeEnrollments = useMemo(
    () => (Array.isArray(enrollments) ? enrollments : []),
    [enrollments]
  );

  const mainParsed = useMemo(() => parseVideoSource(effectiveMainVideoUrl), [effectiveMainVideoUrl]);
  const [mainVideoSrc, setMainVideoSrc] = useState<string>(mainParsed.cleanUrl);
  const [mainVideoError, setMainVideoError] = useState(false);

  useEffect(() => {
    setMainVideoSrc(mainParsed.cleanUrl);
    setMainVideoError(false);
  }, [mainParsed.cleanUrl]);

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
          const orderA = typeof a.displayOrder === 'number' && Number.isFinite(a.displayOrder) ? a.displayOrder : 9999;
          const orderB = typeof b.displayOrder === 'number' && Number.isFinite(b.displayOrder) ? b.displayOrder : 9999;
          return orderA - orderB;
        }),
    [safeCourses]
  );

  const [domainFilter, setDomainFilter] = useState<'all' | 'informatique' | 'electronique' | 'electrotechnique'>('all');
  const [expandedSyllabusCourseId, setExpandedSyllabusCourseId] = useState<string | null>(null);
  const catalogSectionRef = useRef<HTMLElement | null>(null);

  const filteredCatalogCourses = useMemo(
    () =>
      domainFilter === 'all'
        ? publishedCourses
        : publishedCourses.filter((c) => c.domain === domainFilter),
    [publishedCourses, domainFilter]
  );

  // Marquee pause state (hover + finger touch) & strictly click-driven excerpt selection
  const [isMarqueePaused, setIsMarqueePaused] = useState(false);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [copiedCourseId, setCopiedCourseId] = useState<string | null>(null);
  const [refreshingCourseId, setRefreshingCourseId] = useState<string | null>(null);
  const touchResumeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (selectedCourseId && !publishedCourses.some((c) => c.id === selectedCourseId)) {
      setSelectedCourseId(null);
    }
  }, [publishedCourses, selectedCourseId]);

  useEffect(() => {
    return () => {
      if (touchResumeTimerRef.current !== null) {
        window.clearTimeout(touchResumeTimerRef.current);
      }
    };
  }, []);

  const selectedCourse = useMemo(
    () => publishedCourses.find((c) => c.id === selectedCourseId) || null,
    [publishedCourses, selectedCourseId]
  );

  // Repeat real published courses only enough to create a seamless continuous horizontal loop
  const marqueeLoopCourses = useMemo(() => {
    if (publishedCourses.length === 0) return [];
    const half: Course[] = [];
    while (half.length < Math.max(4, publishedCourses.length)) {
      half.push(...publishedCourses);
    }
    return [...half, ...half];
  }, [publishedCourses]);

  const marqueeDurationSeconds = useMemo(
    () => Math.max(18, (marqueeLoopCourses.length / 2) * 6),
    [marqueeLoopCourses.length]
  );

  const handleMainVideoError = () => {
    if (mainVideoSrc !== DEFAULT_MAIN_VIDEO) {
      setMainVideoSrc(DEFAULT_MAIN_VIDEO);
    } else {
      setMainVideoError(true);
    }
  };

  const handleMarqueeTouchStart = () => {
    if (touchResumeTimerRef.current !== null) {
      window.clearTimeout(touchResumeTimerRef.current);
      touchResumeTimerRef.current = null;
    }
    setIsMarqueePaused(true);
  };

  const handleMarqueeTouchEnd = () => {
    if (touchResumeTimerRef.current !== null) {
      window.clearTimeout(touchResumeTimerRef.current);
    }
    touchResumeTimerRef.current = window.setTimeout(() => {
      setIsMarqueePaused(false);
      touchResumeTimerRef.current = null;
    }, 900);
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

  const selectedEnrollment = selectedCourse
    ? getLatestEnrollmentForCourse(safeEnrollments, selectedCourse.id)
    : null;
  const selectedExcerpt = selectedCourse
    ? parseOptionalExcerptVideo(selectedCourse.videoUrl)
    : { hasVideo: false, isEmbed: false, cleanUrl: '', mimeHint: 'video/mp4' };

  const activeUserEnrollments = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ course: Course; enrollment: CourseEnrollment }> = [];
    for (const course of publishedCourses) {
      const enr = getLatestEnrollmentForCourse(safeEnrollments, course.id);
      if (enr && (enr.status === 'Confirmé' || enr.status === 'En attente') && !seen.has(course.id)) {
        seen.add(course.id);
        list.push({ course, enrollment: enr });
      }
    }
    return list;
  }, [publishedCourses, safeEnrollments]);

  const handleConfiguredCtaClick = (
    cta: AcademyButtonConfig | undefined,
    course?: Course
  ) => {
    if (!cta || !cta.enabled) {
      if (course) {
        onOpenEnrollModal(course);
      } else {
        catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    if (cta.actionType === 'whatsapp') {
      const msg =
        cta.whatsappMessage?.trim() ||
        (course
          ? `Bonjour ELECTRO-MEN, je souhaite des informations sur la formation « ${course.title} ».`
          : 'Bonjour ELECTRO-MEN, je souhaite des informations sur vos formations.');
      const url = buildWhatsAppUrl(msg, cta.whatsappNumber);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.click();
      return;
    }

    if (cta.actionType === 'external' || cta.actionType === 'form' || (cta.actionType === 'payment' && cta.targetUrl?.trim())) {
      const safeUrl = sanitizeSafeNavigationUrl(cta.targetUrl);
      if (safeUrl) {
        const anchor = document.createElement('a');
        anchor.href = safeUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.click();
        return;
      }
    }

    if (course) {
      onOpenEnrollModal(course);
    } else {
      catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const heroImageClean =
    resolvedHero.heroImageUrl?.trim() && !extractYouTubeVideoId(resolvedHero.heroImageUrl)
      ? resolvedHero.heroImageUrl.trim()
      : '';
  const heroContainerAnimClass =
    resolvedHero.heroAnimation === 'gold-shimmer' ? 'academy-hero-gold-shimmer' : '';
  const heroImgAnimClass =
    resolvedHero.heroAnimation === 'floating'
      ? 'academy-hero-floating'
      : resolvedHero.heroAnimation === 'parallax'
      ? 'academy-hero-parallax'
      : '';

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-14 text-[#2C1C00] font-sans animate-fadeIn">
      {/* =====================================================================
          0. HERO CONFIGURABLE (PILOTÉ DEPUIS L'ESPACE ADMIN)
          ===================================================================== */}
      <section
        className={`rounded-2xl border border-[#E6DEC8] bg-white p-5 sm:p-7 shadow-xs flex flex-col md:flex-row items-center gap-5 ${heroContainerAnimClass}`}
      >
        <div className="flex-1 min-w-0 space-y-2.5 text-center md:text-left">
          <h1 className="font-syne text-xl sm:text-2xl md:text-3xl font-bold text-[#2C1C00] tracking-tight">
            {resolvedHero.heroTitle || DEFAULT_ACADEMY_CONFIG.heroTitle}
          </h1>
          {resolvedHero.heroSubtitle && (
            <p className="text-sm sm:text-[15px] text-[#5E4E2B] leading-relaxed max-w-2xl mx-auto md:mx-0">
              {resolvedHero.heroSubtitle}
            </p>
          )}
          {resolvedHero.heroCta?.enabled && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => handleConfiguredCtaClick(resolvedHero.heroCta)}
                className="btn-gold-prestige px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <span>{resolvedHero.heroCta.label || 'Découvrir nos formations'}</span>
                <span className="material-symbols-outlined text-base">arrow_forward</span>
              </button>
            </div>
          )}
        </div>

        {heroImageClean && (
          <div className="w-full md:w-64 lg:w-72 aspect-[16/10] rounded-2xl bg-white overflow-hidden shrink-0 flex items-center justify-center">
            <img
              src={heroImageClean}
              alt={resolvedHero.heroTitle || 'ELECTRO-MEN Académique'}
              referrerPolicy="no-referrer"
              className={`w-full h-full object-contain ${heroImgAnimClass}`}
            />
          </div>
        )}
      </section>

      {/* =====================================================================
          1. VIDÉO PRINCIPALE CONSERVÉE
          ===================================================================== */}
      <section className="rounded-2xl border border-[#E6DEC8] bg-white p-4 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-syne text-base sm:text-lg font-bold text-[#2C1C00] tracking-tight">
            Présentation vidéo
          </h2>
        </div>

        <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#FAF7EE] border border-[#E6DEC8]">
          {mainParsed.isEmbed && mainParsed.youtubeId ? (
            <YouTubeCleanPlayer
              videoId={mainParsed.youtubeId}
              title="Formations ELECTRO-MEN"
              mode="locked"
              isShorts={Boolean(mainParsed.isShorts)}
              fitMode="cover-shorts-in-landscape"
            />
          ) : mainParsed.isEmbed && mainParsed.embedUrl ? (
            <iframe
              src={mainParsed.embedUrl}
              title="Formations ELECTRO-MEN"
              className="w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          ) : !mainVideoError ? (
            <video
              key={mainVideoSrc}
              src={mainVideoSrc}
              controls
              playsInline
              preload="metadata"
              controlsList="nodownload"
              onError={handleMainVideoError}
              className="w-full h-full object-cover bg-[#FAF7EE]"
            >
              <source src={mainVideoSrc} type={mainParsed.mimeHint} />
            </video>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#FFFDF7] text-[#3B2600] p-4 text-center">
              <span className="material-symbols-outlined text-3xl text-[#B8860B]">movie</span>
              <button
                type="button"
                onClick={() => {
                  setMainVideoError(false);
                  setMainVideoSrc(DEFAULT_MAIN_VIDEO);
                }}
                className="btn-gold-prestige px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Recharger la vidéo
              </button>
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          2. AFFICHES EN DÉFILEMENT CONTINU SOUS LA VIDÉO (UNIQUEMENT FORMATIONS RÉELLES)
          ===================================================================== */}
      {publishedCourses.length === 0 ? (
        <section className="rounded-2xl border border-[#E6DEC8] bg-white p-8 text-center space-y-2 shadow-xs">
          <span className="material-symbols-outlined text-4xl text-[#C99714]">school</span>
          <h3 className="font-syne text-sm sm:text-base font-bold text-[#2C1C00]">
            {resolvedHero.emptyStateTitle || DEFAULT_ACADEMY_CONFIG.emptyStateTitle}
          </h3>
          <p className="text-xs sm:text-sm text-[#6B5A34] max-w-xl mx-auto leading-relaxed">
            {resolvedHero.emptyStateMessage || DEFAULT_ACADEMY_CONFIG.emptyStateMessage}
          </p>
        </section>
      ) : (
        <section
          aria-label="Affiches des formations"
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-syne text-sm sm:text-base font-bold text-slate-950">
              Affiches des formations
            </h2>
            <span className="text-[11px] text-slate-500">
              Cliquez sur une affiche pour voir l’extrait
            </span>
          </div>

          <div
            className="overflow-hidden rounded-xl"
            onMouseEnter={() => setIsMarqueePaused(true)}
            onMouseLeave={() => setIsMarqueePaused(false)}
            onTouchStart={handleMarqueeTouchStart}
            onTouchEnd={handleMarqueeTouchEnd}
            onTouchCancel={handleMarqueeTouchEnd}
          >
            <div
              className={`animate-poster-marquee gap-4 py-1 ${isMarqueePaused ? 'is-paused' : ''}`}
              style={{ animationDuration: `${marqueeDurationSeconds}s` }}
            >
              {marqueeLoopCourses.map((course, idx) => {
                const isSelected = selectedCourseId === course.id;
                const cleanPosterUrl =
                  course.imageUrl?.trim() && !extractYouTubeVideoId(course.imageUrl)
                    ? course.imageUrl.trim()
                    : '';
                const priceLabel = formatCoursePrice(course);

                return (
                  <button
                    key={`${course.id}-${idx}`}
                    type="button"
                    onClick={() => setSelectedCourseId(course.id)}
                    className={`w-64 sm:w-72 shrink-0 rounded-xl border overflow-hidden text-left bg-white transition-all cursor-pointer focus:outline-none ${
                      isSelected
                        ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/30 shadow-[0_4px_14px_rgba(212,175,55,0.18)]'
                        : 'border-[#E6DEC8] hover:border-[#D4AF37]'
                    }`}
                  >
                    <div className="aspect-video w-full bg-[#FAF7EE] overflow-hidden relative">
                      {cleanPosterUrl ? (
                        <img
                          src={cleanPosterUrl}
                          alt={course.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-500 p-3 text-center">
                          <span className="material-symbols-outlined text-2xl text-slate-400">
                            image
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-3 space-y-1">
                      <p className="text-xs font-bold text-slate-950 truncate">{course.title}</p>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="truncate">{course.duration?.trim() || '—'}</span>
                        <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                          {priceLabel}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          3. ZONE D'EXTRAIT DÉDIÉE (OUVERTE UNIQUEMENT AU CLIC SUR UNE AFFICHE)
          ===================================================================== */}
      {selectedCourse && (() => {
        const safeImagePoster =
          selectedCourse.imageUrl?.trim() && !extractYouTubeVideoId(selectedCourse.imageUrl)
            ? selectedCourse.imageUrl.trim()
            : undefined;

        return (
        <section
          aria-live="polite"
          className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-6 space-y-4 shadow-xs animate-fadeIn"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-syne text-base sm:text-lg font-bold text-slate-950 truncate">
              {selectedCourse.title}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedCourseId(null)}
              className="btn-gold-secondary px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
            >
              Fermer
            </button>
          </div>

          {/* Deux blocs côte à côte sur grand écran (empilés sur mobile) : Affiche de présentation + Vidéo de présentation */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            {/* Bloc compact gauche : Affiche de présentation (image fixe uniquement) */}
            <div className="md:col-span-4 space-y-1.5">
              <span className="text-[11px] font-semibold text-slate-600 block">
                Affiche de présentation
              </span>
              <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
                {safeImagePoster ? (
                  <img
                    src={safeImagePoster}
                    alt={`Affiche - ${selectedCourse.title}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 p-4 text-center">
                    <span className="material-symbols-outlined text-3xl">image</span>
                    <span className="text-[11px] mt-1">Aucune affiche ajoutée</span>
                  </div>
                )}
              </div>
            </div>

            {/* Grand lecteur vidéo horizontal droite (16:9 / rectangle large) : Vidéo de présentation */}
            <div className="md:col-span-8 space-y-1.5">
              <span className="text-[11px] font-semibold text-slate-600 block">
                Vidéo de présentation
              </span>
              <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#FAF7EE] border border-[#E6DEC8]">
                {(() => {
                  if (selectedExcerpt.hasVideo) {
                    if (selectedExcerpt.isEmbed && selectedExcerpt.youtubeId) {
                      return (
                        <YouTubeCleanPlayer
                          videoId={selectedExcerpt.youtubeId}
                          title={`Vidéo de présentation - ${selectedCourse.title}`}
                          mode="locked"
                          isShorts={Boolean(selectedExcerpt.isShorts)}
                          fitMode="cover-shorts-in-landscape"
                        />
                      );
                    }
                    if (selectedExcerpt.isEmbed && selectedExcerpt.embedUrl) {
                      return (
                        <iframe
                          src={selectedExcerpt.embedUrl}
                          title={`Vidéo de présentation - ${selectedCourse.title}`}
                          className="w-full h-full border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      );
                    }
                    return (
                      <video
                        key={selectedExcerpt.cleanUrl}
                        src={selectedExcerpt.cleanUrl}
                        poster={safeImagePoster}
                        controls
                        playsInline
                        preload="metadata"
                        controlsList="nodownload"
                        className="w-full h-full object-cover bg-[#FAF7EE]"
                      >
                        <source src={selectedExcerpt.cleanUrl} type={selectedExcerpt.mimeHint} />
                      </video>
                    );
                  }

                  return (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-500 p-4 text-center">
                      <span className="material-symbols-outlined text-3xl text-slate-400">movie</span>
                      <span className="text-xs mt-1">Aucun extrait vidéo ajouté</span>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* Grille compacte d'informations clés */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <div className="col-span-2 sm:col-span-1 min-w-0">
              <span className="text-[11px] text-slate-500 block">Titre</span>
              <span className="font-bold text-slate-950 block truncate" title={selectedCourse.title}>
                {selectedCourse.title}
              </span>
            </div>

            <div>
              <span className="text-[11px] text-slate-500 block">Durée</span>
              <span className="font-semibold text-slate-900">
                {selectedCourse.duration?.trim() || '—'}
              </span>
            </div>

            <div>
              <span className="text-[11px] text-slate-500 block">Nombre de cours</span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {formatCoursesCount(selectedCourse)}
              </span>
            </div>

            <div>
              <span className="text-[11px] text-slate-500 block">Prix</span>
              <span
                className={`font-bold tabular-nums ${
                  selectedCourse.isFree || selectedCourse.price === 0
                    ? 'text-emerald-700'
                    : 'text-slate-950'
                }`}
              >
                {formatCoursePrice(selectedCourse)}
              </span>
            </div>
          </div>

          {/* Bouton simple d'inscription ou lien débloqué après paiement */}
          <div>
            {selectedEnrollment?.status === 'Confirmé' ? (() => {
              const safeSelectedAccessUrl = sanitizeSafeNavigationUrl(selectedEnrollment.accessUrl);
              return (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1 min-w-0">
                  <span className="font-semibold text-emerald-800 inline-flex items-center gap-1">
                    <span className="material-symbols-outlined text-sm">check_circle</span>
                    <span>Accès validé</span>
                  </span>
                  {safeSelectedAccessUrl ? (
                    <p className="font-mono text-[11px] text-slate-700 break-all">
                      {safeSelectedAccessUrl}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-600">
                      Lien non encore renseigné par l’administration.
                    </p>
                  )}
                </div>

                {safeSelectedAccessUrl && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <a
                      href={safeSelectedAccessUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-gold-prestige px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-sm">open_in_new</span>
                      <span>Suivre la formation</span>
                    </a>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyAccessUrl(selectedCourse.id, safeSelectedAccessUrl)
                      }
                      className="btn-gold-secondary px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-sm text-[#9A6F07]">
                        {copiedCourseId === selectedCourse.id ? 'check' : 'content_copy'}
                      </span>
                      <span>
                        {copiedCourseId === selectedCourse.id ? 'Lien copié' : 'Copier le lien'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
              );
            })() : selectedEnrollment?.status === 'En attente' ? (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <span className="font-semibold text-amber-900 block">
                    Paiement en attente ({selectedEnrollment.reference})
                  </span>
                  <span className="text-[11px] text-slate-600">
                    Le lien apparaîtra dès validation du paiement.
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenEnrollModal(selectedCourse)}
                    className="btn-gold-obsidian px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Finaliser
                  </button>
                  {onRefreshEnrollments && (
                    <button
                      type="button"
                      onClick={() => handleRefreshSingle(selectedCourse.id)}
                      disabled={refreshingCourseId === selectedCourse.id}
                      className="btn-gold-secondary px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {refreshingCourseId === selectedCourse.id ? 'Actualisation...' : 'Actualiser'}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => handleConfiguredCtaClick(selectedCourse.cta, selectedCourse)}
                  className="px-4 py-2 rounded-lg btn-gold-prestige text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>{selectedCourse.cta?.enabled && selectedCourse.cta.label ? selectedCourse.cta.label : 'S’inscrire'}</span>
                </button>
              </div>
            )}
          </div>
        </section>
        );
      })()}

      {/* =====================================================================
          3B. CATALOGUE STRUCTURÉ DES FORMATIONS (FILTRES & PROGRAMME)
          ===================================================================== */}
      {publishedCourses.length > 0 && (
        <section
          ref={catalogSectionRef}
          aria-label="Catalogue des formations"
          className="rounded-2xl border border-[#E6DEC8] bg-white p-4 sm:p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-syne text-base sm:text-lg font-bold text-[#2C1C00]">
                Nos programmes de formation
              </h2>
              <p className="text-xs text-[#6B5A34]">
                Parcourez le programme détaillé, les prérequis et les livrables de chaque formation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                const activeDomains = (Array.isArray(resolvedHero.domains) && resolvedHero.domains.length > 0
                  ? resolvedHero.domains
                  : DEFAULT_ACADEMY_DOMAINS
                ).filter((d) => d.isActive !== false);
                const filterItems: Array<{ id: 'all' | 'informatique' | 'electronique' | 'electrotechnique'; label: string }> = [
                  { id: 'all', label: 'Tous' },
                  ...activeDomains.map((d) => ({ id: d.id, label: d.label }))
                ];
                return filterItems.map((dom) => {
                  const count =
                    dom.id === 'all'
                      ? publishedCourses.length
                      : publishedCourses.filter((c) => c.domain === dom.id).length;
                  const active = domainFilter === dom.id;
                  return (
                    <button
                      key={dom.id}
                      type="button"
                      onClick={() => setDomainFilter(dom.id)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors tabular-nums ${
                        active
                          ? 'btn-gold-prestige'
                          : 'bg-[#FFFDF7] border border-[#E6DEC8] text-[#5E4E2B] hover:bg-[#FFF5D6]'
                      }`}
                    >
                      {dom.label} ({count})
                    </button>
                  );
                });
              })()}
            </div>
          </div>

          {filteredCatalogCourses.length === 0 ? (
            <div className="text-center py-6 space-y-1">
              <p className="text-xs font-semibold text-[#2C1C00]">
                {resolvedHero.emptyStateTitle || 'Aucune formation active dans ce domaine pour le moment.'}
              </p>
              <p className="text-[11px] text-[#6B5A34]">
                {resolvedHero.emptyStateMessage || ''}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredCatalogCourses.map((course) => {
                const posterUrl =
                  course.imageUrl?.trim() && !extractYouTubeVideoId(course.imageUrl)
                    ? course.imageUrl.trim()
                    : '';
                const courseEnr = getLatestEnrollmentForCourse(safeEnrollments, course.id);
                const isSyllabusOpen = expandedSyllabusCourseId === course.id;
                const domainObj = (resolvedHero.domains || DEFAULT_ACADEMY_DOMAINS).find((d) => d.id === course.domain);
                const domainLabel =
                  domainObj?.label ||
                  (course.domain === 'electronique'
                    ? 'Électronique'
                    : course.domain === 'electrotechnique'
                    ? 'Électrotechnique'
                    : 'Informatique');
                const prereqs = Array.isArray(course.prerequisites) ? course.prerequisites.filter(Boolean) : [];
                const deliverables = Array.isArray(course.deliverables) ? course.deliverables.filter(Boolean) : [];
                const syllabusList = Array.isArray(course.syllabus) ? course.syllabus.filter(Boolean) : [];

                return (
                  <article
                    key={course.id}
                    className="rounded-2xl border border-[#E6DEC8] bg-white overflow-hidden flex flex-col justify-between shadow-2xs hover:border-[#D4AF37] transition-colors"
                  >
                    <div>
                      <div className="aspect-[16/9] w-full bg-white flex items-center justify-center overflow-hidden">
                        {posterUrl ? (
                          <img
                            src={posterUrl}
                            alt={course.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-[#FAF7EE] text-[#B8860B]">
                            <span className="material-symbols-outlined text-4xl">school</span>
                          </div>
                        )}
                      </div>

                      <div className="p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded bg-[#FFF6D6] border border-[#E5D29A] text-[#7A5403] text-[10px] font-bold">
                              {domainLabel}
                            </span>
                            {course.category?.trim() && (
                              <span className="px-2 py-0.5 rounded bg-[#FFFDF7] border border-[#E6DEC8] text-[#5E4E2B] text-[10px] font-semibold">
                                {course.category.trim()}
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              course.isFree || course.price === 0 ? 'text-emerald-700' : 'text-[#2C1C00]'
                            }`}
                          >
                            {formatCoursePrice(course)}
                          </span>
                        </div>

                        <h3 className="font-syne text-sm sm:text-base font-bold text-[#2C1C00] leading-snug">
                          {course.title}
                        </h3>

                        {(course.summary || course.description) && (
                          <p className="text-xs text-[#5E4E2B] leading-relaxed line-clamp-3">
                            {course.summary || course.description}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#6B5A34]">
                          {course.level && (
                            <span className="inline-flex items-center gap-1">
                              <span className="material-symbols-outlined text-xs text-[#9A6F07]">signal_cellular_alt</span>
                              {course.level}
                            </span>
                          )}
                          {course.duration && (
                            <span className="inline-flex items-center gap-1">
                              <span className="material-symbols-outlined text-xs text-[#9A6F07]">schedule</span>
                              {course.duration}
                            </span>
                          )}
                          {(course.coursesCount || course.modulesCount || syllabusList.length > 0) && (
                            <span className="inline-flex items-center gap-1">
                              <span className="material-symbols-outlined text-xs text-[#9A6F07]">menu_book</span>
                              {course.coursesCount || course.modulesCount || syllabusList.length} module(s)
                            </span>
                          )}
                        </div>

                        {(prereqs.length > 0 || deliverables.length > 0) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                            {prereqs.length > 0 && (
                              <div className="p-2.5 rounded-xl bg-[#FFFDF7] border border-[#EFE7D0]">
                                <span className="font-bold text-[#3B2600] block mb-1">Prérequis</span>
                                <ul className="space-y-0.5 text-[#5E4E2B] list-disc pl-4">
                                  {prereqs.slice(0, 3).map((p, i) => (
                                    <li key={i}>{p}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {deliverables.length > 0 && (
                              <div className="p-2.5 rounded-xl bg-[#FFFDF7] border border-[#EFE7D0]">
                                <span className="font-bold text-[#3B2600] block mb-1">Livrables</span>
                                <ul className="space-y-0.5 text-[#5E4E2B] list-disc pl-4">
                                  {deliverables.slice(0, 3).map((d, i) => (
                                    <li key={i}>{d}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        {syllabusList.length > 0 && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSyllabusCourseId(isSyllabusOpen ? null : course.id)
                              }
                              className="text-[11px] font-semibold text-[#8A6304] hover:text-[#5E4100] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-sm">
                                {isSyllabusOpen ? 'expand_less' : 'expand_more'}
                              </span>
                              <span>
                                {isSyllabusOpen
                                  ? 'Masquer le programme'
                                  : `Voir le programme (${syllabusList.length} module${syllabusList.length > 1 ? 's' : ''})`}
                              </span>
                            </button>
                            {isSyllabusOpen && (
                              <ol className="mt-2 space-y-1.5 text-[11px] text-[#4B3910] bg-[#FFFDF7] border border-[#EFE7D0] rounded-xl p-3">
                                {syllabusList.map((mod, idx) => (
                                  <li key={mod.id || idx} className="flex items-start justify-between gap-2">
                                    <div>
                                      <span className="font-bold text-[#8A6304] mr-1.5">{idx + 1}.</span>
                                      <span className="font-semibold">{mod.title}</span>
                                      {mod.description && (
                                        <p className="text-[10px] text-[#6B5A34] pl-4">{mod.description}</p>
                                      )}
                                    </div>
                                    {mod.duration && (
                                      <span className="text-[10px] text-[#6B5A34] shrink-0">{mod.duration}</span>
                                    )}
                                  </li>
                                ))}
                              </ol>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="px-4 pb-4 pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#F4ECD6]">
                      <button
                        type="button"
                        onClick={() => setSelectedCourseId(course.id)}
                        className="btn-gold-secondary px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                      >
                        Voir l’extrait
                      </button>

                      {courseEnr?.status === 'Confirmé' ? (
                        <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                          Accès validé
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleConfiguredCtaClick(course.cta, course)}
                          className="btn-gold-prestige px-4 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>
                            {course.cta?.enabled && course.cta.label ? course.cta.label : 'S’inscrire'}
                          </span>
                          <span className="material-symbols-outlined text-xs">arrow_forward</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
          4. ACCÈS AUX FORMATIONS DÉJÀ INSCRITES / VALIDÉES
          ===================================================================== */}
      {activeUserEnrollments.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
          <h2 className="font-syne text-sm sm:text-base font-bold text-slate-950">
            Mes inscriptions aux formations
          </h2>

          <div className="space-y-2.5">
            {activeUserEnrollments.map(({ course, enrollment }) => {
              const safeAccessUrl = sanitizeSafeNavigationUrl(enrollment.accessUrl);
              return (
              <div
                key={enrollment.id}
                className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-950 truncate">{course.title}</span>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                        enrollment.status === 'Confirmé'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {enrollment.status}
                    </span>
                  </div>
                  {enrollment.status === 'Confirmé' && safeAccessUrl && (
                    <p className="font-mono text-[11px] text-slate-600 break-all">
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
                        <span>Suivre la formation</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyAccessUrl(course.id, safeAccessUrl)}
                        className="btn-gold-secondary px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <span>
                          {copiedCourseId === course.id ? 'Lien copié' : 'Copier le lien'}
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenEnrollModal(course)}
                        className="btn-gold-obsidian px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Finaliser
                      </button>
                      {onRefreshEnrollments && (
                        <button
                          type="button"
                          onClick={() => handleRefreshSingle(course.id)}
                          disabled={refreshingCourseId === course.id}
                          className="btn-gold-secondary px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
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
    </div>
  );
};
