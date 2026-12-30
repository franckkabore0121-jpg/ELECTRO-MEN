import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApiDelete, adminApiFetch } from '../utils/adminApi.ts';
import { AccountRoleCard } from './shared/AccountRoleCard.tsx';
import {
  ALL_GESTION_PERMISSIONS,
  GESTION_PERMISSION_CATEGORY_LABELS,
  GESTION_PERMISSION_DEFINITIONS,
  GESTION_ROLE,
  buildGestionUrl,
  getGestionDecisionEntityLabel,
  isGestionFinanceAuditDecision,
  type GestionPermission,
  type GestionPermissionCategory,
  type SiteGestionDecision,
  type SiteGestionManager,
  type SiteGestionStatus
} from '../utils/gestionSync.ts';

const PERMISSION_CATEGORIES: GestionPermissionCategory[] = [
  'acces',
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
    'access_gestion',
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
    loading: { label: 'Vérification…', icon: 'sync', textClass: 'text-amber-800' },
    connected: { label: 'Connecté', icon: 'check_circle', textClass: 'text-emerald-800' },
    error: { label: 'Erreur API', icon: 'error', textClass: 'text-rose-700' },
    unconfigured: { label: 'Non configuré', icon: 'settings', textClass: 'text-amber-900' }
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
        setError('Connexion API non configurée côté serveur.');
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
          : 'Connexion API impossible. Réessayez.'
      );
    } finally {
      setLoading(false);
    }
  }, [onStatusLoaded]);

  useEffect(() => {
    if (!isPrincipal) {
      setLoading(false);
      return;
    }
    void loadManagers();

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void loadManagers();
        void onSyncDecisions();
      }
    };
    window.addEventListener('focus', handleResume);
    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    return () => {
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [isPrincipal, loadManagers, onSyncDecisions]);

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
      setFormError('E-mail invalide.');
      return;
    }
    if (password.length < 8) {
      setFormError('Mot de passe : 8 caractères minimum.');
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
      setFeedback(`Gestionnaire créé : ${cleanEmail}`);
      setError(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Échec de création. Réessayez.'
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
      setFeedback(`Droits mis à jour : ${manager.email}`);
    } catch (err) {
      setManagers((prev) =>
        prev.map((item) =>
          item.id === manager.id ? { ...item, permissions: previousPermissions } : item
        )
      );
      setError(
        err instanceof Error ? err.message : 'Échec de mise à jour des droits.'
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
      await adminApiDelete<{ success: boolean; message?: string }>(
        `/api/admin/site-gestion/managers/${encodeURIComponent(manager.id)}`
      );
      setManagers((prev) => prev.filter((item) => item.id !== manager.id));
      setConfirmDeleteId(null);
      setFeedback(`Accès révoqué : ${manager.email}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Échec de révocation.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  if (!isPrincipal) {
    return (
      <section className="bg-white rounded-2xl border border-[#E6DEC8] p-5 text-xs font-semibold text-slate-700">
        Accès réservé à l&apos;administrateur principal.
      </section>
    );
  }

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Header & Counters */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            {logoFailed ? (
              <div
                aria-hidden="true"
                className="w-11 h-11 rounded-xl border border-slate-200 bg-slate-900 text-[#F2CE5E] flex items-center justify-center font-syne font-bold text-sm shrink-0"
              >
                EM
              </div>
            ) : (
              <img
                src="/pwa-192x192.png"
                alt="ELECTRO-MEN"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-11 h-11 rounded-xl border border-slate-200 bg-white object-cover shrink-0"
              />
            )}

            <div className="min-w-0 space-y-0.5">
              <h2 className="font-syne text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
                Gestionnaires &amp; Rôles
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className={`inline-flex items-center gap-1 font-semibold ${connectionMeta.textClass}`}>
                  <span
                    className={`material-symbols-outlined text-[14px] ${
                      connectionState === 'loading' ? 'animate-spin' : ''
                    }`}
                  >
                    {connectionMeta.icon}
                  </span>
                  <span>{connectionMeta.label}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono text-[11px] text-slate-500">{siteHostname}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading || isSyncing}
              onClick={() => {
                void loadManagers();
                void onSyncDecisions();
              }}
              className="px-4 py-2 min-h-[38px] rounded-xl bg-white hover:bg-[#FBF7EC] border border-[#D9C796] text-[#5B3E02] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <span className={`material-symbols-outlined text-base ${loading || isSyncing ? 'animate-spin' : ''}`}>
                sync
              </span>
              <span>Actualiser</span>
            </button>

            <a
              href={gestionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 min-h-[38px] rounded-xl admin-gold-cta text-[#3B2600] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-base">open_in_new</span>
              <span>/gestion</span>
            </a>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="px-5 py-3">
            <p className="text-[11px] text-slate-500">Gestionnaires</p>
            <p className="font-syne text-lg font-bold text-slate-900 tabular-nums">
              {loading && !managers.length ? '—' : managers.length}
            </p>
          </div>
          <div className="px-5 py-3 border-l border-[#EFE8D5] lg:border-l-0">
            <p className="text-[11px] text-slate-500">Droits actifs</p>
            <p className="font-syne text-lg font-bold text-slate-900 tabular-nums">
              {totalActiveRights}
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="text-[11px] text-slate-500">Décisions</p>
            <p className="font-syne text-lg font-bold text-slate-900 tabular-nums">
              {siteDecisions.length}
            </p>
          </div>
          <div className="px-5 py-3 border-l border-[#EFE8D5] lg:border-l-0">
            <p className="text-[11px] text-slate-500">Catalogue</p>
            <p className="text-sm font-semibold text-[#7A5403] mt-0.5">
              Lecture seule
            </p>
          </div>
        </div>
      </section>

      {/* Feedback */}
      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-0.5 text-emerald-700 hover:text-emerald-950 cursor-pointer"
            aria-label="Fermer"
          >
            <span className="material-symbols-outlined text-base">close</span>
          </button>
        </div>
      )}

      {/* Short Actionable API Error */}
      {(error || syncError) && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs"
        >
          <div className="flex items-start gap-2 min-w-0">
            <span className="material-symbols-outlined text-base text-rose-700 shrink-0 mt-0.5">
              error
            </span>
            <p className="font-semibold leading-snug">{error || syncError}</p>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-0.5 text-rose-700 hover:text-rose-950 cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <span className="material-symbols-outlined text-base">close</span>
          </button>
        </div>
      )}

      {/* Create Manager Form */}
      <form
        onSubmit={handleCreateManager}
        className="bg-white rounded-2xl border border-[#E6DEC8] overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[#FFFDF8] border-b border-[#EFE8D5] flex items-center justify-between gap-2">
          <h3 className="font-syne text-sm font-bold text-slate-900">
            Nouveau gestionnaire
          </h3>
          <span className="text-[11px] font-medium text-[#7A5403]">E-mail + mot de passe</span>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <input
              id="gestion-mgr-email"
              type="email"
              required
              autoComplete="off"
              aria-label="Adresse e-mail"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="E-mail *"
              className="w-full min-h-[42px] rounded-xl border border-[#DDD4BE] bg-[#FFFDF9] focus:bg-white focus:border-[#B8860B] px-3.5 py-2 text-xs text-slate-900 outline-none"
            />

            <div className="relative">
              <input
                id="gestion-mgr-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                aria-label="Mot de passe"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mot de passe * (8+ car.)"
                className="w-full min-h-[42px] rounded-xl border border-[#DDD4BE] bg-[#FFFDF9] focus:bg-white focus:border-[#B8860B] pl-3.5 pr-10 py-2 text-xs text-slate-900 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 cursor-pointer p-1"
                aria-label={showPassword ? 'Masquer' : 'Afficher'}
              >
                <span className="material-symbols-outlined text-base">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>

            <input
              id="gestion-mgr-name"
              type="text"
              maxLength={100}
              aria-label="Nom complet"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nom (optionnel)"
              className="w-full min-h-[42px] rounded-xl border border-[#DDD4BE] bg-[#FFFDF9] focus:bg-white focus:border-[#B8860B] px-3.5 py-2 text-xs text-slate-900 outline-none"
            />
          </div>

          <div className="pt-3 border-t border-[#EFE8D5] space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800 tabular-nums">
                Permissions ({initialPermissions.length}/{ALL_GESTION_PERMISSIONS.length})
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setInitialPermissions([...ALL_GESTION_PERMISSIONS])}
                  className="font-semibold text-[#8A6304] hover:underline cursor-pointer"
                >
                  Tout
                </button>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => setInitialPermissions([])}
                  className="font-semibold text-slate-600 hover:underline cursor-pointer"
                >
                  Aucun
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {PERMISSION_CATEGORIES.map((category) => {
                const items = GESTION_PERMISSION_DEFINITIONS.filter((p) => p.category === category);
                return (
                  <div key={category} className="space-y-1">
                    <p className="text-[11px] font-semibold text-slate-700 pb-1 border-b border-slate-200">
                      {GESTION_PERMISSION_CATEGORY_LABELS[category]}
                    </p>
                    <div className="divide-y divide-slate-100">
                      {items.map((perm) => {
                        const checked = initialPermissions.includes(perm.id);
                        return (
                          <label
                            key={perm.id}
                            className="flex items-center gap-2.5 py-2 text-xs cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleInitialPermission(perm.id)}
                              className="w-4 h-4 accent-[#B8860B] cursor-pointer shrink-0"
                            />
                            <span className={checked ? 'font-semibold text-slate-950' : 'text-slate-700'}>
                              {perm.label}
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
            <div role="alert" className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              {formError}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2.5 min-h-[40px] rounded-xl admin-gold-cta text-[#3B2600] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-base">
                {creating ? 'hourglass_top' : 'person_add'}
              </span>
              <span>{creating ? 'Création…' : 'Créer le gestionnaire'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Managers List */}
      <section className="bg-white rounded-2xl border border-[#E6DEC8] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#FFFDF8] border-b border-[#EFE8D5] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <h3 className="font-syne text-sm font-bold text-slate-900 tabular-nums">
            Gestionnaires ({managers.length})
          </h3>

          {managers.length > 0 && (
            <div className="relative w-full sm:w-56">
              <span className="material-symbols-outlined text-base text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                search
              </span>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher…"
                aria-label="Rechercher un gestionnaire"
                className="w-full min-h-[36px] rounded-xl border border-[#DDD4BE] bg-white focus:border-[#B8860B] pl-9 pr-3 py-1.5 text-xs text-slate-900 outline-none"
              />
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-5 space-y-3" aria-busy="true">
            {[0, 1].map((idx) => (
              <div key={idx} className="h-20 rounded-xl bg-[#FBF7EC]/60 animate-pulse" />
            ))}
          </div>
        ) : filteredManagers.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">
            {managers.length === 0 ? 'Aucun gestionnaire.' : 'Aucun résultat.'}
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredManagers.map((manager) => {
              const isAllBusy = togglingKey === `${manager.id}:__all__`;
              const isDeleting = deletingId === manager.id;
              return (
                <AccountRoleCard
                  key={manager.id}
                  name={manager.name || manager.email}
                  email={manager.email}
                  roleLabel={manager.role || GESTION_ROLE}
                  roleVariant="gestion"
                  permissionsCount={manager.permissions.length}
                  permissionsTotal={ALL_GESTION_PERMISSIONS.length}
                  metadata={[
                    manager.permissions.includes('view_gestion_audit')
                      ? 'Audit gestion & financement'
                      : null,
                    manager.permissions.includes('view_investor_accounts')
                      ? 'Comptes investisseurs'
                      : null
                  ]}
                  actions={
                    <>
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
                        className="px-3 py-1.5 min-h-[34px] rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        Tout
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(togglingKey)}
                        onClick={() =>
                          void handleUpdatePermissions(manager, [], `${manager.id}:__all__`)
                        }
                        className="px-3 py-1.5 min-h-[34px] rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        Aucun
                      </button>

                      {confirmDeleteId === manager.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteManager(manager)}
                            className="px-3 py-1.5 min-h-[34px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            {isDeleting ? '…' : 'Confirmer'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-3 py-1.5 min-h-[34px] rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(manager.id)}
                          className="px-3 py-1.5 min-h-[34px] rounded-lg bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Révoquer
                        </button>
                      )}
                    </>
                  }
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 pt-3 border-t border-slate-100">
                    {PERMISSION_CATEGORIES.map((category) => {
                      const items = GESTION_PERMISSION_DEFINITIONS.filter((p) => p.category === category);
                      return (
                        <div key={category} className="space-y-0.5">
                          <p className="text-[11px] font-semibold text-slate-700 pb-1 border-b border-slate-200">
                            {GESTION_PERMISSION_CATEGORY_LABELS[category]}
                          </p>
                          <div className="divide-y divide-slate-100">
                            {items.map((perm) => {
                              const enabled = manager.permissions.includes(perm.id);
                              const busy = togglingKey === `${manager.id}:${perm.id}` || isAllBusy;
                              return (
                                <div
                                  key={perm.id}
                                  className="flex items-center justify-between gap-3 py-2 min-h-[40px]"
                                >
                                  <span className="text-xs font-medium text-slate-900 truncate">
                                    {perm.label}
                                  </span>

                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={enabled}
                                    aria-label={`${perm.label} — ${manager.email}`}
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
                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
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
                </AccountRoleCard>
              );
            })}
          </div>
        )}
      </section>

      {/* Scoped Audit: Gestion & Financement uniquement */}
      {(() => {
        const scopedDecisions = siteDecisions.filter(isGestionFinanceAuditDecision);
        return (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2">
                <h3 className="font-syne text-sm font-bold text-slate-900 tabular-nums">
                  Audit gestion &amp; financement ({scopedDecisions.length})
                </h3>
                {lastSyncedAt && (
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    · {new Date(lastSyncedAt).toLocaleString('fr-FR')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                  Périmètre /gestion
                </span>
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => void onSyncDecisions()}
                  className="px-3 py-1.5 min-h-[34px] rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <span className={`material-symbols-outlined text-base ${isSyncing ? 'animate-spin' : ''}`}>
                    sync
                  </span>
                  <span>Actualiser</span>
                </button>
              </div>
            </div>

            {scopedDecisions.length === 0 ? (
              <p className="text-xs text-slate-500 text-center px-5 py-6">
                Aucune opération gestion &amp; financement enregistrée.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {scopedDecisions.slice(0, 30).map((dec) => (
                  <div
                    key={`${dec.entityType}-${dec.id}-${dec.decidedAt}`}
                    className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50/70"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 min-w-0">
                      <span className="font-mono font-bold text-slate-900">
                        {dec.reference || dec.id}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-700 font-medium">{getGestionDecisionEntityLabel(dec.entityType)}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-500">{dec.decidedBy}</span>
                    </div>
                    <span
                      className={`font-semibold whitespace-nowrap shrink-0 ${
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
        );
      })()}
    </div>
  );
};
