import { T, useGT } from "gt-react";
import { HistoryIcon, PlusIcon, SearchIcon, SquarePenIcon, XIcon } from "lucide-react";
import {
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { SidebarInput, SidebarMenuButton } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuItemLabel, MenuSeparator } from "../ui/menu";
import { useSearchQueryHistoryStore } from "../../searchQueryHistoryStore";

export interface SidebarThreadHeaderProps {
  dockSearch?:
    | {
        open: boolean;
        onOpenChange: (open: boolean) => void;
        results: ReactNode;
      }
    | undefined;
  searchFieldRef?: RefObject<HTMLDivElement | null>;
  hasProjects: boolean;
  projectScope: ReactNode;
  syncControl?: ReactNode;
  onNewThread: (event: ReactMouseEvent) => void;
  newThreadDisabled: boolean;
  newThreadShortcutLabel: string | null | undefined;
  newThreadInProjectShortcutLabel: string | null | undefined;
  showNewThreadInProjectHint: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSearchKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  searchResultCount: number;
  activeSearchResultIndex: number;
  onClearSearch: () => void;
}

export function SidebarThreadHeader({
  dockSearch,
  searchFieldRef,
  hasProjects,
  projectScope,
  syncControl,
  onNewThread,
  newThreadDisabled,
  newThreadShortcutLabel,
  newThreadInProjectShortcutLabel,
  showNewThreadInProjectHint,
  searchInputRef,
  searchQuery,
  onSearchQueryChange,
  onSearchKeyDown,
  isSearching,
  searchResultCount,
  activeSearchResultIndex,
  onClearSearch,
}: SidebarThreadHeaderProps) {
  const gt = useGT();
  const history = useSearchQueryHistoryStore();
  const resultsVisible = isSearching && searchResultCount > 0;
  // Shrinking results can remove the active option; never leave aria-activedescendant pointing at it.
  const activeResultExists = resultsVisible && activeSearchResultIndex < searchResultCount;
  const newThreadLabel = newThreadShortcutLabel
    ? gt`New thread (${{ shortcut: newThreadShortcutLabel }})`
    : gt`New thread`;

  const searchField = (
    <div
      ref={searchFieldRef}
      className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-within:bg-sidebar-row-hover focus-within:text-sidebar-foreground focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70"
    >
      <SearchIcon className="size-4 shrink-0 text-(--sidebar-icon-color)" />
      <SidebarInput
        ref={searchInputRef}
        nativeInput
        type="search"
        value={searchQuery}
        onChange={(event) => onSearchQueryChange(event.currentTarget.value)}
        onKeyDown={onSearchKeyDown}
        placeholder={gt({ context: "search field placeholder" })`Search`}
        aria-label={gt`Search threads`}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={resultsVisible}
        aria-controls={resultsVisible ? "sidebar-thread-search-results" : undefined}
        aria-activedescendant={
          activeResultExists ? `sidebar-thread-search-result-${activeSearchResultIndex}` : undefined
        }
        className="min-w-0 flex-1"
      />
      {history.queries.length > 0 ? (
        <Menu>
          <MenuTrigger
            render={
              <Button size="icon-micro" variant="ghost-muted" aria-label={gt`Recent searches`} />
            }
          >
            <HistoryIcon className="size-3" />
          </MenuTrigger>
          <MenuPopup align="end" finalFocus={searchInputRef}>
            {history.queries.map((query) => (
              <MenuItem key={query} onClick={() => onSearchQueryChange(query)}>
                <MenuItemLabel>{query}</MenuItemLabel>
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem
              onClick={() => {
                onSearchQueryChange("");
                history.clear();
              }}
            >
              <MenuItemLabel>{gt`Clear search history`}</MenuItemLabel>
            </MenuItem>
          </MenuPopup>
        </Menu>
      ) : null}
      {isSearching ? (
        <Button
          type="button"
          size="icon-micro"
          variant="ghost-muted"
          className="shrink-0"
          aria-label={gt`Clear thread search`}
          onClick={() => {
            onClearSearch();
            searchInputRef.current?.focus();
          }}
        >
          <XIcon className="size-3" />
        </Button>
      ) : null}
    </div>
  );
  const newThreadButton = (
    <SidebarHeaderIconButton
      label={gt`New thread`}
      tooltip={
        showNewThreadInProjectHint ? (
          <span className="flex flex-col gap-0.5">
            <span>{newThreadLabel}</span>
            <span className="text-muted-foreground">
              {newThreadInProjectShortcutLabel
                ? gt`New thread in current project: Shift+click (${{ shortcut: newThreadInProjectShortcutLabel }})`
                : gt`New thread in current project: Shift+click`}
            </span>
          </span>
        ) : (
          newThreadLabel
        )
      }
      disabled={newThreadDisabled}
      onClick={onNewThread}
    >
      {dockSearch ? <PlusIcon /> : <SquarePenIcon />}
    </SidebarHeaderIconButton>
  );
  if (dockSearch) {
    return (
      <div className="flex items-center gap-1">
        {newThreadButton}
        <span aria-hidden className="mx-1 h-4 w-px bg-sidebar-border" />
        <Popover open={dockSearch.open} onOpenChange={dockSearch.onOpenChange}>
          <PopoverTrigger render={<SidebarHeaderIconButton label={gt`Search chats`} />}>
            <SearchIcon />
          </PopoverTrigger>
          <PopoverPopup
            side="top"
            align="end"
            sideOffset={12}
            width="lg"
            padding="compact"
            initialFocus={searchInputRef}
            aria-label={gt`Search chats`}
          >
            {searchField}
            <div className="max-h-80 overflow-y-auto overscroll-contain">
              {isSearching ? (
                dockSearch.results
              ) : (
                <p className="px-2 py-4 text-xs text-muted-foreground">
                  <T>Search titles and messages</T>
                </p>
              )}
            </div>
          </PopoverPopup>
        </Popover>
        {syncControl}
        {hasProjects ? projectScope : null}
      </div>
    );
  }
  return (
    <div className="isolate flex items-center gap-1">
      {searchField}
      <div className="flex shrink-0 items-center">
        {syncControl}
        {hasProjects ? projectScope : null}
        {newThreadButton}
      </div>
    </div>
  );
}

export function SidebarHeaderIconButton({
  label,
  tooltip = label,
  className,
  children,
  ...rest
}: {
  label: string;
  tooltip?: ReactNode;
  className?: string | undefined;
  children?: ReactNode;
} & Omit<
  ComponentProps<typeof SidebarMenuButton>,
  "children" | "className" | "tooltip" | "isActive" | "aria-label"
>) {
  return (
    <SharedTooltipTrigger
      render={
        <SidebarMenuButton
          size="icon-sm"
          type="button"
          aria-label={label}
          {...rest}
          className={cn("relative shrink-0 not-pointer-fine:overflow-visible", className)}
        />
      }
      label={tooltip}
    >
      {children}
      <span
        aria-hidden
        className="absolute left-1/2 top-1/2 -z-10 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
      />
    </SharedTooltipTrigger>
  );
}
