/**
 * Works out which hotel owns each row that several hotels wrote into the shared
 * tables. No database access here, so the rules can be tested on their own.
 */

export interface SharedRow {
  table: string;
  id: string;
  /** Hotel written on the row itself, when the table has that column. */
  propertyId: number | null;
  /** Parent rows this row belongs to. */
  parents: { table: string; id: string }[];
}

export interface OwnerHint {
  table: string;
  id: string;
  propertyId: number;
  /**
   * `named`: someone stated the owner; it outranks everything else.
   * `created`: the log (or the seed file) says which hotel created the row.
   * `touched`: the log only shows a hotel working on it. While tables are
   * shared a hotel can edit another hotel's row, so this is used last.
   */
  kind: "named" | "created" | "touched";
}

export interface UnownedGroup {
  reason: "unknown" | "conflict";
  hotels: number[];
  rows: { table: string; id: string }[];
}

export interface OwnershipPlan {
  owners: Map<string, number>;
  unresolved: UnownedGroup[];
}

export const rowKey = (table: string, id: string | number): string =>
  `${table}:${id}`;

/**
 * Rows linked to each other move together: a room, its floor, its building and
 * the stays in it are one group with one owner. A row that names its hotel is
 * the exception. It is settled by itself and only passes its owner down to its
 * children, because such rows can point at parents that no longer exist (the
 * starter data has door locks for rooms that were never restored), and an old
 * number would otherwise tie them to a stranger's new room.
 */
export function planOwnership(
  rows: SharedRow[],
  hints: OwnerHint[],
  candidates: number[],
): OwnershipPlan {
  const byKey = new Map(rows.map((r) => [rowKey(r.table, r.id), r]));
  const groupOf = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (groupOf.get(root) !== root) root = groupOf.get(root)!;
    let walk = key;
    while (walk !== root) {
      const next = groupOf.get(walk)!;
      groupOf.set(walk, root);
      walk = next;
    }
    return root;
  };

  const owners = new Map<string, number>();
  for (const [key, row] of byKey) {
    if (row.propertyId != null) owners.set(key, row.propertyId);
    else groupOf.set(key, key);
  }

  type Evidence = Record<OwnerHint["kind"], Set<number>>;
  const evidence = new Map<string, Evidence>();
  const note = (key: string, kind: OwnerHint["kind"], propertyId: number) => {
    let e = evidence.get(key);
    if (!e) {
      e = { named: new Set(), created: new Set(), touched: new Set() };
      evidence.set(key, e);
    }
    e[kind].add(propertyId);
  };

  for (const key of groupOf.keys()) {
    for (const parent of byKey.get(key)!.parents) {
      const parentKey = rowKey(parent.table, parent.id);
      const parentRow = byKey.get(parentKey);
      if (!parentRow) continue;
      if (parentRow.propertyId != null) {
        note(key, "created", parentRow.propertyId);
      } else {
        groupOf.set(find(key), find(parentKey));
      }
    }
  }

  const allowed = new Set(candidates);
  for (const hint of hints) {
    if (!allowed.has(hint.propertyId)) continue;
    const key = rowKey(hint.table, hint.id);
    if (groupOf.has(key)) note(key, hint.kind, hint.propertyId);
  }

  const groups = new Map<string, string[]>();
  for (const key of groupOf.keys()) {
    const root = find(key);
    const members = groups.get(root);
    if (members) members.push(key);
    else groups.set(root, [key]);
  }

  const unresolved: UnownedGroup[] = [];
  for (const members of groups.values()) {
    let owner: number | null = null;
    let conflict: number[] = [];
    for (const kind of ["named", "created", "touched"] as const) {
      const found = new Set<number>();
      for (const key of members) {
        for (const p of evidence.get(key)?.[kind] ?? []) found.add(p);
      }
      if (found.size === 1) owner = [...found][0];
      if (found.size > 1) conflict = [...found].sort((a, b) => a - b);
      if (found.size > 0) break;
    }
    // Nobody else could own it.
    if (owner == null && conflict.length === 0 && candidates.length === 1) {
      owner = candidates[0];
    }
    if (owner != null) {
      for (const key of members) owners.set(key, owner);
      continue;
    }
    unresolved.push({
      reason: conflict.length > 0 ? "conflict" : "unknown",
      hotels: conflict,
      rows: members.map((key) => {
        const row = byKey.get(key)!;
        return { table: row.table, id: row.id };
      }),
    });
  }

  // A row can also name a hotel that is not one of the candidates (deleted
  // since). It cannot be moved anywhere, so it counts as unknown too.
  const named = new Map(
    hints
      .filter((h) => h.kind === "named" && allowed.has(h.propertyId))
      .map((h) => [rowKey(h.table, h.id), h.propertyId]),
  );
  for (const [key, owner] of owners) {
    if (allowed.has(owner)) continue;
    const stated = named.get(key);
    if (stated != null) {
      owners.set(key, stated);
      continue;
    }
    const row = byKey.get(key)!;
    owners.delete(key);
    unresolved.push({
      reason: "unknown",
      hotels: [owner],
      rows: [{ table: row.table, id: row.id }],
    });
  }

  return { owners, unresolved };
}

/**
 * Owners stated by a person, for rows the data itself cannot settle:
 * `buildings:12=1; profiles:*=2`. An exact id beats `*`.
 */
export function parseNamedOwners(
  text: string | undefined,
  rows: SharedRow[],
): OwnerHint[] {
  const exact = new Map<string, number>();
  const whole = new Map<string, number>();
  for (const part of (text ?? "").split(/[;,\n]/)) {
    if (!part.trim()) continue;
    const m = /^\s*([a-z_]+):(\*|\w+)\s*=\s*(\d+)\s*$/.exec(part);
    if (!m) throw new Error(`Cannot read the owner rule "${part.trim()}"`);
    if (m[2] === "*") whole.set(m[1], Number(m[3]));
    else exact.set(rowKey(m[1], m[2]), Number(m[3]));
  }
  const hints: OwnerHint[] = [];
  for (const row of rows) {
    const owner =
      exact.get(rowKey(row.table, row.id)) ?? whole.get(row.table) ?? null;
    if (owner != null) {
      hints.push({
        table: row.table,
        id: row.id,
        propertyId: owner,
        kind: "named",
      });
    }
  }
  return hints;
}
