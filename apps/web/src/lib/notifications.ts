import { notificationSchema, notificationsSchema, notificationUnreadCountSchema, type Notification } from '@ttl-hr/contracts';
import { ApiError } from './api';

async function request(path:string,init:RequestInit={},csrf?:string):Promise<unknown>{
  let response:Response;
  try{response=await fetch(`/api/v1${path}`,{...init,credentials:'same-origin',cache:'no-store',headers:{
    Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...(csrf?{'X-CSRF-Token':csrf}:{}),...init.headers}});}
  catch{throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.');}
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  if(!response.ok)throw new ApiError(response.status,Array.isArray(body?.message)?body.message.join('. '):body?.message??'Операция не выполнена.');
  return body;
}

export const getNotifications=async(filter:'all'|'unread'='all'):Promise<Notification[]>=>notificationsSchema.parse(
  await request(`/notifications?filter=${filter}&limit=100`)).items;
export const getUnreadNotificationCount=async():Promise<number>=>notificationUnreadCountSchema.parse(
  await request('/notifications/unread-count')).count;
export const readNotification=async(id:string,csrf:string):Promise<Notification>=>notificationSchema.parse(
  await request(`/notifications/${encodeURIComponent(id)}/read`,{method:'POST',body:'{}'},csrf));
export const readAllNotifications=async(csrf:string):Promise<number>=>notificationUnreadCountSchema.parse(
  await request('/notifications/read-all',{method:'POST',body:'{}'},csrf)).count;

export function announceNotificationChange():void{window.dispatchEvent(new Event('ttl-notifications-changed'));}
