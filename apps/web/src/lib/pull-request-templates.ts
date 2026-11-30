import type { PullRequestTemplate } from "@/types/pull-request";

/** The description a new pull request starts with: a link's `?body=`, else the directory template its `?template=` names, else the default template. A name no template has falls back to the default, as on GitHub. */
export function initialPullRequestBody(
  {
    defaultTemplate,
    templates,
  }: {
    defaultTemplate: PullRequestTemplate | null;
    templates: PullRequestTemplate[];
  },
  link: { template: string | null; body: string | null },
): { template: PullRequestTemplate | null; body: string } {
  if (link.body !== null) return { template: null, body: link.body };
  const template =
    templates.find((candidate) => candidate.filename === link.template) ??
    defaultTemplate;
  return { template, body: template?.body ?? "" };
}
