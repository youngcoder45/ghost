import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class MarkdownIssueTemplateDTO {
  @ApiProperty({ enum: ['markdown'] })
  kind: 'markdown';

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

export class IssueFormMarkdownDTO {
  @ApiProperty({ enum: ['markdown'] })
  type: 'markdown';

  @ApiProperty({
    description: 'Markdown shown on the form and left out of the issue.',
  })
  value: string;
}

class IssueFormFieldDTO {
  @ApiProperty({
    description:
      'Names the field in `?<id>=` prefill links; null when the form gives it none.',
    type: String,
    nullable: true,
    example: 'version',
  })
  id: string | null;

  @ApiProperty({
    description: 'Heads the answer in the issue body.',
    example: 'Version',
  })
  label: string;

  @ApiProperty({
    description: 'Markdown shown under the label; empty for none.',
  })
  description: string;
}

export class IssueFormInputDTO extends IssueFormFieldDTO {
  @ApiProperty({ enum: ['input'] })
  type: 'input';

  @ApiProperty()
  placeholder: string;

  @ApiProperty({ description: 'Text the field starts with.' })
  value: string;

  @ApiProperty()
  required: boolean;
}

export class IssueFormTextareaDTO extends IssueFormFieldDTO {
  @ApiProperty({ enum: ['textarea'] })
  type: 'textarea';

  @ApiProperty()
  placeholder: string;

  @ApiProperty({ description: 'Text the field starts with.' })
  value: string;

  @ApiProperty({
    description: 'Language the answer is fenced as code in; null for Markdown.',
    type: String,
    nullable: true,
    example: 'shell',
  })
  render: string | null;

  @ApiProperty()
  required: boolean;
}

export class IssueFormDropdownDTO extends IssueFormFieldDTO {
  @ApiProperty({ enum: ['dropdown'] })
  type: 'dropdown';

  @ApiProperty({ type: [String], example: ['Firefox', 'Chrome'] })
  options: string[];

  @ApiProperty({ description: 'Whether several options may be chosen.' })
  multiple: boolean;

  @ApiProperty({
    description: 'Index of the option chosen to start with; null for none.',
    type: Number,
    nullable: true,
  })
  default: number | null;

  @ApiProperty()
  required: boolean;
}

export class IssueFormCheckboxOptionDTO {
  @ApiProperty({ example: 'I agree to follow the Code of Conduct' })
  label: string;

  @ApiProperty({
    description: 'Whether the box must be ticked before the issue is opened.',
  })
  required: boolean;
}

export class IssueFormCheckboxesDTO extends IssueFormFieldDTO {
  @ApiProperty({ enum: ['checkboxes'] })
  type: 'checkboxes';

  @ApiProperty({ type: [IssueFormCheckboxOptionDTO] })
  options: IssueFormCheckboxOptionDTO[];
}

@ApiExtraModels(
  IssueFormMarkdownDTO,
  IssueFormInputDTO,
  IssueFormTextareaDTO,
  IssueFormDropdownDTO,
  IssueFormCheckboxesDTO,
)
export class IssueFormDTO {
  @ApiProperty({ enum: ['form'] })
  kind: 'form';

  @ApiProperty({
    description:
      'File name within the template directory, the value `?template=` names it by on the new issue page.',
    example: 'bug_report.yml',
  })
  file: string;

  @ApiProperty({ example: 'Bug report' })
  name: string;

  @ApiProperty({ example: 'File a bug report' })
  description: string;

  @ApiProperty({
    description: 'Title the new issue starts with; empty for none.',
  })
  title: string;

  @ApiProperty({
    description:
      'Labels the new issue starts with, leaving out names the repository has no label for.',
    type: [String],
  })
  labels: string[];

  @ApiProperty({
    description:
      'Users the new issue starts assigned to, leaving out logins no account has.',
    type: [String],
  })
  assignees: string[];

  @ApiProperty({
    description: 'The form, in file order.',
    type: 'array',
    items: {
      oneOf: [
        { $ref: getSchemaPath(IssueFormMarkdownDTO) },
        { $ref: getSchemaPath(IssueFormInputDTO) },
        { $ref: getSchemaPath(IssueFormTextareaDTO) },
        { $ref: getSchemaPath(IssueFormDropdownDTO) },
        { $ref: getSchemaPath(IssueFormCheckboxesDTO) },
      ],
    },
  })
  body: Array<
    | IssueFormMarkdownDTO
    | IssueFormInputDTO
    | IssueFormTextareaDTO
    | IssueFormDropdownDTO
    | IssueFormCheckboxesDTO
  >;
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

@ApiExtraModels(MarkdownIssueTemplateDTO, IssueFormDTO)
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
      'Markdown templates and issue forms that are valid, sorted by file name. A broken file is left out and reported by the template errors endpoint.',
    type: 'array',
    items: {
      oneOf: [
        { $ref: getSchemaPath(MarkdownIssueTemplateDTO) },
        { $ref: getSchemaPath(IssueFormDTO) },
      ],
    },
  })
  templates: Array<MarkdownIssueTemplateDTO | IssueFormDTO>;

  @ApiProperty({
    description: 'False when `config.yml` sets `blank_issues_enabled: false`.',
    example: true,
  })
  blankIssuesEnabled: boolean;

  @ApiProperty({
    description: 'The valid `contact_links` of `config.yml`.',
    type: [IssueContactLinkDTO],
  })
  contactLinks: IssueContactLinkDTO[];
}

export class GetThreadTemplateErrorsQueryDTO {
  @ApiPropertyOptional({
    description:
      'Branch, tag or commit sha to check the templates of. Omit for the default branch.',
    example: 'main',
  })
  @IsString()
  @IsOptional()
  ref?: string;
}

export class TemplateFileErrorDTO {
  @ApiProperty({ example: '.github/ISSUE_TEMPLATE/bug.yml' })
  path: string;

  @ApiProperty({ example: 4 })
  line: number;

  @ApiProperty({ example: 5 })
  column: number;

  @ApiProperty({
    example:
      'type must be one of markdown, input, textarea, dropdown, checkboxes',
  })
  message: string;

  @ApiProperty({
    description: 'The whole line as written.',
    example: '  - type: slider',
  })
  source: string;
}

export class GetThreadTemplateErrorsResponseDTO {
  @ApiProperty({
    description:
      'Every problem in the template files that count at the ref, by path, then line.',
    type: [TemplateFileErrorDTO],
  })
  errors: TemplateFileErrorDTO[];
}

export class PullRequestTemplateDTO {
  @ApiProperty({
    description:
      "The file's name, the value `?template=` names a directory template by on the new pull request page.",
    example: 'feature.md',
  })
  filename: string;

  @ApiProperty({ example: '.github/PULL_REQUEST_TEMPLATE/feature.md' })
  path: string;

  @ApiProperty({
    description: 'Markdown a new pull request description starts with.',
  })
  body: string;
}

export class GetPullRequestTemplatesResponseDTO {
  @ApiProperty({
    description:
      'The template a new pull request starts with, from the first `PULL_REQUEST_TEMPLATE.md` found in `.ghost/`, `.github/`, the root and `docs/`; null when there is none.',
    type: PullRequestTemplateDTO,
    nullable: true,
  })
  defaultTemplate: PullRequestTemplateDTO | null;

  @ApiProperty({
    description:
      'The Markdown files of the first `PULL_REQUEST_TEMPLATE/` directory found in the same places, sorted by name.',
    type: [PullRequestTemplateDTO],
  })
  templates: PullRequestTemplateDTO[];
}
