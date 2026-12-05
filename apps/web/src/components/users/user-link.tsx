import { botAppSlug } from "@ghost/permissions";
import Link from "next/link";

import { BotBadge } from "@/components/users/bot-badge";
import { ProfileAvatar } from "@/components/users/profile-avatar";
import { cn } from "@/lib/utils";

/** A username as shown, a bot by its app's slug with a bot badge. */
export function UserName({ username }: { username: string }) {
  const app = botAppSlug(username);
  return (
    <>
      {app ?? username}
      {app && <BotBadge />}
    </>
  );
}

/** A username linking to its profile, with the avatar in front when `avatar` sets its size. A bot links to its app's page and wears a badge. A deleted account has no username and no profile to link to. `via` names the app a user-to-server token acted through, as GitHub's "via" does. */
export function UserLink({
  username,
  image,
  avatar,
  className,
  via,
}: {
  username: string;
  image?: string | null;
  avatar?: "sm" | "xs";
  className?: string;
  via?: { slug: string; name: string } | null;
}) {
  if (via)
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <UserLink
          username={username}
          image={image}
          avatar={avatar}
          className={className}
        />
        <span className="text-muted-foreground">via</span>
        <Link
          href={`/apps/${via.slug}`}
          className="font-medium text-foreground hover:underline"
        >
          {via.name}
        </Link>
      </span>
    );

  if (!username) {
    return <span className={cn("font-medium", className)}>Someone</span>;
  }

  const app = botAppSlug(username);

  return (
    <Link
      href={app ? `/apps/${app}` : `/${username}`}
      className={cn(
        "inline-flex items-center gap-1.5 font-medium text-foreground hover:underline",
        className,
      )}
    >
      {avatar && (
        <ProfileAvatar
          name={username}
          image={image}
          className={avatar === "xs" ? "size-4" : "size-6"}
          fallbackClassName="text-[10px]"
        />
      )}
      <UserName username={username} />
    </Link>
  );
}
