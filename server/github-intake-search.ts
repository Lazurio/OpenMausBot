// Lazurio MausBot GitHub intake: the candidate search, through GraphQL with
// only the fields the intake reads.
import { z } from "zod";

/** GitHub search returns at most 1,000 results per query: 10 pages of 100. */
export const SEARCH_MAX_PAGES = 10;

/** A full REST search page carries every issue object (700–780 kB for a busy
 * reviewer) and GitHub refused runs of them with a secondary rate limit; this
 * page is a few kB at a cost of 1 point (measured 2026-12-02 and -03). */
const SEARCH_QUERY = "query($q: String!, $after: String) { search(type: ISSUE, query: $q, first: 100, after: $after) "
  + "{ issueCount pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { number updatedAt repository { nameWithOwner } } } } }";

const pageSchema = z.object({
  data: z.object({
    search: z.object({
      issueCount: z.number().int().nonnegative(),
      pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
      nodes: z.array(z.object({
        number: z.number().int().positive(),
        updatedAt: z.string(),
        repository: z.object({ nameWithOwner: z.string() }),
      }).partial().nullable()),
    }),
  }),
});

export interface SearchHit {
  repo: string;
  number: number;
  updatedAt: string;
}

type GraphqlCall = <T>(path: string, schema: z.ZodType<T>, flags: readonly string[]) => Promise<T>;

/** Every pull request a search query finds, page by page. GitHub returns
 * at most 1,000 of them; a search that found more is logged as cut off. */
export async function searchPullRequests(
  api: GraphqlCall, query: string, label: string,
  spaced: <T>(search: () => Promise<T>) => Promise<T>, log: (line: string) => void,
): Promise<SearchHit[]> {
  const hits: SearchHit[] = [];
  let after: string | null = null;
  let found = 0;
  for (let page = 1; page <= SEARCH_MAX_PAGES; page++) {
    const flags: string[] = ["-f", `query=${SEARCH_QUERY}`, "-f", `q=${query}`, ...(after ? ["-f", `after=${after}`] : [])];
    const { search }: z.output<typeof pageSchema>["data"] = (await spaced(() => api("graphql", pageSchema, flags))).data;
    for (const node of search.nodes) {
      if (node?.number && node.updatedAt && node.repository) hits.push({ repo: node.repository.nameWithOwner, number: node.number, updatedAt: node.updatedAt });
    }
    found = search.issueCount;
    if (!search.pageInfo.hasNextPage || !search.pageInfo.endCursor) break;
    after = search.pageInfo.endCursor;
  }
  if (found > hits.length) log(`[github-intake] the ${label} search found ${found} pull requests and returned ${hits.length}; the rest are not candidates`);
  return hits;
}
