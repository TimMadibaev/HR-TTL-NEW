import { createHash, randomBytes, randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Pool } from 'pg';

type Fixture={userId:string;employeeId:string;draftId:string;token:string};
let pool:Pool;
let fixture:Fixture;

test.describe.configure({mode:'serial'});

test.beforeAll(async()=>{
  const databaseUrl=process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required for isolated UI fixtures');
  const hostname=new URL(databaseUrl).hostname;
  if (!['localhost','127.0.0.1','[::1]'].includes(hostname)) throw new Error('Dynamic-route E2E may use only local PostgreSQL');
  pool=new Pool({connectionString:databaseUrl});
  fixture={userId:randomUUID(),employeeId:randomUUID(),draftId:randomUUID(),token:randomBytes(32).toString('hex')};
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
});

test.afterAll(async()=>{
  if (!pool || !fixture) return;
  await pool.query('DELETE FROM access_audit_events WHERE actor_id=$1',[fixture.userId]);
  await pool.query('DELETE FROM personnel_audit_events WHERE actor_id=$1',[fixture.userId]);
  await pool.query('DELETE FROM appointments WHERE employee_id=$1',[fixture.employeeId]);
  await pool.query('DELETE FROM personnel_change_drafts WHERE id=$1',[fixture.draftId]);
  await pool.query('DELETE FROM employees WHERE id=$1',[fixture.employeeId]);
  await pool.query('DELETE FROM auth_audit_events WHERE user_id=$1',[fixture.userId]);
  await pool.query('DELETE FROM users WHERE id=$1',[fixture.userId]);
  await pool.end();
});

test.beforeEach(async({context,baseURL})=>{
  if (!baseURL) throw new Error('Playwright baseURL is missing');
  await context.addCookies([{name:'ttl_hr_session',value:fixture.token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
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
  await expect(page.getByRole('heading',{name:'Назначения и совмещения'})).toBeVisible();
  await expect(page.getByText('Инженер по техническому контролю качества',{exact:true})).toBeVisible();
  await assertPageQuality(page,errors);
});

test('approval dynamic route renders project data and card navigation',async({page})=>{
  const errors=collectConsoleErrors(page);
  await page.goto(`/approvals/${fixture.draftId}`,{waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{level:1,name:/Приём: Тестовый Сотрудник Экран/})).toBeVisible();
  await expect(page.getByText('Изолированная UI-проверка')).toBeVisible();
  await expect(page.getByRole('link',{name:'Карточка сотрудника'})).toHaveAttribute('href',`/employees/${fixture.employeeId}`);
  await assertPageQuality(page,errors);
});
