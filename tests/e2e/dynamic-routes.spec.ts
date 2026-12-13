import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Pool } from 'pg';

type Fixture={userId:string;employeeId:string;draftId:string;photoId:string;token:string};
let pool:Pool;
let fixture:Fixture;

test.describe.configure({mode:'serial'});

async function waitForWeb():Promise<void>{
  for(let attempt=0;attempt<60;attempt+=1){
    try{const response=await fetch('http://127.0.0.1:3000/login');if(response.ok)return;}catch{}
    await delay(500);
  }
  throw new Error('Local web container did not become ready within 30 seconds');
}

test.beforeAll(async()=>{
  await waitForWeb();
  const databaseUrl=process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required for isolated UI fixtures');
  const hostname=new URL(databaseUrl).hostname;
  if (!['localhost','127.0.0.1','[::1]'].includes(hostname)) throw new Error('Dynamic-route E2E may use only local PostgreSQL');
  pool=new Pool({connectionString:databaseUrl});
  fixture={userId:randomUUID(),employeeId:randomUUID(),draftId:randomUUID(),photoId:randomUUID(),
    token:randomBytes(32).toString('hex')};
  await pool.query(`INSERT INTO users (id,email,display_name,role,password_hash,totp_secret_ciphertext)
    VALUES ($1,$2,'UI E2E Administrator','platform_admin','test-only','test-only')`,
  [fixture.userId,`ui-e2e-${fixture.userId}@example.invalid`]);
  await pool.query(`INSERT INTO sessions (token_hash,user_id,expires_at)
    VALUES ($1,$2,now()+interval '30 minutes')`,
  [createHash('sha256').update(fixture.token).digest('hex'),fixture.userId]);
  await pool.query(`INSERT INTO employees
    (id,last_name,first_name,middle_name,birth_date,name_key,status,created_by)
    VALUES ($1,'Тестовый','Сотрудник','Экран','1990-01-01','тестовый сотрудник экран','candidate',$2)`,
  [fixture.employeeId,fixture.userId]);
  await pool.query(`INSERT INTO personnel_change_drafts
    (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at)
    VALUES ($1,$2,'hire','draft','Изолированная UI-проверка','2026-05-19',$3,'2030-01-01',
      '2030-01-01'::date::timestamp AT TIME ZONE 'Asia/Dushanbe')`,
  [fixture.draftId,fixture.employeeId,fixture.userId]);
  await pool.query(`INSERT INTO appointments
    (id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by)
    VALUES ($1,$2,$3,'primary','quality-engineer','Инженер по техническому контролю качества','2026-05-19',1,'2030-01-01','planned',$4)`,
  [randomUUID(),fixture.employeeId,fixture.draftId,fixture.userId]);
  await pool.query(`INSERT INTO employee_documents
    (id,employee_id,document_type,original_name,mime_type,byte_size,sha256,storage_name,status,uploaded_by,scanned_at)
    VALUES ($1,$2,'photo','ui-photo.png','image/png',8,$3,$4,'clean',$5,now())`,
  [fixture.photoId,fixture.employeeId,'0'.repeat(64),randomUUID(),fixture.userId]);
});

test.afterAll(async()=>{
  if (!pool || !fixture) return;
  await pool.query('DELETE FROM access_audit_events WHERE actor_id=$1',[fixture.userId]);
  await pool.query('DELETE FROM personnel_audit_events WHERE actor_id=$1',[fixture.userId]);
  await pool.query('DELETE FROM employee_photo_consent_events WHERE employee_id=$1',[fixture.employeeId]);
  await pool.query('DELETE FROM document_audit_events WHERE document_id=$1',[fixture.photoId]);
  await pool.query('DELETE FROM employee_documents WHERE id=$1',[fixture.photoId]);
  await pool.query('DELETE FROM appointments WHERE employee_id=$1',[fixture.employeeId]);
  await pool.query('DELETE FROM personnel_change_drafts WHERE id=$1',[fixture.draftId]);
  await pool.query('DELETE FROM employees WHERE id=$1',[fixture.employeeId]);
  await pool.query('DELETE FROM auth_audit_events WHERE user_id=$1',[fixture.userId]);
  await pool.query('DELETE FROM users WHERE id=$1',[fixture.userId]);
  await pool.end();
});

