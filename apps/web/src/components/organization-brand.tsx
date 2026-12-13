'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

type Identity = {legalNameRu:string; shortName:string; logoUrl:string|null; logoAlt:string|null};
const fallback:Identity={legalNameRu:'ЗАО «Телекомм Технолоджи»',shortName:'TTL',logoUrl:null,logoAlt:null};
const IdentityContext=createContext<Identity>(fallback);
export const BRAND_CHANGED='organization-brand-changed';
export function OrganizationBrandProvider({children}:{children:ReactNode}) {
  const [identity,setIdentity]=useState(fallback);
  useEffect(()=>{
    let active=true;
    const refresh=()=>{void fetch('/api/v1/organization-brand',{cache:'no-store'}).then(async response=>{
      if(!response.ok)return;
      const value=await response.json();
      if(active && typeof value.legalNameRu==='string' && typeof value.shortName==='string')setIdentity(value);
    }).catch(()=>{});};
    refresh();window.addEventListener(BRAND_CHANGED,refresh);window.addEventListener('focus',refresh);
    return ()=>{active=false;window.removeEventListener(BRAND_CHANGED,refresh);window.removeEventListener('focus',refresh);};
  },[]);
  return <IdentityContext.Provider value={identity}>{children}</IdentityContext.Provider>;
}
export function useOrganizationBrand(){return useContext(IdentityContext);}
export function OrganizationName({short=false,cyrillicShort=false}:{short?:boolean;cyrillicShort?:boolean}){const brand=useOrganizationBrand();return <>{short?(cyrillicShort&&brand.shortName==='TTL'?'ТТЛ':brand.shortName):brand.legalNameRu}</>;}
