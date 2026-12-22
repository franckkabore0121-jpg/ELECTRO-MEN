import React, { useEffect, useState } from 'react';
import {
  Course,
  CourseEnrollment,
  InvestorProfile,
  WalletTransaction
} from '../data/mockData.ts';
import { buildSafeWhatsAppUrl, sanitizeSafeNavigationUrl } from '../utils/validation.ts';

interface CourseEnrollmentModalProps {
  isOpen: boolean;
  course: Course | null;
  existingEnrollment?: CourseEnrollment | null;
  onClose: () => void;
  currentProfile: InvestorProfile | null;
  walletBalance: number;
  onEnrollmentCreated: (
    enrollment: CourseEnrollment,
    receiptToken?: string,
    walletBalance?: number,
    walletTransaction?: WalletTransaction
  ) => void;
  onRefreshEnrollments: () => Promise<void>;
}

const ADMIN_WHATSAPP = '22665484738';

type PaymentChoice =
  | 'Solde Portefeuille Cash'
  | 'Orange Money'
  | 'Moov Money'
  | 'Wave'
  | 'Virement / Espèces';

function createIdempotencyKey(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `idem-course-${rand}`;
}

export const CourseEnrollmentModal: React.FC<CourseEnrollmentModalProps> = ({
  isOpen,
  course,
  existingEnrollment,
  onClose,
  currentProfile,
  walletBalance,
  onEnrollmentCreated,
  onRefreshEnrollments
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [studentName, setStudentName] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentChoice>('Orange Money');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultEnrollment, setResultEnrollment] = useState<CourseEnrollment | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!isOpen || !course) return;
    setStudentName(currentProfile?.name || '');
    setStudentPhone(currentProfile?.phone || '');
    setStudentEmail(currentProfile?.email || '');
    setPaymentMethod('Orange Money');
    setIdempotencyKey(createIdempotencyKey());
    setIsSubmitting(false);
    setErrorMsg(null);
    setCopiedLink(false);

    if (
      existingEnrollment &&
      (existingEnrollment.status === 'Confirmé' || existingEnrollment.status === 'En attente')
    ) {
      setResultEnrollment(existingEnrollment);
      setStep(3);
    } else {
      setResultEnrollment(null);
      setStep(1);
    }
  }, [isOpen, course?.id, existingEnrollment?.id, existingEnrollment?.status, currentProfile?.name, currentProfile?.phone, currentProfile?.email]);

  if (!isOpen || !course) return null;

  const hasNumericPrice = typeof course.price === 'number' && Number.isFinite(course.price);
  const isFreeCourse = Boolean(course.isFree || (hasNumericPrice && course.price === 0));
  const coursePrice = isFreeCourse ? 0 : hasNumericPrice ? Math.max(0, Math.floor(course.price!)) : null;
  const rawCoursesCount = course.coursesCount ?? course.modulesCount;
  const effectiveCoursesCount =
    typeof rawCoursesCount === 'number' && Number.isFinite(rawCoursesCount) && rawCoursesCount >= 1
      ? Math.floor(rawCoursesCount)
      : null;
  const useWallet = paymentMethod === 'Solde Portefeuille Cash';
  const hasEnoughWallet = Boolean(
    currentProfile && coursePrice !== null && walletBalance >= coursePrice
  );

  const validateStep1 = (): boolean => {
    setErrorMsg(null);
    if (studentName.trim().length < 2) {
      setErrorMsg('Veuillez saisir votre nom complet (minimum 2 caractères).');
      return false;
    }
    const digits = studentPhone.replace(/[^\d]/g, '');
    if (digits.length < 8) {
      setErrorMsg('Veuillez saisir un numéro WhatsApp / Mobile Money valide (8 chiffres minimum).');
      return false;
    }
    if (studentEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(studentEmail.trim())) {
      setErrorMsg('Adresse e-mail invalide.');
      return false;
    }
    if (!isFreeCourse && coursePrice === null) {
      setErrorMsg('Tarif de cette formation non encore configuré par l’administration.');
      return false;
    }
    if (!isFreeCourse && useWallet && !hasEnoughWallet) {
      setErrorMsg('Solde Portefeuille Cash insuffisant. Choisissez Mobile Money ou alimentez votre portefeuille.');
      return false;
    }
    return true;
  };

  const handleSubmitEnrollment = async () => {
    if (!validateStep1() || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const response = await fetch('/api/course-enrollments', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify({
          courseId: course.id,
          studentName: studentName.trim(),
          studentPhone: studentPhone.trim(),
          studentEmail: studentEmail.trim() || undefined,
          paymentMethod: isFreeCourse ? 'Inscription Gratuite' : paymentMethod,
          useWalletBalance: !isFreeCourse && useWallet,
          idempotencyKey
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success || !data.enrollment) {
        setErrorMsg(data.error || "Impossible d'enregistrer votre inscription pour le moment.");
        return;
      }

      const enrollment: CourseEnrollment = data.enrollment;
      onEnrollmentCreated(
        enrollment,
        typeof data.receiptToken === 'string' ? data.receiptToken : undefined,
        typeof data.walletBalance === 'number' ? data.walletBalance : undefined,
        data.walletTransaction
      );
      setResultEnrollment(enrollment);
      setStep(3);
    } catch {
      setErrorMsg('Connexion au serveur interrompue. Veuillez réessayer.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyAccessUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Fallback ignored if clipboard denied
    }
  };

  const handleCheckValidation = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefreshEnrollments();
    } finally {
      setIsRefreshing(false);
    }
  };

  const activeResult =
    existingEnrollment && existingEnrollment.id === resultEnrollment?.id
      ? existingEnrollment
      : resultEnrollment;

  const safeAccessUrl = sanitizeSafeNavigationUrl(activeResult?.accessUrl);
  const whatsappConfirmUrl = activeResult
    ? buildSafeWhatsAppUrl(
        course.cta?.whatsappNumber || ADMIN_WHATSAPP,
        `Bonjour ELECTRO-MEN, je viens de soumettre mon inscription à la formation "${course.title}" (${
          coursePrice !== null ? `${coursePrice.toLocaleString('fr-FR')} FCFA` : 'Tarif à confirmer'
        }).\nRéférence : ${activeResult.reference}\nMode : ${activeResult.paymentMethod}\nNom : ${activeResult.studentName}\nTéléphone : ${activeResult.studentPhone}`,
        ADMIN_WHATSAPP
      )
    : buildSafeWhatsAppUrl(
        course.cta?.whatsappNumber || ADMIN_WHATSAPP,
        `Bonjour ELECTRO-MEN, je souhaite des informations sur la formation "${course.title}".`,
        ADMIN_WHATSAPP
      );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-enrollment-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden text-slate-900">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <h2 id="course-enrollment-title" className="text-sm sm:text-base font-bold text-slate-950 truncate">
              Inscription à la formation
            </h2>
            <p className="text-xs text-slate-500 truncate mt-0.5">{course.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </div>

        {/* Compact Key Info Strip */}
        <div className="grid grid-cols-3 gap-2 px-5 py-3 bg-white border-b border-slate-100 text-xs">
          <div>
            <span className="text-[11px] text-slate-500 block">Durée</span>
            <span className="font-semibold text-slate-900">{course.duration?.trim() || '—'}</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Nombre de cours</span>
            <span className="font-semibold text-slate-900 tabular-nums">
              {effectiveCoursesCount !== null ? `${effectiveCoursesCount} cours` : '—'}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Tarif</span>
            <span className={`font-bold tabular-nums ${isFreeCourse ? 'text-emerald-700' : 'text-slate-950'}`}>
              {isFreeCourse
                ? 'Gratuit'
                : coursePrice !== null
                ? `${coursePrice.toLocaleString('fr-FR')} FCFA`
                : '—'}
            </span>
          </div>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2"
            >
              <span className="material-symbols-outlined text-base shrink-0">error</span>
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP 1: STUDENT INFO & PAYMENT METHOD */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Nom complet *
                  </label>
                  <input
                    type="text"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Ex: Moussa Ouédraogo"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#C89B2B]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      Téléphone WhatsApp *
                    </label>
                    <input
                      type="tel"
                      value={studentPhone}
                      onChange={(e) => setStudentPhone(e.target.value)}
                      placeholder="+226 70 00 00 00"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#C89B2B]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      E-mail (optionnel)
                    </label>
                    <input
                      type="email"
                      value={studentEmail}
                      onChange={(e) => setStudentEmail(e.target.value)}
                      placeholder="nom@exemple.com"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#C89B2B]"
                    />
                  </div>
                </div>
              </div>

              {!isFreeCourse && (
                <div className="space-y-2 pt-1">
                  <span className="text-xs font-semibold text-slate-700 block">
                    Moyen de paiement
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {currentProfile && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('Solde Portefeuille Cash')}
                        className={`sm:col-span-2 p-2.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                          useWallet
                            ? 'border-[#C89B2B] bg-[#FFF8E1]'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div>
                          <span className="font-semibold text-slate-900 block">
                            Solde Portefeuille Cash
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            Disponible : {walletBalance.toLocaleString('fr-FR')} FCFA
                          </span>
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${
                            hasEnoughWallet ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {hasEnoughWallet ? 'Accès immédiat' : 'Solde insuffisant'}
                        </span>
                      </button>
                    )}

                    {(
                      [
                        { id: 'Orange Money', hint: 'Mobile Money +226' },
                        { id: 'Moov Money', hint: 'Mobile Money +226' },
                        { id: 'Wave', hint: 'Transfert mobile' },
                        { id: 'Virement / Espèces', hint: 'Agence Ouagadougou' }
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPaymentMethod(opt.id)}
                        className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          paymentMethod === opt.id
                            ? 'border-[#C89B2B] bg-[#FFF8E1]'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <span className="font-semibold text-slate-900 block">{opt.id}</span>
                        <span className="text-[11px] text-slate-500">{opt.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Annuler
                </button>
                {isFreeCourse ? (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleSubmitEnrollment}
                    className="px-4 py-2 rounded-lg btn-gold-prestige text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {isSubmitting ? 'Validation...' : 'Valider l’inscription'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (validateStep1()) setStep(2);
                    }}
                    className="px-4 py-2 rounded-lg btn-gold-prestige text-xs font-semibold cursor-pointer"
                  >
                    Continuer
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: RECAP & CONFIRM */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Apprenant</span>
                  <span className="font-semibold text-slate-900">{studentName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">WhatsApp</span>
                  <span className="font-semibold text-slate-900">{studentPhone}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Mode de règlement</span>
                  <span className="font-semibold text-slate-900">{paymentMethod}</span>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-slate-200">
                  <span className="font-semibold text-slate-700">Montant à régler</span>
                  <span className="font-bold text-slate-950 tabular-nums">
                    {coursePrice !== null ? `${coursePrice.toLocaleString('fr-FR')} FCFA` : '—'}
                  </span>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                {useWallet
                  ? 'Le montant sera débité de votre portefeuille et le lien de la formation sera affiché immédiatement.'
                  : 'Votre demande génère une référence de paiement. Le lien de la formation est débloqué dès confirmation du paiement par l’administration.'}
              </p>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  disabled={isSubmitting}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Retour
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleSubmitEnrollment}
                  className="px-4 py-2 rounded-lg btn-gold-prestige text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting ? 'Envoi...' : 'Confirmer et envoyer'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: RESULT (PENDING OR CONFIRMED WITH DIRECT LINK) */}
          {step === 3 && activeResult && (
            <div className="space-y-4">
              {activeResult.status === 'Confirmé' ? (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3 text-xs">
                  <div className="flex items-center gap-2 text-emerald-800 font-bold">
                    <span className="material-symbols-outlined text-lg">check_circle</span>
                    <span>Accès à la formation débloqué</span>
                  </div>

                  {safeAccessUrl ? (
                    <div className="space-y-2">
                      <div className="p-2.5 rounded-lg bg-white border border-emerald-200 font-mono text-[11px] text-slate-800 break-all">
                        {safeAccessUrl}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={safeAccessUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 py-2 rounded-lg btn-gold-prestige text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <span className="material-symbols-outlined text-sm">open_in_new</span>
                          <span>Suivre la formation</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyAccessUrl(safeAccessUrl)}
                          className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-sm">
                            {copiedLink ? 'check' : 'content_copy'}
                          </span>
                          <span>{copiedLink ? 'Lien copié' : 'Copier le lien'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-700">
                      Votre inscription ({activeResult.reference}) est confirmée. Le lien d’accès sera affiché ici dès sa mise à jour par le formateur.
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-amber-900">Paiement en attente de validation</span>
                    <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-amber-200">
                      {activeResult.reference}
                    </span>
                  </div>

                  <p className="text-slate-700 leading-relaxed">
                    Finalisez le règlement ({activeResult.paymentMethod}) sur WhatsApp avec l’administration. Dès validation, votre lien d’accès apparaîtra directement sur la page Formations.
                  </p>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={whatsappConfirmUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-lg bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-sm">chat</span>
                      <span>Finaliser sur WhatsApp</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleCheckValidation}
                      disabled={isRefreshing}
                      className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm">refresh</span>
                      <span>{isRefreshing ? 'Vérification...' : 'Vérifier le statut'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                {activeResult.status === 'En attente' && (
                  <button
                    type="button"
                    onClick={() => {
                      setIdempotencyKey(createIdempotencyKey());
                      setResultEnrollment(null);
                      setStep(1);
                    }}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Nouvelle demande
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="ml-auto px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
