import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Reuse fetched data across tab switches instead of refetching every mount.
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        // Flaky network / cold server functions get a couple of backed-off retries,
        // but never retry a request the server rejected on purpose.
        retry: (failureCount, error) => {
          const message = error instanceof Error ? error.message : String(error);
          if (/\b(401|403|404)\b|Unauthorized|Not ?Found/i.test(message)) return false;
          return failureCount < 2;
        },
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
        refetchOnWindowFocus: false,
      },
      mutations: { retry: 0 },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
