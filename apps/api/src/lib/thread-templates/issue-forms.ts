import { z } from 'zod';

import { nameList } from './issue-templates.js';
import { parseYamlSource, type TemplateFileError } from './yaml-source.js';

type Field = { id: string | null; label: string; description: string };

export type IssueFormElement =
  | { type: 'markdown'; value: string }
  | (Field & {
      type: 'input';
      placeholder: string;
      value: string;
      required: boolean;
    })
  | (Field & {
      type: 'textarea';
      placeholder: string;
      value: string;
      render: string | null;
      required: boolean;
    })
  | (Field & {
      type: 'dropdown';
      options: string[];
      multiple: boolean;
      default: number | null;
      required: boolean;
    })
  | (Field & {
      type: 'checkboxes';
      options: { label: string; required: boolean }[];
    });

export type IssueForm = {
  kind: 'form';
  file: string;
  name: string;
  description: string;
  title: string;
  labels: string[];
  assignees: string[];
  body: IssueFormElement[];
};

const ELEMENT_TYPES = 'markdown, input, textarea, dropdown, checkboxes';
const label = z.string().trim().min(1, 'label is required');
const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/, 'id may only hold letters, digits, - and _')
  .optional();
const validations = z
  .strictObject({ required: z.boolean().optional() })
  .optional();
const text = z.string().optional();

// GitHub's issue form syntax; strict objects make a misspelled key an error, as on GitHub.
const ELEMENT = z.discriminatedUnion(
  'type',
  [
    z.strictObject({
      type: z.literal('markdown'),
      attributes: z.strictObject({
        value: z.string().trim().min(1, 'value is required'),
      }),
    }),
    z.strictObject({
      type: z.literal('input'),
      id,
      attributes: z.strictObject({
        label,
        description: text,
        placeholder: text,
        value: text,
      }),
      validations,
    }),
    z.strictObject({
      type: z.literal('textarea'),
      id,
      attributes: z.strictObject({
        label,
        description: text,
        placeholder: text,
        value: text,
        render: text,
      }),
      validations,
    }),
    z.strictObject({
      type: z.literal('dropdown'),
      id,
      attributes: z.strictObject({
        label,
        description: text,
        options: z
          .array(z.string().trim().min(1, 'an option cannot be empty'))
          .min(1, 'options needs at least one option'),
        multiple: z.boolean().optional(),
        default: z.number().int().min(0).optional(),
      }),
      validations,
    }),
    z.strictObject({
      type: z.literal('checkboxes'),
      id,
      attributes: z.strictObject({
        label,
        description: text,
        options: z
          .array(z.strictObject({ label, required: z.boolean().optional() }))
          .min(1, 'options needs at least one option'),
      }),
    }),
  ],
  { error: `type must be one of ${ELEMENT_TYPES}` },
);

const FORM = z
  .strictObject({
    name: z.string().trim().min(1, 'name is required'),
    description: z.string().trim().min(1, 'description is required'),
    title: text,
    labels: z
      .union([z.string(), z.array(z.string())], {
        error: 'labels must be a list of names or one comma-separated string',
      })
      .optional(),
    assignees: z
      .union([z.string(), z.array(z.string())], {
        error:
          'assignees must be a list of logins or one comma-separated string',
      })
      .optional(),
    // Ghost has neither projects nor issue types; GitHub likewise drops projects the author cannot add to.
    projects: z.unknown().optional(),
    type: z.unknown().optional(),
    body: z.array(ELEMENT).min(1, 'body needs at least one field'),
  })
  .superRefine((form, context) => {
    const fields = form.body.flatMap((element, index) =>
      element.type === 'markdown' ? [] : [{ element, index }],
    );
    if (fields.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['body'],
        message: 'body needs at least one field that is not markdown',
      });
    }
    const ids = new Set<string>();
    const labels = new Set<string>();
    for (const { element, index } of fields) {
      if (element.id !== undefined) {
        if (ids.has(element.id)) {
          context.addIssue({
            code: 'custom',
            path: ['body', index, 'id'],
            message: `id ${element.id} is used by more than one field`,
          });
        }
        ids.add(element.id);
      }
      const name = element.attributes.label;
      if (labels.has(name)) {
        context.addIssue({
          code: 'custom',
          path: ['body', index, 'attributes', 'label'],
          message: `label ${name} is used by more than one field`,
        });
      }
      labels.add(name);
      if (element.type !== 'dropdown') continue;
      const { options, default: chosen } = element.attributes;
      options.forEach((option, position) => {
        if (option === 'None') {
          context.addIssue({
            code: 'custom',
            path: ['body', index, 'attributes', 'options', position],
            message:
              'None is reserved: the form offers it on its own for a dropdown that is not required',
          });
        } else if (options.indexOf(option) !== position) {
          context.addIssue({
            code: 'custom',
            path: ['body', index, 'attributes', 'options', position],
            message: `option ${option} is listed more than once`,
          });
        }
      });
      if (chosen !== undefined && chosen >= options.length) {
        context.addIssue({
          code: 'custom',
          path: ['body', index, 'attributes', 'default'],
          message: `default ${chosen} is past the last of the ${options.length} options, counting from 0`,
        });
      }
    }
  });

