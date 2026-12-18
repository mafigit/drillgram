// The core against the reference on random logs: the corpus only holds what the model's tests
// happen to do, so here fast-check plays seeded logs of the ported events, with awkward text
// (blanks, odd spaces, astral characters, long text), on workspaces taken from the corpus. After
// every step both must hold the same workspace and say alike whether the step changed anything.
// A new ported family adds its events to `eventOf` below.
import { readFile } from "node:fs/promises";
import { applyEvent } from "@drillgram/model";
import type { Workspace, WorkspaceEvent } from "@drillgram/model";
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { canonical, firstDifference } from "../canonical";
import { loadCore } from "../index";
import type { Core } from "../index";
import { corpusCases } from "./corpus";

let core: Core;
beforeAll(async () => {
  core = await loadCore(
    await readFile(new URL("../../pkg/drillgram_core.wasm", import.meta.url)),
  );
});

// Some workspaces of the corpus to start from: the empty one and those with the most objects,
// tags and decisions, so ids that exist come up as often as ids that do not.
const starts: Workspace[] = (() => {
  const seen = new Map<string, Workspace>();
  for (const { line } of corpusCases()) {
    const { workspace } = JSON.parse(line) as { workspace: Workspace };
    const text = JSON.stringify(workspace);
    if (!seen.has(text)) seen.set(text, workspace);
  }
  const richness = (ws: Workspace) =>
    ws.model.objects.length +
    5 * (ws.tags ?? []).flatMap((g) => g.tags).length +
    5 * (ws.decisions?.length ?? 0) +
    (ws.iconSets?.length ?? 0);
  return [...seen.values()]
    .sort((a, b) => richness(b) - richness(a))
    .slice(0, 40);
})();

const awkward = fc.oneof(
  fc.constantFrom(
    "",
    " ",
    "\t",
    " ",
    "﻿",
    "\u0085",
    " ",
    "  a  b  ",
    "Ä",
    "ß",
    "İ",
    "😀",
    "a😀b",
    "x".repeat(301),
    "😀".repeat(160),
  ),
  fc.string({ maxLength: 12 }),
  fc.string({ unit: "grapheme", maxLength: 6 }),
);
const day = fc.oneof(
  fc.constantFrom("2026-12-18", "2026-02-30", "2026-1-1", "", " 2026-12-18"),
  awkward,
);
const status = fc.constantFrom(
  "proposed",
  "accepted",
  "deprecated",
  "superseded",
  "Accepted",
  "",
);
const maybe = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined });
const strip = <T extends object>(event: T): T =>
  Object.fromEntries(
    Object.entries(event).filter(([, v]) => v !== undefined),
  ) as T;

/**
 * Events of the ported families by family, aimed at what is in `ws` most of the time. Ids are
 * those of the start: a decision's number or a tag's id made in the log is guessed (`t1`, 1, …).
 */
