import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import type {
  ThreadFamilyBody,
  ThreadFamilyLiquid as LiquidFamily,
} from "@t3tools/client-runtime/state/thread-family-liquid";
import { parseThemeColor, themeOklchToRgb } from "@t3tools/shared/themeColors";
import { part, plural, useGT } from "gt-react";
import { useEffect, useRef } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useTheme } from "~/hooks/useTheme";
import { cn } from "~/lib/utils";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
import { textDirection } from "~/textDirection";
import {
  familyColorClassName,
  familyLabelClassName,
  familyLabelColor,
  SubagentDots,
  ThreadFamilyMarkButton,
  useHiddenForksLabel,
  type ThreadFamilyStyleProps,
} from "./ThreadFamilyMark";
import {
  createLiquidRenderer,
  NECK_CIRCLES,
  type LiquidRgb,
  type LiquidShape,
} from "./threadFamilyLiquidRenderer";

const GLIDE_MS = 700;
const POINT_MS = 170;
/** Wide enough for the forks' columns and their glow; names are not part of the canvas. */
const CANVAS_WIDTH = 184;
const FADED = 0.22;
/** Beside the chat it rests dimmer, so it does not compete with the text. */
const RESTING = 0.86;

/** A thread's colour and a neighbouring hue for its rim, both vivid enough to glow. */
function tintOf(cssColor: string): LiquidShape["tint"] {
  const parsed = parseThemeColor(cssColor);
  if (parsed === null) return null;
  const { C, h } = parsed.color;
  const rgb = (L: number, hue: number): LiquidRgb => {
    const { r, g, b } = themeOklchToRgb({ L, C: C < 0.04 ? C : Math.max(C, 0.19), h: hue });
    return [r / 255, g / 255, b / 255];
  };
  // Yellows lean to red and pinks to purple, greens and blues the other way: never to brown.
  const warm = h < 115 || h > 300;
  return { body: rgb(0.78, h), rim: rgb(0.63, h + (warm ? -44 : 36)) };
}

function shapesOf(
  family: LiquidFamily,
  tints: ReadonlyMap<string, LiquidShape["tint"]>,
  colorOf: (threadId: ThreadId) => ProjectIconColor | undefined,
  brightnessOf: (threadId: ThreadId) => number,
): LiquidShape[] {
  const offset = CANVAS_WIDTH / 2 - family.width / 2;
  const tint = (threadId: ThreadId) => tints.get(colorOf(threadId) ?? "") ?? null;
  return [
    ...family.marks.map((mark): LiquidShape => {
      const outline = new Float32Array(mark.left.length * 3);
      for (const [index, left] of mark.left.entries()) {
        outline.set([left, mark.right[index]!, mark.heat[index]!], index * 3);
      }
      return {
        key: mark.thread.id,
        kind: "body",
        x: mark.x + offset,
        top: mark.top,
        bottom: mark.bottom,
        outline,
        strength: mark.strength * brightnessOf(mark.thread.id),
        softness: mark.softness,
        tint: tint(mark.thread.id),
      };
    }),
    ...family.necks.map((neck): LiquidShape => {
      const { from, to } = neck;
      const outline = new Float32Array(NECK_CIRCLES * 3);
      for (let circle = 0; circle < NECK_CIRCLES; circle += 1) {
        const along = circle / (NECK_CIRCLES - 1);
        const back = 1 - along;
        const curve = (start: number, first: number, second: number, end: number) =>
          back ** 3 * start +
          3 * back ** 2 * along * first +
          3 * back * along ** 2 * second +
          along ** 3 * end;
        const across = to.x - from.x;
        const down = to.y - from.y;
        outline.set(
          [
            offset + curve(from.x, from.x + across * 0.25, to.x, to.x),
            curve(from.y, from.y + down * 0.55, from.y + down * 0.35, to.y),
            // Thick where it leaves one body and enters the other, thin between.
            neck.halfWidth * Math.abs(2 * along - 1) ** 2.2 - 1.9,
          ],
          circle * 3,
        );
      }
      return {
        key: `neck:${neck.threadId}`,
        kind: "neck",
        x: 0,
        top: 0,
        bottom: 0,
        outline,
        strength: neck.strength * brightnessOf(neck.threadId),
        softness: neck.softness,
        tint: tint(neck.threadId),
      };
    }),
  ];
}

