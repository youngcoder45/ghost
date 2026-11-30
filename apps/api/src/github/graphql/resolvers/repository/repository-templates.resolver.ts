import {
  Args,
  Context,
  Int,
  Parent,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';

import type { GraphqlContext } from '../../../../lib/github/loaders.js';
import type { GithubViewer } from '../../../auth/github-request.js';
import { Viewer } from '../../../auth/viewer.decorator.js';
import { LabelOrder } from '../../inputs.js';
import { LabelConnection } from '../../types/label.type.js';
import { RepositoryNode } from '../../types/repository.type.js';
import {
  IssueTemplateNode,
  PullRequestTemplateNode,
  RepositoryContactLinkNode,
} from '../../types/thread-template.type.js';
import { UserConnection } from '../../types/user.type.js';
import { ThreadTemplateNodesService } from './thread-template-nodes.service.js';

@Resolver(() => RepositoryNode)
@AllowAnonymous()
export class RepositoryTemplatesResolver {
  constructor(private readonly templates: ThreadTemplateNodesService) {}

  @ResolveField(() => [IssueTemplateNode], { nullable: true })
  issueTemplates(@Parent() repository: RepositoryNode) {
    return this.templates.issueTemplates(repository);
  }

  @ResolveField(() => [PullRequestTemplateNode], { nullable: true })
  pullRequestTemplates(@Parent() repository: RepositoryNode) {
    return this.templates.pullRequestTemplates(repository);
  }

  @ResolveField(() => [RepositoryContactLinkNode], { nullable: true })
  contactLinks(@Parent() repository: RepositoryNode) {
    return this.templates.contactLinks(repository);
  }

  @ResolveField(() => Boolean)
  isBlankIssuesEnabled(@Parent() repository: RepositoryNode) {
    return this.templates.isBlankIssuesEnabled(repository);
  }
}

@Resolver(() => IssueTemplateNode)
@AllowAnonymous()
export class IssueTemplateResolver {
  constructor(private readonly templates: ThreadTemplateNodesService) {}

  @ResolveField(() => LabelConnection, { nullable: true })
  labels(
    @Parent() template: IssueTemplateNode,
    @Viewer() viewer: GithubViewer | null,
    @Args('first', { type: () => Int, nullable: true }) first?: number,
    @Args('last', { type: () => Int, nullable: true }) last?: number,
    @Args('after', { type: () => String, nullable: true }) after?: string,
    @Args('orderBy', { type: () => LabelOrder, nullable: true })
    orderBy?: LabelOrder,
  ) {
    return this.templates.labels(template, viewer, first, last, after, orderBy);
  }

  @ResolveField(() => UserConnection)
  assignees(
    @Parent() template: IssueTemplateNode,
    @Context() { loaders }: GraphqlContext,
    @Args('first', { type: () => Int, nullable: true }) first?: number,
    @Args('last', { type: () => Int, nullable: true }) last?: number,
    @Args('after', { type: () => String, nullable: true }) after?: string,
  ) {
    return this.templates.assignees(template, loaders, first, last, after);
  }
}

@Resolver(() => PullRequestTemplateNode)
@AllowAnonymous()
export class PullRequestTemplateResolver {
  @ResolveField(() => RepositoryNode)
  repository(@Parent() template: PullRequestTemplateNode) {
    return template.repository;
  }
}
