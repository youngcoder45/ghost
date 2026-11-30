import { Module } from '@nestjs/common';

import { MaterializerModule } from '../../materializer/materializer.module.js';
import { RepositoryAccessService } from '../../services/git/repository-access/repository-access.service.js';
import { ThreadTemplatesService } from '../../services/thread-templates/thread-templates.service.js';
import { ThreadTemplatesController } from './thread-templates.controller.js';

@Module({
  imports: [MaterializerModule],
  controllers: [ThreadTemplatesController],
  providers: [ThreadTemplatesService, RepositoryAccessService],
  exports: [ThreadTemplatesService],
})
export class ThreadTemplatesModule {}
