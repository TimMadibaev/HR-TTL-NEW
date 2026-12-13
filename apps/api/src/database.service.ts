import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';
import { getConfig } from './config';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  readonly pool = new Pool({
    connectionString: getConfig().databaseUrl,
    max: 10,
    connectionTimeoutMillis: 3000,
  });

  async onModuleInit(): Promise<void> {
    const legacy=await this.pool.query('SELECT 1 FROM employees WHERE inn IS NOT NULL OR passport_series IS NOT NULL OR passport_number IS NOT NULL OR passport_key IS NOT NULL LIMIT 1');
    if (legacy.rowCount) throw new Error('Legacy plaintext PII remains; run the reviewed backfill before starting API');
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
