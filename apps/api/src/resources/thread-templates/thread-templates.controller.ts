import { Controller, Get, Param, Query, Session } from '@nestjs/common';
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
  GetPullRequestTemplatesResponseDTO,
  GetThreadTemplateErrorsQueryDTO,
  GetThreadTemplateErrorsResponseDTO,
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

  @Get(':username/:slug/thread-templates/errors')
  @SignInOptional()
  @ApiOperation({
    summary: 'Check the issue templates',
    description:
      "Every problem in the issue template directory in effect at a ref: Markdown templates without front matter or a name, issue forms that break GitHub's syntax, and config.yml keys that are wrong. Each is pinned to its line.",
  })
  @ApiOkResponse({ type: GetThreadTemplateErrorsResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  getThreadTemplateErrors(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetThreadTemplateErrorsQueryDTO,
  ): Promise<GetThreadTemplateErrorsResponseDTO> {
    return this.templates.templateErrors({
      username,
      repo: slug,
      requesterId: session?.user?.id,
      ref: query.ref,
    });
  }

  @Get(':username/:slug/pull-request-templates')
  @SignInOptional()
  @ApiOperation({
    summary: 'List the pull request templates',
    description:
      'The default `PULL_REQUEST_TEMPLATE.md` on the default branch and the files of a `PULL_REQUEST_TEMPLATE/` directory, each looked for in `.ghost/`, `.github/`, the root and `docs/`, in that order.',
  })
  @ApiOkResponse({ type: GetPullRequestTemplatesResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  getPullRequestTemplates(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
  ): Promise<GetPullRequestTemplatesResponseDTO> {
    return this.templates.pullRequestTemplates({
      username,
      repo: slug,
      requesterId: session?.user?.id,
    });
  }
}
