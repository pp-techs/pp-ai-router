import { CompassIcon } from "@pp-techs/bb-ui/icons";
import { Link } from "@tanstack/react-router";
import { EmptyState } from "@/components/query-state";
import { Button } from "@pp-techs/bb-ui/components/button";

export function NotFoundPage() {
  return (
    <EmptyState
      icon={CompassIcon}
      title="Page not found"
      action={
        <Button variant="secondary" nativeButton={false} render={<Link to="/" />}>
          Back to the overview
        </Button>
      }
    />
  );
}
