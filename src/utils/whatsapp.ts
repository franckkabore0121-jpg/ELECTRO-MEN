import { MarketplaceBoutique, Product, WHATSAPP_CONTACTS, getProductStockStatus } from '../data/mockData.ts';
import { formatProductTitle, getRealProductRef } from './productFormat.ts';

export interface BoutiqueContactInfo {
  number: string;
  cleanNumber: string;
  display: string;
  service: string;
  boutiqueName: string;
}

export function cleanWhatsAppDigits(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '');
}

export function buildDirectWhatsAppUrl(phoneOrWhatsapp?: string | null, message?: string): string | null {
  const digits = cleanWhatsAppDigits(phoneOrWhatsapp);
  if (digits.length < 8) return null;
  if (!message || !message.trim()) {
    return `https://wa.me/${digits}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/**
 * Returns the live WhatsApp contact details for a given shop domain,
 * prioritizing Admin-configured boutiques (siteSupabase / config).
 */
export function getBoutiqueContact(
  domain?: string,
  boutiques?: MarketplaceBoutique[]
): BoutiqueContactInfo {
  const normalizedDomain =
    domain === 'informatique' || domain === 'electrotechnique' ? domain : 'electronique';

  if (Array.isArray(boutiques) && boutiques.length > 0) {
    const matched = boutiques.find((b) => b.category === normalizedDomain && (b.whatsapp || b.phone));
    if (matched) {
      const rawPhone = (matched.whatsapp || matched.phone || '').trim();
      const digits = cleanWhatsAppDigits(rawPhone);
      if (digits.length >= 8) {
        return {
          number: rawPhone,
          cleanNumber: digits,
          display: rawPhone,
          service: matched.name,
          boutiqueName: matched.name
        };
      }
    }
  }

  if (normalizedDomain === 'informatique') {
    return {
      number: WHATSAPP_CONTACTS.informatique.number,
      cleanNumber: cleanWhatsAppDigits(WHATSAPP_CONTACTS.informatique.number),
      display: WHATSAPP_CONTACTS.informatique.display,
      service: WHATSAPP_CONTACTS.informatique.service,
      boutiqueName: 'Boutique Informatique & Réseaux'
    };
  }

  if (normalizedDomain === 'electrotechnique') {
    return {
      number: WHATSAPP_CONTACTS.electrotechnique.number,
      cleanNumber: cleanWhatsAppDigits(WHATSAPP_CONTACTS.electrotechnique.number),
      display: WHATSAPP_CONTACTS.electrotechnique.display,
      service: WHATSAPP_CONTACTS.electrotechnique.service,
      boutiqueName: 'Boutique Électrotechnique & Puissance'
    };
  }

  return {
    number: WHATSAPP_CONTACTS.electronique.number,
    cleanNumber: cleanWhatsAppDigits(WHATSAPP_CONTACTS.electronique.number),
    display: WHATSAPP_CONTACTS.electronique.display,
    service: WHATSAPP_CONTACTS.electronique.service,
    boutiqueName: 'Boutique Composants Électroniques'
  };
}

/**
 * Generates the pre-filled WhatsApp direct chat link with the product reference,
 * name, price, quantity, and the specific boutique's WhatsApp number.
 */
export function buildBoutiqueWhatsAppUrl(product: Product, quantity = 1): string {
  const contact = getBoutiqueContact(product.domain);
  const manualDigits = cleanWhatsAppDigits(product.whatsappNumber);
  const targetCleanNumber = manualDigits.length >= 8 ? manualDigits : contact.cleanNumber;
  const stockStatus = getProductStockStatus(product);
  const totalPrice = (product.price * quantity).toLocaleString('fr-FR');
  const unitPrice = product.price.toLocaleString('fr-FR');

  const actionHeader =
    stockStatus === 'on_order'
      ? 'COMMANDE SUR APPROVISIONNEMENT'
      : stockStatus === 'out_of_stock'
      ? 'DEMANDE DE RÉAPPROVISIONNEMENT'
      : 'ACHAT DIRECT PRODUIT';

  const realRef = getRealProductRef(product.ref);
  const lines = [
    `*ELECTRO-MEN • ${contact.boutiqueName.toUpperCase()}*`,
    `Demande : *${actionHeader}*`,
    ``,
    `Bonjour ${contact.service}, je souhaite acquérir l'article suivant :`,
    `• *Produit :* ${formatProductTitle(product.name)}`,
    realRef ? `• *Réf :* ${realRef}` : null,
    product.brand?.trim() ? `• *Marque :* ${product.brand.trim()}` : null,
    product.categoryLabel?.trim() ? `• *Catégorie :* ${product.categoryLabel.trim()}` : null,
    `• *Quantité souhaitée :* ${quantity}`,
    `• *Prix unitaire :* ${unitPrice} FCFA`,
    quantity > 1 ? `• *Montant total :* ${totalPrice} FCFA` : null,
    stockStatus === 'on_order'
      ? `• *Disponibilité :* Sur commande (délai à confirmer)`
      : stockStatus === 'out_of_stock'
      ? `• *Disponibilité :* Actuellement en rupture de stock`
      : `• *Disponibilité :* En stock immédiat`,
    ``,
    `Merci de bien vouloir me confirmer la disponibilité et les modalités de paiement / livraison à Ouagadougou.`
  ].filter((l): l is string => Boolean(l));

  const text = lines.join('\n');
  return `https://wa.me/${targetCleanNumber}?text=${encodeURIComponent(text)}`;
}

/**
 * Directly opens the WhatsApp chat of the corresponding boutique with the pre-filled purchase message.
 */
export function openBoutiqueWhatsAppBuy(product: Product, quantity = 1): void {
  const url = buildBoutiqueWhatsAppUrl(product, quantity);
  window.open(url, '_blank', 'noopener,noreferrer');
}
