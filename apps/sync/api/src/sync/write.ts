import { type Rest, RestError } from "../rest.ts";
import { readMarker } from "../format.ts";
import { other, SIDE_NAME, type Side } from "../side.ts";
import type { Link, LinkKind } from "../store.ts";
import { isNewer, mergeFields } from "./fields.ts";
import type { SyncContext } from "./context.ts";

type Edited = { body: string | null; updated_at?: string };

export const isNotFound = (error: unknown) =>
  error instanceof RestError && error.status === 404;

/** A 5xx or a dropped connection: the host may have created the item before failing to answer. */
const mayHaveLanded = (error: unknown) =>
  !(error instanceof RestError) || error.status >= 500;

/**
 * POSTs a new item once, through `rest` when given (a person's client) or else the app's. When the answer is lost after the host may have created it, `findCreated` looks for our copy before giving up, so a retry or the next reconcile does not create it twice.
 */
export async function createOnce<T>(
  ctx: SyncContext,
  side: Side,
  path: string,
  payload: unknown,
  findCreated: () => Promise<T | undefined>,
  rest: Rest = ctx.rest[side],
): Promise<T> {
  try {
    return await rest.request<T>("POST", path, payload);
  } catch (error) {
    if (!mayHaveLanded(error)) throw error;
    const found = await findCreated();
    if (found === undefined) throw error;
    return found;
  }
}

/** Records a write that reached `to`; callers record only writes that changed something, so the log never fills with no-op reconciles. */
export async function done(
  ctx: SyncContext,
  to: Side,
  kind: string,
  summary: string,
) {
  await ctx.store.addActivity({
    syncId: ctx.sync.id,
    direction: to,
    kind,
    summary,
    error: null,
  });
}

/** Copies an edit of a linked comment's body onto its copy at `path`, unless the copy was edited since they last agreed. `what` names the comment in the log. */
export async function followBody(
  ctx: SyncContext,
  to: Side,
  kind: LinkKind,
  link: Link,
  path: string,
  source: Edited,
  body: string,
  what: string,
) {
  let target: Edited;
  try {
    target = await ctx.rest[to].request<Edited>("GET", path);
  } catch (error) {
    if (!isNotFound(error)) throw error;
    await skipped(
      ctx,
      to,
      kind,
      `The ${SIDE_NAME[to]} copy of ${what} is gone`,
      error,
    );
    return;
  }
  const { write, agreed } = mergeFields(
    other(to),
    { body: readMarker(source.body ?? "").body },
    { body: readMarker(target.body ?? "").body },
    link.synced,
    isNewer(source, target),
  );
  if ("body" in write) {
    try {
      await ctx.rest[to].request("PATCH", path, { body });
      await done(ctx, to, kind, `Edited the copy of ${what}`);
    } catch (error) {
      // Ghost lets only a comment's author edit it, so an edit made on our copy cannot reach a person's original; saving the edit as agreed lets the original's text flow back onto the copy instead of failing every pass.
      if (!(error instanceof RestError) || error.status !== 403) throw error;
      await skipped(
        ctx,
        to,
        kind,
        `Could not copy an edit onto ${what}; its text stays as its author wrote it`,
        error,
      );
    }
  }
  await ctx.store.saveLink({ ...link, synced: agreed });
}

/** Records an item that could not be copied to `to`, without failing the job. */
export async function skipped(
  ctx: SyncContext,
  to: Side,
  kind: string,
  summary: string,
  error: unknown,
) {
  await ctx.store.addActivity({
    syncId: ctx.sync.id,
    direction: to,
    kind,
    summary,
    error: error instanceof Error ? error.message : String(error),
  });
}
