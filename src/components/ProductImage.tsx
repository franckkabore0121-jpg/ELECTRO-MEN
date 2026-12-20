import React, { useEffect, useState } from 'react';
import { Product } from '../data/mockData.ts';
import { formatProductTitle, resolveProductImageUrl } from '../utils/productFormat.ts';

export interface ProductImageProps {
  product?: Pick<Product, 'image' | 'hasRealPhoto' | 'updatedAt' | 'domain' | 'name'>;
  src?: string;
  alt?: string;
  domain?: 'electronique' | 'electrotechnique' | 'informatique';
  className?: string;
  fallbackClassName?: string;
  compact?: boolean;
  loading?: 'lazy' | 'eager';
  fallbackLabel?: string;
  fallbackSubLabel?: string;
}

const DOMAIN_ICON_MAP: Record<'electronique' | 'electrotechnique' | 'informatique', string> = {
  electronique: 'memory',
  electrotechnique: 'bolt',
  informatique: 'laptop_mac'
};

function isBlockedInlineOrBlobUrl(url: string): boolean {
  return /^(?:blob:|data:)/i.test(url.trim());
}

export const ProductImage: React.FC<ProductImageProps> = ({
  product,
  src,
  alt,
  domain,
  className = 'w-full h-full object-contain',
  fallbackClassName = '',
  compact = false,
  loading = 'lazy',
  fallbackLabel = 'ELECTRO-MEN',
  fallbackSubLabel
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);

  const rawResolvedUrl =
    typeof src === 'string'
      ? src.trim()
      : product
      ? resolveProductImageUrl(product)
      : '';

  const resolvedUrl = rawResolvedUrl && !isBlockedInlineOrBlobUrl(rawResolvedUrl) ? rawResolvedUrl : '';

  useEffect(() => {
    if (!resolvedUrl) {
      setLoadedUrl(null);
    }
  }, [resolvedUrl]);

  const effectiveDomain = domain || product?.domain || 'electronique';
  const effectiveAlt =
    alt ||
    (product?.name ? formatProductTitle(product.name) : '') ||
    'Produit ELECTRO-MEN';

  const shouldShowFallback = !resolvedUrl || failedUrl === resolvedUrl;

  if (!shouldShowFallback) {
    const isLoaded = loadedUrl === resolvedUrl;
    return (
      <img
        src={resolvedUrl}
        alt={effectiveAlt}
        loading={loading}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoadedUrl(resolvedUrl)}
        onError={() => setFailedUrl(resolvedUrl)}
        className={`product-img-reveal ${isLoaded ? 'is-loaded' : ''} ${className}`}
      />
    );
  }

  const iconName = DOMAIN_ICON_MAP[effectiveDomain] || 'memory';

  if (compact) {
    return (
      <div
        role="img"
        aria-label={effectiveAlt}
        className={`w-full h-full flex flex-col items-center justify-center bg-[#FAF7EE] text-[#B8860B] select-none ${fallbackClassName}`}
      >
        <span className="material-symbols-outlined text-base sm:text-lg leading-none">
          {iconName}
        </span>
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={effectiveAlt}
      className={`w-full h-full flex flex-col items-center justify-center text-center p-2.5 bg-[#FAF7EE]/70 select-none ${fallbackClassName}`}
    >
      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#FFFDF7] flex items-center justify-center text-[#B8860B] shadow-[0_6px_18px_rgba(184,134,11,0.12)]">
        <span className="material-symbols-outlined text-xl sm:text-2xl">{iconName}</span>
      </div>
      {fallbackLabel && (
        <span className="mt-1.5 font-syne text-[10px] sm:text-[11px] font-bold tracking-wide text-[#7A5403] uppercase leading-tight">
          {fallbackLabel}
        </span>
      )}
      {fallbackSubLabel && (
        <span className="text-[9px] text-slate-500 mt-0.5 max-w-[180px] leading-snug">
          {fallbackSubLabel}
        </span>
      )}
    </div>
  );
};
