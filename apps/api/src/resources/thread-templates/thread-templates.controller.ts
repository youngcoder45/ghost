import { Controller, Get, Param, Session } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { UserSession } from '@thallesp/nestjs-better-auth';

import { SignInOptional } from '../../auth/api-key-auth.guard.js';
import { ErrorResponseDTO } from '../../domain/http.js';
import { TransformToLowercasePipe } from '../../pipes/transform-to-lowercase/transform-to-lowercase.pipe.js';
import {
  GetIssueTemplatesResponseDTO,
  GetPullRequestTemplateResponseDTO,
} from './dto/thread-templates.dto.js';
import { ThreadTemplatesService } from '../../services/thread-templates/thread-templates.service.js';

@Controller('repositories')
@ApiTags('Repositories')
export class ThreadTemplatesController {
  constructor(private readonly templates: ThreadTemplatesService) {}

  @Get(':username/:slug/issue-templates')
  @SignInOptional()
  @ApiOperation({
    summary: 'List the issue templates',
    description:
      'The Markdown templates in `.ghost/ISSUE_TEMPLATE` or else `.github/ISSUE_TEMPLATE` on the default branch, with the blank issue and contact link settings of the `config.yml` beside them.',
  })
  @ApiOkResponse({ type: GetIssueTemplatesResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  getIssueTemplates(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
  ): Promise<GetIssueTemplatesResponseDTO> {
    return this.templates.issueTemplates({
      username,
      repo: slug,
      requesterId: session?.user?.id,
    });
  }

  @Get(':username/:slug/pull-request-template')
  @SignInOptional()
  @ApiOperation({
    summary: 'Get the pull request template',
    description:
      'The `PULL_REQUEST_TEMPLATE.md` on the default branch, looked for in `.ghost/`, `.github/`, the root and `docs/`, in that order.',
  })
  @ApiOkResponse({ type: GetPullRequestTemplateResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  getPullRequestTemplate(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
  ): Promise<GetPullRequestTemplateResponseDTO> {
    return this.templates.pullRequestTemplates({
      username,
      repo: slug,
      requesterId: session?.user?.id,
    });
  }
}
