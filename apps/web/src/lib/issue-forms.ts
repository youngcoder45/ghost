import type { IssueFormElement, IssueTemplate } from "@/types/issue";

/** An answer by element position: text for input and textarea, chosen option indexes for a dropdown, ticks for checkboxes; markdown holds null. */
export type IssueFormAnswer = string | number[] | boolean[] | null;

/** Each element's starting answer: the form's own value or default, with `?<id>=` overriding text fields that have an id. */
export function initialAnswers(
  body: IssueFormElement[],
  prefill: URLSearchParams,
): IssueFormAnswer[] {
  return body.map((element) => {
    switch (element.type) {
      case "markdown":
        return null;
      case "input":
      case "textarea":
        return element.id !== null && prefill.has(element.id)
          ? (prefill.get(element.id) ?? "")
          : element.value;
      case "dropdown":
        return element.default === null ? [] : [element.default];
      case "checkboxes":
        return element.options.map(() => false);
    }
  });
}

/** Positions of required elements still unanswered; a required checkbox counts until it is ticked. */
export function missingRequired(
  body: IssueFormElement[],
  answers: IssueFormAnswer[],
): number[] {
  return body.flatMap((element, index) => {
    const answer = answers[index];
    switch (element.type) {
      case "markdown":
        return [];
      case "input":
      case "textarea":
        return element.required && !String(answer ?? "").trim() ? [index] : [];
      case "dropdown":
        return element.required && !(answer as number[]).length ? [index] : [];
      case "checkboxes":
        return element.options.some(
          (option, position) =>
            option.required && !(answer as boolean[])[position],
        )
          ? [index]
          : [];
    }
  });
}

/** The issue body GitHub writes for a form: each field's label as a heading over its answer, `_No response_` for one left empty. */
export function issueFormBody(
  body: IssueFormElement[],
  answers: IssueFormAnswer[],
): string {
  return body
    .flatMap((element, index) => {
      const answer = answers[index];
      switch (element.type) {
        case "markdown":
          return [];
        case "input":
        case "textarea": {
          const text = String(answer ?? "");
          // GitHub keeps an answer as typed and closes a code fence with a line break of its own.
          const shown = !text.trim()
            ? "_No response_"
            : element.type === "textarea" && element.render
              ? `\`\`\`${element.render}\n${text}\n\`\`\`\n`
              : text;
          return [`### ${element.label}\n\n${shown}`];
        }
        case "dropdown": {
          const chosen = (answer as number[]).map(
            (position) => element.options[position],
          );
          return [
            `### ${element.label}\n\n${chosen.length ? chosen.join(", ") : "_No response_"}`,
          ];
        }
        case "checkboxes":
          return [
            `### ${element.label}\n\n${element.options
              .map(
                (option, position) =>
                  `- [${(answer as boolean[])[position] ? "X" : " "}] ${option.label}`,
              )
              .join("\n")}`,
          ];
      }
    })
    .join("\n\n");
}

/** What a new issue link prefills: `?title=`, `?body=`, and comma-separated `?labels=` and `?assignees=`, the logins already checked to exist. */
export type IssuePrefill = {
  title: string | null;
  body: string | null;
  labels: string[];
  assignees: string[];
};

/** The template's title, body, labels and assignees with the link's laid over them. A label the repository lacks is dropped, since opening the issue would fail on it. */
export function mergePrefill(
  template: IssueTemplate | null,
  prefill: IssuePrefill,
  repositoryLabels: { name: string }[],
) {
  const labelByName = new Map(
    repositoryLabels.map((label) => [label.name.toLowerCase(), label.name]),
  );
  // The first spelling of a name wins, so the template's own spelling beats a link's.
  const unique = (names: string[]) =>
    names.filter(
      (name, index) =>
        names.findIndex(
          (other) => other.toLowerCase() === name.toLowerCase(),
        ) === index,
    );
  return {
    title: prefill.title ?? template?.title ?? "",
    body:
      template?.kind === "form" ? "" : (prefill.body ?? template?.body ?? ""),
    labels: unique([...(template?.labels ?? []), ...prefill.labels]).flatMap(
      (name) => labelByName.get(name.toLowerCase()) ?? [],
    ),
    assignees: unique([...(template?.assignees ?? []), ...prefill.assignees]),
  };
}