test.beforeEach(async({context,page,baseURL})=>{
  if (!baseURL) throw new Error('Playwright baseURL is missing');
  await context.addCookies([{name:'ttl_hr_session',value:fixture.token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
  await page.route(`**/employees/${fixture.employeeId}/documents/photo**`,async(route)=>{
    await route.fulfill({status:200,contentType:'image/png',body:Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64')});
  });
});

async function assertPageQuality(page:Page,consoleErrors:string[]) {
  await expect(page.locator('body')).toHaveCSS('font-family',/Fira Sans/);
  expect(await page.evaluate(()=>document.fonts.check('16px "Fira Sans"','ҒғӢӣҚқӮӯҲҳҶҷ'))).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
  expect(result.violations,JSON.stringify(result.violations,null,2)).toEqual([]);
  expect(consoleErrors).toEqual([]);
}

function collectConsoleErrors(page:Page) {
  const errors:string[]=[];
  page.on('console',(message)=>{if(message.type()==='error')errors.push(message.text());});
  page.on('pageerror',(error)=>errors.push(error.message));
  page.on('response',(response)=>{if(response.status()>=400)errors.push(`${response.status()} ${response.url()}`);});
  return errors;
}

test('employee dynamic route renders its complete protected card',async({page})=>{
  const errors=collectConsoleErrors(page);
  await page.goto(`/employees/${fixture.employeeId}`,{waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{level:1,name:/Тестовый Сотрудник Экран/})).toBeVisible();
  await expect(page.getByAltText('Фотография сотрудника Тестовый Сотрудник Экран')).toBeVisible();
  await expect(page.getByRole('button',{name:'Заменить фото'})).toBeVisible();
  await page.getByRole('button',{name:'Редактировать фото'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Подготовить фотографию'})).toBeVisible();
  await expect(page.getByRole('img',{name:'Предпросмотр фотографии сотрудника Тестовый Сотрудник Экран'})).toBeVisible();
  await expect(page.getByLabel('Масштаб')).toBeVisible();
  await page.getByRole('button',{name:'Закрыть редактор фотографии'}).click();
  await expect(page.getByRole('button',{name:'Редактировать',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Редактировать',exact:true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Сведения о сотруднике'})).toBeVisible();
  await expect(page.getByLabel('Основание изменения')).toBeVisible();
  await expect(page.getByRole('combobox',{name:'Офис',exact:true})).toBeVisible();
  await expect(page.getByRole('combobox',{name:'Семейное положение'})).toBeVisible();
  await expect(page.getByRole('combobox',{name:'Категория водительских прав'})).toBeVisible();
  await page.getByRole('button',{name:'Закрыть'}).click();
  const assignments=page.getByRole('region',{name:'Назначения и совмещения'});
  await expect(assignments.getByRole('heading',{name:'Назначения и совмещения'})).toBeVisible();
  await expect(assignments.getByText('Инженер по техническому контролю качества',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Файл PDF, JPG или PNG')).toBeVisible();
  await page.getByLabel('Тип документа').selectOption('photo');
  await expect(page.getByLabel('Фотография JPG или PNG до 5 МБ')).toBeVisible();
  await expect(page.getByRole('button',{name:'Загрузить / заменить фото'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Согласие на использование'})).toBeVisible();
  await expect(page.getByText('Согласие не действует',{exact:true})).toBeVisible();
  await assertPageQuality(page,errors);
});

test('HR can review the controlled photo consent dialog',async({page})=>{
  const errors=collectConsoleErrors(page);
  await pool.query("UPDATE users SET role='hr_admin' WHERE id=$1",[fixture.userId]);
  await page.goto(`/employees/${fixture.employeeId}`,{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Зафиксировать согласие'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Зафиксировать согласие'})).toBeVisible();
  await expect(page.getByLabel('Основание')).toBeVisible();
  await page.waitForTimeout(500);
  await assertPageQuality(page,errors);
  await page.getByRole('button',{name:'Закрыть окно'}).click();
  await pool.query("UPDATE users SET role='platform_admin' WHERE id=$1",[fixture.userId]);
});

test('hire form limits the position list to the selected department',async({page})=>{
  const errors=collectConsoleErrors(page);
  await pool.query("UPDATE users SET role='hr_admin' WHERE id=$1",[fixture.userId]);
  await page.goto('/employees/new',{waitUntil:'networkidle'});
  const department=page.getByLabel('Отдел').first();
  const position=page.getByLabel('Должность').first();
  await expect(department).toBeVisible();
  await expect(position).toBeDisabled();
  await department.selectOption({index:1});
  await expect(position).toBeEnabled();
  expect(await position.locator('option').count()).toBeGreaterThan(1);
  await assertPageQuality(page,errors);
  await pool.query("UPDATE users SET role='platform_admin' WHERE id=$1",[fixture.userId]);
});

test('approval dynamic route renders project data and card navigation',async({page})=>{
  const errors=collectConsoleErrors(page);
  await page.goto(`/approvals/${fixture.draftId}`,{waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{level:1,name:/Приём: Тестовый Сотрудник Экран/})).toBeVisible();
  await expect(page.getByText('Изолированная UI-проверка')).toBeVisible();
  await expect(page.getByRole('link',{name:'Карточка сотрудника'})).toHaveAttribute('href',`/employees/${fixture.employeeId}`);
  await assertPageQuality(page,errors);
});

test('head manager source is explicit in staffing and read-only in access',async({page})=>{
  const errors=collectConsoleErrors(page);
  await pool.query("UPDATE users SET role='hr_admin' WHERE id=$1",[fixture.userId]);
  await page.goto('/staffing',{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Подготовить проект'}).click();
  await expect(page.getByRole('checkbox',{name:/Руководящая штатная единица/})).toBeVisible();
  await page.waitForTimeout(500);
  await assertPageQuality(page,errors);
  await pool.query("UPDATE users SET role='platform_admin' WHERE id=$1",[fixture.userId]);
  await page.goto('/access',{waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{name:'Руководители согласования'})).toBeVisible();
  await expect(page.getByText(/Изменить маршрут вручную в разделе доступа нельзя/)).toBeVisible();
  await expect(page.getByRole('button',{name:'Назначить',exact:true})).toHaveCount(0);
  await assertPageQuality(page,errors);
});

test('organization lifecycle is visible and uses a controlled archive dialog',async({page})=>{
  const errors=collectConsoleErrors(page);
  await pool.query("UPDATE users SET role='hr_admin' WHERE id=$1",[fixture.userId]);
  await page.goto('/structure',{waitUntil:'networkidle'});
  await page.getByRole('button',{name:/Первый заместитель генерального директора/}).last().click();
  await expect(page.getByText('Действует',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Подготовить архивирование'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Архивировать ветку'})).toBeVisible();
  await expect(page.getByText(/сохранит историческую структуру/)).toBeVisible();
  await page.waitForTimeout(500);
  await assertPageQuality(page,errors);
  await page.getByRole('button',{name:'Закрыть окно'}).click();
  await pool.query("UPDATE users SET role='platform_admin' WHERE id=$1",[fixture.userId]);
});

test('break-glass workspace explains the controlled emergency workflow',async({page})=>{
  const errors=collectConsoleErrors(page);
  await page.goto('/break-glass',{waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{level:1,name:'Аварийный доступ'})).toBeVisible();
  await expect(page.getByText('Система не создаёт и не хранит пароль, SSH-ключ или токен.')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Новая заявка'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Журнал заявок'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Отправить на утверждение'})).toBeDisabled();
  await assertPageQuality(page,errors);
});
