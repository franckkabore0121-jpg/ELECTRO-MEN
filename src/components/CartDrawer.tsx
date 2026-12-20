import React, { useState, useEffect } from 'react';
import {
  CartItem,
  WHATSAPP_CONTACTS,
  DeliveryZone,
  DELIVERY_ZONES
} from '../data/mockData.ts';
import { formatProductTitle, getRealProductRef } from '../utils/productFormat.ts';
import { ProductImage } from './ProductImage.tsx';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  activeCatalog?: 'electronique' | 'electrotechnique' | 'informatique' | 'global';
  onUpdateQuantity: (id: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onClearCart: () => void;
  clientDefaultName?: string;
  clientDefaultPhone?: string;
  clientDefaultEmail?: string;
  deliveryZones?: DeliveryZone[];
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  items,
  activeCatalog = 'electronique',
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  clientDefaultName = '',
  clientDefaultPhone = '',
  clientDefaultEmail = '',
  deliveryZones: _deliveryZones = DELIVERY_ZONES
}) => {
  const [deliveryAddressInput, setDeliveryAddressInput] = useState('');

  const [isOrdered, setIsOrdered] = useState(false);

  // Client Details
  const [customerName, setCustomerName] = useState(clientDefaultName || 'Franck Kaboré');
  const [customerPhone, setCustomerPhone] = useState(clientDefaultPhone || '65 48 47 38');
  const [customerEmail, setCustomerEmail] = useState(clientDefaultEmail || '');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (clientDefaultName) setCustomerName(clientDefaultName);
    if (clientDefaultPhone) {
      setCustomerPhone(clientDefaultPhone.replace('+226', '').trim());
    }
    if (clientDefaultEmail) {
      setCustomerEmail(clientDefaultEmail);
    }
  }, [clientDefaultName, clientDefaultPhone, clientDefaultEmail]);

  if (!isOpen) return null;

  const safeItems = Array.isArray(items) ? items : [];

  // Déterminer la boutique majoritaire selon le nombre total d'articles/composants dans le panier
  // (départage par nombre de références, sous-total puis rayon actif)
  const domainTotals: Record<
    'electronique' | 'electrotechnique' | 'informatique',
    { qty: number; lines: number; subtotal: number }
  > = {
    electronique: { qty: 0, lines: 0, subtotal: 0 },
    electrotechnique: { qty: 0, lines: 0, subtotal: 0 },
    informatique: { qty: 0, lines: 0, subtotal: 0 }
  };
  for (const it of safeItems) {
    if (!it?.product) continue;
    const dom = it.product.domain;
    if (dom === 'electronique' || dom === 'electrotechnique' || dom === 'informatique') {
      const qty = Math.max(0, Number(it.quantity) || 0);
      domainTotals[dom].qty += qty;
      domainTotals[dom].lines += 1;
      domainTotals[dom].subtotal += Math.max(0, (Number(it.product.price) || 0) * qty);
    }
  }
  const activeBoutiqueFallback: 'electronique' | 'electrotechnique' | 'informatique' =
    activeCatalog === 'informatique' || activeCatalog === 'electrotechnique' || activeCatalog === 'electronique'
      ? activeCatalog
      : 'electronique';

  const rankedDomains = (['electronique', 'electrotechnique', 'informatique'] as const)
    .filter((d) => domainTotals[d].qty > 0)
    .sort((a, b) => {
      if (domainTotals[b].qty !== domainTotals[a].qty) {
        return domainTotals[b].qty - domainTotals[a].qty;
      }
      if (domainTotals[b].lines !== domainTotals[a].lines) {
        return domainTotals[b].lines - domainTotals[a].lines;
      }
      if (domainTotals[b].subtotal !== domainTotals[a].subtotal) {
        return domainTotals[b].subtotal - domainTotals[a].subtotal;
      }
      if (a === activeBoutiqueFallback) return -1;
      if (b === activeBoutiqueFallback) return 1;
      return 0;
    });

  const targetDepartment: 'informatique' | 'electrotechnique' | 'electronique' =
    rankedDomains[0] || activeBoutiqueFallback;
  const hasMultipleBoutiques = rankedDomains.length > 1;
  const totalComponentsCount = safeItems.reduce((acc, it) => acc + Math.max(0, Number(it?.quantity) || 0), 0);
  const boutiqueShortLabel: Record<'electronique' | 'electrotechnique' | 'informatique', string> = {
    electronique: 'Électronique',
    electrotechnique: 'Électrotechnique',
    informatique: 'Informatique'
  };

  const destinationContact = WHATSAPP_CONTACTS[targetDepartment];
  const cleanDestNumber = destinationContact.number.replace('+', '').trim();

  // Calculate pricing
  const subtotal = safeItems.reduce(
    (acc, it) => acc + Math.max(0, Number(it?.product?.price) || 0) * Math.max(0, Number(it?.quantity) || 0),
    0
  );

  const handleWhatsAppCheckout = () => {
    setFormError(null);
    if (!customerName.trim()) {
      setFormError('Veuillez renseigner votre Nom complet pour lancer la commande.');
      return;
    }
    if (!customerPhone.trim()) {
      setFormError('Veuillez renseigner votre Numéro WhatsApp pour être contacté.');
      return;
    }

    const domainLabel =
      targetDepartment === 'informatique'
        ? 'BOUTIQUE ÉQUIPEMENTS INFORMATIQUES (56 28 35 26)'
        : targetDepartment === 'electrotechnique'
        ? 'BOUTIQUE ÉLECTROTECHNIQUE & PUISSANCE'
        : 'BOUTIQUE COMPOSANTS ÉLECTRONIQUES';

    let orderText = `*NOUVELLE COMMANDE ELECTRO-MEN*\n`;
    orderText += `*Rayon :* ${domainLabel}\n`;
    orderText += `*Service destinataire :* ${destinationContact.service} (${destinationContact.display})\n\n`;
    orderText += `*COORDONNÉES CLIENT :*\n`;
    orderText += `• Nom du Client : ${customerName.trim()}\n`;
    orderText += `• WhatsApp Client : +226 ${customerPhone.trim()}\n`;
    orderText += `• Adresse / Ville de livraison : ${deliveryAddressInput.trim() || 'À préciser avec le vendeur'}\n\n`;

    orderText += `*ARTICLES SÉLECTIONNÉS :*\n`;
    safeItems.forEach((it, idx) => {
      if (!it?.product) return;
      const unitPrice = Number(it.product.price) || 0;
      const qty = Math.max(1, Number(it.quantity) || 1);
      const itemRef = getRealProductRef(it.product.ref);
      orderText += `${idx + 1}. ${formatProductTitle(it.product.name)}${itemRef ? ` (Réf: ${itemRef})` : ''}\n   Qté: ${qty} × ${unitPrice.toLocaleString('fr-FR')} F = ${(unitPrice * qty).toLocaleString('fr-FR')} FCFA\n`;
    });

    orderText += `\n*RÉCAPITULATIF FINANCIER :*\n`;
    orderText += `• Sous-total articles : ${subtotal.toLocaleString('fr-FR')} FCFA\n`;
    orderText += `• Frais de livraison : À négocier directement avec le vendeur\n\n`;
    orderText += `Bonjour ${destinationContact.service}, je souhaite valider cette commande et convenir avec vous des modalités de livraison et de règlement. Merci !`;

    const cleanEmail = customerEmail.trim().toLowerCase();
    const formattedPhone = customerPhone.trim().startsWith('+')
      ? customerPhone.trim()
      : `+226 ${customerPhone.trim()}`;

    void fetch('/api/cart-orders', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: customerName.trim(),
        customerPhone: formattedPhone,
        ...(cleanEmail ? { customerEmail: cleanEmail } : {}),
        deliveryAddress: deliveryAddressInput.trim(),
        domain: targetDepartment,
        items: safeItems
          .filter((it) => Boolean(it?.product?.id))
          .map((it) => ({
            productId: it.product.id,
            quantity: Math.max(1, Math.floor(Number(it.quantity) || 1))
          }))
      })
    }).catch(() => {});

    const cleanDestNumber = destinationContact.number.replace('+', '').trim();
    const encoded = encodeURIComponent(orderText);
    window.open(`https://wa.me/${cleanDestNumber}?text=${encoded}`, '_blank');
  };

  const handleSimulatePayment = () => {
    if (!customerName.trim() || !customerPhone.trim()) {
      setFormError('Veuillez renseigner votre Nom et Numéro WhatsApp avant de valider.');
      return;
    }

    setIsOrdered(true);
    setTimeout(() => {
      onClearCart();
      setIsOrdered(false);
      onClose();
    }, 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#2C2410]/25 backdrop-blur-sm animate-fadeIn text-slate-900 font-sans">
      <div className="w-full max-w-md bg-white border-l border-[#E6DEC8] h-full flex flex-col justify-between overflow-y-auto no-scrollbar shadow-2xl">
        {/* Header */}
        <div className="p-4 border-b border-[#ECE6D6] flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-md z-10">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[#B8860B]">shopping_bag</span>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Panier {targetDepartment === 'informatique' ? 'Informatique' : targetDepartment === 'electrotechnique' ? 'Électrotechnique' : 'Électronique'}
              </h2>
              <span className="text-[11px] text-[#8A6304] font-semibold block">
                {destinationContact.service}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-[#FBF7EC] border border-[#E5D29A] text-[#7A5403] text-[10px] font-bold ml-1 tabular-nums">
              {safeItems.length}
            </span>
          </div>

          <button
            onClick={onClose}
            className="btn-gold-secondary w-8 h-8 rounded-lg text-slate-700 flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </div>

        {/* Info Routing WhatsApp & Téléphone Boutique Majoritaire */}
        <div
          className={`px-4 py-2.5 text-xs border-b space-y-1.5 ${
            targetDepartment === 'informatique'
              ? 'bg-[#FBF7EC] border-[#E5D29A] text-[#5C3D02]'
              : targetDepartment === 'electrotechnique'
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-emerald-50 border-emerald-200 text-emerald-950'
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-semibold">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="material-symbols-outlined text-sm shrink-0">call</span>
              <span className="truncate">
                {hasMultipleBoutiques
                  ? `Boutique majoritaire (${boutiqueShortLabel[targetDepartment]}) :`
                  : `Contact ${boutiqueShortLabel[targetDepartment]} :`}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={`tel:${destinationContact.number}`}
                className="font-mono font-bold underline decoration-dotted hover:opacity-80"
                title={`Appeler le ${destinationContact.display}`}
              >
                {destinationContact.display}
              </a>
              <a
                href={`https://wa.me/${cleanDestNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-gold-whatsapp px-2 py-0.5 rounded-md text-[10px]"
                title={`Écrire sur WhatsApp (${destinationContact.display})`}
              >
                WhatsApp
              </a>
            </div>
          </div>

          {safeItems.length > 0 && (
            <div className="text-[10px] opacity-85 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>
                {hasMultipleBoutiques
                  ? `Répartition (${totalComponentsCount} art.) :`
                  : `${totalComponentsCount} article${totalComponentsCount > 1 ? 's' : ''} sélectionné${totalComponentsCount > 1 ? 's' : ''}`}
              </span>
              {hasMultipleBoutiques &&
                rankedDomains.map((dom) => (
                  <span key={dom} className={dom === targetDepartment ? 'font-bold underline' : ''}>
                    {boutiqueShortLabel[dom]} ({domainTotals[dom].qty})
                  </span>
                ))}
            </div>
          )}
        </div>

        {/* Content */}
        <div className="p-4 flex-1 space-y-4">
          {safeItems.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <span className="material-symbols-outlined text-5xl text-slate-300">
                production_quantity_limits
              </span>
              <p className="text-sm text-slate-600 font-medium">Votre panier est actuellement vide.</p>
              <button
                onClick={onClose}
                className="btn-gold-prestige px-4 py-2 rounded-xl text-xs font-bold uppercase cursor-pointer"
              >
                Explorer les boutiques
              </button>
            </div>
          ) : (
            <>
              {/* Formulaire Obligatoire : Nom et Téléphone WhatsApp */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-1.5 text-slate-900 font-bold text-xs">
                  <span className="material-symbols-outlined text-amber-600 text-base">badge</span>
                  <span>Coordonnées pour la Commande</span>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <label className="text-[11px] text-slate-600 font-semibold block mb-0.5">
                      Nom complet / Entreprise *
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Ex: Franck Kaboré"
                      className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs text-slate-900 focus:border-amber-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-600 font-semibold block mb-0.5">
                      Numéro WhatsApp Client *
                    </label>
                    <div className="flex">
                      <span className="px-2.5 bg-slate-100 border border-r-0 border-slate-200 rounded-l-lg text-slate-700 text-[11px] font-bold flex items-center">
                        🇧🇫 +226
                      </span>
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="70 XX XX XX"
                        className="flex-1 bg-white border border-slate-200 rounded-r-lg p-2 text-xs text-slate-900 focus:border-amber-500 outline-none font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-600 font-semibold block mb-0.5">
                      E-mail de confirmation (optionnel)
                    </label>
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="nom@exemple.com"
                      className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs text-slate-900 focus:border-amber-500 outline-none"
                    />
                  </div>
                </div>

                {formError && (
                  <p className="text-[11px] text-red-600 font-semibold flex items-center gap-1">
                    <span className="material-symbols-outlined text-sm">error</span>
                    <span>{formError}</span>
                  </p>
                )}
              </div>

              {/* Items List */}
              <div className="space-y-2.5">
                <span className="text-[11px] text-slate-500 uppercase font-bold block">
                  Articles dans le panier ({safeItems.length})
                </span>

                {safeItems.map((it) => {
                  if (!it?.product) return null;
                  const displayTitle = formatProductTitle(it.product.name);
                  const unitPrice = Number(it.product.price) || 0;
                  return (
                  <div
                    key={it.product.id}
                    className="p-3 rounded-xl bg-slate-50 border border-[#E6DEC8] flex gap-3 items-center justify-between shadow-xs"
                  >
                    <div className="w-13 h-13 flex items-center justify-center shrink-0 overflow-hidden product-img-stage">
                      <ProductImage
                        product={it.product}
                        alt={displayTitle}
                        compact
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs text-slate-900 font-bold truncate">
                        {displayTitle}
                      </h4>
                      {getRealProductRef(it.product.ref) && (
                        <p className="text-[10px] text-slate-500 font-mono">
                          RÉF : {getRealProductRef(it.product.ref)}
                        </p>
                      )}
                      <span className="text-xs text-[#9A6F07] font-extrabold tabular-nums">
                        {unitPrice.toLocaleString('fr-FR')} FCFA
                      </span>
                    </div>

                    {/* Quantity controls */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => onUpdateQuantity(it.product.id, -1)}
                        className="btn-gold-secondary w-7 h-7 rounded-lg text-[#8A6304] flex items-center justify-center text-xs font-bold cursor-pointer"
                      >
                        -
                      </button>
                      <span className="text-xs font-bold text-slate-900 w-5 text-center tabular-nums">
                        {it.quantity}
                      </span>
                      <button
                        onClick={() => onUpdateQuantity(it.product.id, 1)}
                        className="btn-gold-secondary w-7 h-7 rounded-lg text-[#8A6304] flex items-center justify-center text-xs font-bold cursor-pointer"
                      >
                        +
                      </button>
                      <button
                        onClick={() => onRemoveItem(it.product.id)}
                        className="text-slate-400 hover:text-red-600 p-1 ml-0.5 cursor-pointer"
                        title="Supprimer"
                      >
                        <span className="material-symbols-outlined text-base">delete</span>
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>

              {/* =========================================================================
                  ADRESSE DE LIVRAISON (FRAIS NÉGOCIÉS DIRECTEMENT AVEC LE VENDEUR)
                  ========================================================================= */}
              <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-700 uppercase font-bold flex items-center gap-1">
                    <span className="material-symbols-outlined text-sm text-[#9A6F07]">location_on</span>
                    <span>Lieu de livraison souhaité</span>
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium">
                    Négocié avec le vendeur
                  </span>
                </div>

                <input
                  type="text"
                  value={deliveryAddressInput}
                  onChange={(e) => setDeliveryAddressInput(e.target.value)}
                  placeholder="Quartier, ville ou point de retrait (ex : Ouaga 2000, Bobo...)"
                  className="w-full bg-slate-50 border border-[#DEC98A] rounded-xl p-2.5 text-xs text-slate-900 outline-none focus:bg-white focus:border-[#C89B2B]"
                />
              </div>

              {/* Note de commande directe via WhatsApp */}
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <span className="material-symbols-outlined text-amber-700 text-base shrink-0 mt-0.5">info</span>
                <p className="text-[11px] leading-relaxed">
                  Les frais et modalités de livraison sont discutés et convenus directement entre vous et le vendeur lors de la confirmation WhatsApp.
                </p>
              </div>
            </>
          )}
        </div>

        {/* Footer Summary & WhatsApp Order CTA */}
        {safeItems.length > 0 && (
          <div className="p-4 border-t border-[#E6DEC8] bg-white space-y-3 sticky bottom-0">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Sous-total articles</span>
                <span className="font-semibold text-slate-800 tabular-nums">{subtotal.toLocaleString('fr-FR')} FCFA</span>
              </div>

              <div className="flex justify-between text-slate-600">
                <span>Frais de livraison</span>
                <span className="font-semibold text-slate-700">
                  À négocier avec le vendeur
                </span>
              </div>

              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-100">
                <span>Total articles</span>
                <span className="text-base font-extrabold text-slate-900 tabular-nums">
                  {subtotal.toLocaleString('fr-FR')} FCFA
                </span>
              </div>
            </div>

            {/* CTA Commander sur WhatsApp */}
            <div>
              <button
                type="button"
                onClick={handleWhatsAppCheckout}
                className="btn-gold-whatsapp w-full py-3 px-4 rounded-xl text-xs uppercase tracking-wide flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
              >
                <span className="material-symbols-outlined text-base">chat</span>
                <span>Commander sur WhatsApp ({destinationContact.display})</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
