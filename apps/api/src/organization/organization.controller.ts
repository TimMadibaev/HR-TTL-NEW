import { Controller, Get, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import type { OrganizationTree } from '@ttl-hr/contracts';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { approvedStructure } from './approved-structure';

@Controller('organization')
@UseGuards(SessionGuard)
export class OrganizationController {
  @Get('tree')
  tree(): OrganizationTree {
    if (getConfig().appEnv !== 'local') {
      throw new ServiceUnavailableException('Публикация структуры в production ещё не включена');
    }
    return approvedStructure;
  }
}
