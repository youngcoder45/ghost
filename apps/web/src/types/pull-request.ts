import type { components } from "@/lib/api/v1";
import type { LazyFileDiffsProps } from "@/types/diffs";

export type PullRequestFile = components["schemas"]["PullRequestFileDTO"];
export type PullRequestReview = components["schemas"]["PullRequestReviewDTO"];
export type ReviewThread = components["schemas"]["ReviewThreadDTO"];
export type RepositoryBlob =
  components["schemas"]["GetRepositoryBlobResponseDTO"];
export type ReviewComment = components["schemas"]["ReviewCommentRequestDTO"];
export type PullRequestTemplate =
  components["schemas"]["PullRequestTemplateDTO"];

export type DiffViewProps = Pick<
  LazyFileDiffsProps,
  "annotations" | "headers" | "onLineComment"
> & {
  from: string;
  to: string;
  files: PullRequestFile[];
  /** Patch endpoint the diffs are fetched from, one path at a time. */
  patchUrl: string;
};

export type CreatePullRequestFormProps = {
  username: string;
  repo: string;
  bases: string[];
  heads: string[];
  defaultBase: string;
  defaultHead: string;
  /** A link's `?title=`; null lets the title follow the head branch. */
  defaultTitle: string | null;
  templates: {
    defaultTemplate: PullRequestTemplate | null;
    templates: PullRequestTemplate[];
  };
  /** The template the description starts from, and the description itself. */
  initial: { template: PullRequestTemplate | null; body: string };
};
