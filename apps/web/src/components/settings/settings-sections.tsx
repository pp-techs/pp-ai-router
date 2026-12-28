import { LogOutIcon } from "@pp-techs/bb-ui/icons";
import { auth } from "@/api/http";
import { OverrideModal } from "@/pages/pricing/override-dialog";
import { OverridesCard } from "@/pages/pricing/overrides-card";
import { PriceSearchCard } from "@/pages/pricing/search-card";
import { PricingSyncCard } from "@/pages/pricing/sync-card";
import { Button } from "@pp-techs/bb-ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@pp-techs/bb-ui/components/field";
import { ThemeToggle } from "@/components/theme-toggle";

export function PricingSection() {
  return (
    <div className="grid gap-6">
      <PricingSyncCard />
      <OverridesCard
        onNew={() => void OverrideModal.show({ base: null })}
        onEdit={(price) => void OverrideModal.show({ base: price })}
      />
      <PriceSearchCard onOverride={(price) => void OverrideModal.show({ base: price })} />
    </div>
  );
}

export function AppearanceSection() {
  return (
    <FieldGroup>
      <Field>
        <FieldLabel id="theme-label">Theme</FieldLabel>
        <ThemeToggle aria-labelledby="theme-label" />
        <FieldDescription>
          System follows your operating system and switches with it. The choice is kept in this
          browser.
        </FieldDescription>
      </Field>
    </FieldGroup>
  );
}

export function AccountSection() {
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Admin session</FieldLabel>
        <FieldDescription>
          The admin token is kept in this tab's session storage only. Closing the tab or signing out
          forgets it.
        </FieldDescription>
        <div>
          <Button variant="secondary" onClick={auth.clear}>
            <LogOutIcon data-icon="inline-start" />
            Sign out
          </Button>
        </div>
      </Field>
    </FieldGroup>
  );
}
