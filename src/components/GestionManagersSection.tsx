import React, { useCallback, useEffect, useState } from 'react';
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

  // Create manager form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [initialPermissions, setInitialPermissions] = useState<GestionPermission[]>([
    'view_investments',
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
        setError('Connexion sécurisée au site web non configurée côté serveur.');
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
          : 'Impossible de contacter l’API du site web (/gestion).'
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
          : 'Échec de la création du compte gestionnaire sur l’API du site.'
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
    // Immediate visual feedback while strictly confirming with the website API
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
      // Rollback strictly on API failure so local state never lies about site DB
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
      <div className="bg-white rounded-2xl border border-[#E6DEC8] p-5 text-xs text-slate-600">
        Seul l’administrateur principal peut gérer les comptes et permissions de l’espace Gestion (/gestion).
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Header Card with Quick Access to /gestion */}
      <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <img
            src="/pwa-192x192.png"
            alt="Logo officiel ELECTRO-MEN"
            className="w-12 h-12 rounded-xl border-2 border-[#D4AF37] bg-white object-cover shrink-0 shadow-2xs"
          />
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-syne text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                Gestionnaires &amp; Rôles (/gestion)
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${
                  status?.configured
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    status?.configured ? 'bg-emerald-600' : 'bg-amber-500'
                  }`}
                />
                <span>
                  {status?.configured
                    ? 'Site web connecté'
                    : 'Configuration serveur requise'}
                </span>
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Source de vérité unique : base de données du site web via les API Vercel (synchronisation directe).
            </p>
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
            className="px-3 py-2 rounded-xl bg-white hover:bg-[#FBF7EC] border border-[#E6DEC8] text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <span className={`material-symbols-outlined text-base ${loading || isSyncing ? 'animate-spin' : ''}`}>
              sync
            </span>
            <span>{loading || isSyncing ? 'Synchronisation…' : 'Actualiser'}</span>
          </button>

          <a
            href={gestionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl admin-gold-cta text-[#3B2600] text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base">open_in_new</span>
            <span>Ouvrir l&apos;espace Gestion (/gestion)</span>
          </a>
        </div>
      </div>

      {/* Business Restriction Notice: No Catalog Product Mutations */}
      <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#FBF7EC] border border-[#E5D29A] text-[#5B3E02] text-xs">
        <span className="material-symbols-outlined text-base text-[#8A6304] shrink-0 mt-0.5">
          shield
        </span>
        <p className="leading-relaxed">
          <strong>{RESTRICTED_GESTION_CATALOG_NOTICE}</strong> Seul l&apos;administrateur principal peut créer un gestionnaire, modifier ses droits ou révoquer son accès.
        </p>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold"
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-base text-emerald-700">check_circle</span>
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
            aria-label="Fermer la confirmation"
          >
            <span className="material-symbols-outlined text-base">close</span>
          </button>
        </div>
      )}

      {/* Explicit Connection / API Error Banner */}
      {(error || syncError) && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 text-xs space-y-1.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <span className="material-symbols-outlined text-base text-rose-700 shrink-0 mt-0.5">
                error
              </span>
              <div className="space-y-1">
                <p className="font-bold">Échec de connexion à l&apos;API du site web (/gestion)</p>
                {error && <p className="text-rose-800 leading-relaxed">{error}</p>}
                {syncError && syncError !== error && (
                  <p className="text-rose-800 leading-relaxed">Synchro décisions : {syncError}</p>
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
        className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
          <span className="w-8 h-8 rounded-lg bg-[#FBF7EC] border border-[#E5D29A] text-[#8A6304] flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-lg">person_add</span>
          </span>
          <div>
            <h3 className="font-syne text-sm font-bold text-slate-900">
              Créer un compte gestionnaire (rôle : gestion)
            </h3>
            <p className="text-[11px] text-slate-500">
              Le compte est créé directement dans la base de données du site web via son API Vercel.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label htmlFor="gestion-mgr-email" className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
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
              className="w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-[#B8860B] px-3 py-2.5 text-xs text-slate-900 outline-none"
            />
          </div>

          <div>
            <label htmlFor="gestion-mgr-password" className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
              Mot de passe * (min. 8 caractères)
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
                className="w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-[#B8860B] pl-3 pr-10 py-2.5 text-xs text-slate-900 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 cursor-pointer"
                aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              >
                <span className="material-symbols-outlined text-base">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="gestion-mgr-name" className="text-[11px] font-bold uppercase text-slate-700 block mb-1">
              Nom complet (optionnel)
            </label>
            <input
              id="gestion-mgr-name"
              type="text"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex : Responsable Commandes"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-[#B8860B] px-3 py-2.5 text-xs text-slate-900 outline-none"
            />
          </div>
        </div>

        {/* Initial Permissions */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase text-slate-700">
              Permissions initiales attribuées
            </span>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setInitialPermissions([...ALL_GESTION_PERMISSIONS])}
                className="font-semibold text-[#8A6304] hover:underline cursor-pointer"
              >
                Tout cocher
              </button>
              <span className="text-slate-300">·</span>
              <button
                type="button"
                onClick={() => setInitialPermissions([])}
                className="font-semibold text-slate-600 hover:underline cursor-pointer"
              >
                Tout décocher
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {PERMISSION_CATEGORIES.map((category) => {
              const items = GESTION_PERMISSION_DEFINITIONS.filter((p) => p.category === category);
              return (
                <div key={category} className="space-y-1.5">
                  <p className="text-[11px] font-bold text-[#7A5403] uppercase tracking-wide">
                    {GESTION_PERMISSION_CATEGORY_LABELS[category]}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {items.map((perm) => {
                      const checked = initialPermissions.includes(perm.id);
                      return (
                        <label
                          key={perm.id}
                          className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'bg-[#FBF7EC] border-[#D4AF37]'
                              : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleInitialPermission(perm.id)}
                            className="mt-0.5 accent-[#B8860B] cursor-pointer"
                          />
                          <span className="space-y-0.5 min-w-0">
                            <span className="font-bold text-slate-900 block">{perm.label}</span>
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
          <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
            {formError}
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={creating}
            className="px-4 py-2.5 rounded-xl admin-gold-cta text-[#3B2600] text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-base">
              {creating ? 'hourglass_top' : 'person_add'}
            </span>
            <span>{creating ? 'Création sur le site…' : 'Créer le gestionnaire'}</span>
          </button>
        </div>
      </form>

      {/* Existing Managers List with Individual Toggle Switches */}
      <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-syne text-sm font-bold text-slate-900 tabular-nums">
              Gestionnaires existants ({managers.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Activez ou retirez chaque permission individuellement — synchronisation directe vers le site web (/gestion).
            </p>
          </div>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Chargement des gestionnaires depuis l&apos;API du site web…
          </div>
        ) : managers.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            {status?.configured
              ? 'Aucun compte gestionnaire trouvé sur le site web pour le moment.'
              : 'Connexion sécurisée au site web non configurée côté serveur.'}
          </div>
        ) : (
          <div className="space-y-3">
            {managers.map((manager) => {
              const isAllBusy = togglingKey === `${manager.id}:__all__`;
              const isDeleting = deletingId === manager.id;
              return (
                <div
                  key={manager.id}
                  className="rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#EFE8D5] pb-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm truncate">
                          {manager.name || manager.email}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-[10px] font-bold font-mono uppercase">
                          {manager.role || GESTION_ROLE}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {manager.permissions.length}/{ALL_GESTION_PERMISSIONS.length} droits actifs
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">{manager.email}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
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
                        className="px-2.5 py-1 rounded-lg bg-[#FBF7EC] hover:bg-[#F5E8C3] border border-[#E5D29A] text-[#7A5403] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {isAllBusy ? 'Mise à jour…' : 'Tout activer'}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(togglingKey)}
                        onClick={() =>
                          void handleUpdatePermissions(manager, [], `${manager.id}:__all__`)
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Retirer tout
                      </button>

                      {confirmDeleteId === manager.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteManager(manager)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {isDeleting ? 'Révocation…' : 'Confirmer'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(manager.id)}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Révoquer
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Individual Permission Toggles Grouped by Category */}
                  <div className="space-y-3">
                    {PERMISSION_CATEGORIES.map((category) => {
                      const items = GESTION_PERMISSION_DEFINITIONS.filter((p) => p.category === category);
                      return (
                        <div key={category} className="space-y-1.5">
                          <p className="text-[10px] font-bold text-[#7A5403] uppercase tracking-wide">
                            {GESTION_PERMISSION_CATEGORY_LABELS[category]}
                          </p>
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                            {items.map((perm) => {
                              const enabled = manager.permissions.includes(perm.id);
                              const busy = togglingKey === `${manager.id}:${perm.id}` || isAllBusy;
                              return (
                                <div
                                  key={perm.id}
                                  className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border transition-colors ${
                                    enabled
                                      ? 'bg-white border-[#D4AF37]'
                                      : 'bg-slate-50 border-slate-200'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900 truncate">{perm.label}</p>
                                    <p className="text-[10px] text-slate-500 truncate">{perm.description}</p>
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
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Latest Synced Decisions from /gestion */}
      <div className="bg-white rounded-2xl border border-[#E6DEC8] shadow-2xs p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <h3 className="font-syne text-sm font-bold text-slate-900 tabular-nums">
              Dernières décisions synchronisées depuis /gestion ({siteDecisions.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              {lastSyncedAt
                ? `Dernière synchronisation : ${new Date(lastSyncedAt).toLocaleString('fr-FR')}`
                : 'Aucune synchronisation effectuée pour le moment.'}
            </p>
          </div>
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void onSyncDecisions()}
            className="px-3 py-1.5 rounded-lg bg-[#FBF7EC] hover:bg-[#F5E8C3] border border-[#E5D29A] text-[#7A5403] text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {isSyncing ? 'Synchronisation…' : 'Actualiser'}
          </button>
        </div>

        {siteDecisions.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">
            Aucune décision traitée depuis /gestion à afficher pour l&apos;instant.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {siteDecisions.slice(0, 25).map((dec) => (
              <div
                key={`${dec.entityType}-${dec.id}-${dec.decidedAt}`}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-bold text-slate-900">
                      {dec.reference || dec.id}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-[10px] font-bold font-mono">
                      source : {dec.source || 'gestion_web'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                      {getGestionDecisionEntityLabel(dec.entityType)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Gestionnaire : <strong>{dec.decidedBy}</strong>
                    {dec.decidedAt ? ` · ${new Date(dec.decidedAt).toLocaleString('fr-FR')}` : ''}
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                  {dec.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
