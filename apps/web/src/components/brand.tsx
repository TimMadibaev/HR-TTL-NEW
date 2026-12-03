'use client';
/* eslint-disable @next/next/no-img-element */
import { useOrganizationBrand } from './organization-brand';
export function Brand({ compact = false }: { compact?: boolean }) {
  const brand=useOrganizationBrand();
  return (
    <div className="brand" aria-label={`${brand.legalNameRu} — кадровая система`}>
      {brand.logoUrl?<img className="organization-brand-logo" src={brand.logoUrl} alt={brand.logoAlt||brand.legalNameRu} />:<span className="brand-mark" aria-hidden="true">{brand.shortName.slice(0,3)}</span>}
      {!compact && <span className="brand-wordmark"><strong>{brand.shortName}</strong><small>{brand.legalNameRu}</small></span>}
    </div>
  );
}
