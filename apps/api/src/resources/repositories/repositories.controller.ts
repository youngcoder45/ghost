import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Res,
  Session,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import type { Response } from 'express';
import { SignInOptional } from '../../auth/api-key-auth.guard.js';
import { ErrorResponseDTO } from '../../domain/http.js';
import { sendArchive } from '../../lib/http/send-archive.js';
import {
  CreateRepositoryRequestDTO,
  CreateRepositoryResponseDTO,
} from './dto/create-repository.dto.js';
import {
  GetRepositoriesQueryDTO,
  GetRepositoriesResponseDTO,
} from './dto/get-repositories.dto.js';
import { GetRepositoryArchiveQueryDTO } from './dto/get-repository-archive.dto.js';
import { GetRepositoryBlameResponseDTO } from './dto/get-repository-blame.dto.js';
import {
  GetRepositoryBlobQueryDTO,
  GetRepositoryBlobResponseDTO,
} from './dto/get-repository-blob.dto.js';
import { GetRepositoryBranchesResponseDTO } from './dto/get-repository-branches.dto.js';
import {
  GetRepositoryTagsQueryDTO,
  GetRepositoryTagsResponseDTO,
} from './dto/get-repository-tags.dto.js';
import { GetRepositoryLanguagesResponseDTO } from './dto/get-repository-languages.dto.js';
import {
  GetRepositoryForksQueryDTO,
  GetRepositoryForksResponseDTO,
} from './dto/get-repository-forks.dto.js';
import {
  GetRepositoryContributorsQueryDTO,
  GetRepositoryContributorsResponseDTO,
} from './dto/get-repository-contributors.dto.js';
import {
  GetRepositoryStargazersQueryDTO,
  GetRepositoryStargazersResponseDTO,
} from './dto/get-repository-stargazers.dto.js';
import {
  GetCommitPatchQueryDTO,
  GetRepositoryCommitResponseDTO,
  GetRepositoryCommitsQueryDTO,
  GetRepositoryCommitsResponseDTO,
} from './dto/get-repository-commits.dto.js';
import {
  GetRepositoryContentsQueryDTO,
  GetRepositoryContentsResponseDTO,
} from './dto/get-repository-contents.dto.js';
import {
  GetRepositoryPathsQueryDTO,
  GetRepositoryPathsResponseDTO,
} from './dto/get-repository-paths.dto.js';
import {
  GetRepositoryReadmeQueryDTO,
  GetRepositoryReadmeResponseDTO,
} from './dto/get-repository-readme.dto.js';
import { StarRepositoryResponseDTO } from './dto/star-repository.dto.js';
import {
  ForkRepositoryRequestDTO,
  ForkRepositoryResponseDTO,
  TransferRepositoryRequestDTO,
  TransferRepositoryResponseDTO,
} from './dto/fork-repository.dto.js';
import {
  SearchCodeQueryDTO,
  SearchRepositoryCodeResponseDTO,
} from './dto/search-code.dto.js';
import { UpdateRepositoryRequestDTO } from './dto/update-repository.dto.js';
import { GetViewerRepositoriesResponseDTO } from './dto/get-viewer-repositories.dto.js';
import { ExpensiveRead } from '../../rate-limit/rate-limit.guard.js';
import { RepositoryEntity } from './entities/repository.entity.js';
import { RepositoriesService } from './repositories.service.js';
import { TransformToLowercasePipe } from '../../pipes/transform-to-lowercase/transform-to-lowercase.pipe.js';

@Controller('repositories')
@ApiTags('Repositories')
export class RepositoriesController {
  private readonly logger = new Logger(RepositoriesController.name);

  constructor(private readonly repositoriesService: RepositoriesService) {}

