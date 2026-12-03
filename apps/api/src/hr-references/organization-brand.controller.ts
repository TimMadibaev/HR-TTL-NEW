import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { HrReferencesService } from './hr-references.service';

// Only public identity is exposed here, never company contacts or registration data.
@Controller('organization-brand')
export class OrganizationBrandController {
  constructor(private readonly references: HrReferencesService) {}
  @Get() async brand() {
    const p = await this.references.profile();
    return { legalNameRu:p.legalNameRu, legalNameTg:p.legalNameTg, legalNameEn:p.legalNameEn,
      shortName:p.shortName, logoUrl:p.logoUrl, logoAlt:p.logoAlt };
  }
  @Get('logo') async logo(@Res() res:Response) {
    const logo = await this.references.logo();
    res.setHeader('Content-Type',logo.mime);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
    res.end(logo.content);
  }
}
