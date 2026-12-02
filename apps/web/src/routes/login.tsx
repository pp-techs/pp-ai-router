import { createFileRoute, redirect } from "@tanstack/react-router";
import { auth, keyAuth } from "@/api/http";
import { LoginPage } from "@/pages/login";

/** Only same-origin paths: `from` comes from the URL, so never follow `//host` or `https://…`. */
const safePath = (value: unknown) =>
  typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : undefined;

export const Route = createFileRoute("/login")({
  /** `?as=key` opens the API key form, so that link can be handed to key holders. */
  validateSearch: (search): { from?: string; as?: "key" } => {
    const from = safePath(search.from);
    return { ...(from && { from }), ...(search.as === "key" && { as: "key" }) };
  },
  beforeLoad: ({ search }) => {
    if (keyAuth.token()) throw redirect({ to: "/my-usage", replace: true });
    if (auth.token()) throw redirect({ href: search.from ?? "/", replace: true });
  },
  component: LoginPage,
});
