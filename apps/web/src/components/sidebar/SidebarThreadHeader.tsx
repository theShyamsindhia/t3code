import { T, useGT } from "gt-react";
import { PlusIcon, SearchIcon, SquarePenIcon, XIcon } from "lucide-react";
import {
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useStore } from "zustand";

import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { SidebarInput, SidebarMenuButton } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { textDirection } from "~/textDirection";
import {
  activeSearchResultIndex,
  searchResultElementId,
  type SearchHighlight,
} from "./SidebarSearchResults";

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
  onSearchFocus: () => void;
  onSearchKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  searchResultKeys: ReadonlyArray<string>;
  searchHighlight: SearchHighlight;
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
  onSearchFocus,
  onSearchKeyDown,
  isSearching,
  searchResultKeys,
  searchHighlight,
  onClearSearch,
}: SidebarThreadHeaderProps) {
  const gt = useGT();
  const newThreadLabel = newThreadShortcutLabel
    ? gt`New thread (${{ shortcut: newThreadShortcutLabel }})`
    : gt`New thread`;

  const searchField = (
    <div
      ref={searchFieldRef}
      className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-within:bg-sidebar-row-hover focus-within:text-sidebar-foreground focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70"
    >
      <SearchIcon className="size-4 shrink-0 text-(--sidebar-icon-color)" />
      <SidebarSearchInput
        inputRef={searchInputRef}
        query={searchQuery}
        onQueryChange={onSearchQueryChange}
        onFocus={onSearchFocus}
        onKeyDown={onSearchKeyDown}
        isSearching={isSearching}
        resultKeys={searchResultKeys}
        highlight={searchHighlight}
      />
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
              {dockSearch.results ?? (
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

/** The part of the header that follows the highlighted result. */
function SidebarSearchInput({
  inputRef,
  ...props
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (value: string) => void;
  onFocus: () => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  resultKeys: ReadonlyArray<string>;
  highlight: SearchHighlight;
}) {
  const gt = useGT();
  const activeIndex = useStore(props.highlight, ({ key }) =>
    activeSearchResultIndex(props.resultKeys, key, !props.isSearching),
  );
  const resultsVisible = props.resultKeys.length > 0;
  return (
    <SidebarInput
      ref={inputRef}
      nativeInput
      type="search"
      dir={textDirection(props.query) ?? "auto"}
      value={props.query}
      onChange={(event) => props.onQueryChange(event.currentTarget.value)}
      onFocus={props.onFocus}
      onKeyDown={props.onKeyDown}
      placeholder={gt({ context: "search field placeholder" })`Search`}
      aria-label={gt`Search threads`}
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={resultsVisible}
      aria-controls={resultsVisible ? "sidebar-thread-search-results" : undefined}
      aria-activedescendant={
        resultsVisible && activeIndex >= 0 ? searchResultElementId(activeIndex) : undefined
      }
      className="min-w-0 flex-1"
    />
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