  @Post()
  @ApiOperation({
    summary: 'Create Repository',
    description: 'Create Repository',
  })
  @ApiCreatedResponse({
    type: CreateRepositoryResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  createRepository(
    @Body() body: CreateRepositoryRequestDTO,
    @Session() session: UserSession,
  ) {
    return this.repositoriesService.createRepository(body, session.user.id);
  }

  @Get()
  @ApiOperation({
    summary: 'List my repositories',
    description:
      "Repositories the signed-in user owns or collaborates on, most recently pushed first, with the user's role on each. Pages are cursor-based: pass a response `nextCursor` back as `cursor`.",
  })
  @ApiOkResponse({
    type: GetViewerRepositoriesResponseDTO,
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDTO,
  })
  getViewerRepositories(
    @Session() session: UserSession,
    @Query() query: GetRepositoriesQueryDTO,
  ): Promise<GetViewerRepositoriesResponseDTO> {
    return this.repositoriesService.getViewerRepositories(
      session.user.id,
      query,
    );
  }

  @Get(':username')
  @ApiOperation({
    summary: 'Get repositories for username',
    description: 'Get repositories for username',
  })
  @ApiOkResponse({
    type: GetRepositoriesResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  @SignInOptional()
  getRepositories(
    @Param('username', TransformToLowercasePipe) username: string,
    @Session() session: UserSession,
    @Query() query: GetRepositoriesQueryDTO,
  ) {
    return this.repositoriesService.getRepositories(
      username,
      session?.user?.id,
      query,
    );
  }

  @Get(':username/:slug')
  @SignInOptional()
  @ApiOperation({
    summary: 'Get repository details',
    description: 'Get a single repository by owner username and slug',
  })
  @ApiOkResponse({
    type: RepositoryEntity,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepository(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug', TransformToLowercasePipe) slug: string,
    @Session() session: UserSession | undefined,
  ) {
    return this.repositoriesService.getRepository({
      username,
      slug,
      requesterId: session?.user?.id,
    });
  }

  @Patch(':username/:slug')
  @ApiOperation({
    summary: 'Update repository settings',
    description:
      'Rename, describe, change visibility or pick the default branch. Owner only. Omitted fields are left as they are.',
  })
  @ApiOkResponse({
    type: CreateRepositoryResponseDTO,
  })
  @ApiForbiddenResponse({
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    description:
      'The repository, or the requested default branch, does not exist.',
    type: ErrorResponseDTO,
  })
  updateRepository(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Body() body: UpdateRepositoryRequestDTO,
    @Session() session: UserSession,
  ): Promise<CreateRepositoryResponseDTO> {
    return this.repositoriesService.updateRepository({
      username,
      slug,
      requesterId: session.user.id,
      changes: body,
    });
  }

  @Delete(':username/:slug')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete repository',
    description:
      'Deletes the repository with its issues, pull requests and stars, and everything it stored. Owner only. Forks are kept and detached; closed and merged pull requests this repository opened elsewhere are kept without it.',
  })
  @ApiNoContentResponse()
  @ApiConflictResponse({
    description:
      'The repository heads an open pull request into another repository.',
    type: ErrorResponseDTO,
  })
  @ApiForbiddenResponse({
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  deleteRepository(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession,
  ): Promise<void> {
    return this.repositoriesService.deleteRepository({
      username,
      slug,
      requesterId: session.user.id,
    });
  }

  @Post(':username/:slug/fork')
  @ApiOperation({
    summary: 'Fork repository',
    description:
      'Copy a repository under the requester. One fork per repository per owner.',
  })
  @ApiCreatedResponse({
    type: ForkRepositoryResponseDTO,
  })
  @ApiConflictResponse({
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  forkRepository(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Body() body: ForkRepositoryRequestDTO,
    @Session() session: UserSession,
  ) {
    return this.repositoriesService.forkRepository({
      username,
      slug,
      ...body,
      // Last, so a body that names a requesterId cannot fork as someone else.
      requesterId: session.user.id,
    });
  }

  @Post(':username/:slug/transfer')
  @ApiOperation({
    summary: 'Transfer repository',
    description:
      "Owner only. Moves at once to the requester's own account or an organization they administer; any other recipient accepts first. The old name keeps redirecting.",
  })
  @ApiCreatedResponse({
    type: TransferRepositoryResponseDTO,
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDTO,
  })
  @ApiForbiddenResponse({
    type: ErrorResponseDTO,
  })
  @ApiConflictResponse({
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  transferRepository(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Body() body: TransferRepositoryRequestDTO,
    @Session() session: UserSession,
  ): Promise<TransferRepositoryResponseDTO> {
    return this.repositoriesService.transferRepository({
      username,
      slug,
      requesterId: session.user.id,
      owner: body.owner,
    });
  }

  @Post(':username/:slug/star')
  @ApiOperation({
    summary: 'Star repository',
    description:
      'Star a repository. Starring twice leaves the count unchanged.',
  })
  @ApiOkResponse({
    type: StarRepositoryResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  starRepository(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession,
  ) {
    return this.repositoriesService.starRepository({
      username,
      slug,
      requesterId: session.user.id,
    });
  }

  @Delete(':username/:slug/star')
  @ApiOperation({
    summary: 'Unstar repository',
    description: "Remove the requester's star from a repository.",
  })
  @ApiOkResponse({
    type: StarRepositoryResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  unstarRepository(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession,
  ) {
    return this.repositoriesService.unstarRepository({
      username,
      slug,
      requesterId: session.user.id,
    });
  }

  @Get(':username/:slug/contents')
  @SignInOptional()
  @ApiOperation({
    summary: 'List repository contents',
    description:
      'One level of a directory at the requested ref - a branch or a commit sha - or the default branch when none is given, with the newest commit touching each entry. Directories report the newest commit anywhere beneath them.',
  })
  @ApiOkResponse({
    type: GetRepositoryContentsResponseDTO,
  })
  @ApiBadRequestResponse({
    description:
      'The `path` query parameter is not a repository-relative directory.',
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryContents(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryContentsQueryDTO,
  ): Promise<GetRepositoryContentsResponseDTO> {
    return this.repositoriesService.getRepositoryContents({
      username,
      repo: slug,
      path: query.path,
      ref: query.ref,
      requesterId: session?.user?.id,
    });
  }

  @Get(':username/:slug/paths')
  @ExpensiveRead()
  @ApiTooManyRequestsResponse({ type: ErrorResponseDTO })
  @SignInOptional()
  @ApiOperation({
    summary: 'List every file path',
    description:
      'Every file in the repository at the requested ref - a branch, tag or commit sha - or the default branch when none is given, for finding a file by name. Unlike code search, it reads the ref directly, so it needs no index.',
  })
  @ApiOkResponse({
    type: GetRepositoryPathsResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryPaths(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryPathsQueryDTO,
  ): Promise<GetRepositoryPathsResponseDTO> {
    return this.repositoriesService.getRepositoryPaths({
      username,
      repo: slug,
      ref: query.ref,
      requesterId: session?.user?.id,
    });
  }

  @Get(':username/:slug/readme')
  @SignInOptional()
  @ApiOperation({
    summary: 'Read the README',
    description:
      'The README of a directory - the root of the repository when no `path` is given - at the requested ref.',
  })
  @ApiOkResponse({
    type: GetRepositoryReadmeResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryReadme(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryReadmeQueryDTO,
  ): Promise<GetRepositoryReadmeResponseDTO> {
    return this.repositoriesService.getRepositoryReadme({
      username,
      repo: slug,
      ref: query.ref,
      path: query.path,
      requesterId: session?.user?.id,
    });
  }

  @Get(':username/:slug/blob')
  @SignInOptional()
  @ApiOperation({
    summary: 'Read a file',
    description:
      'Contents of a single file at the requested ref - a branch or a commit sha - or the default branch when none is given. Binary files come back base64-encoded, and a file past the inline size limit comes back without contents.',
  })
  @ApiOkResponse({
    type: GetRepositoryBlobResponseDTO,
  })
  @ApiBadRequestResponse({
    description:
      'The `path` query parameter is not a repository-relative file.',
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryBlob(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryBlobQueryDTO,
  ): Promise<GetRepositoryBlobResponseDTO> {
    return this.repositoriesService.getRepositoryBlob({
      username,
      repo: slug,
      path: query.path,
      ref: query.ref,
      requesterId: session?.user?.id,
    });
  }

  @Get(':username/:slug/blame')
  @ExpensiveRead()
  @ApiTooManyRequestsResponse({ type: ErrorResponseDTO })
  @SignInOptional()
  @ApiOperation({
    summary: 'Blame a file',
    description:
      'The commit that last changed each line of a text file, as runs of lines, at the requested ref or the default branch. Answers are cached by commit and path.',
  })
  @ApiOkResponse({ type: GetRepositoryBlameResponseDTO })
  @ApiBadRequestResponse({
    description:
      'The `path` query parameter is not a repository-relative file.',
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  @ApiUnprocessableEntityResponse({
    description:
      'The file is binary, stored with Git LFS, or too large to show inline.',
    type: ErrorResponseDTO,
  })
  getRepositoryBlame(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryBlobQueryDTO,
  ): Promise<GetRepositoryBlameResponseDTO> {
    return this.repositoriesService.getRepositoryBlame({
      username,
      repo: slug,
      path: query.path,
      ref: query.ref,
      requesterId: session?.user?.id,
    });
  }

  @Get(':username/:slug/raw')
  @SignInOptional()
  @ApiOperation({
    summary: 'Download a file',
    description:
      'The raw bytes of a file. Images, audio, video and PDFs are served inline for the browser to render; everything else downloads.',
  })
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  async getRawBlob(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryBlobQueryDTO,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const blob = await this.repositoriesService.getRawBlob({
      username,
      repo: slug,
      path: query.path,
      ref: query.ref,
      requesterId: session?.user?.id,
    });

    response.set({
      'Content-Type': blob.type,
      'Content-Length': String(blob.size),
      'Content-Disposition': `${blob.inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(blob.filename)}"`,
      // the bytes are user-controlled: never sniffed, never scripted
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      // content is addressed by commit-stable oid, so a hit can never be stale
      'Cache-Control': 'private, max-age=31536000, immutable',
      ETag: `"${blob.oid}"`,
    });

    return new StreamableFile(blob.stream);
  }

  @Get(':username/:slug/archive')
  @ExpensiveRead()
  @ApiTooManyRequestsResponse({ type: ErrorResponseDTO })
  @SignInOptional()
  @ApiOperation({
    summary: 'Download a source archive',
    description:
      'The files at a branch, tag or commit as a zip or gzipped tarball, under one top-level folder named `<repo>-<ref>`. Files stored with LFS are archived as their pointers. The ETag is the commit, so a conditional request is answered without building the archive.',
  })
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  @ApiServiceUnavailableResponse({ type: ErrorResponseDTO })
  async getArchive(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryArchiveQueryDTO,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const archive = await this.repositoriesService.getArchive({
      username,
      repo: slug,
      ref: query.ref,
      format: query.format,
      requesterId: session?.user?.id,
    });

    await sendArchive(response, archive, {
      format: query.format,
      ifNoneMatch,
      logger: this.logger,
    });
  }

  @Get(':username/:slug/commits')
  @SignInOptional()
  @ApiOperation({
    summary: 'List commits',
    description:
      'History of a branch or commit, newest first, optionally narrowed to one path. Pages are cursor-based: pass a response `nextCursor` back as `cursor`.',
  })
  @ApiOkResponse({
    type: GetRepositoryCommitsResponseDTO,
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryCommits(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryCommitsQueryDTO,
  ): Promise<GetRepositoryCommitsResponseDTO> {
    return this.repositoriesService.getRepositoryCommits({
      username,
      repo: slug,
      requesterId: session?.user?.id,
      query,
    });
  }

  @Get(':username/:slug/commits/:sha')
  @SignInOptional()
  @ApiOperation({
    summary: 'Read a commit',
    description:
      'One commit with the paths it changed, against its first parent. Accepts a full sha or any unambiguous prefix.',
  })
  @ApiOkResponse({
    type: GetRepositoryCommitResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryCommit(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Param('sha') sha: string,
    @Session() session: UserSession | undefined,
  ): Promise<GetRepositoryCommitResponseDTO> {
    return this.repositoriesService.getRepositoryCommit({
      username,
      repo: slug,
      sha,
      requesterId: session?.user?.id,
    });
  }

  @Get(':username/:slug/commits/:sha/patch')
  @SignInOptional()
  @ApiOperation({
    summary: 'Read a commit as a patch',
    description: 'The commit as a git patch file, unparsed.',
  })
  @ApiOkResponse({
    content: {
      'text/x-patch': {
        example: '',
      },
    },
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  async getCommitPatch(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Param('sha') sha: string,
    @Query() query: GetCommitPatchQueryDTO,
    @Session() session: UserSession | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const patch = await this.repositoriesService.getCommitPatch({
      username,
      repo: slug,
      sha,
      path: query.path,
      requesterId: session?.user?.id,
    });

    response.set({
      'Content-Type': 'text/x-patch; charset=utf-8',
      'Content-Disposition': `inline; filename="${sha}.patch"`,
      'X-Content-Type-Options': 'nosniff',
    });

    return patch;
  }

  @Get(':username/:slug/branches')
  @SignInOptional()
  @ApiOperation({
    summary: 'List repository branches',
    description: 'Every branch of the repository, and which one it opens on.',
  })
  @ApiOkResponse({
    type: GetRepositoryBranchesResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryBranches(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
  ): Promise<GetRepositoryBranchesResponseDTO> {
    return this.repositoriesService.getRepositoryBranches({
      username,
      repo: slug,
      requesterId: session?.user?.id,
    });
  }

  @Get(':username/:slug/tags')
  @SignInOptional()
  @ApiOperation({
    summary: 'List repository tags',
    description:
      'Every tag, newest first, with the commit each one points at. Pages are cursor-based: pass a response `nextCursor` back as `cursor`.',
  })
  @ApiOkResponse({
    type: GetRepositoryTagsResponseDTO,
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryTags(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryTagsQueryDTO,
  ): Promise<GetRepositoryTagsResponseDTO> {
    return this.repositoriesService.getRepositoryTags({
      username,
      repo: slug,
      requesterId: session?.user?.id,
      query,
    });
  }

  @Get(':username/:slug/languages')
  @SignInOptional()
  @ApiOperation({
    summary: 'Language breakdown',
    description: 'Bytes per language on the default branch, largest first',
  })
  @ApiOkResponse({
    type: GetRepositoryLanguagesResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryLanguages(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
  ): Promise<GetRepositoryLanguagesResponseDTO> {
    return this.repositoriesService.getRepositoryLanguages({
      username,
      repo: slug,
      requesterId: session?.user?.id,
    });
  }

  @Get(':username/:slug/search')
  @ExpensiveRead()
  @ApiTooManyRequestsResponse({ type: ErrorResponseDTO })
  @SignInOptional()
  @ApiOperation({
    summary: 'Search code',
    description:
      'Full-text and regex search over the files on the default branch, powered by zoekt.',
  })
  @ApiOkResponse({
    type: SearchRepositoryCodeResponseDTO,
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  @ApiServiceUnavailableResponse({
    type: ErrorResponseDTO,
  })
  searchRepositoryCode(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: SearchCodeQueryDTO,
  ): Promise<SearchRepositoryCodeResponseDTO> {
    return this.repositoriesService.searchRepositoryCode({
      username,
      repo: slug,
      requesterId: session?.user?.id,
      query: query.q,
      cursor: query.cursor,
      limit: query.limit,
    });
  }

  @Get(':username/:slug/stargazers')
  @SignInOptional()
  @ApiOperation({
    summary: 'List stargazers',
    description:
      'Who starred the repository, most recently first. Pages are cursor-based: pass a response `nextCursor` back as `cursor`.',
  })
  @ApiOkResponse({
    type: GetRepositoryStargazersResponseDTO,
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryStargazers(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryStargazersQueryDTO,
  ): Promise<GetRepositoryStargazersResponseDTO> {
    return this.repositoriesService.getRepositoryStargazers({
      username,
      repo: slug,
      requesterId: session?.user?.id,
      query,
    });
  }

  @Get(':username/:slug/forks')
  @SignInOptional()
  @ApiOperation({
    summary: 'List forks',
    description:
      'Forks of the repository, newest push first. A private fork is only listed to its own owner.',
  })
  @ApiOkResponse({
    type: GetRepositoryForksResponseDTO,
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryForks(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryForksQueryDTO,
  ): Promise<GetRepositoryForksResponseDTO> {
    return this.repositoriesService.getRepositoryForks({
      username,
      repo: slug,
      requesterId: session?.user?.id,
      query,
    });
  }

  @Get(':username/:slug/contributors')
  @SignInOptional()
  @ApiOperation({
    summary: 'List contributors',
    description:
      'Authors of the default branch, most commits first, read from the contribution index with linked Ghost accounts. Never materializes the repository.',
  })
  @ApiOkResponse({
    type: GetRepositoryContributorsResponseDTO,
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDTO,
  })
  getRepositoryContributors(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('slug') slug: string,
    @Session() session: UserSession | undefined,
    @Query() query: GetRepositoryContributorsQueryDTO,
  ): Promise<GetRepositoryContributorsResponseDTO> {
    return this.repositoriesService.getRepositoryContributors({
      username,
      repo: slug,
      requesterId: session?.user?.id,
      query,
    });
  }
}
