import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Loaders } from '../../../../lib/github/loaders.js';
import {
  toLabelNode,
  toUserNode,
  type UserRow,
} from '../../../../lib/github/nodes.js';
import { githubOrigins } from '../../../../lib/github/origins.js';
import { IssuesService } from '../../../../resources/issues/issues.service.js';
import type { GetIssueTemplatesResponseDTO } from '../../../../resources/thread-templates/dto/thread-templates.dto.js';
import { ThreadTemplatesService } from '../../../../services/thread-templates/thread-templates.service.js';
import type { GithubViewer } from '../../../auth/github-request.js';
import { sliceConnection } from '../../connection.js';
import { LabelOrderField, OrderDirection } from '../../enums.js';
import type { LabelOrder } from '../../inputs.js';
import type { RepositoryNode } from '../../types/repository.type.js';
import {
  IssueTemplateNode,
  PullRequestTemplateNode,
  RepositoryContactLinkNode,
} from '../../types/thread-template.type.js';

/** GitHub's issue and pull request template fields of a Repository, as gh reads them for `issue create` and `pr create`. */
@Injectable()
export class ThreadTemplateNodesService {
  // issueTemplates, contactLinks and isBlankIssuesEnabled share one read of the directory per repository node, and a node lives for one request.
  private readonly issueDirectories = new WeakMap<
    RepositoryNode,
    Promise<GetIssueTemplatesResponseDTO>
  >();

  constructor(
    private readonly templates: ThreadTemplatesService,
    private readonly issues: IssuesService,
    private readonly config: ConfigService,
  ) {}

  /** Markdown templates only: GitHub leaves issue forms out of this field, and gh cannot fill one in. */
  async issueTemplates(repository: RepositoryNode) {
    const { templates } = await this.issueDirectory(repository);
    return templates.flatMap((template) =>
      template.kind === 'markdown'
        ? [
            Object.assign(new IssueTemplateNode(), {
              repository,
              labelNames: template.labels,
              assigneeLogins: template.assignees,
              about: template.about || null,
              body: template.body,
              filename: template.file,
              name: template.name,
              title: template.title || null,
            }),
          ]
        : [],
    );
  }

  async contactLinks(repository: RepositoryNode) {
    const { contactLinks } = await this.issueDirectory(repository);
    return contactLinks.map((link) =>
      Object.assign(new RepositoryContactLinkNode(), link),
    );
  }

  async isBlankIssuesEnabled(repository: RepositoryNode) {
    return (await this.issueDirectory(repository)).blankIssuesEnabled;
  }

  /** The default template first, then the template directory's files. */
  async pullRequestTemplates(repository: RepositoryNode) {
    const { defaultTemplate, templates } =
      await this.templates.pullRequestTemplatesOf({
        id: repository.ghostId,
        defaultBranch: repository.defaultBranch,
      });
    return [...(defaultTemplate ? [defaultTemplate] : []), ...templates].map(
      (template) =>
        Object.assign(new PullRequestTemplateNode(), {
          repository,
          body: template.body,
          filename: template.filename,
        }),
    );
  }

  /** The template's labels, oldest first unless `orderBy` says otherwise, as GitHub defaults. */
  async labels(
    template: IssueTemplateNode,
    viewer: GithubViewer | null,
    first?: number,
    last?: number,
    after?: string,
    orderBy?: LabelOrder,
  ) {
    const { labels } = await this.issues.listLabels({
      username: template.repository.ownerLogin,
      repo: template.repository.slug,
      requesterId: viewer?.userId,
    });
    const field = orderBy?.field ?? LabelOrderField.CREATED_AT;
    const ordered = labels
      .filter((label) => template.labelNames.includes(label.name))
      .toSorted((a, b) =>
        field === LabelOrderField.NAME
          ? a.name.localeCompare(b.name)
          : a.createdAt.localeCompare(b.createdAt),
      );
    return sliceConnection(
      (orderBy?.direction === OrderDirection.DESC
        ? ordered.toReversed()
        : ordered
      ).map((label) => toLabelNode(label, template.repository)),
      { first, last, after },
    );
  }

  async assignees(
    template: IssueTemplateNode,
    loaders: Loaders,
    first?: number,
    last?: number,
    after?: string,
  ) {
    const rows = (
      await loaders.usersByLogin.loadMany(template.assigneeLogins)
    ).filter((row): row is UserRow => !!row && !(row instanceof Error));
    return sliceConnection(
      rows.map((row) => toUserNode(row, githubOrigins(this.config))),
      { first, last, after },
    );
  }

  private issueDirectory(repository: RepositoryNode) {
    const known = this.issueDirectories.get(repository);
    if (known) return known;
    const loading = this.templates.issueTemplatesOf({
      id: repository.ghostId,
      defaultBranch: repository.defaultBranch,
    });
    this.issueDirectories.set(repository, loading);
    return loading;
  }
}
