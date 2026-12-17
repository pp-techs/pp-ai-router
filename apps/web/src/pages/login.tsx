import { ArrowRightIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { api, portalApi } from "@/api/client";
import { auth, keyAuth } from "@/api/http";
import { BrandMark } from "@/components/brand";
import { FormError } from "@/components/form-error";
import { FormField } from "@/components/form-field";
import { Button } from "@pp-techs/bb-ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@pp-techs/bb-ui/components/card";
import { Input } from "@pp-techs/bb-ui/components/input";
import { Spinner } from "@pp-techs/bb-ui/components/spinner";
import { ToggleGroup, ToggleGroupItem } from "@pp-techs/bb-ui/components/toggle-group";

const MODES = {
  admin: {
    label: "Admin token",
    description: "Sign in with the admin token (the server's ADMIN_TOKEN).",
  },
  key: {
    label: "API key",
    description: "Sign in with your API key to see its usage and limits.",
  },
};
type Mode = keyof typeof MODES;

export function LoginPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/login" });
  const mode: Mode = search.as ?? "admin";
  const [token, setToken] = useState("");
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const secret = token.trim();
      if (mode === "key") {
        await portalApi.checkKey(secret);
        keyAuth.set(secret);
        void navigate({ to: "/my-usage", replace: true });
      } else {
        await api.checkToken(secret);
        auth.set(secret);
        void navigate({ href: search.from ?? "/", replace: true });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: Mode) {
    setToken("");
    setError(null);
    void navigate({
      to: "/login",
      search: { from: search.from, as: next === "key" ? "key" : undefined },
      replace: true,
    });
  }

  return (
    <div className="grid min-h-screen place-items-center p-4">
      <div className="flex w-full max-w-sm flex-col items-center gap-4">
        <Card className="w-full">
          <CardHeader className="items-center text-center">
            <BrandMark className="mx-auto mb-2 size-10" />
            <CardTitle>AI Router</CardTitle>
            <CardDescription>{MODES[mode].description}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
              <ToggleGroup
                variant="outline"
                className="w-full"
                aria-label="Sign in with"
                disabled={busy}
                value={[mode]}
                onValueChange={([next]) => next && switchMode(next as Mode)}
              >
                {(Object.keys(MODES) as Mode[]).map((m) => (
                  <ToggleGroupItem key={m} value={m} className="flex-1">
                    {MODES[m].label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <FormField label={MODES[mode].label}>
                <div className="relative">
                  <Input
                    type={reveal ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    autoFocus
                    className="pr-9"
                    aria-invalid={error ? true : undefined}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="absolute top-1/2 right-1 -translate-y-1/2"
                    aria-label={reveal ? "Hide secret" : "Show secret"}
                    onClick={() => setReveal((v) => !v)}
                  >
                    {reveal ? <EyeOffIcon /> : <EyeIcon />}
                  </Button>
                </div>
              </FormField>
              <FormError error={error} />
              <Button type="submit" disabled={busy}>
                {busy && <Spinner data-icon="inline-start" />}
                Sign in
                {!busy && <ArrowRightIcon data-icon="inline-end" />}
              </Button>
            </form>
          </CardContent>
        </Card>
        <p className="text-xs text-muted-foreground">
          Self-hosted LLM router · OpenAI and Anthropic compatible
        </p>
      </div>
    </div>
  );
}
