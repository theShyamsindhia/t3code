import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { T, useGT, useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
import { textDirection } from "~/textDirection";
import { Button } from "../ui/button";
import { Popover, PopoverPopup } from "../ui/popover";

export interface ColoringThread {
  readonly threadId: ThreadId;
  readonly title: string;
  readonly anchor: HTMLElement;
}

/** Colours one thread in the family drawing. Its forks follow until they have their own. */
export function ThreadFamilyColorPicker(props: {
  readonly thread: ColoringThread | null;
  /** Its own colour, not one it follows. */
  readonly color: ProjectIconColor | undefined;
  readonly onPick: (color: ProjectIconColor | null) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { thread, color } = props;
  return (
    <Popover open={thread !== null} onOpenChange={(open) => (open ? null : props.onClose())}>
      <PopoverPopup anchor={thread?.anchor ?? null} side="right" sideOffset={8}>
        <div className="w-54 space-y-2">
          <p
            className="truncate text-sm font-medium"
            dir={thread === null ? undefined : textDirection(thread.title)}
          >
            {thread?.title}
          </p>
          <div className="flex flex-wrap" role="group" aria-label={gt`Thread color`}>
            {PROJECT_ICON_COLORS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-label={m(option.label)}
                aria-pressed={color === option.value}
                className="flex size-6 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() => props.onPick(option.value)}
              >
                <span
                  className={cn(
                    "size-3.5 rounded-full",
                    option.swatchClassName,
                    color === option.value &&
                      "ring-2 ring-foreground/80 ring-offset-2 ring-offset-popover",
                  )}
                />
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            <T>Its forks use this color until you give them their own.</T>
          </p>
          <Button
            size="xs"
            variant="outline"
            disabled={color === undefined}
            onClick={() => props.onPick(null)}
          >
            <T>Remove color</T>
          </Button>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
