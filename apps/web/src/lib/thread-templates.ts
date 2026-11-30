/** Where issue templates may live, in the API's lookup order; mirrors ISSUE_TEMPLATE_DIRECTORIES there. */
const ISSUE_TEMPLATE_DIRECTORIES = [
  ".ghost/ISSUE_TEMPLATE",
  ".github/ISSUE_TEMPLATE",
];

/** Whether `path` is a file directly inside an issue template directory, the only place the API reads templates from. */
export function isIssueTemplatePath(path: string) {
  const slash = path.lastIndexOf("/");
  return ISSUE_TEMPLATE_DIRECTORIES.includes(path.slice(0, slash));
}
