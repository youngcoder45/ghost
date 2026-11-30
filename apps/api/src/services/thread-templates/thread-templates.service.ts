import { type Database, schema } from '@ghost/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';

import { DATABASE } from '../../database/database.module.js';
import {
  resolveDefaultRef,
  resolveRequestedRef,
} from '../../lib/git/tree/resolve-ref.js';
import { loadIssueTemplates } from '../../lib/thread-templates/issue-templates.js';
import { loadPullRequestTemplate } from '../../lib/thread-templates/pull-request-templates.js';
import type {
  GetIssueTemplatesResponseDTO,
  GetPullRequestTemplateResponseDTO,
  GetThreadTemplateErrorsResponseDTO,
} from '../../resources/thread-templates/dto/thread-templates.dto.js';
import { RepositoryAccessService } from '../git/repository-access/repository-access.service.js';
import { RepositoryMaterializerService } from '../git/materializer/repository-materializer.service.js';

type TemplateRepository = { id: string; defaultBranch: string | null };

/** The issue and pull request templates on a repository's default branch. */
@Injectable()
export class ThreadTemplatesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly access: RepositoryAccessService,
    private readonly materializer: RepositoryMaterializerService,
  ) {}

  async issueTemplates(target: {
    username: string;
    repo: string;
    requesterId?: string;
  }): Promise<GetIssueTemplatesResponseDTO> {
    return this.issueTemplatesOf(await this.access.authorize(target));
  }

  async issueTemplatesOf(
    repository: TemplateRepository,
  ): Promise<GetIssueTemplatesResponseDTO> {
    const { directory, templates, blankIssuesEnabled, contactLinks } =
      await loadIssueTemplates(await this.open(repository));
    const labelNames = templates.flatMap((template) => template.labels);
    const logins = templates.flatMap((template) => template.assignees);
    const [labels, users] = await Promise.all([
      labelNames.length === 0
        ? []
        : this.db
            .select({ name: schema.label.name })
            .from(schema.label)
            .where(
              and(
                eq(schema.label.repositoryId, repository.id),
                inArray(
                  sql`lower(${schema.label.name})`,
                  labelNames.map((name) => name.toLowerCase()),
                ),
              ),
            ),
      logins.length === 0
        ? []
        : this.db
            .select({ username: schema.user.username })
            .from(schema.user)
            .where(
              inArray(
                sql`lower(${schema.user.username})`,
                logins.map((login) => login.toLowerCase()),
              ),
            ),
    ]);
    // Names are answered in the spelling the repository and accounts use, so the new issue form matches them exactly.
    const labelByName = new Map(
      labels.map((label) => [label.name.toLowerCase(), label.name]),
    );
    const userByLogin = new Map(
      users.flatMap((user) =>
        user.username ? [[user.username.toLowerCase(), user.username]] : [],
      ),
    );
    return {
      directory,
      blankIssuesEnabled,
      contactLinks,
      templates: templates.map((template) => ({
        ...template,
        labels: template.labels.flatMap(
          (name) => labelByName.get(name.toLowerCase()) ?? [],
        ),
        assignees: template.assignees.flatMap(
          (login) => userByLogin.get(login.toLowerCase()) ?? [],
        ),
      })),
    };
  }

  async templateErrors({
    ref,
    ...target
  }: {
    username: string;
    repo: string;
    requesterId?: string;
    ref?: string;
  }): Promise<GetThreadTemplateErrorsResponseDTO> {
    const repository = await this.access.authorize(target);
    const { errors } = await loadIssueTemplates(
      await this.open(repository, ref),
    );
    return { errors };
  }

  async pullRequestTemplates(target: {
    username: string;
    repo: string;
    requesterId?: string;
  }): Promise<GetPullRequestTemplateResponseDTO> {
    return this.pullRequestTemplatesOf(await this.access.authorize(target));
  }

  async pullRequestTemplatesOf(
    repository: TemplateRepository,
  ): Promise<GetPullRequestTemplateResponseDTO> {
    const template = await loadPullRequestTemplate(await this.open(repository));
    return { path: template?.path ?? null, body: template?.body ?? null };
  }

  private async open(repository: TemplateRepository, requested?: string) {
    const gitDir = await this.materializer.open(repository);
    const name = requested?.trim();
    return {
      gitDir,
      ref: name
        ? (await resolveRequestedRef({ gitDir, requested: name })).ref
        : await resolveDefaultRef({
            gitDir,
            defaultBranch: repository.defaultBranch,
          }),
    };
  }
}
