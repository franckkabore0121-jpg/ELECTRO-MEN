import React, { useState } from 'react';
import { Product, WHATSAPP_CONTACTS, getProductStockStatus } from '../data/mockData.ts';
import { openBoutiqueWhatsAppBuy, getBoutiqueContact } from '../utils/whatsapp.ts';
import {
  collectRealProductSpecs,
  formatProductTitle,
  getRealProductRef,
  resolveProductDatasheetUrl,
  resolveProductImageUrl
} from '../utils/productFormat.ts';
import { extractYouTubeVideoId, isYouTubeShortsUrl } from '../utils/youtube.ts';
import { ProductImage } from './ProductImage.tsx';
import { YouTubeCleanPlayer } from './YouTubeCleanPlayer.tsx';

interface ProductDetailModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (product: Product, quantity: number) => void;
  onOpenPdf?: () => void;
  onOpenVideo?: (videoUrl: string) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onAddToCart,
  onOpenVideo
}) => {
  const [quantity, setQuantity] = useState(1);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);

  if (!product) return null;

  const safePrice = Number(product.price || 0);
  const safeOldPrice = typeof product.oldPrice === 'number' ? product.oldPrice : 0;
  const stockStatus = getProductStockStatus(product);
  const displayTitle = formatProductTitle(product.name);
  const realRef = getRealProductRef(product.ref);
  const realBrand = typeof product.brand === 'string' ? product.brand.trim() : '';
  const realBadge = typeof product.badge === 'string' ? product.badge.trim() : '';
  const resolvedImage = resolveProductImageUrl(product);
  const normalizedProduct =
    displayTitle !== product.name ? { ...product, name: displayTitle } : product;

  const handleAdd = () => {
    if (stockStatus === 'out_of_stock') return;
    onAddToCart(normalizedProduct, quantity);
    onClose();
  };

  const handleWhatsApp = () => {
    const contact =
      product.domain === 'informatique'
        ? WHATSAPP_CONTACTS.informatique
        : product.domain === 'electrotechnique'
        ? WHATSAPP_CONTACTS.electrotechnique
        : WHATSAPP_CONTACTS.electronique;

    const refSegment = realRef ? `Réf: ${realRef}, ` : '';
    let text = '';
    if (stockStatus === 'on_order') {
      text = `Bonjour ELECTRO-MEN, je souhaite passer commande sur approvisionnement pour : ${displayTitle} (${refSegment}Qté: ${quantity}) au prix de ${(safePrice * quantity).toLocaleString('fr-FR')} FCFA. Merci de me confirmer le délai de disponibilité.`;
    } else if (stockStatus === 'out_of_stock') {
      text = `Bonjour ELECTRO-MEN, je souhaite être alerté du réapprovisionnement pour le composant en rupture : ${displayTitle}${realRef ? ` (Réf: ${realRef})` : ''}.`;
    } else {
      text = `Bonjour ELECTRO-MEN, je souhaite commander : ${displayTitle} (${refSegment}Qté: ${quantity}) au prix de ${(safePrice * quantity).toLocaleString('fr-FR')} FCFA.`;
    }

    const cleanNumber = contact.number.replace('+', '').trim();
    window.open(`https://wa.me/${cleanNumber}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const handleShare = () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?prod=${encodeURIComponent(product.id)}`;
    const shareTitle = `ELECTRO-MEN | ${displayTitle}`;
    const shareText = `Découvrez ${displayTitle}${realRef ? ` (Réf: ${realRef})` : ''} sur ELECTRO-MEN au prix de ${safePrice.toLocaleString('fr-FR')} FCFA.`;

    if (navigator.share) {
      navigator
        .share({
          title: shareTitle,
          text: shareText,
          url: shareUrl
        })
        .catch(() => {
          copyShareLink(shareUrl);
        });
    } else {
      copyShareLink(shareUrl);
    }
  };

  const copyShareLink = (url: string) => {
    navigator.clipboard?.writeText(url).then(() => {
      setShareToast('Lien du produit copié dans le presse-papier !');
      setTimeout(() => setShareToast(null), 3000);
    });
  };

  const handleShareFacebook = () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?prod=${encodeURIComponent(product.id)}`;
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`, '_blank');
  };

  const handleShareWhatsApp = () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?prod=${encodeURIComponent(product.id)}`;
    const msg = `Découvrez ce produit sur ELECTRO-MEN : ${displayTitle} (${safePrice.toLocaleString('fr-FR')} FCFA) : ${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const hasReal = Boolean(resolvedImage);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#2C2410]/25 backdrop-blur-sm animate-fadeIn text-slate-900 font-sans">
      <div className="w-full max-w-lg bg-white border border-[#E6DEC8] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Toast Share Notification */}
        {shareToast && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-[#FFFDF7] text-[#3B2600] border border-[#D4AF37] px-4 py-2 rounded-xl text-xs font-bold shadow-lg">
            {shareToast}
          </div>
        )}

        {/* Header */}
        <div className="p-4 border-b border-[#ECE6D6] flex items-center justify-between bg-white">
          <div className="flex items-center gap-2 min-w-0">
            {realRef && (
              <span className="text-xs text-[#7A5403] bg-[#FBF7EC] px-2.5 py-0.5 rounded-lg border border-[#E5D29A] font-mono font-bold truncate">
                RÉF : {realRef}
              </span>
            )}
            {realBrand && (
              <span className="text-xs text-slate-600 font-semibold truncate">{realBrand}</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleShare}
              className="btn-gold-secondary p-1.5 rounded-lg text-[#8A6304] flex items-center justify-center cursor-pointer"
              title="Partager ce produit"
            >
              <span className="material-symbols-outlined text-lg">share</span>
            </button>
            <button
              onClick={onClose}
              className="btn-gold-secondary w-8 h-8 rounded-lg text-slate-700 flex items-center justify-center cursor-pointer"
            >
              <span className="material-symbols-outlined text-lg">close</span>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto no-scrollbar space-y-4">
          {/* Image / Video Showcase — frameless on pure white surface */}
          <div className="relative bg-white flex items-center justify-center min-h-[220px] p-2 overflow-visible group product-img-stage">
            {realBadge && (
              <span
                className={`absolute top-1 left-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold z-10 ${
                  normalizedProduct.badgeStyle === 'gold'
                    ? 'bg-[#F2D272] text-[#2E1E00] font-extrabold'
                    : normalizedProduct.badgeStyle === 'cyan'
                    ? 'bg-[#F5E8C3] text-[#7A5403]'
                    : 'bg-white border border-[#E6DEC8] text-[#3B2600]'
                }`}
              >
                {realBadge}
              </span>
            )}

            {/* Bouton Partager direct à proximité de l'image */}
            <div className="absolute top-2 right-2 flex items-center gap-1 z-20">
              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="w-7 h-7 rounded-full bg-[#25D366] text-white flex items-center justify-center shadow-xs hover:scale-105 active:scale-95 transition-transform"
                title="Partager sur WhatsApp"
              >
                <span className="material-symbols-outlined text-sm">chat</span>
              </button>
              <button
                type="button"
                onClick={handleShareFacebook}
                className="btn-gold-prestige w-7 h-7 rounded-full flex items-center justify-center shadow-xs hover:scale-105 active:scale-95 transition-transform"
                title="Partager sur Facebook"
              >
                <span className="text-[12px] font-black">f</span>
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="w-7 h-7 rounded-full bg-white text-slate-700 border border-slate-200 flex items-center justify-center shadow-xs hover:scale-105 active:scale-95 transition-transform"
                title="Partager (Lien / Autres)"
              >
                <span className="material-symbols-outlined text-sm">share</span>
              </button>
            </div>

            {/* Gestion Image Réelle vs Image à ajouter */}
            {isVideoPlaying && product.videoUrl ? (
              (() => {
                const ytId = extractYouTubeVideoId(product.videoUrl);
                if (ytId) {
                  const ytShorts = isYouTubeShortsUrl(product.videoUrl);
                  return (
                    <div className="relative w-full aspect-video bg-white rounded-xl overflow-hidden">
                      <YouTubeCleanPlayer
                        videoId={ytId}
                        title={displayTitle}
                        mode="locked"
                        isShorts={ytShorts}
                        fitMode="cover-shorts-in-landscape"
                      />
                    </div>
                  );
                }
                return (
                  <div className="w-full h-48 bg-white rounded-xl overflow-hidden select-none">
                    <video
                      src={product.videoUrl}
                      autoPlay
                      playsInline
                      controls={false}
                      className="w-full h-full object-contain pointer-events-none"
                    />
                  </div>
                );
              })()
            ) : (
              <div className="w-full h-56 bg-white p-2 flex items-center justify-center">
                <ProductImage
                  product={product}
                  alt={displayTitle}
                  loading="eager"
                  className="max-h-56 w-auto max-w-full object-contain"
                  fallbackLabel={hasReal ? 'ELECTRO-MEN' : 'Image non renseignée'}
                />
              </div>
            )}
          </div>

          {/* Bouton Vidéo si disponible */}
          {product.videoUrl && (
            <button
              type="button"
              onClick={() => {
                if (onOpenVideo) {
                  onOpenVideo(product.videoUrl!);
                } else {
                  setIsVideoPlaying(!isVideoPlaying);
                }
              }}
              className="btn-gold-obsidian w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
            >
              <span className="material-symbols-outlined text-base text-[#E6C25A]">
                {isVideoPlaying ? 'image' : 'play_circle'}
              </span>
              <span>{isVideoPlaying ? 'Afficher la photo' : 'Regarder la vidéo de démonstration'}</span>
            </button>
          )}

          {/* Details & Disponibilité */}
          <div className="space-y-1.5">
            {stockStatus === 'in_stock' ? (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-xs text-emerald-800 font-extrabold bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  En stock ({product.stock} unités disponibles)
                </span>
              </div>
            ) : stockStatus === 'out_of_stock' ? (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                <span className="text-xs text-rose-800 font-extrabold bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                  Rupture de stock (Temporairement indisponible)
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                <span className="text-xs text-amber-900 font-extrabold bg-amber-50 px-2 py-0.5 rounded-md border border-amber-300">
                  Disponible sur commande
                </span>
                <span className="text-[11px] text-slate-500 font-medium">
                  (Délai d’approvisionnement à confirmer par l’administrateur)
                </span>
              </div>
            )}

            <h2 className="text-lg font-bold text-slate-900 leading-snug">{displayTitle}</h2>
            {normalizedProduct.description && (
              <p className="text-xs text-slate-600 leading-relaxed font-normal">{normalizedProduct.description}</p>
            )}
          </div>

          {/* Price */}
          <div className="p-3.5 rounded-xl bg-white border border-[#E6DEC8] flex items-center justify-between shadow-[0_2px_10px_rgba(184,134,11,0.05)]">
            <div>
              <span className="text-[10px] text-slate-500 uppercase font-bold block">Prix unitaire TTC</span>
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-extrabold text-slate-900 tabular-nums">
                  {safePrice.toLocaleString('fr-FR')} FCFA
                </span>
                {safeOldPrice > safePrice && (
                  <span className="text-xs text-slate-400 line-through tabular-nums">
                    {safeOldPrice.toLocaleString('fr-FR')} FCFA
                  </span>
                )}
              </div>
            </div>

            {/* Quantity selector */}
            <div className="flex items-center gap-2 bg-white border border-[#D4AF37]/75 px-2 py-1 rounded-xl shadow-2xs">
              <button
                type="button"
                disabled={stockStatus === 'out_of_stock'}
                onClick={() => setQuantity(Math.max(1, quantity - 1))}
                className="w-7 h-7 text-[#8A6304] hover:text-slate-950 flex items-center justify-center font-bold disabled:opacity-30 cursor-pointer"
              >
                -
              </button>
              <span className="font-bold text-xs text-slate-900 w-5 text-center tabular-nums">
                {quantity}
              </span>
              <button
                type="button"
                disabled={stockStatus === 'out_of_stock'}
                onClick={() => setQuantity(quantity + 1)}
                className="w-7 h-7 text-[#8A6304] hover:text-slate-950 flex items-center justify-center font-bold disabled:opacity-30 cursor-pointer"
              >
                +
              </button>
            </div>
          </div>

          {/* Technical Specifications (only if entered by admin) */}
          {(() => {
            const realSpecs = collectRealProductSpecs(normalizedProduct);
            if (realSpecs.length === 0) return null;
            return (
              <div className="space-y-2">
                <h4 className="text-xs text-slate-800 font-bold uppercase tracking-wider">
                  Caractéristiques Techniques
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-600">
                  {realSpecs.map((detail, i) => {
                    const colonIdx = detail.indexOf(':');
                    const hasKeyVal = colonIdx > 0 && colonIdx < detail.length - 1;
                    const specKey = hasKeyVal ? detail.slice(0, colonIdx).trim() : '';
                    const specVal = hasKeyVal ? detail.slice(colonIdx + 1).trim() : detail;
                    return (
                      <li key={i} className="flex items-start gap-2">
                        <span className="material-symbols-outlined text-[#9A6F07] text-sm mt-0.5 shrink-0">
                          check
                        </span>
                        <span>
                          {hasKeyVal ? (
                            <>
                              <strong className="text-slate-800">{specKey} :</strong> {specVal}
                            </>
                          ) : (
                            detail
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })()}

          {/* Real Datasheet PDF link (strictly hidden if no real datasheet URL is provided) */}
          {(() => {
            const realDatasheetUrl = resolveProductDatasheetUrl(normalizedProduct);
            if (!realDatasheetUrl) return null;
            return (
              <div className="pt-2 border-t border-slate-100 flex flex-wrap justify-between items-center gap-2 text-xs">
                <a
                  href={realDatasheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#8A6304] hover:underline inline-flex items-center gap-1.5 text-xs font-semibold"
                >
                  <span className="material-symbols-outlined text-sm">picture_as_pdf</span>
                  <span>Consulter / Télécharger la fiche technique (PDF)</span>
                </a>
              </div>
            );
          })()}
        </div>

        {/* Footer CTAs */}
        <div className="p-4 border-t border-slate-100 bg-white flex flex-col gap-2">
          <div className="flex flex-col sm:flex-row gap-2">
            {stockStatus === 'in_stock' ? (
              <>
                <button
                  type="button"
                  onClick={() => openBoutiqueWhatsAppBuy(normalizedProduct, quantity)}
                  className="flex-1 py-2.5 px-3 rounded-xl btn-gold-prestige font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  title={`Acheter sur WhatsApp (${getBoutiqueContact(product.domain).display})`}
                >
                  <span className="material-symbols-outlined text-base text-[#25D366]">chat</span>
                  <span>Acheter ({(safePrice * quantity).toLocaleString('fr-FR')} F)</span>
                </button>
                <button
                  type="button"
                  onClick={handleAdd}
                  className="btn-gold-secondary py-2.5 px-3.5 rounded-xl text-[#7A5403] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  title="Ajouter au panier pour commander plusieurs articles ensemble"
                >
                  <span className="material-symbols-outlined text-base text-[#9A6F07]">add_shopping_cart</span>
                  <span>Au panier</span>
                </button>
              </>
            ) : stockStatus === 'out_of_stock' ? (
              <>
                <button
                  type="button"
                  disabled
                  className="flex-1 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-400 font-bold text-xs flex items-center justify-center gap-1.5 cursor-not-allowed opacity-80"
                >
                  <span className="material-symbols-outlined text-base">block</span>
                  <span>Indisponible en stock</span>
                </button>
                <button
                  type="button"
                  onClick={() => openBoutiqueWhatsAppBuy(normalizedProduct, quantity)}
                  className="btn-gold-obsidian py-2.5 px-3.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  title="Alerter l'équipe sur WhatsApp pour réapprovisionnement"
                >
                  <span className="material-symbols-outlined text-base text-[#25D366]">chat</span>
                  <span>Alerter WhatsApp</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openBoutiqueWhatsAppBuy(normalizedProduct, quantity)}
                  className="flex-1 py-2.5 px-3 rounded-xl btn-gold-prestige font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  title={`Commander sur WhatsApp (${getBoutiqueContact(product.domain).display})`}
                >
                  <span className="material-symbols-outlined text-base text-[#25D366]">chat</span>
                  <span>Commander sur WhatsApp ({(safePrice * quantity).toLocaleString('fr-FR')} F)</span>
                </button>
                <button
                  type="button"
                  onClick={handleAdd}
                  className="btn-gold-secondary py-2.5 px-3.5 rounded-xl text-[#7A5403] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  title="Ajouter au panier pour commander plusieurs articles"
                >
                  <span className="material-symbols-outlined text-base text-[#9A6F07]">add_shopping_cart</span>
                  <span>Au panier</span>
                </button>
              </>
            )}
          </div>

          {/* Note informative selon l'état */}
          {stockStatus === 'on_order' && (
            <p className="text-[11px] text-amber-800 text-center font-semibold bg-amber-50 py-1 px-2 rounded-lg border border-amber-200">
              ℹ️ Ce produit est disponible sur commande. Le délai de disponibilité doit être confirmé par l'administrateur.
            </p>
          )}
          {stockStatus === 'out_of_stock' && (
            <p className="text-[11px] text-rose-700 text-center font-medium bg-rose-50 py-1 px-2 rounded-lg border border-rose-200">
              Ce composant est temporairement épuisé. Cliquez sur l'icône WhatsApp pour être prévenu dès réapprovisionnement.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
