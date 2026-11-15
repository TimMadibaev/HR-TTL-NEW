import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { getConfig } from './config';

async function main(): Promise<void> {
  const config = getConfig();
  const app = await NestFactory.create(AppModule, { bodyParser: true });
  app.getHttpAdapter().getInstance().set('trust proxy', config.trustedProxyIps);
  app.setGlobalPrefix('api/v1');
  app.use((_req: unknown, res: { setHeader: (name: string, value: string) => void }, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.enableShutdownHooks();
  await app.listen(config.port, config.appEnv === 'local' ? '127.0.0.1' : '0.0.0.0');
}

void main().catch((error: unknown) => {
  // Do not log config values or credentials.
  process.stderr.write(`API startup failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exitCode = 1;
});
