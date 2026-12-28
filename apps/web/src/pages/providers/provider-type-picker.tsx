import { SearchIcon } from "@pp-techs/bb-ui/icons";
import type { ProviderType } from "@/api/types";
import { ProviderLogo } from "@/components/provider-logo";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@pp-techs/bb-ui/components/input-group";
import { groupProviderTypes, searchProviderTypes } from "@/lib/provider-types";

/** A searchable grid of provider types. Enter picks the first match. */
export function ProviderTypePicker({
  types,
  query,
  onQueryChange,
  onPick,
}: {
  types: readonly ProviderType[];
  query: string;
  onQueryChange: (query: string) => void;
  onPick: (type: ProviderType) => void;
}) {
  const groups = groupProviderTypes(searchProviderTypes(types, query));
  const first = groups[0]?.types[0];

  return (
    <div className="grid gap-3">
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput
          autoFocus
          type="search"
          aria-label="Search provider types"
          placeholder={`Search ${types.length} providers…`}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            // Enter while an input method is composing confirms the text, not a provider.
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (query.trim() && first) onPick(first);
          }}
        />
      </InputGroup>
      {/* A fixed height keeps the dialog still while the results change. */}
      <div className="-mx-1 h-[min(28rem,60dvh)] overflow-y-auto px-1">
        {groups.length === 0 && (
          <p className="py-8 text-center text-muted-foreground">
            No provider matches. Use “OpenAI-compatible API” for any other endpoint.
          </p>
        )}
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title} className="pb-3">
            <h3 className="py-1 text-xs font-medium text-muted-foreground">{group.title}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {group.types.map((t) => (
                <button
                  key={t.type}
                  type="button"
                  onClick={() => onPick(t)}
                  className="flex min-w-0 items-center gap-2 rounded-md border p-2 text-left outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
                >
                  <ProviderLogo type={t.type} />
                  <span className="line-clamp-2 text-xs leading-tight font-medium">{t.label}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
