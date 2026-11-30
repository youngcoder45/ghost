import { Field, ObjectType } from '@nestjs/graphql';

import { URI } from '../scalars.js';
import type { RepositoryNode } from './repository.type.js';

@ObjectType('IssueTemplate')
export class IssueTemplateNode {
  repository: RepositoryNode;
  labelNames: string[];
  assigneeLogins: string[];

  @Field(() => String, { nullable: true })
  about: string | null;

  @Field(() => String, { nullable: true })
  body: string | null;

  @Field()
  filename: string;

  @Field()
  name: string;

  @Field(() => String, { nullable: true })
  title: string | null;
}

@ObjectType('PullRequestTemplate')
export class PullRequestTemplateNode {
  repository: RepositoryNode;

  @Field(() => String, { nullable: true })
  body: string | null;

  @Field(() => String, { nullable: true })
  filename: string | null;
}

@ObjectType('RepositoryContactLink')
export class RepositoryContactLinkNode {
  @Field()
  about: string;

  @Field()
  name: string;

  @Field(() => URI)
  url: string;
}
