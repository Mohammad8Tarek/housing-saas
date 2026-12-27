import { describe, expect, it } from "vitest";
import {
  parseNamedOwners,
  planOwnership,
  type OwnerHint,
  type SharedRow,
} from "../hotel-ownership.js";

const row = (
  table: string,
  id: number,
  parents: [string, number][] = [],
  propertyId: number | null = null,
): SharedRow => ({
  table,
  id: String(id),
  propertyId,
  parents: parents.map(([t, i]) => ({ table: t, id: String(i) })),
});
const hint = (
  table: string,
  id: number,
  propertyId: number,
  kind: OwnerHint["kind"] = "created",
): OwnerHint => ({ table, id: String(id), propertyId, kind });

const HOTELS = [1, 2, 7];

describe("planOwnership", () => {
  it("moves a building, its rooms and the stays in them together", () => {
    const rows = [
      row("buildings", 1),
      row("floors", 1, [["buildings", 1]]),
      row("rooms", 1, [["floors", 1]]),
      row("profiles", 1),
      row("assignments", 1, [
        ["rooms", 1],
        ["profiles", 1],
      ]),
      row("buildings", 2),
    ];
    const { owners, unresolved } = planOwnership(
      rows,
      [hint("rooms", 1, 2), hint("buildings", 2, 7)],
      HOTELS,
    );
    expect(unresolved).toEqual([]);
    expect(Object.fromEntries(owners)).toEqual({
      "buildings:1": 2,
      "floors:1": 2,
      "rooms:1": 2,
      "profiles:1": 2,
      "assignments:1": 2,
      "buildings:2": 7,
    });
  });

  it("does not tie an old door lock's hotel to a new room with its number", () => {
    const rows = [
      row("room_locks", 5, [["rooms", 1]], 1),
      row("rooms", 1),
      row("room_beds", 9, [["rooms", 1]]),
    ];
    const { owners } = planOwnership(rows, [hint("rooms", 1, 7)], HOTELS);
    expect(owners.get("room_locks:5")).toBe(1);
    expect(owners.get("rooms:1")).toBe(7);
    expect(owners.get("room_beds:9")).toBe(7);
  });

  it("passes the hotel written on a conversation down to its messages", () => {
    const rows = [
      row("portal_conversations", 1, [], 2),
      row("portal_messages", 1, [["portal_conversations", 1]]),
      row("portal_message_reads", 1, [["portal_messages", 1]]),
    ];
    const { owners } = planOwnership(rows, [], HOTELS);
    expect(owners.get("portal_message_reads:1")).toBe(2);
  });

  it("believes who created a row over who edited it later", () => {
    const { owners } = planOwnership(
      [row("profiles", 1)],
      [hint("profiles", 1, 2, "touched"), hint("profiles", 1, 1)],
      HOTELS,
    );
    expect(owners.get("profiles:1")).toBe(1);
  });

  it("refuses to guess between two hotels, or when nothing is recorded", () => {
    const { unresolved } = planOwnership(
      [
        row("buildings", 1),
        row("rooms", 1, [["buildings", 1]]),
        row("suppliers", 3),
      ],
      [hint("buildings", 1, 1), hint("rooms", 1, 2)],
      HOTELS,
    );
    expect(unresolved.map((u) => [u.reason, u.hotels])).toEqual([
      ["conflict", [1, 2]],
      ["unknown", []],
    ]);
  });

  it("treats a hotel that no longer exists as no answer", () => {
    const { owners, unresolved } = planOwnership(
      [row("gate_devices", 1, [], 5)],
      [],
      HOTELS,
    );
    expect(owners.size).toBe(0);
    expect(unresolved).toHaveLength(1);
  });

  it("gives everything to the only hotel there is", () => {
    const { owners } = planOwnership([row("suppliers", 3)], [], [4]);
    expect(owners.get("suppliers:3")).toBe(4);
  });
});

describe("parseNamedOwners", () => {
  const rows = [row("buildings", 1), row("buildings", 2), row("profiles", 1)];

  it("lets a stated owner settle a conflict", () => {
    const named = parseNamedOwners("buildings:*=1; buildings:2=7", rows);
    const { owners, unresolved } = planOwnership(
      rows.slice(0, 2),
      [...named, hint("buildings", 1, 1), hint("buildings", 1, 2)],
      HOTELS,
    );
    expect(unresolved).toEqual([]);
    expect([owners.get("buildings:1"), owners.get("buildings:2")]).toEqual([
      1, 7,
    ]);
  });

  it("stops on a rule it cannot read", () => {
    expect(() => parseNamedOwners("buildings=1", rows)).toThrow(/owner rule/);
  });
});
