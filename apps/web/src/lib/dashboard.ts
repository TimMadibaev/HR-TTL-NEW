import { dashboardSummarySchema, type DashboardSummary } from '@ttl-hr/contracts';
import { ApiError } from './api';

export async function getDashboard():Promise<DashboardSummary>{
  let response:Response;
  try{response=await fetch('/api/v1/dashboard',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});}
  catch{throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.');}
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  if(!response.ok)throw new ApiError(response.status,Array.isArray(body?.message)?body.message.join('. '):body?.message??'Не удалось загрузить дашборд.');
  const parsed=dashboardSummarySchema.safeParse(body);
  if(!parsed.success)throw new ApiError(0,'Ответ сервера не соответствует формату дашборда.');
  return parsed.data;
}
