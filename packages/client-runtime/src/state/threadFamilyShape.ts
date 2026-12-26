import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadFamilyActivity,
  OrchestrationV2ThreadFamilyMember as Member,
} from "@t3tools/contracts/orchestrationV2";

/** Past this many forks the exact best split is not worth searching for. */
const MAX_SEARCHED_FORKS = 10;

/** A thread as every drawing of a family shows it. */
export interface ThreadFamilyMark {
  readonly thread: Member;
  /** `focus` is a family's middle thread, `ancestor` one above it, `fork` one beside it. */
  readonly role: "focus" | "ancestor" | "fork";
  /** 0 is the brightest, the open thread's; 5 the faintest. */
  readonly tone: number;
  /** Forks folded into this one for want of room. */
  readonly hiddenForks: number;
}

/** What the view around a drawing needs to know, whatever its style. */
export interface ThreadFamilyDrawing<Mark extends ThreadFamilyMark = ThreadFamilyMark> {
  readonly width: number;
  readonly height: number;
  readonly focus: Mark;
  readonly marks: ReadonlyArray<Mark>;
  /** The open thread's subagents, or those of the thread that started it. */
  readonly subagents: ReadonlyArray<Member>;
  /** Families left out for want of room. */
  readonly hiddenFamilies: number;
}

interface Branch {
  /** Places from the middle: negative to the left. */
  readonly lane: number;
  readonly parentId: ThreadId;
  /** The ancestor or focus the branch hangs from, as an index into the spine. */
  readonly spineIndex: number;
  readonly depth: number;
}

export interface FamilyShape {
  readonly focus: Member;
  readonly spine: ReadonlyArray<Member>;
  readonly branches: ReadonlyMap<ThreadId, Branch>;
  readonly hiddenForks: ReadonlyMap<ThreadId, number>;
  readonly forksEachSide: number;
}

/** A family as one line down to `focus`, its other forks shared between the two sides. */
export function shapeFamily(
  members: ReadonlyArray<Member>,
  focus: Member,
  options: {
    readonly maxForksEachSide: number;
    /** Folds forks away until neither side has more than one extra. */
    readonly even: boolean;
  },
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
    const balanced = !options.even || Math.abs(left - right) <= 1;
    if (balanced && widest <= options.maxForksEachSide) break;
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
    forksEachSide: Math.max(current.lanes.left, current.lanes.right),
  };
}

/** The thread drawn for `threadId`: itself, or the thread that started a subagent. */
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

/** A family that exchanged messages with a nearer one. */
export interface NeighbouringFamily {
  readonly root: ThreadId;
  /** Messages with the nearer family, by the thread on this side. */
  readonly talkedWith: ReadonlyMap<ThreadId, number>;
  readonly messages: number;
  /** The threads that talked, the most talkative first. */
  readonly candidates: ReadonlyArray<Member>;
}

/** The families around a thread, or null when it is not among them. */
export function indexFamilies(family: OrchestrationV2ThreadFamilyActivity, threadId: ThreadId) {
  const byId = new Map(family.threads.map((thread) => [thread.id, thread]));
  const focus = lineOwner(byId, threadId);
  if (focus === undefined) return null;
  const families = new Map<ThreadId, Member[]>();
  for (const thread of family.threads) {
    if (thread.relationshipToParent === "subagent") continue;
    const members = families.get(thread.rootThreadId);
    if (members) members.push(thread);
    else families.set(thread.rootThreadId, [thread]);
  }
  return {
    byId,
    focus,
    families: families as ReadonlyMap<ThreadId, ReadonlyArray<Member>>,
    subagents: family.threads.filter(
      (thread) =>
        thread.relationshipToParent === "subagent" && lineOwner(byId, thread.id)?.id === focus.id,
    ),
    /** Families not yet `reached` that `near` exchanged messages with, the closest first. */
    neighboursOf(near: ThreadId, reached: ReadonlySet<ThreadId>): NeighbouringFamily[] {
      const talk = new Map<ThreadId, Map<ThreadId, number>>();
      for (const { fromThreadId, toThreadId, count } of family.messages) {
        const from = byId.get(fromThreadId);
        const to = byId.get(toThreadId);
        if (from === undefined || to === undefined) continue;
        const other = from.rootThreadId === near ? to : to.rootThreadId === near ? from : null;
        if (other === null || reached.has(other.rootThreadId)) continue;
        if (!families.has(other.rootThreadId)) continue;
        const talkedWith = talk.get(other.rootThreadId) ?? new Map<ThreadId, number>();
        talkedWith.set(other.id, (talkedWith.get(other.id) ?? 0) + count);
        talk.set(other.rootThreadId, talkedWith);
      }
      return [...talk]
        .map(([root, talkedWith]) => ({
          root,
          talkedWith,
          messages: [...talkedWith.values()].reduce((sum, count) => sum + count, 0),
          candidates: families
            .get(root)!
            .filter((member) => talkedWith.has(member.id))
            .sort((a, b) => talkedWith.get(b.id)! - talkedWith.get(a.id)!),
        }))
        .sort((a, b) => b.messages - a.messages);
    },
  };
}
