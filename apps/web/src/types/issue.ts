import type { components } from "@/lib/api/v1";

export type Issue = components["schemas"]["IssueDTO"];
export type IssueLabel = components["schemas"]["LabelDTO"];
export type IssueTemplateChooser =
  components["schemas"]["GetIssueTemplatesResponseDTO"];
export type IssueTemplate = IssueTemplateChooser["templates"][number];
export type IssueForm = Extract<IssueTemplate, { kind: "form" }>;
export type IssueFormElement = IssueForm["body"][number];
export type IssueComment = components["schemas"]["IssueCommentDTO"];
export type IssueTimelineItem =
  | components["schemas"]["IssueTimelineCommentDTO"]
  | components["schemas"]["IssueTimelineEventItemDTO"]
  | components["schemas"]["IssueTimelineReferenceDTO"]
  | components["schemas"]["PullRequestReviewDTO"];
