import path from 'node:path';

import { type Database, schema } from '@ghost/db';
import { administers, atLeast, organizationRoleOf } from '@ghost/permissions';
import {
  fillLicense,
  findGitignoreTemplate,
  findLicense,
} from '@ghost/templates';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  and,
  asc,
  count,
  eq,
  getTableColumns,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { DATABASE } from '../../database/database.module.js';
import { attachmentKey } from '../../lib/attachments/attachments.js';
import { ownerToken } from '../../lib/codeowners/codeowners.js';
import { InvalidCursorError, keyset } from '../../lib/db/keyset.js';
import { escapeLike, isoTimestamp, sameName } from '../../lib/db/sql.js';
import { errorMessage } from '../../lib/error-message.js';
import { publishEvent } from '../../lib/events/events.js';
import {
  type ArchiveFormat,
  archiveName,
  type SourceArchive,
  streamArchive,
} from '../../lib/git/archive/archive.js';
import { findReadmePath } from '../../lib/git/blob/find-readme.js';
import { mediaTypeFor } from '../../lib/git/blob/media-type.js';
import {
  isTextBlob,
  MAX_BLOB_BYTES,
  readBlob,
  statBlob,
  streamBlob,
} from '../../lib/git/blob/read-blob.js';
import {
  countCommits,
  isSha,
  listCommits,
  readCommit,
  readCommitSummary,
} from '../../lib/git/commits/list-commits.js';
import { runGit, runGitBuffer } from '../../lib/git/exec/run-git.js';
import {
  LFS_POINTER_MAX_BYTES,
  parseLfsPointer,
} from '../../lib/git/lfs/lfs-pointer.js';
import { packRange } from '../../lib/git/merge/merge.js';
import { fileBody } from '../../lib/git/protocol/git-request-body.js';
import { listBranches } from '../../lib/git/refs/list-refs.js';
import { readSubmoduleUrls } from '../../lib/git/submodules/read-submodule-urls.js';
import { submoduleHref } from '../../lib/git/submodules/submodule-href.js';
import { listTags } from '../../lib/git/tags/list-tags.js';
import {
  listPaths,
  listTree,
  type TreeEntry,
} from '../../lib/git/tree/list-tree.js';
import {
  FALLBACK_REF,
  isBranch,
  resolveCommit,
  resolveDefaultRef,
  resolveRevision,
  toBranchRef,
} from '../../lib/git/tree/resolve-ref.js';
import { rootCommit } from '../../lib/git/tree/root-commit.js';
import {
  normalizeBlobPath,
  normalizeTreePath,
} from '../../lib/git/tree/tree-path.js';
import { ZERO_OID } from '../../lib/git/wal/wal.types.js';
import { githubOrigins } from '../../lib/github/origins.js';
import { closeIssue } from '../../lib/issues/close-issue.js';
import { organizationToCreateIn } from '../../lib/organizations/administered-organization.js';
import { PrivateForkingDisabledError } from '../../lib/organizations/organization.errors.js';
import { releaseAssetKey } from '../../lib/releases/release-assets.js';
import { RepositoryForbiddenError } from '../../lib/repositories/access/repository-access.errors.js';
import {
  type Actor,
  acceptedCollaboration,
  basePermissionOf,
  grantedTo,
  organizationMembership,
  ownerNameOf,
  type Repository,
  readableBy,
  roleOf,
  teamRoleOf,
} from '../../lib/repositories/access/repository-access.js';
import {
  ArchivesBusyError,
  BlobNotFoundError,
  BranchNotFoundError,
  CannotForkOwnRepositoryError,
  CommitNotFoundError,
  InvalidRepositoryNameError,
  RepositoryAlreadyForkedError,
  RepositoryHeadsOpenPullRequestError,
  RepositoryNameTakenError,
  TransferNotFoundError,
  TransferTargetError,
} from '../../lib/repositories/repositories.errors.js';
import { titleToSlug } from '../../lib/repositories/slug.js';
import { ownerQualifier } from '../../lib/search/qualifiers.js';
import { withTempDir } from '../../lib/temp-dir.js';
import { CodeownersService } from '../../services/codeowners/codeowners.service.js';
import { BlameService } from '../../services/git/blame/blame.service.js';
import { CodeSearchService } from '../../services/git/code-search/code-search.service.js';
import { RepositoryContributionService } from '../../services/git/contributions/repository-contribution.service.js';
import { RepositoryLanguageService } from '../../services/git/languages/repository-language.service.js';
import { LfsService } from '../../services/git/lfs/lfs.service.js';
import { RepositoryMaterializerService } from '../../services/git/materializer/repository-materializer.service.js';
import { RepositoryPathIndexService } from '../../services/git/path-index/repository-path-index.service.js';
import { RepositoryAccessService } from '../../services/git/repository-access/repository-access.service.js';
import { RepositoryStorageService } from '../../services/git/repository-storage/repository-storage.service.js';
import { PushTransactionService } from '../../services/git/wal/push-transaction.service.js';
import { WalStoreService } from '../../services/git/wal/wal-store.service.js';
import { CommitSigningService } from '../../services/gpg/commit-signing.service.js';
import { CommitVerificationService } from '../../services/gpg/commit-verification.service.js';
import { S3Service } from '../../services/s3/s3.service.js';
import { StorageQuotaService } from '../../services/storage/storage-quota.service.js';
import { UsersService } from '../../services/users/users.service.js';
import { WebhookFanoutService } from '../../services/webhooks/webhook-fanout.service.js';
import { CommitChecksService } from '../checks/commit-checks.service.js';
import { ReleaseArchivesService } from '../releases/release-archives.service.js';
import type {
  GetCodeownersOwnersResponseDTO,
  GetCodeownersResponseDTO,
} from './dto/codeowners.dto.js';
import { CreateRepositoryRequestDTO } from './dto/create-repository.dto.js';
import { GetRepositoriesQueryDTO } from './dto/get-repositories.dto.js';
import type { GetRepositoryBlameResponseDTO } from './dto/get-repository-blame.dto.js';
import type { GetRepositoryBlobResponseDTO } from './dto/get-repository-blob.dto.js';
import type { GetRepositoryBranchesResponseDTO } from './dto/get-repository-branches.dto.js';
import type {
  GetRepositoryCommitResponseDTO,
  GetRepositoryCommitsQueryDTO,
  GetRepositoryCommitsResponseDTO,
} from './dto/get-repository-commits.dto.js';
import type {
  GetRepositoryContentsResponseDTO,
  SubmoduleDTO,
} from './dto/get-repository-contents.dto.js';
import type {
  GetRepositoryContributorsQueryDTO,
  GetRepositoryContributorsResponseDTO,
} from './dto/get-repository-contributors.dto.js';
import type {
  GetRepositoryForksQueryDTO,
  GetRepositoryForksResponseDTO,
} from './dto/get-repository-forks.dto.js';
import type { GetRepositoryLanguagesResponseDTO } from './dto/get-repository-languages.dto.js';
import type { GetRepositoryPathsResponseDTO } from './dto/get-repository-paths.dto.js';
import type { GetRepositoryReadmeResponseDTO } from './dto/get-repository-readme.dto.js';
import type {
  GetRepositoryStargazersQueryDTO,
  GetRepositoryStargazersResponseDTO,
} from './dto/get-repository-stargazers.dto.js';
import type {
  GetRepositoryTagsQueryDTO,
  GetRepositoryTagsResponseDTO,
} from './dto/get-repository-tags.dto.js';
import type { GetViewerRepositoriesResponseDTO } from './dto/get-viewer-repositories.dto.js';
import type {
  SearchCodeRepositoryDTO,
  SearchCodeResponseDTO,
  SearchRepositoryCodeResponseDTO,
} from './dto/search-code.dto.js';
import type { SearchRepositoriesResponseDTO } from './dto/search-repositories.dto.js';
import { UpdateRepositoryRequestDTO } from './dto/update-repository.dto.js';

// `/owner/settings` and `/org/teams` are pages of the owner's own, so no repository may live there.
const RESERVED_REPOSITORY_SLUGS = new Set(['settings', 'teams']);
const DEFAULT_PAGE_SIZE = 20;
const MIN_LANGUAGE_PERCENT = 0.5;
const DEFAULT_SEARCH_LIMIT = 20;
// Each archive is a git process compressing a whole tree; past this, callers are told to come back.
const MAX_ARCHIVES_IN_FLIGHT = 2;

