import { CreateIssueForm } from "./create-issue-form";
import { IssueTemplateChooser } from "./issue-template-chooser";
import { createServerClient, requireViewer } from "@/lib/api/server";
import { initialAnswers, mergePrefill } from "@/lib/issue-forms";
import { searchParamsOf } from "@/lib/search-params";

/** GitHub caps an issue at ten assignees; a link naming more is cut there rather than refused. */
const MAX_ASSIGNEES = 10;

export default async function NewIssuePage({
  params,
  searchParams,
}: PageProps<"/[username]/[repo]/issues/new">) {
  const { username, repo } = await params;
  // GitHub's new issue links: ?template=, ?title=, ?body=, ?labels=a,b, ?assignees=a,b, and ?<field id>= for a form.
  const query = searchParamsOf(await searchParams);
  const names = (key: string) =>
    (query.get(key) ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);

  const [viewer, client] = await Promise.all([
    requireViewer(`/${username}/${repo}/issues/new`, query),
    createServerClient(),
  ]);

  // The repository layout already 404s a repository the viewer cannot see.
  const [labels, chooser, people] = await Promise.all([
    client.GET("/api/repositories/{username}/{repo}/labels", {
      params: { path: { username, repo } },
    }),
    client.GET("/api/repositories/{username}/{slug}/issue-templates", {
      params: { path: { username, slug: repo } },
    }),
    // A login no account has would make opening the issue fail, so the link's are checked first.
    Promise.all(
      names("assignees")
        .slice(0, MAX_ASSIGNEES)
        .map((login) =>
          client.GET("/api/users/{username}", {
            params: { path: { username: login } },
          }),
        ),
    ),
  ]);

  // Without the chooser there is no telling whether blank issues are allowed, so the page does not guess.
  if (!chooser.data)
    throw new Error(
      `Failed to load the issue templates of ${username}/${repo}`,
    );

  const { templates } = chooser.data;
  const template =
    templates.find((candidate) => candidate.file === query.get("template")) ??
    null;
  // A blank issue is only offered when the config allows one; a template that does not exist, or is broken, falls back to the chooser.
  const choosing =
    !template &&
    (templates.length > 0 || chooser.data.contactLinks.length > 0) &&
    !(query.has("blank") && chooser.data.blankIssuesEnabled);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold">New issue</h1>
        <p className="text-sm text-muted-foreground">
          {choosing
            ? `Choose a template for an issue in ${username}/${repo}.`
            : template?.kind === "form"
              ? template.description
              : `Describe a bug, a task, or an idea for ${username}/${repo}.`}
        </p>
      </div>

      {choosing ? (
        <IssueTemplateChooser
          username={username}
          repo={repo}
          chooser={chooser.data}
          query={query}
        />
      ) : (
        <CreateIssueForm
          username={username}
          repo={repo}
          labels={labels.data?.labels ?? []}
          viewer={viewer}
          template={template}
          initial={{
            ...mergePrefill(
              template,
              {
                title: query.get("title"),
                body: query.get("body"),
                labels: names("labels"),
                assignees: people.flatMap((person) =>
                  person.data ? [person.data.username] : [],
                ),
              },
              labels.data?.labels ?? [],
            ),
            answers:
              template?.kind === "form"
                ? initialAnswers(template.body, query)
                : [],
          }}
        />
      )}
    </div>
  );
}
