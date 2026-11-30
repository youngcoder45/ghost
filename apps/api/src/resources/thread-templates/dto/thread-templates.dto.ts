import { ApiProperty } from '@nestjs/swagger';

export class IssueTemplateDTO {
  @ApiProperty({
    description:
      'File name within the template directory, the value `?template=` names it by on the new issue page.',
    example: 'bug_report.md',
  })
  file: string;

  @ApiProperty({ example: 'Bug report' })
  name: string;

  @ApiProperty({
    description: 'Empty when the template does not describe itself.',
    example: 'Something does not work as documented',
  })
  about: string;

  @ApiProperty({
    description: 'Title the new issue starts with; empty for none.',
    example: '[Bug] ',
  })
  title: string;

  @ApiProperty({
    description:
      'Labels the new issue starts with, leaving out names the repository has no label for.',
    example: ['bug'],
    type: [String],
  })
  labels: string[];

  @ApiProperty({
    description:
      'Users the new issue starts assigned to, leaving out logins no account has.',
    example: ['octocat'],
    type: [String],
  })
  assignees: string[];

  @ApiProperty({
    description:
      'Markdown the description starts with, after the front matter.',
  })
  body: string;
}

export class IssueContactLinkDTO {
  @ApiProperty({ example: 'Ask a question' })
  name: string;

  @ApiProperty({
    description: 'Always an http or https URL.',
    example: 'https://example.com/discussions',
  })
  url: string;

  @ApiProperty({
    example: 'Questions are answered in the forum, not the issue tracker.',
  })
  about: string;
}

export class GetIssueTemplatesResponseDTO {
  @ApiProperty({
    description:
      'The template directory in effect on the default branch, or null when there is none.',
    type: String,
    nullable: true,
    example: '.github/ISSUE_TEMPLATE',
  })
  directory: string | null;

  @ApiProperty({
    description:
      'Templates with a `name` in their front matter, sorted by file name.',
    type: [IssueTemplateDTO],
  })
  templates: IssueTemplateDTO[];

  @ApiProperty({
    description: 'False when `config.yml` sets `blank_issues_enabled: false`.',
    example: true,
  })
  blankIssuesEnabled: boolean;

  @ApiProperty({
    description: 'The `contact_links` of `config.yml`.',
    type: [IssueContactLinkDTO],
  })
  contactLinks: IssueContactLinkDTO[];
}

export class GetPullRequestTemplateResponseDTO {
  @ApiProperty({
    description:
      'The pull request template on the default branch, or null when there is none.',
    type: String,
    nullable: true,
    example: '.github/PULL_REQUEST_TEMPLATE.md',
  })
  path: string | null;

  @ApiProperty({
    description:
      'Markdown a new pull request description starts with; null when there is no template.',
    type: String,
    nullable: true,
  })
  body: string | null;
}
