// Per-slot baselines computed from the studio's OWN history (the fairness
// control). Three tiers with a fallback ladder so thin slots stay stable:
//   Tier 1 exact slot  → Tier 2 day-type × hour-band → Tier 3 studio mean.
//
// "Standardise on the actual draw for that exact day and time" — the method from
// the Gen-2 article. baselineCapacity = mean fill rate; baselineAttended = mean
// headcount (for the absolute "draw above slot"); baselineRetention = the
// business-level return share for members whose P class fell in that slot.

import type { ClassRow, AttendanceRow, EngineParams, BaselineTier } from "./types.js";
import { exactSlotKey, bandSlotKey } from "./timeslot.js";

interface Bucket {
  capRates: number[]; // fill rates (capacity>0 classes)
  attCounts: number[]; // attended headcounts (all classes)
  retPop: Set<string>; // distinct members who attended a class in this bucket (P)
  retReturned: Set<string>; // of those, who returned in P+1
}

function emptyBucket(): Bucket {
  return { capRates: [], attCounts: [], retPop: new Set(), retReturned: new Set() };
}

export interface ResolvedBaseline {
  capacity: number; // mean fill rate for the resolved slot
  attended: number; // mean headcount for the resolved slot
  retention: number; // return share for the resolved slot
  capacityTier: BaselineTier;
  retentionTier: BaselineTier;
}

export interface Baselines {
  resolve(c: ClassRow): ResolvedBaseline;
  studioCapacity: number;
  studioAttended: number;
  studioRetention: number;
}

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

/**
 * Build the baseline lookup from the baseline-window classes/attendance and the
 * set of members who returned in P+1.
 */
export function buildBaselines(
  baselineClasses: ClassRow[],
  baselineAttendance: AttendanceRow[],
  returnedSet: ReadonlySet<string>,
  params: EngineParams,
): Baselines {
  const classById = new Map<string, ClassRow>();
  for (const c of baselineClasses) classById.set(c.classSessionId, c);

  const tier1 = new Map<string, Bucket>();
  const tier2 = new Map<string, Bucket>();
  const studio = emptyBucket();

  const get = (m: Map<string, Bucket>, k: string): Bucket => {
    let b = m.get(k);
    if (!b) {
      b = emptyBucket();
      m.set(k, b);
    }
    return b;
  };

  // Capacity + headcount aggregates (class-based).
  for (const c of baselineClasses) {
    const k1 = exactSlotKey(c);
    const k2 = bandSlotKey(c, params.timeslot);
    const b1 = get(tier1, k1);
    const b2 = get(tier2, k2);
    b1.attCounts.push(c.attendedCount);
    b2.attCounts.push(c.attendedCount);
    studio.attCounts.push(c.attendedCount);
    if (c.capacity && c.capacity > 0) {
      const rate = c.attendedCount / c.capacity;
      b1.capRates.push(rate);
      b2.capRates.push(rate);
      studio.capRates.push(rate);
    }
  }

  // Retention aggregates (member-based): a member is attributed to the bucket(s)
  // of the class(es) they attended in P.
  for (const a of baselineAttendance) {
    const c = classById.get(a.classSessionId);
    if (!c) continue;
    const returned = returnedSet.has(a.memberId);
    for (const [m, k] of [
      [tier1, exactSlotKey(c)] as const,
      [tier2, bandSlotKey(c, params.timeslot)] as const,
    ]) {
      const b = get(m, k);
      b.retPop.add(a.memberId);
      if (returned) b.retReturned.add(a.memberId);
    }
    studio.retPop.add(a.memberId);
    if (returned) studio.retReturned.add(a.memberId);
  }

  const studioCapacity = mean(studio.capRates);
  const studioAttended = mean(studio.attCounts);
  const studioRetention = studio.retPop.size > 0 ? studio.retReturned.size / studio.retPop.size : NaN;

  const minObs = params.minBaselineObs;

  const resolve = (c: ClassRow): ResolvedBaseline => {
    const b1 = tier1.get(exactSlotKey(c));
    const b2 = tier2.get(bandSlotKey(c, params.timeslot));

    // Capacity / attended tier by class-count observations.
    let capacity: number;
    let attended: number;
    let capacityTier: BaselineTier;
    if (b1 && b1.capRates.length >= minObs) {
      capacity = mean(b1.capRates);
      attended = mean(b1.attCounts);
      capacityTier = "exact_slot";
    } else if (b2 && b2.capRates.length >= minObs) {
      capacity = mean(b2.capRates);
      attended = mean(b2.attCounts);
      capacityTier = "slot_band";
    } else {
      capacity = studioCapacity;
      attended = studioAttended;
      capacityTier = "studio_mean";
    }

    // Retention tier by member-count observations.
    let retention: number;
    let retentionTier: BaselineTier;
    if (b1 && b1.retPop.size >= minObs) {
      retention = b1.retReturned.size / b1.retPop.size;
      retentionTier = "exact_slot";
    } else if (b2 && b2.retPop.size >= minObs) {
      retention = b2.retReturned.size / b2.retPop.size;
      retentionTier = "slot_band";
    } else {
      retention = studioRetention;
      retentionTier = "studio_mean";
    }

    return { capacity, attended, retention, capacityTier, retentionTier };
  };

  return { resolve, studioCapacity, studioAttended, studioRetention };
}
