import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadFamilyActivity,
  OrchestrationV2ThreadFamilyMember,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";

type Member = OrchestrationV2ThreadFamilyMember;

const EDGE = 3;
/** Between neighbouring lines while their names fit under them. */
const WIDE_GAP = 92;
const NAMED_GAP = 62;
const MIN_NAMED_GAP = 70;
/** Between lines too close for names, which then show only when pointed at. */
const NARROW_GAP = 44;
const MIN_NARROW_GAP = 26;
const NAMED_WIDTH = 560;
const CORNER = 15;
/** Each family further away is drawn a little smaller. */
const RECESSION = 0.9;

const ANCESTOR_HEIGHT = 60;
const ANCESTOR_LABEL_HEIGHT = 22;
const FORK_STEP = 36;
const FORK_TAIL = 92;
const FOCUS_LENGTHS = [216, 150, 112, 96] as const;
const LABEL_OFFSET = 9;
const FOCUS_LABEL_HEIGHT = 32;
const FORK_LABEL_HEIGHT = 68;
const HIDDEN_LABEL_HEIGHT = 26;
const LINK_HEIGHT = 30;
const SPLIT_LINK_HEIGHT = 42;
const MIN_FAMILY_WIDTH = 88;
const MAX_FAMILY_WIDTH = 190;

const MAX_TONE = 5;
/** Past this many forks the exact best split is not worth searching for. */
const MAX_SEARCHED_FORKS = 10;
const MAX_FOCUS_CANDIDATES = 4;

export interface ThreadFamilyLine {
  readonly thread: Member;
  /** `focus` is a family's middle line, `ancestor` a line above it, `fork` one beside it. */
  readonly role: "focus" | "ancestor" | "fork";
  /** 0 is the brightest line, the open thread's; `MAX_TONE` the faintest. */
  readonly tone: number;
  /** Open SVG path. Every one has the same commands, so a line can move into another's place. */
  readonly path: string;
  readonly x: number;
  readonly top: number;
  readonly bottom: number;
  readonly label: {
    readonly side: "above" | "beside" | "below";
    readonly width: number;
    readonly lines: number;
    /** False where neighbours are too close for it. */
    readonly shown: boolean;
  };
  /** Forks folded away to keep the two sides even or the lines apart. */
  readonly hiddenForks: number;
}

/** From the bottom of one family to the family its threads exchanged messages with. */
export interface ThreadFamilyLink {
  readonly rootThreadId: ThreadId;
  readonly distance: number;
  readonly path: string;
}