function familiesOf(ws: Workspace): fc.Arbitrary<object>[][] {
  const pick = (known: string[]) =>
    known.length
      ? fc.oneof(
          { arbitrary: fc.constantFrom(...known), weight: 3 },
          { arbitrary: awkward, weight: 1 },
        )
      : awkward;
  const object = pick(ws.model.objects.slice(0, 3).map((o) => o.id));
  // Tags live in groups; ids the log itself makes (t1, g2, …) come up too, so a tag can be
  // removed and another made in its place within one log.
  const groups = ws.tags ?? [];
  const tag = pick([
    ...groups.flatMap((g) => g.tags.flatMap((t) => [t.id, t.name])),
    "t1",
    "t2",
    "t3",
    "t4",
  ]);
  const group = pick([
    ...groups.flatMap((g) => [g.id, g.name]),
    "g1",
    "g2",
    "g3",
  ]);
  const known = (ws.decisions ?? []).map((d) => d.number);
  const number = known.length
    ? fc.oneof(
        fc.constantFrom(...known),
        fc.integer({ min: -1, max: 9 }),
        fc.double(),
      )
    : fc.integer({ min: -1, max: 9 });
  const ids = fc.array(
    pick([
      ...ws.model.objects.map((o) => o.id),
      ...ws.model.connections.map((c) => c.id),
    ]),
    { maxLength: 3 },
  );
  // A few plain names, so that tagging makes tags and groups often enough to remove them again.
  const names = fc.constantFrom("a", "b", "c", "A", " b ");
  const groupNames = fc.constantFrom("a", "b", " A");
  const ruleSet = fc.oneof(
    fc.constantFrom("c4", "uml", "sysml", "layout"),
    awkward,
  );
  const entry = fc.oneof(
    fc.constantFrom("person", "container", "database", "tag:x"),
    awkward,
  );
  return [
    [
      fc.record({
        type: fc.constant("hintsSwitched"),
        ruleSet,
        on: fc.boolean(),
      }),
      fc.record({ type: fc.constant("hintIgnored"), hint: awkward }),
      fc
        .record({
          type: fc.constant("keyMeaningSet"),
          entry,
          label: awkward,
          meaning: maybe(awkward),
        })
        .map(strip),
    ],
    [
      fc.record({
        type: fc.constant("objectTagged"),
        object,
        group: fc.oneof(
          { arbitrary: groupNames, weight: 3 },
          { arbitrary: group, weight: 1 },
        ),
        tag: fc.oneof(
          { arbitrary: names, weight: 3 },
          { arbitrary: tag, weight: 1 },
        ),
      }),
      fc.record({ type: fc.constant("objectUntagged"), object, tag }),
      fc.record({ type: fc.constant("tagRenamed"), tag, name: awkward }),
      fc.record({ type: fc.constant("tagRemoved"), tag }),
      fc.record({ type: fc.constant("tagGroupRenamed"), group, name: awkward }),
      fc.record({ type: fc.constant("tagGroupRemoved"), group }),
    ],
    [
      fc
        .record({
          type: fc.constant("decisionAdded"),
          title: awkward,
          date: day,
          status: maybe(status),
          context: maybe(awkward),
          decision: maybe(awkward),
          consequences: maybe(awkward),
          boxes: maybe(ids),
          connections: maybe(ids),
        })
        .map(strip),
      fc
        .record({
          type: fc.constant("decisionEdited"),
          number,
          title: maybe(awkward),
          date: maybe(day),
          context: maybe(awkward),
          decision: maybe(awkward),
          consequences: maybe(awkward),
        })
        .map(strip),
      fc
        .record({
          type: fc.constant("decisionStatusSet"),
          number,
          status,
          by: maybe(number),
        })
        .map(strip),
      fc
        .record({
          type: fc.constant("decisionLinked"),
          number,
          boxes: maybe(ids),
          connections: maybe(ids),
        })
        .map(strip),
      fc
        .record({
          type: fc.constant("decisionUnlinked"),
          number,
          boxes: maybe(ids),
          connections: maybe(ids),
        })
        .map(strip),
      fc.record({ type: fc.constant("decisionRemoved"), number }),
    ],
  ];
}

/**
 * A start and a log of up to 16 events: mostly of one family, so its events meet each other
 * (make a tag, remove it, make another), now and then of any family.
 */
const logs = fc
  .tuple(fc.constantFrom(...starts), fc.nat())
  .chain(([start, n]) => {
    const families = familiesOf(start);
    const family = families[n % families.length]!;
    const event = fc.oneof(
      { arbitrary: fc.oneof(...family), weight: 4 },
      { arbitrary: fc.oneof(...families.flat()), weight: 1 },
    ) as fc.Arbitrary<WorkspaceEvent>;
    return fc.tuple(
      fc.constant(start),
      fc.array(event, { minLength: 1, maxLength: 16 }),
    );
  });

describe("the core against the reference, on random logs", () => {
  it("has workspaces to start from", () => {
    expect(starts.length).toBeGreaterThan(10);
  });

  it("plays every random log of the ported events as the reference does", () => {
    const ported = new Set(core.ported());
    fc.assert(
      fc.property(logs, ([start, log]) => {
        let reference = start;
        let ours = start;
        for (const event of log) {
          if (!ported.has(event.type)) continue;
          const answer = core.apply(JSON.stringify({ workspace: ours, event }));
          let after: Workspace;
          try {
            after = applyEvent(reference, event);
          } catch (refused) {
            // The reference refuses what is not well formed; the core must refuse it too.
            if ("odd" in answer) continue;
            throw new Error(
              `${JSON.stringify(event)}: the reference refused it (${String(refused)}), the core said ${JSON.stringify(answer).slice(0, 200)}`,
            );
          }
          if ("odd" in answer || "unported" in answer || "error" in answer) {
            throw new Error(
              `${event.type}: the core said ${JSON.stringify(answer)} for ${JSON.stringify(event)}`,
            );
          }
          if ((after === reference) !== "same" in answer) {
            throw new Error(
              `${JSON.stringify(event)}: the reference ${after === reference ? "changed nothing" : "changed it"}, the core did not agree`,
            );
          }
          if ("workspace" in answer) {
            if (canonical(answer.workspace) !== canonical(after))
              throw new Error(
                `${JSON.stringify(event)}: ${firstDifference(after, answer.workspace)}`,
              );
            ours = answer.workspace as Workspace;
          }
          reference = after;
        }
      }),
      { seed: 20261218, numRuns: 5_000 },
    );
  });
});
