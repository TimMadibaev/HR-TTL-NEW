'use client';
/* eslint-disable @next/next/no-img-element */
import { useOrganizationBrand } from './organization-brand';
export function Brand({ compact = false, login = false }: { compact?: boolean; login?: boolean }) {
  const brand=useOrganizationBrand();
  return (
    <div className="brand" aria-label={`${brand.legalNameRu} — кадровая система`}>
      {brand.logoUrl?<img className="organization-brand-logo" src={brand.logoUrl} alt={brand.logoAlt||brand.legalNameRu} />:<span className="brand-mark" aria-hidden="true">{login?<svg className="login-brand-symbol" viewBox="0 0 56 56" focusable="false" aria-hidden="true"><path d="M13 21h30M18 22v15M28 22v15M38 22v15" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></svg>:brand.shortName.slice(0,3)}</span>}
      {!compact && <span className="brand-wordmark"><strong>{brand.shortName}</strong><small>{login?brand.legalNameRu.replace(/^ЗАО\s*/u,''):brand.legalNameRu}</small></span>}
    </div>
  );
}
