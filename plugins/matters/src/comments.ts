/**
 * Comment sync-back: comments readers leave on the Matters copies of the
 * site's pages, saved to `.moss/data/social/matters.json` for moss to show.
 *
 * A page has a Matters copy when its `syndicated:` list holds a Matters
 * article address, which moss writes when it posts the copy. Nothing here
 * writes a page: a build's run of the process hook may write only this
 * plugin's comment file and its own storage.
 */

import { fetchArticleComments, fetchAllArticleCommentCounts, MattersAuthError } from "./api";
import { scanLocalArticles } from "./pages";
import { loadSocialData, saveSocialData, mergeSocialData, reconcileLegacySocialData } from "./social";

/**
 * Should the comments fetch for this article be skipped?
 *
 * Only when the remote count is known, matches the count recorded last time,
 * and that count was backed by data: zero comments, or stored comments. An
 * entry recorded with a count but no comments must be fetched again.
 */
export function shouldSkipSocialFetch(
  remoteCount: number | undefined,
  storedCount: number | undefined,
  existingCommentsLength: number,
): boolean {
  return (
    remoteCount !== undefined &&
    storedCount !== undefined &&
    remoteCount === storedCount &&
    (remoteCount === 0 || existingCommentsLength > 0)
  );
}

/**
 * The `since` bound for an article's comments fetch: the last sync time only
 * when comments are already stored under a recorded count. Otherwise a full
 * fetch, since a `since` bound would drop the older comments for good.
 */
export function resolveSinceTimestamp(
  existingCommentsLength: number,
  storedCount: number | undefined,
  lastSyncedAt: string | undefined,
): string | undefined {
  return existingCommentsLength > 0 && storedCount !== undefined ? lastSyncedAt : undefined;
}

/** Fetch new comments for every page with a Matters copy. Returns how many arrived. */
export async function syncComments(lastSyncedAt: string | undefined): Promise<number> {
  const articles = await scanLocalArticles();
  console.log(`📊 Checking comments for ${articles.length} page(s) with a Matters copy`);
  if (articles.length === 0) return 0;

  const shortHashToUid = new Map<string, string>();
  for (const a of articles) {
    if (a.uid) shortHashToUid.set(a.shortHash, a.uid);
  }
  // Its backup write lands outside the comment file, which a build's run may
  // not write, so a failed reconcile must not stop the sync.
  try {
    await reconcileLegacySocialData(await loadSocialData(), shortHashToUid);
  } catch (error) {
    console.warn(`[matters] legacy comment data not reconciled: ${error}`);
  }

  // One paginated query for every article's count; on failure, fetch each.
  let remoteCounts: Map<string, number> | null = null;
  try {
    remoteCounts = await fetchAllArticleCommentCounts();
  } catch (error) {
    if (error instanceof MattersAuthError) throw error;
    console.warn(`   commentCount discovery failed (${error}); falling back to per-article fetch`);
  }

  const socialData = await loadSocialData();
  let total = 0;
  let saveFailures = 0;
  let lastSaveError: unknown;
  for (const article of articles) {
    try {
      const key = article.uid || article.path;
      const remoteCount = remoteCounts?.get(article.shortHash);
      const storedCount = socialData.articles[key]?.lastKnownCommentCount;
      const existing = socialData.articles[key]?.comments || [];
      if (shouldSkipSocialFetch(remoteCount, storedCount, existing.length)) continue;

      const comments = await fetchArticleComments(
        article.shortHash,
        new Set(existing.map((c) => c.id)),
        resolveSinceTimestamp(existing.length, storedCount, lastSyncedAt),
      );
      mergeSocialData(socialData, key, comments, [], [], remoteCount);
      total += comments.length;
      // A save is a change the watcher rebuilds on, so save only real news.
      if (comments.length === 0 && socialData.articles[key]?.lastKnownCommentCount === storedCount) continue;
      // Saved per article, so a later fetch that hangs loses nothing.
      try {
        await saveSocialData(socialData);
      } catch (error) {
        saveFailures++;
        lastSaveError = error;
      }
    } catch (error) {
      // A rejected session fails every article: stop, so the run says so.
      if (error instanceof MattersAuthError) throw error;
      console.warn(`   Failed to fetch comments for ${article.title}: ${error}`);
    }
  }
  if (saveFailures > 0) {
    console.error(`[matters] comments fetched but not saved ${saveFailures} time(s). Last error: ${lastSaveError}`);
  }
  console.log(`✅ ${total} new comment(s)`);
  return total;
}
