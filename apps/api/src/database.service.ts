import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import { getConfig } from './config';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly pool = new Pool({
    connectionString: getConfig().databaseUrl,
    max: 10,
    connectionTimeoutMillis: 3000,
  });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
