import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Course, CourseEnrollment } from '../data/mockData.ts';
import { extractYouTubeVideoId, isYouTubeShortsUrl } from '../utils/youtube.ts';
import { sanitizeSafeNavigationUrl } from '../utils/validation.ts';
import { YouTubeCleanPlayer } from './YouTubeCleanPlayer.tsx';

interface ScreenSolutionsProps {
  courses?: Course[];
  formationsVideoUrl?: string;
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
    return `${course.price.toLocaleString('fr-FR')} FCFA`;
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

export const ScreenSolutions: React.FC<ScreenSolutionsProps> = ({
  courses = [],
  formationsVideoUrl = DEFAULT_MAIN_VIDEO,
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
    ? getLatestEnrollmentForCourse(enrollments, selectedCourse.id)
    : null;
  const selectedExcerpt = selectedCourse
    ? parseOptionalExcerptVideo(selectedCourse.videoUrl)
    : { hasVideo: false, isEmbed: false, cleanUrl: '', mimeHint: 'video/mp4' };

  const activeUserEnrollments = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ course: Course; enrollment: CourseEnrollment }> = [];
    for (const course of publishedCourses) {
      const enr = getLatestEnrollmentForCourse(enrollments, course.id);
      if (enr && (enr.status === 'Confirmé' || enr.status === 'En attente') && !seen.has(course.id)) {
        seen.add(course.id);
        list.push({ course, enrollment: enr });
      }
    }
    return list;
  }, [publishedCourses, enrollments]);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-14 text-slate-900 font-sans animate-fadeIn">
      {/* =====================================================================
          1. HAUT DE PAGE : VIDÉO PRINCIPALE CONSERVÉE
          ===================================================================== */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
        <h1 className="font-syne text-xl sm:text-2xl font-bold text-slate-950 tracking-tight">
          Formations ELECTRO-MEN
        </h1>

        <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-200">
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
                  setMainVideoSrc(DEFAULT_MAIN_VIDEO);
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
          2. AFFICHES EN DÉFILEMENT CONTINU SOUS LA VIDÉO (UNIQUEMENT FORMATIONS RÉELLES)
          ===================================================================== */}
      {publishedCourses.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2 shadow-xs">
          <span className="material-symbols-outlined text-3xl text-slate-300">school</span>
          <p className="text-sm font-medium text-slate-600">
            Aucune formation n’est encore disponible.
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
                    className={`w-64 sm:w-72 shrink-0 rounded-xl border overflow-hidden text-left bg-white transition-colors cursor-pointer focus:outline-none ${
                      isSelected
                        ? 'border-[#0284c7] ring-2 ring-[#0284c7]/25'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="aspect-video w-full bg-slate-950 overflow-hidden relative">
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
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-medium cursor-pointer shrink-0"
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
              <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-200">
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
                        className="w-full h-full object-cover bg-slate-950"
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
                      className="px-4 py-2 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-sm">open_in_new</span>
                      <span>Suivre la formation</span>
                    </a>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyAccessUrl(selectedCourse.id, safeSelectedAccessUrl)
                      }
                      className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-sm">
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
                    className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Finaliser
                  </button>
                  {onRefreshEnrollments && (
                    <button
                      type="button"
                      onClick={() => handleRefreshSingle(selectedCourse.id)}
                      disabled={refreshingCourseId === selectedCourse.id}
                      className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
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
                  onClick={() => onOpenEnrollModal(selectedCourse)}
                  className="px-4 py-2 rounded-lg btn-gold-prestige text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>S’inscrire</span>
                </button>
              </div>
            )}
          </div>
        </section>
        );
      })()}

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
                        className="px-4 py-2 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <span className="material-symbols-outlined text-sm">open_in_new</span>
                        <span>Suivre la formation</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyAccessUrl(course.id, safeAccessUrl)}
                        className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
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
