import React from 'react';

interface ContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  investorData?: {
    name: string;
    email?: string;
    phone: string;
    shares: number;
    total: number;
    id: string;
    operationTitle?: string;
    yieldLabel?: string;
    clauseDigest?: string;
  };
}

export const ContractModal: React.FC<ContractModalProps> = ({
  isOpen,
  onClose,
  investorData
}) => {
  if (!isOpen) return null;

  const hasInvestorData = Boolean(investorData && (investorData.id || investorData.name || investorData.email));
  const safeName = investorData?.name?.trim() || 'Non renseigné';
  const safeId = investorData?.id?.trim() || 'Non attribué';
  const safePhone = investorData?.phone?.trim() || 'Non renseigné';
  const safeEmail = investorData?.email?.trim() || '';
  const safeShares = typeof investorData?.shares === 'number' && Number.isFinite(investorData.shares) ? Math.max(0, investorData.shares) : 0;
  const safeTotal = typeof investorData?.total === 'number' && Number.isFinite(investorData.total) ? Math.max(0, investorData.total) : 0;
  const operationTitle = investorData?.operationTitle?.trim() || 'Participation commerciale par cycles ELECTRO-MEN';
  const indicativeYield = investorData?.yieldLabel?.trim();
  const realDigest = investorData?.clauseDigest?.trim();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-center text-amber-700">
              <span className="material-symbols-outlined text-[20px]">gavel</span>
            </div>
            <div>
              <h3 className="font-syne text-[15px] font-bold text-slate-900">
                Synthèse de Participation &amp; Règles d&apos;Investissement
              </h3>
              <span className="text-[11px] text-cyan-800 font-medium">
                ELECTRO-MEN • Note officielle de référence (11 pages, ~178 Ko)
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-slate-100 text-slate-500 hover:text-slate-900 flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </div>

        {/* Contract Text */}
        <div className="p-5 overflow-y-auto no-scrollbar space-y-4 text-xs text-slate-600 leading-relaxed bg-white">
          {!hasInvestorData ? (
            <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 text-amber-900 text-xs font-medium">
              Aucune donnée de souscription active n&apos;est chargée. Connectez-vous à votre compte investisseur pour afficher votre récapitulatif personnel.
            </div>
          ) : (
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5 shadow-sm">
              <div className="flex justify-between items-center text-[12px] pb-1.5 border-b border-slate-200 gap-2">
                <span className="text-slate-700 font-bold">Identifiant Investisseur :</span>
                <span className="font-mono text-[11px] text-amber-800 font-bold bg-amber-100 px-2 py-0.5 rounded break-all">
                  {safeId}
                </span>
              </div>
              <div className="flex justify-between items-center text-[11px]">
                <span className="text-slate-500">Souscripteur :</span>
                <span className="text-slate-900 font-bold">{safeName}</span>
              </div>
              <div className="flex justify-between items-center text-[11px]">
                <span className="text-slate-500">Contact WhatsApp :</span>
                <span className="text-cyan-700 font-medium">{safePhone}</span>
              </div>
              {safeEmail && (
                <div className="flex justify-between items-center text-[11px]">
                  <span className="text-slate-500">E-mail :</span>
                  <span className="text-cyan-700 font-mono font-medium">{safeEmail}</span>
                </div>
              )}
              <div className="flex justify-between items-center text-[11px]">
                <span className="text-slate-500">Opération concernée :</span>
                <span className="text-slate-900 font-semibold text-right">{operationTitle}</span>
              </div>
              <div className="flex justify-between items-center text-[12px] pt-1.5 border-t border-slate-200">
                <span className="text-slate-700 font-bold">Parts enregistrées :</span>
                <span className="text-amber-800 font-bold font-syne text-[14px]">
                  {safeShares} part(s) ({safeTotal.toLocaleString('fr-FR')} FCFA)
                </span>
              </div>
            </div>
          )}

          <div className="space-y-1 text-[12px]">
            <h4 className="font-syne text-[14px] text-amber-900 font-bold">
              Article 1 : Nature de la Participation
            </h4>
            <p className="text-slate-600">
              La participation dans la boutique ELECTRO-MEN constitue un investissement dans une activité
              commerciale organisée par cycles de marchandises, et non un prêt. Les règles complètes sont
              définies dans la note officielle signée le 20 août 2026 à Bobo-Dioulasso (11 pages).
            </p>
          </div>

          <div className="space-y-1 text-[12px]">
            <h4 className="font-syne text-[14px] text-amber-900 font-bold">
              Article 2 : Bénéfices, Pertes &amp; Absence de Garantie
            </h4>
            <p className="text-slate-600">
              Les résultats dépendent exclusivement des ventes réelles, du coût des marchandises et des
              dépenses du cycle. Il n&apos;existe <strong>aucune garantie de bénéfice</strong>,{' '}
              <strong>aucun rendement fixe garanti</strong> et{' '}
              <strong>aucune garantie absolue de récupération du capital</strong>. En cas de perte, celle-ci
              est répartie proportionnellement aux parts détenues, sans obligation d&apos;apport supplémentaire.
              {indicativeYield && (
                <>
                  {' '}À titre purement indicatif et non contractuel, l&apos;opération affiche un objectif
                  configurable de <strong>{indicativeYield}</strong>.
                </>
              )}
            </p>
          </div>

          <div className="space-y-1 text-[12px]">
            <h4 className="font-syne text-[14px] text-amber-900 font-bold">
              Article 3 : Retraits &amp; Disponibilité de Trésorerie
            </h4>
            <p className="text-slate-600">
              Conformément à l&apos;article 15 de la note officielle, un investisseur peut demander la
              récupération de sa participation lorsque les ventes couvrent le montant investi (de préférence
              en fin de cycle). Tout retrait reste soumis à la <strong>trésorerie disponible</strong> et à la
              situation réelle de l&apos;activité, sans garantie de rachat au pair.
            </p>
          </div>

          <div className="p-3.5 bg-cyan-50/50 rounded-xl border border-cyan-200 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] text-cyan-900 block font-bold">
                EMPREINTE DE LA CLAUSE SERVEUR (SHA-256)
              </span>
              <span className="text-[10px] font-mono text-slate-600 break-all">
                {realDigest || 'Aucune empreinte de clause serveur attachée à cette vue.'}
              </span>
            </div>
            <span className={`material-symbols-outlined text-2xl shrink-0 ${realDigest ? 'text-cyan-600' : 'text-slate-400'}`}>
              {realDigest ? 'verified' : 'info'}
            </span>
          </div>

          <div className="flex items-center justify-between text-[11px] pt-1">
            <span className="text-slate-500">Document de référence officiel :</span>
            <a
              href="/assets/aistudio/Note_Regle_f4d3053f.pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-700 font-bold hover:underline"
            >
              Note de Règles (11 pages • ~178 Ko)
            </a>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-slate-100 bg-white flex gap-2">
          <button
            onClick={() => window.print()}
            className="flex-1 py-2.5 rounded-xl btn-gold-prestige font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
          >
            <span className="material-symbols-outlined text-sm">print</span>
            <span>Imprimer / Sauvegarder (PDF)</span>
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};
