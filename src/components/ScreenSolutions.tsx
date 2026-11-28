import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Course, CourseEnrollment } from '../data/mockData.ts';
import trainingPosterImg from '../assets/images/training_video_poster_1795864056419.jpg';

interface ScreenSolutionsProps {
  courses?: Course[];
  formationsVideoUrl?: string;
  enrollments?: CourseEnrollment[];
  onOpenEnrollModal: (course: Course) => void;
  onRefreshEnrollments?: () => Promise<void> | void;
}

const DEFAULT_TRAINING_VIDEO = '/assets/videos/electromen-hero.mp4';

function parseVideoSource(rawUrl?: string): {
  isEmbed: boolean;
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
    return { isEmbed: false, cleanUrl: DEFAULT_TRAINING_VIDEO, mimeHint: 'video/mp4' };
  }

  const ytMatch = url.match(
    /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/|youtube\.com\/shorts\/)([^"&?/\s]{11})/i
  );
  if (ytMatch && ytMatch[1]) {
    return {
      isEmbed: true,
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}?rel=0&modestbranding=1&playsinline=1`,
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

export const ScreenSolutions: React.FC<ScreenSolutionsProps> = ({
  courses = [],
  formationsVideoUrl = DEFAULT_TRAINING_VIDEO,
  enrollments = [],
  onOpenEnrollModal,
  onRefreshEnrollments
}) => {
  const mainParsed = useMemo(() => parseVideoSource(formationsVideoUrl), [formationsVideoUrl]);
  const [mainVideoSrc, setMainVideoSrc] = useState<string>(mainParsed.cleanUrl);
  const [mainVideoError, setMainVideoError] = useState(false);

  useEffect(() => {
    setMainVideoSrc(mainParsed.cleanUrl);
    setMainVideoError(false);
  }, [mainParsed.cleanUrl]);

  const publishedCourses = useMemo(
    () =>
      courses.filter(
        (c) =>
          (!c.status || c.status === 'published') &&
          (c as { isPublished?: boolean }).isPublished !== false
      ),
    [courses]
  );

  // Carousel state
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [isCarouselPaused, setIsCarouselPaused] = useState(false);
  const [activeExcerptCourseId, setActiveExcerptCourseId] = useState<string | null>(null);
  const [highlightedCourseId, setHighlightedCourseId] = useState<string | null>(null);
  const [copiedCourseId, setCopiedCourseId] = useState<string | null>(null);
  const [refreshingCourseId, setRefreshingCourseId] = useState<string | null>(null);
  const highlightTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (carouselIndex >= publishedCourses.length && publishedCourses.length > 0) {
      setCarouselIndex(0);
    }
  }, [carouselIndex, publishedCourses.length]);

  useEffect(() => {
    if (publishedCourses.length <= 1 || isCarouselPaused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setCarouselIndex((prev) => (prev + 1) % publishedCourses.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [publishedCourses.length, isCarouselPaused]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current !== null) {
        window.clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  const handleMainVideoError = () => {
    if (mainVideoSrc !== DEFAULT_TRAINING_VIDEO) {
      setMainVideoSrc(DEFAULT_TRAINING_VIDEO);
    } else {
      setMainVideoError(true);
    }
  };

  const handleSelectPosterSlide = (course: Course) => {
    setActiveExcerptCourseId(course.id);
    setHighlightedCourseId(course.id);
    if (highlightTimeoutRef.current !== null) {
      window.clearTimeout(highlightTimeoutRef.current);
    }
    highlightTimeoutRef.current = window.setTimeout(() => {
      setHighlightedCourseId((current) => (current === course.id ? null : current));
    }, 2400);

    const target = document.getElementById(`formation-${course.id}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      // Ignore clipboard permission denials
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

  const goPrevSlide = () => {
    if (publishedCourses.length <= 1) return;
    setCarouselIndex((prev) => (prev - 1 + publishedCourses.length) % publishedCourses.length);
  };

  const goNextSlide = () => {
    if (publishedCourses.length <= 1) return;
    setCarouselIndex((prev) => (prev + 1) % publishedCourses.length);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-14 text-slate-900 font-sans animate-fadeIn">
      {/* =====================================================================
          1. HAUT DE PAGE : VIDÉO PRINCIPALE CONSERVÉE
          ===================================================================== */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
        <h1 className="font-syne text-xl sm:text-2xl font-bold text-slate-950 tracking-tight">
          Formations ELECTRO-MEN
        </h1>

        <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-200">
          {mainParsed.isEmbed && mainParsed.embedUrl ? (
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
              poster={trainingPosterImg}
              controls
              playsInline
              preload="metadata"
              controlsList="nodownload"
              onError={handleMainVideoError}
              className="w-full h-full object-cover bg-slate-950"
            >
              <source src={mainVideoSrc} type={mainParsed.mimeHint} />
            </video>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-slate-900 text-white p-4 text-center">
              <span className="material-symbols-outlined text-3xl text-amber-400">movie</span>
              <button
                type="button"
                onClick={() => {
                  setMainVideoError(false);
                  setMainVideoSrc(DEFAULT_TRAINING_VIDEO);
                }}
                className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                Recharger la vidéo
              </button>
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          2. CARROUSEL D'AFFICHES / CAPTURES SOUS LA VIDÉO (1 PAR 1, AUTO-DÉFILANT)
          ===================================================================== */}
      {publishedCourses.length > 0 && (
        <section
          aria-label="Aperçu des formations"
          onMouseEnter={() => setIsCarouselPaused(true)}
          onMouseLeave={() => setIsCarouselPaused(false)}
          onFocus={() => setIsCarouselPaused(true)}
          onBlur={() => setIsCarouselPaused(false)}
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-syne text-sm sm:text-base font-bold text-slate-950">
              Affiches des formations
            </h2>

            {publishedCourses.length > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={goPrevSlide}
                  aria-label="Affiche précédente"
                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-base">chevron_left</span>
                </button>
                <button
                  type="button"
                  onClick={goNextSlide}
                  aria-label="Affiche suivante"
                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-base">chevron_right</span>
                </button>
              </div>
            )}
          </div>

          <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
            <div
              className="flex transition-transform duration-500 ease-out"
              style={{ transform: `translateX(-${carouselIndex * 100}%)` }}
            >
              {publishedCourses.map((course) => {
                const isFreeCourse = Boolean(course.isFree || course.price <= 0);
                const posterSrc = (course.imageUrl || '').trim() || trainingPosterImg;

                return (
                  <button
                    key={course.id}
                    type="button"
                    onClick={() => handleSelectPosterSlide(course)}
                    className="w-full shrink-0 relative aspect-video sm:aspect-[21/9] overflow-hidden text-left cursor-pointer group focus:outline-none"
                  >
                    <img
                      src={posterSrc}
                      alt={course.title}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
                    <div className="absolute bottom-0 inset-x-0 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-2 text-white">
                      <div className="space-y-0.5 min-w-0">
                        <span className="text-[11px] font-medium text-sky-300 block truncate">
                          {course.category}
                        </span>
                        <p className="text-sm sm:text-lg font-bold text-white truncate">
                          {course.title}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-amber-300 tabular-nums shrink-0">
                        {isFreeCourse ? 'Gratuit' : `${course.price.toLocaleString('fr-FR')} FCFA`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {publishedCourses.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 pt-1">
              {publishedCourses.map((course, idx) => (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => setCarouselIndex(idx)}
                  aria-label={`Afficher ${course.title}`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    idx === carouselIndex
                      ? 'w-6 bg-[#0284c7]'
                      : 'w-2 bg-slate-300 hover:bg-slate-400'
                  }`}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
          3. SECTIONS SÉPARÉES POUR CHAQUE EXTRAIT DE FORMATION
          ===================================================================== */}
      {publishedCourses.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2 shadow-xs">
          <span className="material-symbols-outlined text-3xl text-slate-300">school</span>
          <p className="text-sm font-semibold text-slate-800">
            Aucune formation publiée pour le moment.
          </p>
        </section>
      ) : (
        <div className="space-y-6">
          {publishedCourses.map((course) => {
            const isFreeCourse = Boolean(course.isFree || course.price <= 0);
            const coursesCount = Math.max(
              1,
              Number(course.coursesCount || course.modulesCount || course.syllabus?.length || 1)
            );
            const posterSrc = (course.imageUrl || '').trim() || trainingPosterImg;
            const excerpt = parseOptionalExcerptVideo(course.videoUrl);
            const isExcerptOpen = activeExcerptCourseId === course.id;
            const isHighlighted = highlightedCourseId === course.id;
            const enrollment = getLatestEnrollmentForCourse(enrollments, course.id);
            const isConfirmed = enrollment?.status === 'Confirmé';
            const isPending = enrollment?.status === 'En attente';

            return (
              <section
                key={course.id}
                id={`formation-${course.id}`}
                className={`scroll-mt-24 rounded-2xl bg-white border p-4 sm:p-6 space-y-4 transition-all shadow-xs ${
                  isHighlighted
                    ? 'border-[#0284c7] ring-2 ring-[#0284c7]/25'
                    : 'border-slate-200'
                }`}
              >
                {/* Extrait de la formation (aperçu vidéo / capture interactive) */}
                <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-200">
                  {isExcerptOpen && excerpt.hasVideo ? (
                    excerpt.isEmbed && excerpt.embedUrl ? (
                      <iframe
                        src={excerpt.embedUrl}
                        title={`Extrait - ${course.title}`}
                        className="w-full h-full border-0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    ) : (
                      <video
                        key={excerpt.cleanUrl}
                        src={excerpt.cleanUrl}
                        poster={posterSrc}
                        controls
                        autoPlay
                        playsInline
                        preload="metadata"
                        controlsList="nodownload"
                        className="w-full h-full object-cover bg-slate-950"
                      >
                        <source src={excerpt.cleanUrl} type={excerpt.mimeHint} />
                      </video>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (excerpt.hasVideo) {
                          setActiveExcerptCourseId(course.id);
                        }
                      }}
                      className={`w-full h-full relative block text-left ${
                        excerpt.hasVideo ? 'cursor-pointer group' : 'cursor-default'
                      }`}
                    >
                      <img
                        src={posterSrc}
                        alt={course.title}
                        className="w-full h-full object-cover"
                      />
                      {excerpt.hasVideo && (
                        <div className="absolute inset-0 bg-slate-950/30 group-hover:bg-slate-950/40 transition-colors flex items-center justify-center">
                          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/95 text-slate-950 text-xs font-semibold shadow-sm">
                            <span className="material-symbols-outlined text-base text-[#0284c7]">
                              play_arrow
                            </span>
                            <span>Lire l’extrait</span>
                          </span>
                        </div>
                      )}
                    </button>
                  )}
                </div>

                {/* Grille compacte et claire des informations clés juste en bas de l'extrait */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="col-span-2 sm:col-span-1 min-w-0">
                    <span className="text-[11px] text-slate-500 block">Titre</span>
                    <h3 className="font-bold text-slate-950 truncate" title={course.title}>
                      {course.title}
                    </h3>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 block">Durée</span>
                    <span className="font-semibold text-slate-900">
                      {course.duration || 'Flexible'}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 block">Nombre de cours</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {coursesCount} cours
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 block">Prix</span>
                    <span
                      className={`font-bold tabular-nums ${
                        isFreeCourse ? 'text-emerald-700' : 'text-slate-950'
                      }`}
                    >
                      {isFreeCourse ? 'Gratuit' : `${course.price.toLocaleString('fr-FR')} FCFA`}
                    </span>
                  </div>
                </div>

                {/* Actions d'inscription ou lien débloqué après paiement */}
                <div className="pt-1">
                  {isConfirmed ? (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="space-y-1 min-w-0">
                        <span className="font-semibold text-emerald-800 inline-flex items-center gap-1">
                          <span className="material-symbols-outlined text-sm">check_circle</span>
                          <span>Accès validé</span>
                        </span>
                        {enrollment.accessUrl ? (
                          <p className="font-mono text-[11px] text-slate-700 break-all">
                            {enrollment.accessUrl}
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-600">
                            Lien en cours de publication par le formateur.
                          </p>
                        )}
                      </div>

                      {enrollment.accessUrl && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <a
                            href={enrollment.accessUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <span className="material-symbols-outlined text-sm">open_in_new</span>
                            <span>Suivre la formation</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyAccessUrl(course.id, enrollment.accessUrl!)}
                            className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                          >
                            <span className="material-symbols-outlined text-sm">
                              {copiedCourseId === course.id ? 'check' : 'content_copy'}
                            </span>
                            <span>
                              {copiedCourseId === course.id ? 'Lien copié' : 'Copier le lien'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  ) : isPending ? (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <span className="font-semibold text-amber-900 block">
                          Paiement en attente ({enrollment.reference})
                        </span>
                        <span className="text-[11px] text-slate-600">
                          Le lien s’affichera automatiquement dès validation.
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenEnrollModal(course)}
                          className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Finaliser
                        </button>
                        {onRefreshEnrollments && (
                          <button
                            type="button"
                            onClick={() => handleRefreshSingle(course.id)}
                            disabled={refreshingCourseId === course.id}
                            className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            {refreshingCourseId === course.id ? 'Actualisation...' : 'Actualiser'}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => onOpenEnrollModal(course)}
                        className="px-4 py-2 rounded-lg btn-gold-prestige text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <span>S’inscrire</span>
                      </button>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