export interface ThreadFamilyMap {
  readonly width: number;
  readonly height: number;
  readonly focus: ThreadFamilyLine;
  readonly lines: ReadonlyArray<ThreadFamilyLine>;
  readonly links: ReadonlyArray<ThreadFamilyLink>;
  /** The open thread's subagents, or those of the thread that started it. */
  readonly subagents: ReadonlyArray<Member>;
  /** Families left out for want of width. */
  readonly hiddenFamilies: number;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** Down from `y0`, or out of another line at `fromX` through two round corners. */
function linePath(x: number, y0: number, y1: number, fromX = x, corner = 0): string {
  const side = Math.sign(x - fromX);
  const at = (px: number, py: number) => `${round(px)},${round(py)}`;
  return [
    `M${at(fromX, y0 - corner)}`,
    `Q${at(fromX, y0)} ${at(fromX + side * corner, y0)}`,
    `L${at(x - side * corner, y0)}`,
    `Q${at(x, y0)} ${at(x, y0 + corner)}`,
    `L${at(x, y1)}`,
  ].join("");
}

interface Branch {
  /** Lines from the middle: negative to the left. */
  readonly lane: number;
  readonly parentId: ThreadId;
  /** The ancestor or focus the branch hangs from, as an index into the spine. */
  readonly spineIndex: number;
  readonly depth: number;
}

interface FamilyShape {
  readonly focus: Member;
  readonly spine: ReadonlyArray<Member>;
  readonly branches: ReadonlyMap<ThreadId, Branch>;
  readonly hiddenForks: ReadonlyMap<ThreadId, number>;
  readonly lanesEachSide: number;
}

/** A family as one line down to `focus`, its other forks shared evenly between the two sides. */
function shapeFamily(
  members: ReadonlyArray<Member>,
  focus: Member,
  maxLanesEachSide: number,
): FamilyShape {
  const byId = new Map(members.map((member) => [member.id, member]));
  const spine = [focus];
  for (;;) {
    const parentId = spine[0]!.parentThreadId;
    const parent = parentId === null ? undefined : byId.get(parentId);
    if (parent === undefined || spine.includes(parent)) break;
    spine.unshift(parent);
  }
  const spineIndex = new Map(spine.map((member, index) => [member.id, index]));
  const childrenOf = new Map<ThreadId, Member[]>();
  for (const member of members) {
    if (spineIndex.has(member.id)) continue;
    // A thread whose parent is gone or hidden still belongs to the family, so it joins at the top.
    const parentId =
      member.parentThreadId !== null && byId.has(member.parentThreadId)
        ? member.parentThreadId
        : spine[0]!.id;
    const siblings = childrenOf.get(parentId);
    if (siblings) siblings.push(member);
    else childrenOf.set(parentId, [member]);
  }

  const folded = new Set<ThreadId>();
  const hiddenForks = new Map<ThreadId, number>();
  const visibleChildren = (id: ThreadId) =>
    (childrenOf.get(id) ?? []).filter((child) => !folded.has(child.id));
  const sizeOf = (member: Member): number =>
    1 + visibleChildren(member.id).reduce((sum, child) => sum + sizeOf(child), 0);

  const split = () => {
    const forks = spine.flatMap((parent, index) =>
      visibleChildren(parent.id).map((member) => ({ member, index, size: sizeOf(member) })),
    );
    const searched = Math.min(forks.length, MAX_SEARCHED_FORKS);
    let best = { cost: Number.POSITIVE_INFINITY, mask: 0 };
    const goesLeft = (mask: number, fork: number) =>
      fork < searched ? ((mask >> fork) & 1) === 1 : fork % 2 === 1;
    for (let mask = 0; mask < 1 << searched; mask += 1) {
      let balance = 0;
      const perParent = new Map<number, number>();
      for (const [fork, { index, size }] of forks.entries()) {
        const side = goesLeft(mask, fork) ? -1 : 1;
        balance += side * size;
        perParent.set(index, (perParent.get(index) ?? 0) + side);
      }
      let cost = Math.abs(balance) * 10 + (balance < 0 ? 0.5 : 0);
      for (const lean of perParent.values()) cost += Math.abs(lean);
      if (cost < best.cost) best = { cost, mask };
    }
    const branches = new Map<ThreadId, Branch>();
    const lanes = { left: 0, right: 0 };
    for (const side of [-1, 1] as const) {
      const key = side < 0 ? "left" : "right";
      const place = (member: Member, parentId: ThreadId, index: number, depth: number) => {
        lanes[key] += 1;
        branches.set(member.id, { lane: side * lanes[key], parentId, spineIndex: index, depth });
        for (const child of visibleChildren(member.id).sort((a, b) => sizeOf(a) - sizeOf(b))) {
          place(child, member.id, index, depth + 1);
        }
      };
      // Lower forks go inside, so no line crosses another.
      for (const { member, index } of forks
        .filter((_, fork) => goesLeft(best.mask, fork) === side < 0)
        .sort((a, b) => b.index - a.index || a.size - b.size)) {
        place(member, spine[index]!.id, index, 0);
      }
    }
    return { branches, lanes };
  };

  let current = split();
  for (;;) {
    const { left, right } = current.lanes;
    const widest = Math.max(left, right);
    if (Math.abs(left - right) <= 1 && widest <= maxLanesEachSide) break;
    const heavySide = left > right ? -1 : 1;
    // Fold the thread furthest from the focus into its parent, the quietest first.
    const furthest = [...current.branches]
      .filter(
        ([id, branch]) => Math.sign(branch.lane) === heavySide && visibleChildren(id).length === 0,
      )
      .map(([id, branch]) => ({
        member: byId.get(id)!,
        parentId: branch.parentId,
        hops: spine.length - 1 - branch.spineIndex + branch.depth,
      }))
      .sort((a, b) => b.hops - a.hops || a.member.lastActiveAt - b.member.lastActiveAt)[0];
    if (furthest === undefined) break;
    const { member, parentId } = furthest;
    folded.add(member.id);
    hiddenForks.set(
      parentId,
      (hiddenForks.get(parentId) ?? 0) + 1 + (hiddenForks.get(member.id) ?? 0),
    );
    current = split();
  }
  return {
    focus,
    spine,
    branches: current.branches,
    hiddenForks,
    lanesEachSide: Math.max(current.lanes.left, current.lanes.right),
  };
}

/** The thread drawn as a line for `threadId`: itself, or the thread that started a subagent. */
function lineOwner(byId: ReadonlyMap<ThreadId, Member>, threadId: ThreadId): Member | undefined {
  const seen = new Set<ThreadId>();
  let member = byId.get(threadId);
  while (member?.relationshipToParent === "subagent" && member.parentThreadId !== null) {
    if (seen.has(member.id)) return undefined;
    seen.add(member.id);
    member = byId.get(member.parentThreadId);
  }
  return member;
}

function layoutAt(input: {
  readonly family: OrchestrationV2ThreadFamilyActivity;
  readonly currentThreadId: ThreadId;
  readonly width: number;
  readonly maxDistance: number;
  readonly stretch: number;
}): ThreadFamilyMap | null {
  const byId = new Map(input.family.threads.map((thread) => [thread.id, thread]));
  const focus = lineOwner(byId, input.currentThreadId);
  if (focus === undefined) return null;
  const families = new Map<ThreadId, Member[]>();
  for (const thread of input.family.threads) {
    if (thread.relationshipToParent === "subagent") continue;
    const members = families.get(thread.rootThreadId);
    if (members) members.push(thread);
    else families.set(thread.rootThreadId, [thread]);
  }

  /** Messages between two families, by the thread on the far side. */
  const talkBetween = (near: ThreadId, far: ThreadId) => {
    const talk = new Map<ThreadId, number>();
    for (const { fromThreadId, toThreadId, count } of input.family.messages) {
      const from = byId.get(fromThreadId);
      const to = byId.get(toThreadId);
      if (from === undefined || to === undefined) continue;
      const other =
        from.rootThreadId === near && to.rootThreadId === far
          ? to
          : to.rootThreadId === near && from.rootThreadId === far
            ? from
            : null;
      if (other !== null) talk.set(other.id, (talk.get(other.id) ?? 0) + count);
    }
    return talk;
  };
  const total = (talk: ReadonlyMap<ThreadId, number>) =>
    [...talk.values()].reduce((sum, count) => sum + count, 0);

  const lines: ThreadFamilyLine[] = [];
  const links: ThreadFamilyLink[] = [];
  const reached = new Set<ThreadId>([focus.rootThreadId]);
  let hiddenFamilies = 0;
  let height = 0;
  const named = input.width >= NAMED_WIDTH;

  const drawFamily = (family: {
    /** Threads that could be the middle line, the best first. */
    readonly candidates: ReadonlyArray<Member>;
    readonly talkedWith: ReadonlyMap<ThreadId, number>;
    readonly distance: number;
    readonly x: number;
    readonly top: number;
    readonly width: number;
    /** Set where families sit side by side and their names share the width. */
    readonly labelWidth: number | null;
  }) => {
    const { distance, x } = family;
    const scale = RECESSION ** distance;
    const minGap = (named ? MIN_NAMED_GAP : MIN_NARROW_GAP) * scale;
    const maxLanes = Math.max(1, Math.floor((family.width / minGap - 1) / 2));
    const foldedBy = (shape: FamilyShape) =>
      [...shape.hiddenForks.values()].reduce((sum, count) => sum + count, 0);
    // The one that shows most of its family makes the clearest middle.
    const shape = family.candidates
      .slice(0, MAX_FOCUS_CANDIDATES)
      .map((candidate) =>
        shapeFamily(families.get(candidate.rootThreadId) ?? [candidate], candidate, maxLanes),
      )
      .reduce((best, next) => (foldedBy(next) < foldedBy(best) ? next : best));
    const widestGap = family.width / (shape.lanesEachSide * 2 + 1);
    const showsNames = widestGap >= NAMED_GAP * scale;
    const gap = Math.min(widestGap, (showsNames ? WIDE_GAP : NARROW_GAP) * scale);
    const corner = Math.min(CORNER, gap / 2);
    const last = shape.spine.length - 1;
    const spineTop = family.top + (last > 0 ? ANCESTOR_LABEL_HEIGHT : 0);
    const focusTop = spineTop + last * ANCESTOR_HEIGHT;
    const deepest = Math.max(
      0,
      ...[...shape.branches.values()].map(
        ({ depth, spineIndex }) => depth * FORK_STEP - (last - spineIndex) * ANCESTOR_HEIGHT,
      ),
    );
    const length = FOCUS_LENGTHS[Math.min(distance, FOCUS_LENGTHS.length - 1)]!;
    const forksEnd =
      focusTop + Math.max(length * input.stretch, deepest + FORK_STEP + FORK_TAIL * input.stretch);
    const labelRoom = showsNames ? FORK_LABEL_HEIGHT : HIDDEN_LABEL_HEIGHT;
    const end = forksEnd + (shape.branches.size > 0 ? labelRoom : 0);
    const hiddenForksOf = (id: ThreadId) => shape.hiddenForks.get(id) ?? 0;

    const turnOff = new Map<ThreadId, number>();
    for (const [index, thread] of shape.spine.entries()) {
      const isFocus = index === last;
      const top = spineTop + index * ANCESTOR_HEIGHT + (index > 0 ? 3 : 0);
      const bottom = isFocus ? end : spineTop + (index + 1) * ANCESTOR_HEIGHT - 3;
      turnOff.set(thread.id, spineTop + index * ANCESTOR_HEIGHT + (isFocus ? 30 : 40));
      lines.push({
        thread,
        role: isFocus ? "focus" : "ancestor",
        tone:
          distance === 0
            ? isFocus
              ? 0
              : 1
            : distance + (family.talkedWith.has(thread.id) ? 1 : 2),
        path: linePath(x, top, bottom),
        x,
        top,
        bottom,
        label: isFocus
          ? {
              side: "below",
              width: Math.min(family.labelWidth ?? 320, family.width),
              lines: family.labelWidth === null ? 1 : 2,
              shown: true,
            }
          : index === 0
            ? { side: "above", width: Math.min(260, family.width), lines: 1, shown: true }
            : {
                side: "beside",
                width: Math.min(170, family.width / 2 - 14),
                lines: 1,
                shown: true,
              },
        hiddenForks: hiddenForksOf(thread.id),
      });
    }
    for (const [id, branch] of shape.branches) {
      const parent = shape.branches.get(branch.parentId);
      const lineX = x + branch.lane * gap;
      const y = turnOff.get(branch.parentId)!;
      turnOff.set(id, y + FORK_STEP);
      const talked = family.talkedWith.has(id) ? 1 : 0;
      lines.push({
        thread: byId.get(id)!,
        role: "fork",
        tone: Math.min(
          MAX_TONE,
          distance === 0
            ? 1 + Math.min(2, branch.depth)
            : distance + 2 + Math.min(1, branch.depth) - talked,
        ),
        path: linePath(lineX, y, forksEnd, x + (parent?.lane ?? 0) * gap, corner),
        x: lineX,
        top: y,
        bottom: forksEnd,
        label: { side: "below", width: gap - 7, lines: 4, shown: showsNames },
        hiddenForks: hiddenForksOf(id),
      });
    }

    const foot = end + LABEL_OFFSET + (family.labelWidth === null ? 20 : FOCUS_LABEL_HEIGHT);
    height = Math.max(height, foot);
    if (distance === input.maxDistance) return;
    const near = shape.focus.rootThreadId;
    const next = [...families.keys()]
      .filter((root) => !reached.has(root))
      .map((root) => ({ root, talk: talkBetween(near, root) }))
      .filter(({ talk }) => talk.size > 0)
      .sort((a, b) => total(b.talk) - total(a.talk));
    const fitting = Math.max(1, Math.floor(family.width / MIN_FAMILY_WIDTH));
    const drawn = next.slice(0, fitting);
    hiddenFamilies += next.length - drawn.length;
    for (const { root } of next) reached.add(root);
    if (drawn.length === 0) return;
    const share = family.width / drawn.length;
    const single = drawn.length === 1;
    const spacing = single
      ? share
      : Math.max(
          Math.min(share, MAX_FAMILY_WIDTH),
          drawn.some(({ root }) => families.get(root)!.length > 1) ? share : 0,
        );
    const linkTop = foot + 4;
    const linkBottom = linkTop + (single ? LINK_HEIGHT : SPLIT_LINK_HEIGHT);
    const middle = (linkTop + linkBottom) / 2;
    for (const [index, { root, talk }] of drawn.entries()) {
      const nextX = x + (index - (drawn.length - 1) / 2) * spacing;
      const bend = Math.min(12, Math.abs(nextX - x) / 2);
      links.push({
        rootThreadId: root,
        distance: distance + 1,
        path:
          bend < 1
            ? linePath(nextX, linkTop, linkBottom)
            : `M${round(x)},${round(linkTop)}L${round(x)},${round(middle - bend)}${linePath(nextX, middle, linkBottom, x, bend)}`,
      });
      const members = families.get(root)!;
      drawFamily({
        candidates: members
          .filter((member) => talk.has(member.id))
          .sort((a, b) => talk.get(b.id)! - talk.get(a.id)!),
        talkedWith: talk,
        distance: distance + 1,
        x: nextX,
        top: linkBottom + 8,
        width: single ? family.width : spacing,
        labelWidth: single ? null : spacing - 14,
      });
    }
  };
  drawFamily({
    candidates: [focus],
    talkedWith: new Map(),
    distance: 0,
    x: input.width / 2,
    top: 0,
    width: input.width - EDGE * 2,
    labelWidth: null,
  });
  return {
    width: input.width,
    height,
    focus: lines.find((line) => line.thread.id === focus.id)!,
    lines,
    links,
    subagents: input.family.threads.filter(
      (thread) =>
        thread.relationshipToParent === "subagent" && lineOwner(byId, thread.id)?.id === focus.id,
    ),
    hiddenFamilies,
  };
}

/**
 * Lays a thread family out top to bottom around the open thread: where it came from above it, the
 * family's other forks evenly to its sides, and the families it exchanged messages with below.
 * Shortens its lines, then leaves out the furthest families, to stay within `maxHeight`.
 */
export function layoutThreadFamily(input: {
  readonly family: OrchestrationV2ThreadFamilyActivity;
  readonly currentThreadId: ThreadId;
  readonly width: number;
  readonly maxDistance: number;
  readonly maxHeight: number;
}): ThreadFamilyMap | null {
  for (let maxDistance = input.maxDistance; maxDistance >= 0; maxDistance -= 1) {
    for (const stretch of [1, 0.8, 0.6, 0.45]) {
      const map = layoutAt({ ...input, maxDistance, stretch });
      if (map === null || map.height <= input.maxHeight) return map;
    }
  }
  return null;
}

/** The lines and families between a drawn thread and the open one, and who the thread talked to. */
export function threadFamilyRoute(
  map: ThreadFamilyMap,
  family: OrchestrationV2ThreadFamilyActivity,
  threadId: ThreadId,
): ReadonlySet<ThreadId> {
  const byId = new Map(family.threads.map((thread) => [thread.id, thread]));
  const drawn = new Set(map.lines.map((line) => line.thread.id));
  const upFrom = (id: ThreadId) => {
    const chain: ThreadId[] = [];
    let next: ThreadId | null = id;
    while (next !== null && byId.has(next) && !chain.includes(next)) {
      chain.push(next);
      next = byId.get(next)!.parentThreadId;
    }
    return chain;
  };
  const route = new Set<ThreadId>();
  const focusOf = (rootThreadId: ThreadId) =>
    map.lines.find((line) => line.role === "focus" && line.thread.rootThreadId === rootThreadId);
  let from: ThreadId | undefined = threadId;
  while (from !== undefined) {
    const { rootThreadId, distance }: Member = byId.get(from)!;
    const focus = focusOf(rootThreadId);
    if (focus === undefined) break;
    const up = upFrom(from);
    const down = upFrom(focus.thread.id);
    const meeting = up.find((id) => down.includes(id));
    for (const chain of [up, down]) {
      for (const id of chain) {
        route.add(id);
        if (id === meeting) break;
      }
    }
    // Families hang from the one that led to them, whose middle line is the nearest above.
    const above: ThreadFamilyLine | undefined = map.lines
      .filter(
        (line) =>
          line.role === "focus" &&
          line.thread.distance === distance - 1 &&
          family.messages.some(({ fromThreadId, toThreadId }) => {
            const roots = [
              byId.get(fromThreadId)?.rootThreadId,
              byId.get(toThreadId)?.rootThreadId,
            ];
            return roots.includes(rootThreadId) && roots.includes(line.thread.rootThreadId);
          }),
      )
      .at(0);
    from = above?.thread.id;
  }
  for (const { fromThreadId, toThreadId } of family.messages) {
    if (fromThreadId !== threadId && toThreadId !== threadId) continue;
    const other = fromThreadId === threadId ? toThreadId : fromThreadId;
    const shown = upFrom(other).find((id) => drawn.has(id));
    if (shown !== undefined) route.add(shown);
  }
  return route;
}

/** A thread's own colour, or that of the closest thread above it that has one. */
export function threadFamilyColor<Color>(
  family: OrchestrationV2ThreadFamilyActivity,
  colors: Readonly<Record<string, Color>>,
  threadId: ThreadId,
): Color | undefined {
  const seen = new Set<ThreadId>();
  let next: ThreadId | null = threadId;
  while (next !== null && !seen.has(next)) {
    const id: ThreadId = next;
    const color = colors[id];
    if (color !== undefined) return color;
    seen.add(id);
    next = family.threads.find((thread) => thread.id === id)?.parentThreadId ?? null;
  }
  return undefined;
}

/**
 * Changes when a family member the shell carries appears, leaves, is renamed, or starts or ends a
 * turn, so a loaded family's activity knows to refresh. Streaming output leaves it alone.
 */
export function threadFamilyActivitySignal(
  threads: ReadonlyArray<
    Pick<OrchestrationV2ThreadShell, "id" | "title" | "lineage" | "latestRunId" | "activeRunId">
  >,
  threadId: ThreadId,
): string {
  const rootId = threads.find((thread) => thread.id === threadId)?.lineage.rootThreadId ?? threadId;
  return threads
    .filter((thread) => thread.lineage.rootThreadId === rootId)
    .map(
      (thread) =>
        `${thread.id}\u001f${thread.latestRunId ?? ""}\u001f${thread.activeRunId === null}\u001f${thread.title}`,
    )
    .join("\u001e");
}