@Injectable()
export class RepositoriesService {
  private readonly logger = new Logger(RepositoriesService.name);
  private archivesInFlight = 0;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly usersService: UsersService,
    private readonly storage: RepositoryStorageService,
    private readonly materializer: RepositoryMaterializerService,
    private readonly pathIndex: RepositoryPathIndexService,
    private readonly languages: RepositoryLanguageService,
    private readonly access: RepositoryAccessService,
    private readonly wal: WalStoreService,
    private readonly contributions: RepositoryContributionService,
    private readonly verification: CommitVerificationService,
    private readonly codeSearch: CodeSearchService,
    private readonly s3: S3Service,
    private readonly fanout: WebhookFanoutService,
    private readonly quota: StorageQuotaService,
    private readonly lfs: LfsService,
    private readonly releaseArchives: ReleaseArchivesService,
    private readonly config: ConfigService,
    private readonly signing: CommitSigningService,
    private readonly pushTransaction: PushTransactionService,
    private readonly commitChecks: CommitChecksService,
    private readonly codeowners: CodeownersService,
    private readonly blame: BlameService,
  ) {}

  /** A README, .gitignore or license asked for becomes the first commit on the default branch, as GitHub's `auto_init` and templates write it. */
  async createRepository(body: CreateRepositoryRequestDTO, userId: string) {
    const visibility = body.visibility ?? 'private';
    const organization = body.organization
      ? await organizationToCreateIn(
          this.db,
          body.organization,
          userId,
          visibility,
        )
      : null;
    const namespace: Namespace = organization ?? { userId };

    const [newRepo] = await this.db
      .insert(schema.repository)
      .values({
        name: body.name,
        // The creator, even of an organization's repository, which the organization owns.
        ownerId: userId,
        organizationId: organizationIdOf(namespace),
        slug: await this.freeSlug(namespace, body.name),
        description: body.description,
        visibility,
        defaultBranch: organization?.settings?.defaultBranch ?? null,
      })
      .returning();

    if (body.readme || body.gitignoreTemplate || body.licenseTemplate)
      await this.commitInitialFiles(newRepo, body, userId).catch(
        async (error: unknown) => {
          // Left in place, the half-made repository would take the name, and a retry would land on a suffixed slug.
          await this.erase(newRepo.id);
          await this.db
            .delete(schema.repository)
            .where(eq(schema.repository.id, newRepo.id));
          throw error;
        },
      );

    return {
      id: newRepo.id,
      slug: newRepo.slug,
    };
  }

  private async commitInitialFiles(
    repository: {
      id: string;
      name: string;
      description: string | null;
      defaultBranch: string | null;
      organizationId: string | null;
    },
    { readme, gitignoreTemplate, licenseTemplate }: CreateRepositoryRequestDTO,
    userId: string,
  ) {
    const gitDir = await this.materializer.open(repository);
    const author = await this.usersService.getUserById(userId);
    const license = licenseTemplate && findLicense(licenseTemplate);
    const files = {
      ...(readme && {
        'README.md': `# ${repository.name}\n${repository.description ? `${repository.description}\n` : ''}`,
      }),
      ...(gitignoreTemplate && {
        '.gitignore': findGitignoreTemplate(gitignoreTemplate)!.source,
      }),
      ...(license && {
        // GitHub names the organization as the holder of its repositories' licenses.
        LICENSE: fillLicense(
          license,
          repository.organizationId
            ? await this.organizationName(repository.organizationId)
            : author.name,
          new Date().getUTCFullYear(),
        ),
      }),
    };
    const sha = await rootCommit({
      gitDir,
      files,
      message: 'Initial commit',
      author: { name: author.name, email: author.email },
      sign: this.signing.signer,
    });
    await withTempDir('ghost-init-', async (directory) => {
      const pack = await packRange({
        gitDir,
        include: [sha],
        exclude: [],
        prefix: path.join(directory, 'init'),
      });
      await this.pushTransaction.commitPush({
        repoId: repository.id,
        transitions: [
          {
            ref: repository.defaultBranch
              ? toBranchRef(repository.defaultBranch)
              : FALLBACK_REF,
            oldOid: ZERO_OID,
            newOid: Buffer.from(sha, 'hex'),
          },
        ],
        body: fileBody(pack.path, pack.size),
        packOffset: 0,
        actor: 'system',
      });
    });
    await this.db
      .update(schema.repository)
      .set({ lastPushedAt: new Date() })
      .where(eq(schema.repository.id, repository.id));
  }

  private async organizationName(organizationId: string) {
    const [row] = await this.db
      .select({ name: schema.organization.name })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId));
    return row!.name;
  }

  async getRepositories(
    username: string,
    requesterId?: string,
    query: GetRepositoriesQueryDTO = {},
  ) {
    const namespace = await this.namespaceNamed(username);

    const list = keyset({
      cursor: query.cursor,
      limit: query.limit ?? DEFAULT_PAGE_SIZE,
      keys: {
        lastPushedAt: schema.repository.lastPushedAt,
        id: schema.repository.id,
      },
    });

    const rows = await this.db
      .select(getTableColumns(schema.repository))
      .from(schema.repository)
      .leftJoin(
        schema.repositoryCollaborator,
        acceptedCollaboration(schema.repository.id, actorOf(requesterId)),
      )
      .leftJoin(
        schema.member,
        organizationMembership(
          schema.repository.organizationId,
          actorOf(requesterId),
        ),
      )
      .where(
        and(
          inNamespace(namespace),
          readableBy(actorOf(requesterId)),
          matching(query.q),
          list.where,
        ),
      )
      .orderBy(...list.orderBy)
      .limit(list.limit);

    const { page, nextCursor, hasMore } = list.page(rows);

    return { repositories: page, nextCursor, hasMore };
  }

  /** Repositories the requester owns, collaborates on, or can reach through an organization, most recently pushed first. */
  async getViewerRepositories(
    requesterId: string,
    query: GetRepositoriesQueryDTO,
  ): Promise<GetViewerRepositoriesResponseDTO> {
    const search = ownerQualifier(query.q ?? '');
    const list = keyset({
      cursor: query.cursor,
      limit: query.limit ?? DEFAULT_PAGE_SIZE,
      keys: {
        lastPushedAt: schema.repository.lastPushedAt,
        id: schema.repository.id,
      },
    });

    const rows = await this.db
      .select({
        id: schema.repository.id,
        owner: ownerNameOf(schema.user, schema.organization),
        name: schema.repository.name,
        slug: schema.repository.slug,
        description: schema.repository.description,
        visibility: schema.repository.visibility,
        lastPushedAt: schema.repository.lastPushedAt,
        ownerId: schema.repository.ownerId,
        organizationId: schema.repository.organizationId,
        collaboratorRole: schema.repositoryCollaborator.role,
        memberRole: schema.member.role,
        teamRole: teamRoleOf(schema.repository.id, actorOf(requesterId)),
        basePermission: basePermissionOf(schema.repository.organizationId),
      })
      .from(schema.repository)
      .innerJoin(schema.user, eq(schema.user.id, schema.repository.ownerId))
      .leftJoin(
        schema.organization,
        eq(schema.organization.id, schema.repository.organizationId),
      )
      .leftJoin(
        schema.repositoryCollaborator,
        acceptedCollaboration(schema.repository.id, actorOf(requesterId)),
      )
      .leftJoin(
        schema.member,
        organizationMembership(
          schema.repository.organizationId,
          actorOf(requesterId),
        ),
      )
      .where(
        and(
          grantedTo(actorOf(requesterId)),
          isNotNull(ownerNameOf(schema.user, schema.organization)),
          matching(search.rest),
          search.owner
            ? sameName(
                ownerNameOf(schema.user, schema.organization),
                search.owner,
              )
            : undefined,
          list.where,
        ),
      )
      .orderBy(...list.orderBy)
      .limit(list.limit);

    const { page, nextCursor, hasMore } = list.page(rows);

    return {
      repositories: page.map(
        ({
          ownerId,
          organizationId,
          collaboratorRole,
          memberRole,
          teamRole,
          basePermission,
          ...row
        }) => ({
          ...row,
          // Every row passed the filter above, so the requester holds some role on it.
          viewerRole: roleOf(
            { ownerId, organizationId },
            { collaboratorRole, memberRole, teamRole, basePermission },
            actorOf(requesterId),
          )!,
        }),
      ),
      nextCursor,
      hasMore,
    };
  }

  /** Public repositories across every owner, most recently pushed first. */
  async searchRepositories(
    query: GetRepositoriesQueryDTO,
  ): Promise<SearchRepositoriesResponseDTO> {
    const search = ownerQualifier(query.q ?? '');
    const list = keyset({
      cursor: query.cursor,
      limit: query.limit ?? DEFAULT_PAGE_SIZE,
      keys: {
        lastPushedAt: schema.repository.lastPushedAt,
        id: schema.repository.id,
      },
    });

    const rows = await this.db
      .select({
        id: schema.repository.id,
        owner: ownerNameOf(schema.user, schema.organization),
        name: schema.repository.name,
        slug: schema.repository.slug,
        description: schema.repository.description,
        lastPushedAt: schema.repository.lastPushedAt,
      })
      .from(schema.repository)
      .innerJoin(schema.user, eq(schema.user.id, schema.repository.ownerId))
      .leftJoin(
        schema.organization,
        eq(schema.organization.id, schema.repository.organizationId),
      )
      .where(
        and(
          eq(schema.repository.visibility, 'public'),
          // an owner without a username has no page to link the repository under
          isNotNull(ownerNameOf(schema.user, schema.organization)),
          matching(search.rest),
          search.owner
            ? sameName(
                ownerNameOf(schema.user, schema.organization),
                search.owner,
              )
            : undefined,
          list.where,
        ),
      )
      .orderBy(...list.orderBy)
      .limit(list.limit);

    const { page, nextCursor, hasMore } = list.page(rows);

    return { repositories: page, nextCursor, hasMore };
  }

  /** Code in public repositories, limited to those opened or pushed to since code search was switched on. */
  async searchCode({
    query,
    cursor,
    limit = DEFAULT_SEARCH_LIMIT,
  }: {
    query: string;
    cursor?: string;
    limit?: number;
  }): Promise<SearchCodeResponseDTO> {
    const { owner, rest } = ownerQualifier(query);
    if (!rest) return { files: [], nextCursor: null };
    // `org:` names public repositories to scan; one that owns none matches nothing.
    const scoped = owner
      ? await this.db
          .select({ id: schema.repository.id })
          .from(schema.repository)
          .innerJoin(schema.user, eq(schema.user.id, schema.repository.ownerId))
          .leftJoin(
            schema.organization,
            eq(schema.organization.id, schema.repository.organizationId),
          )
          .where(
            and(
              sameName(ownerNameOf(schema.user, schema.organization), owner),
              eq(schema.repository.visibility, 'public'),
            ),
          )
      : null;
    if (scoped?.length === 0) return { files: [], nextCursor: null };

    // The index only narrows to shards flagged public; the database is what decides.
    const repositories = new Map<string, SearchCodeRepositoryDTO>();
    const { files, nextCursor } = await this.codeSearch.searchPublic({
      query: rest,
      cursor,
      limit,
      repositoryIds: scoped?.map((row) => row.id),
      visible: async (ids) => {
        if (ids.length === 0) return new Set();
        const rows = await this.db
          .select({
            id: schema.repository.id,
            owner: ownerNameOf(schema.user, schema.organization),
            name: schema.repository.name,
            slug: schema.repository.slug,
          })
          .from(schema.repository)
          .innerJoin(schema.user, eq(schema.user.id, schema.repository.ownerId))
          .leftJoin(
            schema.organization,
            eq(schema.organization.id, schema.repository.organizationId),
          )
          .where(
            and(
              inArray(schema.repository.id, ids),
              eq(schema.repository.visibility, 'public'),
              isNotNull(ownerNameOf(schema.user, schema.organization)),
            ),
          );
        for (const { id, owner, name, slug } of rows) {
          repositories.set(id, { owner: owner!, name, slug });
        }
        return new Set(repositories.keys());
      },
    });

    return {
      files: files.map((hit) => ({
        ...hit,
        repository: repositories.get(hit.repositoryId)!,
      })),
      nextCursor,
    };
  }

  async getRepository({
    username,
    slug,
    requesterId,
  }: {
    username: string;
    slug: string;
    requesterId?: string;
  }) {
    const repository = await this.access.authorize({
      username,
      repo: slug,
      requesterId,
    });
    const [stars, forks, parent] = await Promise.all([
      this.readStars(repository.id, requesterId),

      this.db
        .select({
          forkCount: count(),
          // the viewer's own fork, so the UI can send them there instead of offering another
          viewerForkSlug: requesterId
            ? sql<
                string | null
              >`max(${schema.repository.slug}) filter (where ${schema.repository.ownerId} = ${requesterId})`
            : sql<string | null>`null`,
        })
        .from(schema.repository)
        .where(eq(schema.repository.parentRepositoryId, repository.id)),

      repository.parentRepositoryId
        ? this.db
            .select({
              username: ownerNameOf(schema.user, schema.organization),
              slug: schema.repository.slug,
              name: schema.repository.name,
            })
            .from(schema.repository)
            .innerJoin(
              schema.user,
              eq(schema.user.id, schema.repository.ownerId),
            )
            .leftJoin(
              schema.organization,
              eq(schema.organization.id, schema.repository.organizationId),
            )
            .where(eq(schema.repository.id, repository.parentRepositoryId))
        : [],
    ]);

    return {
      ...repository,
      // Where it lives now, which differs from the requested name after a rename or transfer.
      owner: await this.ownerNameOf(repository.id),
      ...stars,
      forkCount: forks[0]?.forkCount ?? 0,
      viewerForkSlug: forks[0]?.viewerForkSlug ?? null,
      parent: parent[0]?.username
        ? { ...parent[0], username: parent[0].username }
        : null,
    };
  }

  async forkRepository({
    username,
    slug,
    requesterId,
    name,
    description,
    visibility,
    organization,
  }: {
    username: string;
    slug: string;
    requesterId: string;
    name: string;
    description?: string;
    visibility: 'public' | 'private';
    organization?: string;
  }) {
    const parent = await this.access.authorize({
      username,
      repo: slug,
      requesterId,
    });
    if (parent.organizationId && parent.visibility === 'private') {
      const [policy] = await this.db
        .select({ allowed: schema.organizationSettings.allowPrivateForks })
        .from(schema.organizationSettings)
        .where(
          eq(schema.organizationSettings.organizationId, parent.organizationId),
        );
      if (!policy?.allowed) throw new PrivateForkingDisabledError();
    }
    const namespace: Namespace = organization
      ? await organizationToCreateIn(
          this.db,
          organization,
          requesterId,
          visibility,
        )
      : { userId: requesterId };
    if (sameNamespace(namespaceOf(parent), namespace))
      throw new CannotForkOwnRepositoryError();

    // One fork per namespace, so a second press sends the forker to the one they have.
    const [existing] = await this.db
      .select({ slug: schema.repository.slug })
      .from(schema.repository)
      .where(
        and(
          inNamespace(namespace),
          eq(schema.repository.parentRepositoryId, parent.id),
        ),
      );
    if (existing) throw new RepositoryAlreadyForkedError(existing.slug);

    const forkSlug = await this.freeSlug(namespace, name);
    // The fork bills the bytes of the index it copies, however the parent moves on meanwhile.
    const parentLog = await this.wal.readIndex(parent.id);
    const layers = parentLog?.index.layers ?? [];
    const lfsObjects = await this.lfs.objectsOf(parent.id);
    const size = [...layers, ...lfsObjects].reduce(
      (total, { size }) => total + size,
      0,
    );
    const fork = await this.quota.reserve(
      namespace,
      'fork',
      size,
      async (tx) => {
        const [row] = await tx
          .insert(schema.repository)
          .values({
            name,
            description,
            visibility,
            slug: forkSlug,
            ownerId: requesterId,
            organizationId: organizationIdOf(namespace),
            parentRepositoryId: parent.id,
          })
          .returning();
        await publishEvent(tx, {
          type: 'fork.created',
          repositoryId: parent.id,
          actorId: requesterId,
          payload: { forkId: row.id },
        });
        if (layers.length > 0)
          await tx.insert(schema.repositoryLogEntry).values(
            layers.map(({ ulid, size }) => ({
              repositoryId: row.id,
              ulid,
              size,
            })),
          );
        // A failed copy rolls the fork back rather than leaving a row with no log behind it.
        if (parentLog)
          await this.wal.copyLog(parent.id, parentLog.index, row.id);
        await this.lfs.record(tx, lfsObjects, row.id);
        try {
          await this.lfs.copy(lfsObjects, parent.id, row.id);
        } catch (error) {
          // The rollback takes the rows; the objects copied before the failure would outlive them.
          await this.lfs
            .remove(row.id)
            .catch((cleanup: unknown) =>
              this.logger.warn(
                `Removing LFS objects of failed fork ${row.id} failed: ${errorMessage(cleanup)}`,
              ),
            );
          throw error;
        }
        return row;
      },
    );

    return {
      id: fork.id,
      slug: fork.slug,
      username: await this.namespaceName(namespace),
    };
  }

  /** Moves a repository, which only its owner may: the user who owns it, or an owner of its organization. A move to the requester's own account or to an organization they administer happens at once; any other recipient accepts it first. */
  async transferRepository({
    username,
    slug,
    requesterId,
    owner,
  }: {
    username: string;
    slug: string;
    requesterId: string;
    owner: string;
  }) {
    const repository = await this.access.authorize({
      operation: 'admin',
      username,
      repo: slug,
      requesterId,
    });
    if (!atLeast(repository.viewerRole, 'owner')) {
      throw new RepositoryForbiddenError();
    }

    const target = await this.namespaceNamed(owner);
    if (sameNamespace(namespaceOf(repository), target)) {
      throw new TransferTargetError();
    }
    await this.assertSlugFree(target, owner, repository.slug);

    if (await this.holds(target, requesterId)) {
      await this.move(repository, target, requesterId);
      return {
        id: repository.id,
        slug: repository.slug,
        username: await this.namespaceName(target),
        pending: false,
      };
    }

    await this.db
      .insert(schema.repositoryTransfer)
      .values({
        repositoryId: repository.id,
        toUserId: 'userId' in target ? target.userId : null,
        toOrganizationId: organizationIdOf(target),
        requestedById: requesterId,
      })
      .onConflictDoUpdate({
        target: schema.repositoryTransfer.repositoryId,
        set: {
          toUserId: 'userId' in target ? target.userId : null,
          toOrganizationId: organizationIdOf(target),
          requestedById: requesterId,
          createdAt: new Date(),
        },
      });
    return {
      id: repository.id,
      slug: repository.slug,
      username: await this.ownerNameOf(repository.id),
      pending: true,
    };
  }

  /** Transfers waiting for the requester: to their own account, or to an organization they administer. */
  async listIncomingTransfers(requesterId: string) {
    const destination = alias(schema.organization, 'destination');
    const requester = alias(schema.user, 'requester');
    const recipient = alias(schema.user, 'recipient');
    const transfers = await this.db
      .select({
        repositoryId: schema.repository.id,
        repository: {
          owner: ownerNameOf(schema.user, schema.organization),
          slug: schema.repository.slug,
          name: schema.repository.name,
        },
        to: ownerNameOf(recipient, destination),
        requestedByUsername: requester.username,
        createdAt: isoTimestamp(schema.repositoryTransfer.createdAt),
      })
      .from(schema.repositoryTransfer)
      .innerJoin(
        schema.repository,
        eq(schema.repository.id, schema.repositoryTransfer.repositoryId),
      )
      .innerJoin(schema.user, eq(schema.user.id, schema.repository.ownerId))
      .leftJoin(
        schema.organization,
        eq(schema.organization.id, schema.repository.organizationId),
      )
      .leftJoin(
        destination,
        eq(destination.id, schema.repositoryTransfer.toOrganizationId),
      )
      .leftJoin(
        requester,
        eq(requester.id, schema.repositoryTransfer.requestedById),
      )
      .leftJoin(recipient, eq(recipient.id, schema.repositoryTransfer.toUserId))
      .leftJoin(
        schema.member,
        and(
          eq(
            schema.member.organizationId,
            schema.repositoryTransfer.toOrganizationId,
          ),
          eq(schema.member.userId, requesterId),
        ),
      )
      .where(
        or(
          eq(schema.repositoryTransfer.toUserId, requesterId),
          inArray(schema.member.role, ['owner', 'admin']),
        ),
      )
      .orderBy(asc(schema.repositoryTransfer.createdAt));

    return { transfers };
  }

  async acceptTransfer(repositoryId: string, requesterId: string) {
    const transfer = await this.incomingTransfer(repositoryId, requesterId);
    const [repository] = await this.db
      .select()
      .from(schema.repository)
      .where(eq(schema.repository.id, repositoryId));
    const target: Namespace = transfer.toOrganizationId
      ? { organizationId: transfer.toOrganizationId }
      : { userId: requesterId };
    await this.assertSlugFree(
      target,
      await this.namespaceName(target),
      repository.slug,
    );
    await this.move(repository, target, requesterId);
    return {
      id: repository.id,
      slug: repository.slug,
      username: await this.ownerNameOf(repository.id),
    };
  }

  /** The recipient declines, or whoever asked for it withdraws it. */
  async cancelTransfer(repositoryId: string, requesterId: string) {
    const transfer = await this.pendingTransfer(repositoryId);
    if (transfer.requestedById !== requesterId) {
      await this.incomingTransfer(repositoryId, requesterId);
    }
    await this.db
      .delete(schema.repositoryTransfer)
      .where(eq(schema.repositoryTransfer.repositoryId, repositoryId));
  }

  private async pendingTransfer(repositoryId: string) {
    const [transfer] = await this.db
      .select()
      .from(schema.repositoryTransfer)
      .where(eq(schema.repositoryTransfer.repositoryId, repositoryId));
    if (!transfer) throw new TransferNotFoundError();
    return transfer;
  }

  /** A pending transfer addressed to the requester, or to an organization they administer. */
  private async incomingTransfer(repositoryId: string, requesterId: string) {
    const transfer = await this.pendingTransfer(repositoryId);
    const recipient = transfer.toOrganizationId
      ? await this.holds(
          { organizationId: transfer.toOrganizationId },
          requesterId,
        )
      : transfer.toUserId === requesterId;
    if (!recipient) throw new TransferNotFoundError();
    return transfer;
  }

  /** Whether the requester may put a repository in `namespace` without anyone else agreeing: it is theirs, or an organization they administer. */
  private async holds(namespace: Namespace, requesterId: string) {
    if ('userId' in namespace) return namespace.userId === requesterId;
    const [membership] = await this.db
      .select({ role: schema.member.role })
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, namespace.organizationId),
          eq(schema.member.userId, requesterId),
        ),
      );
    return administers(organizationRoleOf(membership?.role));
  }

  private async assertSlugFree(
    namespace: Namespace,
    owner: string,
    slug: string,
  ) {
    const [clash] = await this.db
      .select({ id: schema.repository.id })
      .from(schema.repository)
      .where(
        and(inNamespace(namespace), sameName(schema.repository.slug, slug)),
      );
    if (clash) throw new RepositoryNameTakenError(owner, slug);
  }

  /** Puts the repository in `namespace`, leaving a redirect at its old name and settling any pending transfer. */
  private async move(
    repository: Repository,
    namespace: Namespace,
    actorId: string,
  ) {
    const previous = await this.ownerNameOf(repository.id);
    await this.db.transaction(async (tx) => {
      const installations = await this.fanout.installationsCovering(
        tx,
        repository.id,
      );
      await tx
        .update(schema.repository)
        .set({
          ownerId:
            'userId' in namespace ? namespace.userId : repository.ownerId,
          organizationId: organizationIdOf(namespace),
        })
        .where(eq(schema.repository.id, repository.id));
      // The new owner holds everything already; a collaborator row would only linger.
      if ('userId' in namespace) {
        await tx
          .delete(schema.repositoryCollaborator)
          .where(
            and(
              eq(schema.repositoryCollaborator.repositoryId, repository.id),
              eq(schema.repositoryCollaborator.userId, namespace.userId),
            ),
          );
      }
      await tx
        .delete(schema.repositoryTransfer)
        .where(eq(schema.repositoryTransfer.repositoryId, repository.id));
      await this.leaveRedirect(tx, previous, repository.slug, repository.id);
      await publishEvent(tx, {
        type: 'repository.transferred',
        repositoryId: repository.id,
        actorId,
        payload: { from: previous },
      });
      await this.fanout.repositoryMoved(
        tx,
        repository.id,
        actorId,
        installations,
      );
    });
  }

  /** The newest move wins an old name: a redirect left there by another repository is replaced. */
  private async leaveRedirect(
    tx: Pick<Database, 'insert' | 'delete'>,
    ownerName: string,
    slug: string,
    repositoryId: string,
  ) {
    await tx
      .delete(schema.repositoryRedirect)
      .where(
        and(
          sameName(schema.repositoryRedirect.ownerName, ownerName),
          sameName(schema.repositoryRedirect.slug, slug),
        ),
      );
    await tx
      .insert(schema.repositoryRedirect)
      .values({ ownerName, slug, repositoryId });
  }

  private async ownerNameOf(repositoryId: string) {
    const [row] = await this.db
      .select({ owner: ownerNameOf(schema.user, schema.organization) })
      .from(schema.repository)
      .innerJoin(schema.user, eq(schema.user.id, schema.repository.ownerId))
      .leftJoin(
        schema.organization,
        eq(schema.organization.id, schema.repository.organizationId),
      )
      .where(eq(schema.repository.id, repositoryId));
    return row?.owner ?? '';
  }

  private async namespaceName(namespace: Namespace) {
    if ('userId' in namespace) {
      return (
        (await this.usersService.getUserById(namespace.userId)).username ?? ''
      );
    }
    const [organization] = await this.db
      .select({ slug: schema.organization.slug })
      .from(schema.organization)
      .where(eq(schema.organization.id, namespace.organizationId));
    return organization?.slug ?? '';
  }

  /** By id when the caller resolved the repository already, so a rename in between cannot point an owner and slug at another repository. */
  async updateRepository({
    requesterId,
    changes: { name, description, visibility, defaultBranch },
    ...target
  }: ({ username: string; slug: string } | { repositoryId: string }) & {
    requesterId: string;
    changes: UpdateRepositoryRequestDTO;
  }) {
    const repository =
      'repositoryId' in target
        ? await this.access.authorizeById({
            operation: 'maintain',
            repositoryId: target.repositoryId,
            requesterId,
          })
        : await this.access.authorize({
            operation: 'maintain',
            username: target.username,
            repo: target.slug,
            requesterId,
          });
    // Visibility decides who can see the code at all, which is an admin's call.
    if (
      visibility !== undefined &&
      visibility !== repository.visibility &&
      !atLeast(repository.viewerRole, 'admin')
    ) {
      throw new RepositoryForbiddenError();
    }

    if (defaultBranch !== undefined) {
      const stored = await this.wal.readIndex(repository.id);
      if (!stored?.index.refs.has(`refs/heads/${defaultBranch}`))
        throw new BranchNotFoundError(defaultBranch);
    }

    if (
      [name, description, visibility, defaultBranch].every(
        (change) => change === undefined,
      )
    )
      return { id: repository.id, slug: repository.slug };

    // A form resends the name on every save; recomputing it could hand a suffixed slug a new suffix.
    const newSlug =
      name === undefined || name === repository.name
        ? undefined
        : await this.freeSlug(namespaceOf(repository), name, repository.id);
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.repository)
        .set({ name, description, visibility, defaultBranch, slug: newSlug })
        .where(eq(schema.repository.id, repository.id))
        .returning();
      if (row.slug !== repository.slug) {
        await this.leaveRedirect(
          tx,
          await this.ownerNameOf(repository.id),
          repository.slug,
          repository.id,
        );
      }
      if (
        row.name !== repository.name ||
        row.description !== repository.description ||
        row.visibility !== repository.visibility ||
        row.defaultBranch !== repository.defaultBranch
      ) {
        await publishEvent(tx, {
          type: 'repository.edited',
          repositoryId: repository.id,
          actorId: requesterId,
          payload: {},
        });
      }
      return row;
    });

    // The shards carry the public flag, so public search follows the change now rather than on the next push or page view.
    if (visibility !== undefined && visibility !== repository.visibility) {
      this.reindexCodeSearch(updated).catch((error: unknown) =>
        this.logger.warn(
          `Reindexing ${updated.id} for visibility failed: ${errorMessage(error)}`,
        ),
      );
    }

    return { id: updated.id, slug: updated.slug };
  }

  private async reindexCodeSearch(repository: Repository) {
    const directory = await this.materializer.open(repository);
    await this.codeSearch.index({
      repositoryId: repository.id,
      isPublic: repository.visibility === 'public',
      repoDirectory: directory,
    });
  }

  /** Nothing of the repository outlives a successful call. A failure leaves it tombstoned, unreadable and still listed, so the owner can retry; see docs/0020. */
  async deleteRepository({
    username,
    slug,
    requesterId,
  }: {
    username: string;
    slug: string;
    requesterId: string;
  }) {
    const repository = await this.access.authorize({
      operation: 'admin',
      username,
      repo: slug,
      requesterId,
    });

    const [heading] = await this.db
      .select({
        owner: ownerNameOf(schema.user, schema.organization),
        slug: schema.repository.slug,
        number: schema.issue.number,
      })
      .from(schema.pullRequest)
      .innerJoin(schema.issue, eq(schema.issue.id, schema.pullRequest.issueId))
      .innerJoin(
        schema.repository,
        eq(schema.repository.id, schema.pullRequest.baseRepositoryId),
      )
      .innerJoin(schema.user, eq(schema.user.id, schema.repository.ownerId))
      .leftJoin(
        schema.organization,
        eq(schema.organization.id, schema.repository.organizationId),
      )
      .where(this.openRequestsHeadedBy(repository.id))
      .limit(1);
    if (heading) {
      throw new RepositoryHeadsOpenPullRequestError(
        `${heading.owner}/${heading.slug}#${heading.number}`,
      );
    }

    await this.erase(repository.id);

    await this.db.transaction(async (tx) => {
      // A request opened between the check above and the tombstone. Closing it keeps every open request's head repository alive.
      const stragglers = await tx
        .update(schema.pullRequest)
        .set({ state: 'closed' })
        .where(this.openRequestsHeadedBy(repository.id))
        .returning({ issueId: schema.pullRequest.issueId });
      for (const { issueId } of stragglers) {
        await closeIssue(tx, { issueId, actorId: requesterId });
      }

      await tx
        .delete(schema.repository)
        .where(eq(schema.repository.id, repository.id));
    });
  }

  /** Everything of a repository but its row, which the caller deletes. */
  private async erase(repositoryId: string) {
    await this.wal.tombstone(repositoryId);
    await Promise.all([
      this.wal.purgeEntries(repositoryId),
      this.materializer
        .settle(repositoryId)
        .then(() => this.storage.remove(repositoryId)),
      this.codeSearch.remove(repositoryId),
      this.s3.deleteUnder(releaseAssetKey(repositoryId)),
      this.s3.deleteUnder(attachmentKey(repositoryId)),
      this.lfs.remove(repositoryId),
    ]);
  }

  /** Open requests into other repositories. Requests into this one go with it. */
  private openRequestsHeadedBy(repositoryId: string) {
    return and(
      eq(schema.pullRequest.headRepositoryId, repositoryId),
      ne(schema.pullRequest.baseRepositoryId, repositoryId),
      eq(schema.pullRequest.state, 'open'),
    );
  }

  /** `ownId` is the repository being renamed, which may keep its own slug. */
  private async freeSlug(namespace: Namespace, name: string, ownId?: string) {
    const { slugified, slugifiedWithSuffix } = titleToSlug(name);
    if (!slugified) throw new InvalidRepositoryNameError(name);
    if (RESERVED_REPOSITORY_SLUGS.has(slugified)) return slugifiedWithSuffix;
    const [taken] = await this.db
      .select({ id: schema.repository.id })
      .from(schema.repository)
      .where(
        and(
          inNamespace(namespace),
          sameName(schema.repository.slug, slugified),
        ),
      );
    return !taken || taken.id === ownId ? slugified : slugifiedWithSuffix;
  }

  /** The namespace `/name/…` points at. Organization slugs and usernames never collide, so the order only saves a query. */
  private async namespaceNamed(name: string): Promise<Namespace> {
    const [organization] = await this.db
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(sameName(schema.organization.slug, name));
    if (organization) return { organizationId: organization.id };

    const user = await this.usersService.getUserByUsername(name);
    return { userId: user.id };
  }

  /** Stars are a toggle, so a repeat press is a no-op rather than an error. */
  async starRepository({
    username,
    slug,
    requesterId,
  }: {
    username: string;
    slug: string;
    requesterId: string;
  }) {
    const repository = await this.access.authorize({
      username,
      repo: slug,
      requesterId,
    });

    await this.db.transaction(async (tx) => {
      const starred = await tx
        .insert(schema.stars)
        .values({ userId: requesterId, repositoryId: repository.id })
        .onConflictDoNothing()
        .returning({ id: schema.stars.id });
      if (starred.length === 0) return;
      await publishEvent(tx, {
        type: 'star.created',
        repositoryId: repository.id,
        actorId: requesterId,
        payload: {},
      });
    });

    return this.readStars(repository.id, requesterId);
  }

  async unstarRepository({
    username,
    slug,
    requesterId,
  }: {
    username: string;
    slug: string;
    requesterId: string;
  }) {
    const repository = await this.access.authorize({
      username,
      repo: slug,
      requesterId,
    });

    await this.db.transaction(async (tx) => {
      const unstarred = await tx
        .delete(schema.stars)
        .where(
          and(
            eq(schema.stars.userId, requesterId),
            eq(schema.stars.repositoryId, repository.id),
          ),
        )
        .returning({ id: schema.stars.id });
      if (unstarred.length === 0) return;
      await publishEvent(tx, {
        type: 'star.deleted',
        repositoryId: repository.id,
        actorId: requesterId,
        payload: {},
      });
    });

    return this.readStars(repository.id, requesterId);
  }

  private async readStars(repositoryId: string, requesterId?: string) {
    const [row] = await this.db
      .select({
        starCount: count(),
        // bool_or is null over no rows, and an anonymous viewer has starred nothing
        viewerHasStarred: requesterId
          ? sql<boolean>`coalesce(bool_or(${schema.stars.userId} = ${requesterId}), false)`
          : sql<boolean>`false`,
      })
      .from(schema.stars)
      .where(eq(schema.stars.repositoryId, repositoryId));

    return {
      starCount: row?.starCount ?? 0,
      viewerHasStarred: row?.viewerHasStarred ?? false,
    };
  }

  async getRepositoryContents({
    username,
    repo,
    path = '',
    requesterId,
    ref: requestedRef,
  }: {
    username: string;
    repo: string;
    path?: string;
    requesterId?: string;
    ref?: string;
  }): Promise<GetRepositoryContentsResponseDTO> {
    const prefix = normalizeTreePath(path);

    const { repository, directory, ref, detached } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: requestedRef,
    });

    // a commit is a fixed point in history, so there is no moving tip to index; a branch whose index is still being built reads the same way meanwhile
    const indexed =
      !detached &&
      (await this.pathIndex.ensureIndexed({
        repositoryId: repository.id,
        repoDirectory: directory,
        ref,
      }));

    if (!indexed) {
      const commit = await readCommitSummary({ gitDir: directory, ref });
      // No commit means the ref does not exist yet, i.e. nothing has been pushed.
      if (!commit) {
        return {
          ref,
          path: prefix,
          commitCount: 0,
          commit: null,
          checks: null,
          entries: [],
        };
      }

      const [entries, commitCount, checks] = await Promise.all([
        listTree({ gitDir: directory, ref, prefix }),
        countCommits({ gitDir: directory, range: ref }),
        this.commitChecks.checksFor([repository.id], [commit.sha]),
      ]);
      const submodules = await this.readSubmodules({
        directory,
        ref,
        owner: username,
        repo,
        entries,
      });

      return {
        ref,
        path: prefix,
        commitCount,
        commit,
        checks: checks.get(commit.sha) ?? null,
        // per-entry history would be one walk per path, which only the index makes cheap; a point-in-time listing does without it
        entries: entries.map((entry) => ({
          ...entry,
          lastCommit: null,
          submodule: submodules.get(entry.path) ?? null,
        })),
      };
    }

    const [entries, commitCount] = await Promise.all([
      listTree({ gitDir: directory, ref, prefix }),
      countCommits({ gitDir: directory, range: ref }),
    ]);
    const [commits, submodules] = await Promise.all([
      this.pathIndex.lookup({
        repositoryId: repository.id,
        ref,
        // the root row is the ref's tip, shown above the listing
        paths: ['', ...entries.map((entry) => entry.path)],
      }),
      this.readSubmodules({ directory, ref, owner: username, repo, entries }),
    ]);
    const tip = commits.get('') ?? null;
    const checks = tip
      ? await this.commitChecks.checksFor([repository.id], [tip.sha])
      : null;

    return {
      ref,
      path: prefix,
      commitCount,
      commit: tip,
      checks: (tip && checks?.get(tip.sha)) ?? null,
      entries: entries.map((entry) => ({
        ...entry,
        lastCommit: commits.get(entry.path) ?? null,
        submodule: submodules.get(entry.path) ?? null,
      })),
    };
  }

  /** The `.gitmodules` URL of each gitlink in `entries`, keyed by path. `.gitmodules` is read only when the listing holds a gitlink. */
  private async readSubmodules({
    directory,
    ref,
    owner,
    repo,
    entries,
  }: {
    directory: string;
    ref: string;
    owner: string;
    repo: string;
    entries: TreeEntry[];
  }): Promise<Map<string, SubmoduleDTO>> {
    const gitlinks = entries.filter((entry) => entry.type === 'commit');
    if (gitlinks.length === 0) return new Map();

    const urls = await readSubmoduleUrls({ gitDir: directory, ref });
    const origins = githubOrigins(this.config);

    return new Map(
      gitlinks.flatMap((entry) => {
        const url = urls.get(entry.path);
        if (!url) return [];
        const href = submoduleHref({
          url,
          commit: entry.oid,
          owner,
          repo,
          origins,
        });
        return [[entry.path, { url, href }] as const];
      }),
    );
  }

  async getRepositoryPaths({
    username,
    repo,
    requesterId,
    ref: requestedRef,
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    ref?: string;
  }): Promise<GetRepositoryPathsResponseDTO> {
    const { directory, ref } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: requestedRef,
    });

    // an unborn ref has no tree for ls-tree to read
    if (!(await readCommitSummary({ gitDir: directory, ref }))) {
      return { ref, paths: [] };
    }

    return { ref, paths: await listPaths({ gitDir: directory, ref }) };
  }

  async getRepositoryBlob({
    username,
    repo,
    path,
    requesterId,
    ref: requestedRef,
  }: {
    username: string;
    repo: string;
    path: string;
    requesterId?: string;
    ref?: string;
  }): Promise<GetRepositoryBlobResponseDTO> {
    const filePath = normalizeBlobPath(path);

    const { repository, directory, ref, detached } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: requestedRef,
    });

    // The history lookup needs only the path, so its round trips overlap reading the blob.
    const [blob, lastCommit] = await Promise.all([
      readBlob({ gitDir: directory, ref, path: filePath }),
      (async () => {
        const indexed =
          !detached &&
          (await this.pathIndex.ensureIndexed({
            repositoryId: repository.id,
            repoDirectory: directory,
            ref,
          }));
        // one file is one history walk, cheap enough to skip the index for
        if (!indexed) {
          return readCommitSummary({ gitDir: directory, ref, path: filePath });
        }
        const commits = await this.pathIndex.lookup({
          repositoryId: repository.id,
          ref,
          paths: [filePath],
        });
        return commits.get(filePath) ?? null;
      })(),
    ]);
    if (!blob) throw new BlobNotFoundError(filePath);

    const pointer = blob.content && parseLfsPointer(blob.content);
    const object = pointer && (await this.lfs.find(repository.id, pointer.oid));
    const file = object
      ? {
          size: object.size,
          content:
            object.size > MAX_BLOB_BYTES
              ? null
              : await this.lfs.read(repository.id, pointer.oid),
        }
      : blob;
    const text = isTextBlob(file.content);

    return {
      ref,
      path: filePath,
      oid: blob.oid,
      size: file.size,
      encoding: text ? 'utf-8' : 'base64',
      content: file.content?.toString(text ? 'utf8' : 'base64') ?? null,
      lfs: pointer ? (object ? 'stored' : 'missing') : null,
      commit: lastCommit,
    };
  }

  async getCodeowners({
    username,
    repo,
    requesterId,
    ref: requestedRef,
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    ref?: string;
  }): Promise<GetCodeownersResponseDTO> {
    const { repository, directory, ref } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: requestedRef,
    });
    const loaded = await this.codeowners.load(repository, directory, ref);
    return { path: loaded?.path ?? null, errors: loaded?.errors ?? [] };
  }

  async getCodeownersOwners({
    username,
    repo,
    paths,
    requesterId,
    ref: requestedRef,
  }: {
    username: string;
    repo: string;
    paths: string[];
    requesterId?: string;
    ref?: string;
  }): Promise<GetCodeownersOwnersResponseDTO> {
    const filePaths = paths.map(normalizeBlobPath);
    const { repository, directory, ref } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: requestedRef,
    });
    const loaded = await this.codeowners.load(repository, directory, ref);
    return {
      owners: Object.fromEntries(
        filePaths.map((filePath) => [
          filePath,
          loaded
            ? this.codeowners.ownersOf(loaded, filePath).map(ownerToken)
            : [],
        ]),
      ),
    };
  }

  async getRepositoryReadme({
    username,
    repo,
    requesterId,
    ref: requestedRef,
    path: directoryPath = '',
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    ref?: string;
    /** Directory to look in; the root of the repository when omitted. */
    path?: string;
  }): Promise<GetRepositoryReadmeResponseDTO> {
    const prefix = normalizeTreePath(directoryPath);

    const { directory, ref } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: requestedRef,
    });

    const path = await findReadmePath({ gitDir: directory, ref, prefix });
    if (!path) return { ref, path: null, size: 0, content: null };

    const blob = await readBlob({ gitDir: directory, ref, path });
    if (!blob) return { ref, path: null, size: 0, content: null };

    return {
      ref,
      path,
      size: blob.size,
      content: isTextBlob(blob.content) ? blob.content.toString('utf8') : null,
    };
  }

  async getArchive({
    username,
    repo,
    requesterId,
    ref: requestedRef,
    format,
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    ref?: string;
    format: ArchiveFormat;
  }): Promise<SourceArchive> {
    const { repository, directory, ref, detached } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: requestedRef,
    });
    const commit = await resolveCommit(directory, ref);
    // an empty repository's default branch names no commit yet
    if (!commit) throw new BranchNotFoundError(requestedRef ?? ref);

    const name = archiveName(repository.slug, requestedRef?.trim() || ref);
    // a tag is detached; one with a release has its archives stored and counted
    const release =
      detached && requestedRef
        ? await this.releaseArchives.forTag(repository, requestedRef.trim())
        : null;
    return {
      commit,
      // only a full sha names one commit for good; a push can move a tag, and a short sha can grow ambiguous
      immutable: commit === requestedRef?.trim(),
      filename: `${name}.${format}`,
      open: async () => {
        if (release) {
          return this.releaseArchives.open(repository, release, commit, format);
        }
        // ponytail: per-process cap; move to a shared limiter if the API runs more than one instance.
        if (this.archivesInFlight >= MAX_ARCHIVES_IN_FLIGHT) {
          throw new ArchivesBusyError();
        }
        this.archivesInFlight++;
        const stream = streamArchive({
          gitDir: directory,
          commit,
          format,
          prefix: name,
        });
        stream.once('close', () => this.archivesInFlight--);
        return { stream };
      },
    };
  }

  async getRawBlob({
    username,
    repo,
    path,
    requesterId,
    ref: requestedRef,
  }: {
    username: string;
    repo: string;
    path: string;
    requesterId?: string;
    ref?: string;
  }) {
    const filePath = normalizeBlobPath(path);
    const { repository, directory, ref } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: requestedRef,
    });

    const blob = await statBlob({ gitDir: directory, ref, path: filePath });
    if (!blob) throw new BlobNotFoundError(filePath);

    const filename = filePath.split('/').pop() ?? filePath;
    // A file stored with LFS is served as the object, not its pointer, when the repository holds it.
    const pointer =
      blob.size <= LFS_POINTER_MAX_BYTES &&
      parseLfsPointer(
        await runGitBuffer({
          args: ['cat-file', 'blob', blob.oid],
          gitDir: directory,
        }),
      );
    const object = pointer && (await this.lfs.find(repository.id, pointer.oid));
    if (pointer && object) {
      return {
        oid: blob.oid,
        size: object.size,
        ...mediaTypeFor(filename),
        filename,
        stream: (await this.lfs.download(repository.id, pointer.oid)).stream,
      };
    }

    return {
      oid: blob.oid,
      size: blob.size,
      ...mediaTypeFor(filename),
      filename,
      stream: streamBlob({ gitDir: directory, oid: blob.oid }),
    };
  }

  async getRepositoryBlame({
    username,
    repo,
    path,
    requesterId,
    ref: requestedRef,
  }: {
    username: string;
    repo: string;
    path: string;
    requesterId?: string;
    ref?: string;
  }): Promise<GetRepositoryBlameResponseDTO> {
    const { directory, ref } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: requestedRef,
    });
    // pinned once, so a push landing mid-request cannot pair the blame of one commit with the file of another
    const commit = await resolveCommit(directory, ref);
    if (!commit) throw new BranchNotFoundError(requestedRef ?? ref);

    return {
      ref,
      commit,
      ...(await this.blame.blame({ gitDir: directory, commit, path })),
    };
  }

  async getRepositoryCommits({
    username,
    repo,
    requesterId,
    query,
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    query: GetRepositoryCommitsQueryDTO;
  }): Promise<GetRepositoryCommitsResponseDTO> {
    const { repository, directory, ref } = await this.openRepository({
      username,
      repo,
      requesterId,
      ref: query.ref,
    });

    if (query.cursor && !isSha(query.cursor)) {
      throw new InvalidCursorError();
    }

    // an unborn ref has no history to walk, and git would fail on the revision
    const tip = await runGit({
      args: ['rev-parse', '--quiet', '--verify', '--end-of-options', ref],
      gitDir: directory,
    }).catch(() => '');
    if (!tip.trim()) {
      return { ref, from: 0, to: 0, total: 0, commits: [], nextCursor: null };
    }

    const path = query.path
      ? normalizeTreePath(query.path).slice(0, -1)
      : undefined;

    const [{ commits, nextCursor }, total, before] = await Promise.all([
      listCommits({
        gitDir: directory,
        ref,
        path,
        limit: query.limit ?? DEFAULT_PAGE_SIZE,
        cursor: query.cursor,
      }),
      countCommits({ gitDir: directory, range: ref, path }),
      // commits above the cursor are the pages already behind this one
      query.cursor
        ? countCommits({
            gitDir: directory,
            range: `${query.cursor}..${ref}`,
            path,
          })
        : 0,
    ]);

    const [verdicts, checks] = await Promise.all([
      this.verification.verifyCommits({ gitDir: directory, commits }),
      this.commitChecks.checksFor(
        [repository.id],
        commits.map((commit) => commit.sha),
      ),
    ]);

    return {
      ref,
      from: commits.length ? before + 1 : 0,
      to: before + commits.length,
      total,
      commits: commits.map((commit) => ({
        ...commit,
        verification: verdicts.get(commit.sha) ?? null,
        checks: checks.get(commit.sha) ?? null,
      })),
      nextCursor,
    };
  }

  async getRepositoryCommit({
    username,
    repo,
    sha,
    requesterId,
  }: {
    username: string;
    repo: string;
    sha: string;
    requesterId?: string;
  }): Promise<GetRepositoryCommitResponseDTO> {
    if (!isSha(sha)) throw new CommitNotFoundError(sha);

    const { repository, directory } = await this.openRepository({
      username,
      repo,
      requesterId,
    });

    const commit = await readCommit({ gitDir: directory, sha });
    if (!commit) throw new CommitNotFoundError(sha);

    const [verdicts, checks] = await Promise.all([
      this.verification.verifyCommits({ gitDir: directory, commits: [commit] }),
      this.commitChecks.checksFor([repository.id], [commit.sha]),
    ]);

    return {
      ...commit,
      verification: verdicts.get(commit.sha) ?? null,
      checks: checks.get(commit.sha) ?? null,
    };
  }

  async getCommitPatch({
    username,
    repo,
    sha,
    path,
    requesterId,
  }: {
    username: string;
    repo: string;
    sha: string;
    path?: string;
    requesterId?: string;
  }) {
    if (!isSha(sha)) throw new CommitNotFoundError(sha);

    const { directory } = await this.openRepository({
      username,
      repo,
      requesterId,
    });

    // -1 keeps it to this commit; a merge legitimately produces no patch
    const patch = await runGit({
      args: [
        'format-patch',
        '-1',
        '--stdout',
        '--end-of-options',
        sha,
        ...(path ? ['--', `:(literal)${path}`] : []),
      ],
      gitDir: directory,
    }).catch(() => null);
    if (patch === null) throw new CommitNotFoundError(sha);

    return patch;
  }

  async getRepositoryBranches({
    username,
    repo,
    requesterId,
  }: {
    username: string;
    repo: string;
    requesterId?: string;
  }): Promise<GetRepositoryBranchesResponseDTO> {
    const { directory, ref } = await this.openRepository({
      username,
      repo,
      requesterId,
    });

    const branches = await listBranches(directory);
    const defaultBranch = ref.replace(/^refs\/heads\//, '');

    return {
      defaultBranch: branches.includes(defaultBranch) ? defaultBranch : null,
      branches,
    };
  }

  /** Pages over the tag list in memory: `for-each-ref` has no offset, and listing every ref is cheap next to anything that reads objects. */
  async getRepositoryTags({
    username,
    repo,
    requesterId,
    query,
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    query: GetRepositoryTagsQueryDTO;
  }): Promise<GetRepositoryTagsResponseDTO> {
    const { directory } = await this.openRepository({
      username,
      repo,
      requesterId,
    });

    const tags = await listTags(directory);
    const start = query.cursor
      ? tags.findIndex((tag) => tag.name === query.cursor) + 1
      : 0;
    if (start === 0 && query.cursor) throw new InvalidCursorError();

    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const page = tags.slice(start, start + limit);
    const hasMore = start + limit < tags.length;
    const verdicts = await this.verification.verifyCommits({
      gitDir: directory,
      commits: page.flatMap((tag) =>
        tag.tagSha
          ? [{ sha: tag.tagSha, authorEmail: tag.taggerEmail ?? '' }]
          : [],
      ),
    });

    return {
      tags: page.map(({ tagSha, taggerEmail: _, ...tag }) => ({
        ...tag,
        verification: (tagSha && verdicts.get(tagSha)) || null,
      })),
      nextCursor: hasMore ? (page.at(-1)?.name ?? null) : null,
    };
  }

  async getRepositoryLanguages({
    username,
    repo,
    requesterId,
  }: {
    username: string;
    repo: string;
    requesterId?: string;
  }): Promise<GetRepositoryLanguagesResponseDTO> {
    const { repository, directory, ref } = await this.openRepository({
      username,
      repo,
      requesterId,
    });

    const languages = await this.languages.getLanguages({
      repositoryId: repository.id,
      repoDirectory: directory,
      ref,
    });

    const total = languages.reduce((sum, { bytes }) => sum + bytes, 0);

    const rows = languages.map(({ language, bytes }) => ({
      language,
      bytes,
      percent: (bytes / total) * 100,
    }));
    const shown = rows.filter(({ percent }) => percent >= MIN_LANGUAGE_PERCENT);
    const pooled = rows.filter(({ percent }) => percent < MIN_LANGUAGE_PERCENT);

    if (pooled.length === 0) return { languages: shown };

    return {
      languages: [
        ...shown,
        {
          language: 'Others',
          bytes: pooled.reduce((sum, { bytes }) => sum + bytes, 0),
          percent: pooled.reduce((sum, { percent }) => sum + percent, 0),
        },
      ],
    };
  }

  /** The index only ever holds HEAD, so this searches the default branch whatever the page is showing. */
  async searchRepositoryCode({
    username,
    repo,
    requesterId,
    query,
    cursor,
    limit = DEFAULT_SEARCH_LIMIT,
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    query: string;
    cursor?: string;
    limit?: number;
  }): Promise<SearchRepositoryCodeResponseDTO> {
    const { repository, directory } = await this.openRepository({
      username,
      repo,
      requesterId,
    });

    return this.codeSearch.searchRepository({
      repositoryId: repository.id,
      isPublic: repository.visibility === 'public',
      repoDirectory: directory,
      query,
      cursor,
      limit,
    });
  }

  /** Who starred the repository, most recent first. */
  async getRepositoryStargazers({
    username,
    repo,
    requesterId,
    query = {},
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    query?: GetRepositoryStargazersQueryDTO;
  }): Promise<GetRepositoryStargazersResponseDTO> {
    const repository = await this.access.authorize({
      username,
      repo,
      requesterId,
    });
    const list = keyset({
      cursor: query.cursor,
      limit: query.limit ?? DEFAULT_PAGE_SIZE,
      keys: { starredAt: schema.stars.createdAt, id: schema.stars.id },
    });

    const rows = await this.db
      .select({
        id: schema.stars.id,
        starredAt: schema.stars.createdAt,
        username: schema.user.username,
        name: schema.user.name,
        image: schema.user.image,
      })
      .from(schema.stars)
      .innerJoin(schema.user, eq(schema.user.id, schema.stars.userId))
      .where(and(eq(schema.stars.repositoryId, repository.id), list.where))
      .orderBy(...list.orderBy)
      .limit(list.limit);

    const { page, nextCursor, hasMore } = list.page(rows);

    return {
      // an account without a username has nothing to link to, so it is left out
      stargazers: page.flatMap(
        ({ username: handle, name, image, starredAt }) =>
          handle
            ? [
                {
                  username: handle,
                  name,
                  image,
                  starredAt: starredAt.toISOString(),
                },
              ]
            : [],
      ),
      nextCursor,
      hasMore,
    };
  }

  /** Forks of the repository the requester is allowed to see, newest push first. */
  async getRepositoryForks({
    username,
    repo,
    requesterId,
    query = {},
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    query?: GetRepositoryForksQueryDTO;
  }): Promise<GetRepositoryForksResponseDTO> {
    const repository = await this.access.authorize({
      username,
      repo,
      requesterId,
    });
    const list = keyset({
      cursor: query.cursor,
      limit: query.limit ?? DEFAULT_PAGE_SIZE,
      keys: {
        lastPushedAt: schema.repository.lastPushedAt,
        id: schema.repository.id,
      },
    });

    const rows = await this.db
      .select({
        id: schema.repository.id,
        slug: schema.repository.slug,
        name: schema.repository.name,
        description: schema.repository.description,
        lastPushedAt: schema.repository.lastPushedAt,
        username: ownerNameOf(schema.user, schema.organization),
      })
      .from(schema.repository)
      .innerJoin(schema.user, eq(schema.user.id, schema.repository.ownerId))
      .leftJoin(
        schema.organization,
        eq(schema.organization.id, schema.repository.organizationId),
      )
      .leftJoin(
        schema.repositoryCollaborator,
        acceptedCollaboration(schema.repository.id, actorOf(requesterId)),
      )
      .leftJoin(
        schema.member,
        organizationMembership(
          schema.repository.organizationId,
          actorOf(requesterId),
        ),
      )
      .where(
        and(
          eq(schema.repository.parentRepositoryId, repository.id),
          // a private fork is the forker's business, not the parent's
          readableBy(actorOf(requesterId)),
          list.where,
        ),
      )
      .orderBy(...list.orderBy)
      .limit(list.limit);

    const { page, nextCursor, hasMore } = list.page(rows);

    return {
      forks: page.flatMap((row) =>
        row.username
          ? [
              {
                username: row.username,
                slug: row.slug,
                name: row.name,
                description: row.description,
                lastPushedAt: row.lastPushedAt.toISOString(),
              },
            ]
          : [],
      ),
      nextCursor,
      hasMore,
    };
  }

  /** Authors of the default branch, most commits first, read from the index. */
  async getRepositoryContributors({
    username,
    repo,
    requesterId,
    query = {},
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    query?: GetRepositoryContributorsQueryDTO;
  }): Promise<GetRepositoryContributorsResponseDTO> {
    const repository = await this.access.authorize({
      username,
      repo,
      requesterId,
    });

    const { contributors, totalCommits, totalContributors } =
      await this.contributions.listContributors({
        repositoryId: repository.id,
        limit: query.limit,
      });

    return {
      contributors: contributors.map((row) => ({
        username: row.username,
        name: row.authorName,
        image: row.image,
        commits: row.commits,
        percent: totalCommits > 0 ? (row.commits / totalCommits) * 100 : 0,
        lastCommittedAt: row.lastCommittedAt.toISOString(),
      })),
      totalCommits,
      totalContributors,
    };
  }

  /** Resolves the requested branch, tag or sha to a revision. `detached` marks a tag or sha, which has no moving tip and so is never indexed. */
  private async openRepository({
    username,
    repo,
    requesterId,
    ref: requested,
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    ref?: string;
  }) {
    const repository = await this.access.authorize({
      username,
      repo,
      requesterId,
    });

    const directory = await this.materializer.open(repository);
    // Pushes index too; this catches repositories that predate code search, while the objects are already on disk.
    this.codeSearch.indexInBackground({
      repositoryId: repository.id,
      isPublic: repository.visibility === 'public',
      repoDirectory: directory,
    });

    // Indexed while the objects are hot, so the profile graph never materializes. Not awaited: a first build walks the whole history.
    this.contributions
      .sync({ repositoryId: repository.id, repoDirectory: directory })
      .catch((error: unknown) =>
        this.logger.warn(
          `Contribution index update failed for ${repository.id}: ${errorMessage(error)}`,
        ),
      );

    const name = requested?.trim();
    if (!name) {
      return {
        repository,
        directory,
        detached: false,
        ref: await resolveDefaultRef({
          gitDir: directory,
        }),
      };
    }

    // Pages almost always name a branch; one exact lookup settles that without listing every branch and tag.
    const branch = name.replace(/^refs\/heads\//, '');
    if (await isBranch(directory, branch)) {
      return {
        repository,
        directory,
        detached: false,
        ref: `refs/heads/${branch}`,
      };
    }

    const [branches, tags] = await Promise.all([
      listBranches(directory),
      listTags(directory),
    ]);
    const resolved = await resolveRevision({
      gitDir: directory,
      branches,
      tags,
      requested: name,
    });
    if (resolved) return { repository, directory, ...resolved };

    throw new BranchNotFoundError(name);
  }
}

function actorOf(requesterId: string | undefined): Actor {
  return requesterId ? { userId: requesterId } : null;
}

/** Where a repository's slug has to be unique: its organization, or its owner's own repositories. */
type Namespace = { organizationId: string } | { userId: string };

function inNamespace(namespace: Namespace) {
  return 'organizationId' in namespace
    ? eq(schema.repository.organizationId, namespace.organizationId)
    : and(
        eq(schema.repository.ownerId, namespace.userId),
        isNull(schema.repository.organizationId),
      );
}

function sameNamespace(a: Namespace, b: Namespace) {
  return 'organizationId' in a
    ? 'organizationId' in b && a.organizationId === b.organizationId
    : 'userId' in b && a.userId === b.userId;
}

function organizationIdOf(namespace: Namespace) {
  return 'organizationId' in namespace ? namespace.organizationId : null;
}

function namespaceOf(
  repository: Pick<Repository, 'ownerId' | 'organizationId'>,
): Namespace {
  return repository.organizationId
    ? { organizationId: repository.organizationId }
    : { userId: repository.ownerId };
}

/** Name or description contains `q`, ignoring case. A blank query filters nothing. */
function matching(q: string | undefined) {
  const needle = q?.trim();
  if (!needle) return undefined;

  const pattern = `%${escapeLike(needle)}%`;
  return or(
    ilike(schema.repository.name, pattern),
    ilike(schema.repository.description, pattern),
  );
}

/** One extra row was fetched: it only tells us whether another page exists. */
