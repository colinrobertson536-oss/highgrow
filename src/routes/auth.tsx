import { createFileRoute, redirect } from "@tanstack/react-router";

// The hosted version had a passcode screen here. The desktop app has one local
// user, so old links to /auth go straight into the app.
export const Route = createFileRoute("/auth")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});
