import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApiDelete, adminApiFetch } from '../utils/adminApi.ts';
import {
  ALL_GESTION_PERMISSIONS,
  GESTION_PERMISSION_CATEGORY_LABELS,
  GESTION_PERMISSION_DEFINITIONS,
  GESTION_ROLE,
  RESTRICTED_GESTION_CATALOG_NOTICE,
  buildGestionUrl,
  getGestionDecisionEntityLabel,
  type GestionPermission,
  type GestionPermissionCategory,
  type SiteGestionDecision,
  type SiteGestionManager,
  type SiteGestionStatus
} from '../utils/gestionSync.ts';

const PERMISSION_CATEGORIES: GestionPermissionCategory[] = [
  'investissements',
  'commandes',
  'paiements'
];

interface GestionManagersSectionProps {
  isPrincipal: boolean;
  siteDecisions: SiteGestionDecision[];
  lastSyncedAt: string | null;
  syncError: string | null;
  isSyncing: boolean;
  onSyncDecisions: () => Promise<void>;
  onStatusLoaded?: (status: SiteGestionStatus) => void;
}

function extractHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'electromen-site-officiel.vercel.app';
  }
}

export const GestionManagersSection: React.FC<GestionManagersSectionProps> = ({
  isPrincipal,
  siteDecisions,
  lastSyncedAt,
  syncError,
  isSyncing,
  onSyncDecisions,
  onStatusLoaded
}) => {
  const [status, setStatus] = useState<SiteGestionStatus | null>(null);
  const [managers, setManagers] = useState<SiteGestionManager[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Create manager form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [initialPermissions, setInitialPermissions] = useState<GestionPermission[]>([
    'view_investments',
    'view_investor_accounts',
    'view_orders',
    'view_payments'
  ]);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Per-manager busy states & inline revoke confirmation
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const gestionUrl = status?.gestionUrl || buildGestionUrl(status?.siteUrl);
  const siteHostname = extractHostname(gestionUrl);

  const connectionState: 'loading' | 'connected' | 'error' | 'unconfigured' = loading && !status
    ? 'loading'
    : status && !status.configured
      ? 'unconfigured'
      : error || syncError
        ? 'error'
        : 'connected';

  const connectionMeta = {
    loading: {
      label: 'Vérification de la connexion',
      icon: 'sync',
      textClass: 'text-amber-800'
    },
    connected: {
      label: 'Connecté au site web',
      icon: 'check_circle',
      textClass: 'text-emerald-800'
    },
    error: {
      label: 'Erreur de connexion',
      icon: 'error',
      textClass: 'text-rose-700'
    },
    unconfigured: {
      label: 'Configuration serveur requise',
      icon: 'settings',
      textClass: 'text-amber-900'
    }
  }[connectionState];

  const loadManagers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const statusRes = await adminApiFetch<SiteGestionStatus & { success: boolean }>(
        '/api/admin/site-gestion/status'
      );
      const nextStatus: SiteGestionStatus = {
        configured: Boolean(statusRes.configured),
        siteUrl: statusRes.siteUrl,
        gestionUrl: statusRes.gestionUrl,
        missingEnv: Array.isArray(statusRes.missingEnv) ? statusRes.missingEnv : [],
        message: statusRes.message
      };
      setStatus(nextStatus);
      onStatusLoaded?.(nextStatus);

      if (!nextStatus.configured) {
        setManagers([]);
        setError('Liaison sécurisée au site web non configurée côté serveur.');
        return;
      }

      const listRes = await adminApiFetch<{
        success: boolean;
        managers: SiteGestionManager[];
      }>('/api/admin/site-gestion/managers');
      setManagers(Array.isArray(listRes.managers) ? listRes.managers : []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de contacter le service de gestion du site web.'
      );
    } finally {
      setLoading(false);
    }
  }, [onStatusLoaded]);

  useEffect(() => {
    if (isPrincipal) {
      void loadManagers();
    } else {
      setLoading(false);
    }
  }, [isPrincipal, loadManagers]);

  const toggleInitialPermission = (perm: GestionPermission) => {
    setInitialPermissions((prev) =>
      prev.includes(perm) ? prev.filter((item) => item !== perm) : [...prev, perm]
    );
  };

  const filteredManagers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return managers;
    return managers.filter(
      (m) =>
        m.email.toLowerCase().includes(q) ||
        (m.name && m.name.toLowerCase().includes(q))
    );
  }, [managers, searchQuery]);

  const totalActiveRights = useMemo(
    () => managers.reduce((sum, m) => sum + m.permissions.length, 0),
    [managers]
  );

  const handleCreateManager = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFeedback(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFormError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (password.length < 8) {
      setFormError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }

    setCreating(true);
    try {
      const res = await adminApiFetch<{
        success: boolean;
        manager: SiteGestionManager;
        message?: string;
      }>('/api/admin/site-gestion/managers', {
        method: 'POST',
        body: {
          email: cleanEmail,
          password,
          name: name.trim() || undefined,
          role: GESTION_ROLE,
          permissions: initialPermissions
        }
      });

      setManagers((prev) => [
        res.manager,
        ...prev.filter((item) => item.id !== res.manager.id && item.email !== res.manager.email)
      ]);
      setEmail('');
      setPassword('');
      setName('');
      setFeedback(
        res.message || `Compte gestionnaire ${cleanEmail} créé avec le rôle « gestion ».`
      );
      setError(null);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Échec de la création du compte gestionnaire sur le site web.'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleUpdatePermissions = async (
    manager: SiteGestionManager,
    nextPermissions: GestionPermission[],
    busyToken: string
  ) => {
    setError(null);
    setFeedback(null);
    const previousPermissions = manager.permissions;

    setTogglingKey(busyToken);
    setManagers((prev) =>
      prev.map((item) =>
        item.id === manager.id ? { ...item, permissions: nextPermissions } : item
      )
    );

    try {
      const res = await adminApiFetch<{
        success: boolean;
        manager: SiteGestionManager;
        message?: string;
      }>(`/api/admin/site-gestion/managers/${encodeURIComponent(manager.id)}/permissions`, {
        method: 'PATCH',
        body: {
          role: GESTION_ROLE,
          permissions: nextPermissions
        }
      });
      setManagers((prev) =>
        prev.map((item) => (item.id === manager.id ? res.manager : item))
      );
      setFeedback(
        res.message || `Permissions mises à jour directement pour ${manager.email}.`
      );
    } catch (err) {
      setManagers((prev) =>
        prev.map((item) =>
          item.id === manager.id ? { ...item, permissions: previousPermissions } : item
        )
      );
      setError(
        err instanceof Error
          ? err.message
          : `Impossible de mettre à jour les permissions de ${manager.email} sur le site web.`
      );
    } finally {
      setTogglingKey(null);
    }
  };

  const handleDeleteManager = async (manager: SiteGestionManager) => {
    setDeletingId(manager.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await adminApiDelete<{ success: boolean; message?: string }>(
        `/api/admin/site-gestion/managers/${encodeURIComponent(manager.id)}`
      );
      setManagers((prev) => prev.filter((item) => item.id !== manager.id));
      setConfirmDeleteId(null);
      setFeedback(res.message || `Compte gestionnaire ${manager.email} révoqué.`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Impossible de révoquer le compte ${manager.email} sur le site web.`
      );
    } finally {
      setDeletingId(null);
    }
  };

  if (!isPrincipal) {
    return (
      <section className="bg-white rounded-2xl border border-[#E6DEC8] p-6 text-sm text-slate-600">
        Seul l&apos;administrateur principal peut créer des gestionnaires, attribuer leurs droits ou révoquer leur accès à l&apos;espace Gestion (/gestion).
      </section>
    );
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Executive Brand Header & Direct Sync Controls */}
      <section className="bg-white rounded-2xl border border-[#E6DEC8] overflow-hidden">
        <div className="px-5 py-5 sm:px-6 bg-gradient-to-r from-[#FFFDF7] via-white to-[#FBF7EC] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {logoFailed ? (
              <div
                aria-hidden="true"
                className="w-14 h-14 rounded-xl border border-[#D4AF37] bg-[#FBF7EC] text-[#7A5403] flex items-center justify-center font-syne font-bold text-base shrink-0"
              >
                EM
              </div>
            ) : (
              <img
                src="/pwa-192x192.png"
                alt="Logo officiel ELECTRO-MEN"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-14 h-14 rounded-xl border border-[#D4AF37] bg-white object-cover shrink-0"
              />
            )}

            <div className="min-w-0 space-y-1">
              <p className="text-xs font-medium text-[#8A6304]">
                ELECTRO-MEN · Pilotage principal
              </p>
              <h2 className="font-syne text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-tight">
                Gestionnaires &amp; Rôles (/gestion)
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                <span className={`inline-flex items-center gap-1 font-semibold ${connectionMeta.textClass}`}>
                  <span
                    className={`material-symbols-outlined text-[15px] ${
                      connectionState === 'loading' ? 'animate-spin' : ''
                    }`}
                  >
                    {connectionMeta.icon}
                  </span>
                  <span>{connectionMeta.label}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono text-[11px] text-slate-500">{siteHostname}</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>Base de données du site web (source unique)</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={loading || isSyncing}
              onClick={() => {
                void loadManagers();
                void onSyncDecisions();
              }}
              className="px-4 py-2.5 min-h-[40px] rounded-xl bg-white hover:bg-[#FBF7EC] border border-[#D9C796] text-[#5B3E02] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8860B] disabled:opacity-50"
            >
              <span className={`material-symbols-outlined text-base ${loading || isSyncing ? 'animate-spin' : ''}`}>
                sync
              </span>
              <span>{loading || isSyncing ? 'Actualisation…' : 'Actualiser'}</span>
            </button>

            <a
              href={gestionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 min-h-[40px] rounded-xl admin-gold-cta text-[#3B2600] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8860B]"
            >
              <span className="material-symbols-outlined text-base">open_in_new</span>
              <span>Ouvrir /gestion</span>
            </a>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-[#EFE8D5] divide-y lg:divide-y-0 lg:divide-x divide-[#EFE8D5] bg-white">
          <div className="px-5 py-3.5">
            <p className="text-xs text-slate-500">Gestionnaires actifs</p>
            <p className="mt-0.5 font-syne text-lg font-bold text-slate-900 tabular-nums">
              {loading && !managers.length ? '—' : managers.length}
            </p>
          </div>
          <div className="px-5 py-3.5 border-l border-[#EFE8D5] lg:border-l-0">
            <p className="text-xs text-slate-500">Droits attribués</p>
            <p className="mt-0.5 font-syne text-lg font-bold text-slate-900 tabular-nums">
              {totalActiveRights}
              <span className="text-xs font-normal text-slate-500"> / {ALL_GESTION_PERMISSIONS.length} par compte</span>
            </p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-xs text-slate-500">Décisions synchronisées</p>
            <p className="mt-0.5 font-syne text-lg font-bold text-slate-900 tabular-nums">
              {siteDecisions.length}
            </p>
          </div>
          <div className="px-5 py-3.5 border-l border-[#EFE8D5] lg:border-l-0">
            <p className="text-xs text-slate-500">Catalogue produits</p>
            <p className="mt-0.5 text-sm font-semibold text-[#7A5403]">
              Protégé · lecture seule
            </p>
          </div>
        </div>
      </section>

      {/* Access Rules & Governance Matrix */}
      <section className="bg-white rounded-2xl border border-[#E6DEC8] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#FFFDF8] border-b border-[#EFE8D5] flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-syne text-sm font-bold text-slate-900">
            Modes d&apos;accès et règles de sécurité
          </h3>
          <span className="text-xs text-[#7A5403] font-medium">
            {RESTRICTED_GESTION_CATALOG_NOTICE}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#EFE8D5]">
          <div className="p-5 space-y-1">
            <p className="text-xs font-semibold text-[#8A6304]">Gestionnaire (/gestion)</p>
            <p className="text-sm font-bold text-slate-900">E-mail + mot de passe</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Accès limité aux droits attribués par l&apos;administrateur principal : comptes investisseurs, commandes, validations de paiements et partage des dividendes.
            </p>
          </div>

          <div className="p-5 space-y-1">
            <p className="text-xs font-semibold text-[#8A6304]">Accès maître (application mobile)</p>
            <p className="text-sm font-bold text-slate-900">Code maître seul</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Seul ce profil peut créer un compte gestionnaire, modifier ses autorisations ou révoquer son accès sur le site web.
            </p>
          </div>

          <div className="p-5 space-y-1">
            <p className="text-xs font-semibold text-[#8A6304]">Administration du site web</p>
            <p className="text-sm font-bold text-slate-900">Double vérification (principal / secondaire)</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Les comptes administrateurs principal et secondaire sur le site web suivent une double vérification adaptée à leur niveau d&apos;accès.
            </p>
          </div>
        </div>
      </section>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-base text-emerald-700 shrink-0">check_circle</span>
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer shrink-0"
            aria-label="Fermer la confirmation"
          >
            <span className="material-symbols-outlined text-base">close</span>
          </button>
        </div>
      )}

      {/* Connection / API Error Banner */}
      {(error || syncError) && (
        <div
          role="alert"
          className="px-4 py-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 text-xs"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0">
              <span className="material-symbols-outlined text-base text-rose-700 shrink-0 mt-0.5">
                error
              </span>
              <div className="space-y-1 min-w-0">
                <p className="font-bold">Liaison avec l&apos;espace Gestion (/gestion) interrompue</p>
                {error && <p className="text-rose-800 leading-relaxed">{error}</p>}
                {syncError && syncError !== error && (
                  <p className="text-rose-800 leading-relaxed">Synchronisation des décisions : {syncError}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="p-1 text-rose-700 hover:text-rose-950 cursor-pointer shrink-0"
              aria-label="Fermer le message d'erreur"
            >
              <span className="material-symbols-outlined text-base">close</span>
            </button>
          </div>
        </div>
      )}

      {/* Create Manager Form */}
      <form
        onSubmit={handleCreateManager}
        className="bg-white rounded-2xl border border-[#E6DEC8] overflow-hidden"
      >
        <div className="px-5 py-4 bg-[#FFFDF8] border-b border-[#EFE8D5] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-syne text-base font-bold text-slate-900">
              Créer un compte gestionnaire
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Connexion sur /gestion par e-mail + mot de passe · enregistré directement sur le site web.
            </p>
          </div>
          <span className="text-xs font-medium text-[#7A5403]">Rôle attribué : gestion</span>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1.5">
              <label htmlFor="gestion-mgr-email" className="text-xs font-semibold text-slate-800 block">
                Adresse e-mail *
              </label>
              <input
                id="gestion-mgr-email"
                type="email"
                required
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="gestionnaire@domaine.bf"
                className="w-full min-h-[42px] rounded-xl border border-[#DDD4BE] bg-[#FFFDF9] focus:bg-white focus:border-[#B8860B] focus:ring-2 focus:ring-[#D4AF37]/25 px-3.5 py-2.5 text-xs text-slate-900 outline-none transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="gestion-mgr-password" className="text-xs font-semibold text-slate-800 block">
                Mot de passe * (8 caractères min.)
              </label>
              <div className="relative">
                <input
                  id="gestion-mgr-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mot de passe sécurisé"
                  className="w-full min-h-[42px] rounded-xl border border-[#DDD4BE] bg-[#FFFDF9] focus:bg-white focus:border-[#B8860B] focus:ring-2 focus:ring-[#D4AF37]/25 pl-3.5 pr-10 py-2.5 text-xs text-slate-900 outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 cursor-pointer p-1"
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                >
                  <span className="material-symbols-outlined text-base">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="gestion-mgr-name" className="text-xs font-semibold text-slate-800 block">
                Nom complet (optionnel)
              </label>
              <input
                id="gestion-mgr-name"
                type="text"
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex : Responsable Paiements"
                className="w-full min-h-[42px] rounded-xl border border-[#DDD4BE] bg-[#FFFDF9] focus:bg-white focus:border-[#B8860B] focus:ring-2 focus:ring-[#D4AF37]/25 px-3.5 py-2.5 text-xs text-slate-900 outline-none transition-colors"
              />
            </div>
          </div>

          {/* Categorized Initial Permissions */}
          <div className="pt-4 border-t border-[#EFE8D5] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 tabular-nums">
                Permissions initiales ({initialPermissions.length}/{ALL_GESTION_PERMISSIONS.length})
              </span>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setInitialPermissions([...ALL_GESTION_PERMISSIONS])}
                  className="font-semibold text-[#8A6304] hover:underline cursor-pointer"
                >
                  Tout cocher
                </button>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => setInitialPermissions([])}
                  className="font-semibold text-slate-600 hover:underline cursor-pointer"
                >
                  Tout décocher
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {PERMISSION_CATEGORIES.map((category) => {
                const items = GESTION_PERMISSION_DEFINITIONS.filter((p) => p.category === category);
                return (
                  <div key={category} className="space-y-1">
                    <p className="text-xs font-semibold text-[#7A5403] pb-1.5 border-b border-[#EFE8D5]">
                      {GESTION_PERMISSION_CATEGORY_LABELS[category]}
                    </p>
                    <div className="divide-y divide-slate-100">
                      {items.map((perm) => {
                        const checked = initialPermissions.includes(perm.id);
                        return (
                          <label
                            key={perm.id}
                            className="flex items-start gap-2.5 py-2.5 text-xs cursor-pointer group"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleInitialPermission(perm.id)}
                              className="mt-0.5 w-4 h-4 accent-[#B8860B] cursor-pointer shrink-0"
                            />
                            <span className="space-y-0.5 min-w-0">
                              <span
                                className={`font-semibold block transition-colors ${
                                  checked ? 'text-slate-950' : 'text-slate-700 group-hover:text-slate-950'
                                }`}
                              >
                                {perm.label}
                              </span>
                              <span className="text-[11px] text-slate-500 block leading-snug">
                                {perm.description}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {formError && (
            <div role="alert" className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              {formError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFE8D5]">
            <p className="text-[11px] text-slate-500">
              Aucun droit d&apos;ajout, de publication ou de modification des produits n&apos;est accordé aux gestionnaires.
            </p>
            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2.5 min-h-[42px] rounded-xl admin-gold-cta text-[#3B2600] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8860B] disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-base">
                {creating ? 'hourglass_top' : 'person_add'}
              </span>
              <span>{creating ? 'Création…' : 'Créer le gestionnaire'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Existing Managers List with Individual Toggle Switches */}
      <section className="bg-white rounded-2xl border border-[#E6DEC8] overflow-hidden">
        <div className="px-5 py-4 bg-[#FFFDF8] border-b border-[#EFE8D5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-syne text-base font-bold text-slate-900 tabular-nums">
              Gestionnaires enregistrés ({managers.length})
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Chaque modification est appliquée directement sur le site web (/gestion).
            </p>
          </div>

          {managers.length > 0 && (
            <div className="relative w-full sm:w-64">
              <span className="material-symbols-outlined text-base text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                search
              </span>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher un gestionnaire…"
                aria-label="Rechercher un gestionnaire"
                className="w-full min-h-[38px] rounded-xl border border-[#DDD4BE] bg-white focus:border-[#B8860B] focus:ring-2 focus:ring-[#D4AF37]/25 pl-9 pr-3 py-2 text-xs text-slate-900 outline-none"
              />
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-5 space-y-3" aria-busy="true" aria-label="Chargement des gestionnaires">
            {[0, 1].map((idx) => (
              <div key={idx} className="h-24 rounded-xl bg-[#FBF7EC]/60 animate-pulse" />
            ))}
          </div>
        ) : managers.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-slate-800">
              {status?.configured
                ? 'Aucun compte gestionnaire actif'
                : 'Liaison sécurisée non configurée'}
            </p>
            <p className="text-xs text-slate-500">
              {status?.configured
                ? 'Utilisez le formulaire ci-dessus pour créer le premier compte gestionnaire.'
                : 'Vérifiez la configuration serveur du site web puis cliquez sur Actualiser.'}
            </p>
          </div>
        ) : filteredManagers.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            Aucun gestionnaire ne correspond à « {searchQuery} ».
          </div>
        ) : (
          <div className="divide-y divide-[#EFE8D5]">
            {filteredManagers.map((manager) => {
              const isAllBusy = togglingKey === `${manager.id}:__all__`;
              const isDeleting = deletingId === manager.id;
              return (
                <article key={manager.id} className="p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <h4 className="font-syne text-sm font-bold text-slate-900 truncate">
                        {manager.name || manager.email}
                      </h4>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                        <span className="truncate">{manager.email}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-medium text-[#7A5403]">Rôle : {manager.role || GESTION_ROLE}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="tabular-nums font-medium text-slate-700">
                          {manager.permissions.length}/{ALL_GESTION_PERMISSIONS.length} droits actifs
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={Boolean(togglingKey)}
                        onClick={() =>
                          void handleUpdatePermissions(
                            manager,
                            [...ALL_GESTION_PERMISSIONS],
                            `${manager.id}:__all__`
                          )
                        }
                        className="px-3 py-1.5 min-h-[36px] rounded-lg bg-[#FBF7EC] hover:bg-[#F5E8C3] border border-[#E5D29A] text-[#7A5403] text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        {isAllBusy ? 'Mise à jour…' : 'Tout activer'}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(togglingKey)}
                        onClick={() =>
                          void handleUpdatePermissions(manager, [], `${manager.id}:__all__`)
                        }
                        className="px-3 py-1.5 min-h-[36px] rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        Retirer tout
                      </button>

                      {confirmDeleteId === manager.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteManager(manager)}
                            className="px-3 py-1.5 min-h-[36px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            {isDeleting ? 'Révocation…' : 'Confirmer'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-3 py-1.5 min-h-[36px] rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(manager.id)}
                          className="px-3 py-1.5 min-h-[36px] rounded-lg bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Révoquer
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Individual Permission Toggles Grouped by Category */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 pt-2 border-t border-slate-100">
                    {PERMISSION_CATEGORIES.map((category) => {
                      const items = GESTION_PERMISSION_DEFINITIONS.filter((p) => p.category === category);
                      return (
                        <div key={category} className="space-y-1">
                          <p className="text-xs font-semibold text-[#7A5403] pb-1.5 border-b border-[#EFE8D5]">
                            {GESTION_PERMISSION_CATEGORY_LABELS[category]}
                          </p>
                          <div className="divide-y divide-slate-100">
                            {items.map((perm) => {
                              const enabled = manager.permissions.includes(perm.id);
                              const busy = togglingKey === `${manager.id}:${perm.id}` || isAllBusy;
                              return (
                                <div
                                  key={perm.id}
                                  className="flex items-center justify-between gap-3 py-2.5 min-h-[44px]"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-slate-900 truncate">
                                      {perm.label}
                                    </p>
                                    <p className="text-[11px] text-slate-500 truncate">
                                      {perm.description}
                                    </p>
                                  </div>

                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={enabled}
                                    aria-label={`${perm.label} pour ${manager.email}`}
                                    disabled={busy}
                                    onClick={() => {
                                      const next = enabled
                                        ? manager.permissions.filter((p) => p !== perm.id)
                                        : [...manager.permissions, perm.id];
                                      void handleUpdatePermissions(
                                        manager,
                                        next,
                                        `${manager.id}:${perm.id}`
                                      );
                                    }}
                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8860B] disabled:opacity-50 ${
                                      enabled ? 'bg-[#D4AF37]' : 'bg-slate-300'
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                        enabled ? 'translate-x-6' : 'translate-x-1'
                                      }`}
                                    />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Latest Synced Decisions from /gestion */}
      <section className="bg-white rounded-2xl border border-[#E6DEC8] overflow-hidden">
        <div className="px-5 py-4 bg-[#FFFDF8] border-b border-[#EFE8D5] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-syne text-base font-bold text-slate-900 tabular-nums">
              Décisions synchronisées depuis /gestion ({siteDecisions.length})
            </h3>
            <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
              {lastSyncedAt
                ? `Dernière actualisation : ${new Date(lastSyncedAt).toLocaleString('fr-FR')}`
                : 'Aucune actualisation effectuée pour le moment.'}
            </p>
          </div>
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void onSyncDecisions()}
            className="px-4 py-2 min-h-[38px] rounded-xl bg-white hover:bg-[#FBF7EC] border border-[#D9C796] text-[#5B3E02] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <span className={`material-symbols-outlined text-base ${isSyncing ? 'animate-spin' : ''}`}>
              sync
            </span>
            <span>{isSyncing ? 'Actualisation…' : 'Actualiser'}</span>
          </button>
        </div>

        {siteDecisions.length === 0 ? (
          <p className="text-xs text-slate-500 text-center px-5 py-8">
            Aucune décision traitée depuis /gestion à afficher pour l&apos;instant.
          </p>
        ) : (
          <div className="divide-y divide-[#EFE8D5] max-h-80 overflow-y-auto">
            {siteDecisions.slice(0, 25).map((dec) => (
              <div
                key={`${dec.entityType}-${dec.id}-${dec.decidedAt}`}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-[#FFFDF8] transition-colors"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono font-bold text-slate-900">
                      {dec.reference || dec.id}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-medium text-slate-700">
                      {getGestionDecisionEntityLabel(dec.entityType)}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-[#7A5403] font-medium">
                      Source : {dec.source || 'gestion_web'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Gestionnaire : <span className="text-slate-700 font-medium">{dec.decidedBy}</span>
                    {dec.decidedAt ? ` · ${new Date(dec.decidedAt).toLocaleString('fr-FR')}` : ''}
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                    /refus|reject|annul|cancel|denied/i.test(dec.status)
                      ? 'text-rose-700'
                      : /attente|pending|cours|processing/i.test(dec.status)
                        ? 'text-amber-800'
                        : 'text-emerald-800'
                  }`}
                >
                  {dec.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
