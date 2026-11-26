import { ServiceUnavailableException } from '@nestjs/common';
import { getConfig } from './config';

export function assertCoreModulesEnabled():void {
  if(!getConfig().coreModulesEnabled) {
    throw new ServiceUnavailableException('Модуль временно отключён до завершения production-проверки');
  }
}
