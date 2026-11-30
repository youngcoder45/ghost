"use client";

import { Fragment } from "react";

import { Markdown } from "@/components/markdown";
import { MarkdownEditor } from "@/components/markdown-editor/markdown-editor";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { IssueFormAnswer } from "@/lib/issue-forms";
import type { IssueFormElement } from "@/types/issue";

/** Radix refuses an empty item value, so a dropdown's "None" is this. */
const NONE = "none";

/** An issue form's fields, in file order; `missing` marks the required ones still unanswered. */
export function IssueFormFields({
  body,
  answers,
  onChange,
  missing,
  disabled,
  repository,
}: {
  body: IssueFormElement[];
  answers: IssueFormAnswer[];
  onChange: (index: number, answer: IssueFormAnswer) => void;
  missing: number[];
  disabled: boolean;
  repository: { username: string; repo: string };
}) {
  return (
    <FieldGroup>
      {body.map((element, index) => {
        if (element.type === "markdown") {
          return (
            <Markdown key={index} className="text-sm" repository={repository}>
              {element.value}
            </Markdown>
          );
        }
        const id = `issue-form-${index}`;
        const invalid = missing.includes(index);
        const required =
          element.type === "checkboxes"
            ? element.options.some((option) => option.required)
            : element.required;
        const descriptionId = element.description
          ? `${id}-description`
          : undefined;
        const errorId = invalid ? `${id}-error` : undefined;
        const describedBy =
          [descriptionId, errorId].filter(Boolean).join(" ") || undefined;
        const label = (
          <>
            {element.label}
            {required && (
              <span aria-hidden className="text-destructive">
                *
              </span>
            )}
          </>
        );
        const rest = (
          <>
            {element.description && (
              // A description is Markdown, whose paragraphs and lists cannot sit in FieldDescription's <p>.
              <div id={descriptionId}>
                <Markdown
                  className="text-sm text-muted-foreground"
                  repository={repository}
                >
                  {element.description}
                </Markdown>
              </div>
            )}
            <IssueFormField
              id={id}
              element={element}
              answer={answers[index]}
              onChange={(answer) => onChange(index, answer)}
              invalid={invalid}
              describedBy={describedBy}
              disabled={disabled}
              repository={repository}
            />
            {invalid && (
              <FieldError id={errorId}>This field is required.</FieldError>
            )}
          </>
        );
        // A group of checkboxes is named by its legend, and is what the submit check focuses when an option it requires is unticked.
        return element.type === "checkboxes" ? (
          <FieldSet
            key={index}
            id={id}
            tabIndex={-1}
            aria-describedby={describedBy}
            data-invalid={invalid || undefined}
            className="gap-3 outline-none"
          >
            <FieldLegend variant="label" className="mb-0 flex gap-2">
              {label}
            </FieldLegend>
            {rest}
          </FieldSet>
        ) : (
          <Field key={index} data-invalid={invalid || undefined}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            {rest}
          </Field>
        );
      })}
    </FieldGroup>
  );
}

function IssueFormField({
  id,
  element,
  answer,
  onChange,
  invalid,
  describedBy,
  disabled,
  repository,
}: {
  id: string;
  element: Exclude<IssueFormElement, { type: "markdown" }>;
  answer: IssueFormAnswer;
  onChange: (answer: IssueFormAnswer) => void;
  invalid: boolean;
  /** Ids of the field's description and error. */
  describedBy: string | undefined;
  disabled: boolean;
  repository: { username: string; repo: string };
}) {
  switch (element.type) {
    case "input":
      return (
        <Input
          id={id}
          value={answer as string}
          onChange={(event) => onChange(event.target.value)}
          placeholder={element.placeholder}
          aria-invalid={invalid}
          aria-required={element.required}
          aria-describedby={describedBy}
          disabled={disabled}
        />
      );
    case "textarea":
      return element.render ? (
        <Textarea
          id={id}
          value={answer as string}
          onChange={(event) => onChange(event.target.value)}
          placeholder={element.placeholder}
          aria-invalid={invalid}
          aria-required={element.required}
          aria-describedby={describedBy}
          disabled={disabled}
          rows={6}
          className="font-mono text-xs"
        />
      ) : (
        <MarkdownEditor
          id={id}
          value={answer as string}
          onChange={onChange}
          repository={repository}
          rows={6}
          placeholder={element.placeholder}
          invalid={invalid}
          required={element.required}
          describedBy={describedBy}
          disabled={disabled}
        />
      );
    case "dropdown":
      return element.multiple ? (
        <IssueFormMultiSelect
          id={id}
          options={element.options}
          value={answer as number[]}
          onChange={onChange}
          invalid={invalid}
          required={element.required}
          describedBy={describedBy}
          disabled={disabled}
        />
      ) : (
        <Select
          value={String((answer as number[])[0] ?? NONE)}
          onValueChange={(value) =>
            onChange(value === NONE ? [] : [Number(value)])
          }
          disabled={disabled}
        >
          <SelectTrigger
            id={id}
            aria-invalid={invalid}
            aria-required={element.required}
            aria-describedby={describedBy}
            className="w-full"
          >
            <SelectValue placeholder="Select an option" />
          </SelectTrigger>
          <SelectContent>
            {!element.required && <SelectItem value={NONE}>None</SelectItem>}
            {element.options.map((option, position) => (
              <SelectItem key={option} value={String(position)}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case "checkboxes":
      return (
        <div className="flex flex-col gap-2">
          {element.options.map((option, position) => (
            <label
              key={option.label}
              className="flex items-start gap-2 text-sm"
            >
              <Checkbox
                checked={(answer as boolean[])[position]}
                onCheckedChange={(checked) =>
                  onChange(
                    (answer as boolean[]).map((ticked, other) =>
                      other === position ? checked === true : ticked,
                    ),
                  )
                }
                aria-invalid={invalid && option.required}
                aria-required={option.required}
                disabled={disabled}
              />
              <span>
                <Markdown inline repository={repository}>
                  {option.label}
                </Markdown>
                {option.required && (
                  <span aria-hidden className="text-destructive">
                    *
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
      );
  }
}

function IssueFormMultiSelect({
  id,
  options,
  value,
  onChange,
  invalid,
  required,
  describedBy,
  disabled,
}: {
  id: string;
  options: string[];
  value: number[];
  onChange: (answer: number[]) => void;
  invalid: boolean;
  required: boolean;
  describedBy: string | undefined;
  disabled: boolean;
}) {
  const anchor = useComboboxAnchor();
  return (
    <Combobox
      multiple
      items={options}
      value={value.map((position) => options[position])}
      onValueChange={(next: string[]) =>
        // Answers keep the form's order, whatever order the options were picked in.
        onChange(
          options.flatMap((option, position) =>
            next.includes(option) ? [position] : [],
          ),
        )
      }
      disabled={disabled}
    >
      <ComboboxChips ref={anchor} className="w-full">
        <ComboboxValue>
          {(selected: string[]) => (
            <Fragment>
              {selected.map((option) => (
                <ComboboxChip key={option}>{option}</ComboboxChip>
              ))}
              <ComboboxChipsInput
                id={id}
                aria-invalid={invalid}
                aria-required={required}
                aria-describedby={describedBy}
                placeholder={selected.length ? "" : "Select options"}
              />
            </Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>No option matches.</ComboboxEmpty>
        <ComboboxList>
          {(option: string) => (
            <ComboboxItem key={option} value={option}>
              {option}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
