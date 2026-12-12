import type { TwitterPost, TwitterState, TwitterTrend } from "./twitter-storage";

const normalize = (value: string) => value.normalize("NFKC").trim().toLowerCase();

export function twitterTrendScope(label: string): string {
  return `trend:${normalize(label)}`;
}

export function isTwitterTrendRefresh(post: TwitterPost): boolean {
  return post.refreshScope?.startsWith("trend:") ?? false;
}

export function isTwitterTrendPost(post: TwitterPost, trend: TwitterTrend, state: TwitterState): boolean {
  const account = post.authorId === "user" ? state.profile
    : state.accounts[post.authorId] || state.characterProfiles[post.authorId];
  if (account?.visibility === "protected") return false;
  if (post.replyToId || post.communityId || post.repostOfId) return false;
  if (isTwitterTrendRefresh(post)) return post.refreshScope === twitterTrendScope(trend.label);
  const label = normalize(trend.label);
  return Boolean(label) && (
    post.trendId === trend.id
    || normalize(post.trendLabel ?? "") === label
    || (Boolean(post.trendId) && normalize(post.refreshScope ?? "") === `search:${label}`)
    || normalize(post.original).includes(label)
    || normalize(post.translated ?? "").includes(label)
  );
}