/** The liquid itself. It paints when something changes and is still otherwise. */
function LiquidCanvas(
  props: Pick<ThreadFamilyStyleProps<LiquidFamily>, "drawing" | "colorOf" | "route" | "surface"> & {
    readonly onUnavailable: () => void;
  },
) {
  const { drawing, colorOf, route, surface, onUnavailable } = props;
  const { resolvedTheme } = useTheme();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const paletteRef = useRef<HTMLSpanElement | null>(null);
  const rendererRef = useRef<ReturnType<typeof createLiquidRenderer>>(null);
  const shownRef = useRef<{ readonly threadId: ThreadId; readonly width: number } | null>(null);
  const used = new Set(drawing.marks.map((mark) => colorOf(mark.thread.id)));

  const attach = (canvas: HTMLCanvasElement | null) => {
    if (canvas === null) return;
    const renderer = createLiquidRenderer(canvas, onUnavailable);
    rendererRef.current = renderer;
    shownRef.current = null;
    if (renderer === null) onUnavailable();
    return () => {
      renderer?.dispose();
      rendererRef.current = null;
    };
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- paints the family on a WebGL canvas, which React does not draw
  useEffect(() => {
    const palette = paletteRef.current;
    const view = palette?.ownerDocument.defaultView;
    if (!palette || !view) return;
    const tints = new Map(
      [...palette.children].map((swatch) => [
        swatch.getAttribute("data-color") ?? "",
        tintOf(view.getComputedStyle(swatch).color),
      ]),
    );
    const shown = shownRef.current;
    shownRef.current = { threadId: drawing.focus.thread.id, width: drawing.width };
    // A new width redraws at once; only moving to another thread glides.
    const resized = shown !== null && shown.width !== drawing.width;
    const stayed = shown?.threadId === drawing.focus.thread.id;
    rendererRef.current?.show(
      {
        width: CANVAS_WIDTH,
        height: drawing.height,
        centered: surface === "chat",
        dark: resolvedTheme === "dark",
        shapes: shapesOf(drawing, tints, colorOf, (threadId) =>
          route === null ? (surface === "chat" ? RESTING : 1) : route.has(threadId) ? 1 : FADED,
        ),
      },
      reducedMotion || resized ? 0 : stayed ? POINT_MS : GLIDE_MS,
    );
  }, [drawing, colorOf, route, surface, resolvedTheme, reducedMotion]);

  return (
    <>
      <span ref={paletteRef} hidden>
        {PROJECT_ICON_COLORS.filter(({ value }) => used.has(value)).map((color) => (
          <i key={color.value} data-color={color.value} className={color.className} />
        ))}
      </span>
      <canvas
        ref={attach}
        aria-hidden
        className="absolute"
        style={{ left: drawing.width / 2 - CANVAS_WIDTH / 2 }}
      />
    </>
  );
}

function BodyButton(
  props: ThreadFamilyStyleProps<LiquidFamily> & { readonly body: ThreadFamilyBody },
) {
  const gt = useGT();
  const hiddenForksLabel = useHiddenForksLabel();
  const { body } = props;
  const { thread, label, hiddenForks, messages: count } = body;
  const half = Math.max(12, ...body.left, ...body.right) + 4;
  const notes = [
    ...(count > 0
      ? [
          gt`${plural({ count }, { one: part`${{ count }} message`, other: part`${{ count }} messages` })}`,
        ]
      : []),
    ...(hiddenForks > 0 ? [hiddenForksLabel(hiddenForks)] : []),
  ];
  const labelTop = label.y - body.top;
  return (
    <ThreadFamilyMarkButton
      {...props}
      mark={body}
      style={{
        left: body.x - half,
        top: body.top,
        width: half * 2,
        height: body.bottom - body.top,
      }}
    >
      <span
        className={cn(
          "absolute block",
          label.side === "left" ? "text-right" : "text-left",
          body.role === "fork" ? "leading-3.5" : "leading-4",
          label.centered && "-translate-y-1/2",
          body.role === "fork"
            ? "text-2xs"
            : familyLabelClassName(body, thread.id === props.currentThreadId),
        )}
        style={{
          top: labelTop,
          width: label.width,
          color: familyLabelColor(body.tone),
          ...(label.side === "left" ? { right: half + label.gap } : { left: half + label.gap }),
        }}
      >
        {/* The dots of a cut-off name hang past right-aligned text, so they get room there. */}
        <span
          className={cn(
            "[overflow-wrap:anywhere]",
            body.role === "fork" ? "line-clamp-3" : "line-clamp-2",
            label.side === "left" && "-mr-3 pr-3",
          )}
          dir={textDirection(thread.title)}
        >
          {thread.title}
        </span>
        {notes.length > 0 ? (
          <span className="block text-2xs text-muted-foreground">{notes.join(" · ")}</span>
        ) : null}
      </span>
    </ThreadFamilyMarkButton>
  );
}

/** A family as liquid: each thread one body, wide where its turns were dense, thin where it paused. */
export function ThreadFamilyLiquid(
  props: ThreadFamilyStyleProps<LiquidFamily> & {
    /** Called when the browser cannot draw it. */
    readonly onUnavailable: () => void;
  },
) {
  const { drawing } = props;
  return (
    <>
      <LiquidCanvas
        drawing={drawing}
        colorOf={props.colorOf}
        route={props.route}
        surface={props.surface}
        onUnavailable={props.onUnavailable}
      />
      {drawing.marks.map((body) => (
        <BodyButton key={body.thread.id} {...props} body={body} />
      ))}
      {drawing.subagents.length > 0 ? (
        <SubagentDots
          subagents={drawing.subagents}
          placement="below"
          x={drawing.focus.x}
          y={drawing.focus.bottom + 6}
          currentThreadId={props.currentThreadId}
          className={familyColorClassName(props.colorOf(drawing.focus.thread.id))}
          onOpenThread={props.onOpenThread}
        />
      ) : null}
    </>
  );
}
