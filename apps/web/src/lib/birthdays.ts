import { birthdaysSchema, type Birthdays } from '@ttl-hr/contracts';
import { ApiError } from './api';

export async function getBirthdays():Promise<Birthdays> {
  let response:Response;
  try { response=await fetch('/api/v1/employees/birthdays',{credentials:'same-origin',cache:'no-store'}); }
  catch { throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.'); }
  if(response.status===401)throw new ApiError(401,'Сеанс завершён. Войдите снова.');
  if(!response.ok)throw new ApiError(response.status,'Не удалось загрузить дни рождения.');
  return birthdaysSchema.parse(await response.json());
}
