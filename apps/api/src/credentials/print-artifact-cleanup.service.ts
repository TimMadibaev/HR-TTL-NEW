import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';

@Injectable()
export class PrintArtifactCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger=new Logger(PrintArtifactCleanupService.name);
  private timer:NodeJS.Timeout|undefined;
  constructor(private readonly db:DatabaseService) {}

  async onModuleInit():Promise<void> {
    await this.runSafely();
    this.timer=setInterval(()=>{void this.runSafely();},15*60*1000);
    this.timer.unref();
  }

  onModuleDestroy():void { if (this.timer) clearInterval(this.timer); }

  private async runSafely():Promise<void> {
    try { await this.cleanupExpired(); }
    catch (error) { this.logger.error(`Не удалось очистить временные PDF: ${error instanceof Error?error.message:'unknown error'}`); }
  }

  async cleanupExpired():Promise<number> {
    const client=await this.db.pool.connect();let cleaned=0;
    try {
      await client.query('BEGIN');
      const lock=await client.query<{locked:boolean}>('SELECT pg_try_advisory_xact_lock(19802620) AS locked');
      if (!lock.rows[0]?.locked) {await client.query('ROLLBACK');return 0;}
      const jobs=await client.query<{id:string;card_id:string;pdf_path:string}>(`SELECT id,card_id,pdf_path
        FROM credential_print_jobs WHERE pdf_path IS NOT NULL AND pdf_expires_at<=now()
        ORDER BY pdf_expires_at,id FOR UPDATE SKIP LOCKED LIMIT 100`);
      for (const job of jobs.rows) {
        const expected=resolve(join(getConfig().privateDocumentRoot,'print-jobs',`${job.id}.pdf`));
        if (resolve(job.pdf_path)!==expected) {
          this.logger.error(`Пропущен небезопасный путь PDF задания ${job.id}`);continue;
        }
        await rm(expected,{force:true});
        await client.query('UPDATE credential_print_jobs SET pdf_path=NULL,updated_at=now() WHERE id=$1',[job.id]);
        await client.query(`INSERT INTO credential_audit_events (card_id,job_id,event_type,reason)
          VALUES ($1,$2,'job_pdf_expired','Автоматическое удаление PDF по истечении 24 часов')`,[job.card_id,job.id]);
        cleaned+=1;
      }
      await client.query('COMMIT');return cleaned;
    } catch(error) {await client.query('ROLLBACK');throw error;}
    finally {client.release();}
  }
}
