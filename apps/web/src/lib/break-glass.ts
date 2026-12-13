import { activateBreakGlassRequestSchema,breakGlassDecisionSchema,breakGlassRequestSchema,breakGlassRequestsSchema,
  closeBreakGlassRequestSchema,createBreakGlassRequestSchema,type BreakGlassDecision,type BreakGlassRequest,
  type BreakGlassRequests,type CreateBreakGlassRequest } from '@ttl-hr/contracts';
import { ApiError } from './api';

async function request(path:string,init:RequestInit={},csrf?:string):Promise<unknown>{
  let response:Response;try{response=await fetch(`/api/v1/break-glass${path}`,{...init,credentials:'same-origin',cache:'no-store',headers:{
    Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...(csrf?{'X-CSRF-Token':csrf}:{}),...init.headers}});}
  catch{throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.');}
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  if(!response.ok)throw new ApiError(response.status,Array.isArray(body?.message)?body.message.join('. '):body?.message??'Операция не выполнена.');
  return body;
}

export const getBreakGlassRequests=async():Promise<BreakGlassRequests>=>breakGlassRequestsSchema.parse(await request(''));
export const createBreakGlassRequest=async(input:CreateBreakGlassRequest,csrf:string):Promise<BreakGlassRequest>=>
  breakGlassRequestSchema.parse(await request('',{method:'POST',body:JSON.stringify(createBreakGlassRequestSchema.parse(input))},csrf));
export const decideBreakGlassRequest=async(id:string,input:BreakGlassDecision,csrf:string):Promise<BreakGlassRequest>=>
  breakGlassRequestSchema.parse(await request(`/${encodeURIComponent(id)}/decision`,{method:'POST',body:JSON.stringify(breakGlassDecisionSchema.parse(input))},csrf));
export const activateBreakGlassRequest=async(id:string,account:string,csrf:string):Promise<BreakGlassRequest>=>
  breakGlassRequestSchema.parse(await request(`/${encodeURIComponent(id)}/activate`,{method:'POST',body:JSON.stringify(
    activateBreakGlassRequestSchema.parse({emergencyAccountReference:account}))},csrf));
export const closeBreakGlassRequest=async(id:string,summary:string,csrf:string):Promise<BreakGlassRequest>=>
  breakGlassRequestSchema.parse(await request(`/${encodeURIComponent(id)}/close`,{method:'POST',body:JSON.stringify(
    closeBreakGlassRequestSchema.parse({summary}))},csrf));