/** A YAML issue form at `path`, named `file` within its directory. */
export function parseIssueForm(
  path: string,
  file: string,
  text: string,
): { form: IssueForm } | { errors: TemplateFileError[] } {
  const yaml = parseYamlSource(path, text);
  if (yaml.errors.length > 0) return { errors: yaml.errors };

  const parsed = FORM.safeParse(yaml.value, {
    error: (issue) => {
      const key = issue.path?.findLast(
        (segment) => typeof segment === 'string',
      );
      if (issue.code !== 'invalid_type') return undefined;
      if (key === undefined)
        return 'The form must be a mapping of keys to values';
      if (issue.input === undefined) return `${String(key)} is required`;
      return `${String(key)} must be ${issue.expected === 'string' ? 'text' : `a ${issue.expected}`}`;
    },
  });
  if (!parsed.success) {
    return {
      errors: parsed.error.issues
        .flatMap((issue) => {
          const at = issue.path as (string | number)[];
          if (issue.code === 'unrecognized_keys') {
            return issue.keys.map((key) =>
              yaml.at([...at, key], `Unknown key ${key}`, 'key'),
            );
          }
          return [yaml.at(at, issue.message)];
        })
        .sort((a, b) => a.line - b.line || a.column - b.column),
    };
  }

  const form = parsed.data;
  return {
    form: {
      kind: 'form',
      file,
      name: form.name,
      description: form.description,
      title: form.title ?? '',
      labels: nameList(form.labels),
      assignees: nameList(form.assignees).map((name) => name.replace(/^@/, '')),
      body: form.body.map((element): IssueFormElement => {
        if (element.type === 'markdown') {
          return { type: 'markdown', value: element.attributes.value };
        }
        const field = {
          id: element.id ?? null,
          label: element.attributes.label,
          description: element.attributes.description ?? '',
        };
        switch (element.type) {
          case 'input':
            return {
              type: 'input',
              ...field,
              placeholder: element.attributes.placeholder ?? '',
              value: element.attributes.value ?? '',
              required: element.validations?.required ?? false,
            };
          case 'textarea':
            return {
              type: 'textarea',
              ...field,
              placeholder: element.attributes.placeholder ?? '',
              value: element.attributes.value ?? '',
              render: element.attributes.render ?? null,
              required: element.validations?.required ?? false,
            };
          case 'dropdown':
            return {
              type: 'dropdown',
              ...field,
              options: element.attributes.options,
              multiple: element.attributes.multiple ?? false,
              default: element.attributes.default ?? null,
              required: element.validations?.required ?? false,
            };
          case 'checkboxes':
            return {
              type: 'checkboxes',
              ...field,
              options: element.attributes.options.map((option) => ({
                label: option.label,
                required: option.required ?? false,
              })),
            };
        }
      }),
    },
  };
}
