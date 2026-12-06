import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Highgrow" },
      {
        name: "description",
        content:
          "Manage cannabis retail leads, outreach, replies, routes, and creator relationships.",
      },
      { property: "og:title", content: "Highgrow" },
      {
        property: "og:description",
        content:
          "Manage cannabis retail leads, outreach, replies, routes, and creator relationships.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: () => {
    // Touch-and-go: the app itself is the home page. No landing, no signup wall.
    throw redirect({ to: "/dashboard" });
  },
});
