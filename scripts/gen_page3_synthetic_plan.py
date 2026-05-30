#!/usr/bin/env python3
"""Generate link_results_N.csv: baseline + post-event Poisson perturbation."""
from __future__ import annotations

import argparse
import csv
import math
import random
from collections import defaultdict, deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
BASELINE = DATA / "link_results_0.csv"
LINK_INFO = DATA / "base_link_info.csv"
MEASURES = DATA / "link_measures.csv"

POISSON_BASE = 0.12
PERTURB_SCALE = 0.05
HOP_DELAY_SLOTS = 1
DECAY_RADIUS = 5
MAX_HOPS = 8
ROAD_WEIGHT = {1: 3, 2: 2}  # LEVEL 1→3, 2→2, else 1
SIMU15_DEFAULT_LINKS = [11086, 392]
SIMU15_DEFAULT_EVENT_SLOT = 30
SLOTS_PER_DAY = 96
SLOT_SECONDS = 900


def slot_from_timeint(timeint: str) -> int:
    start = int(str(timeint).split("-")[0])
    return min(SLOTS_PER_DAY - 1, max(0, start // SLOT_SECONDS))


def parse_time_to_slot(time_str: str) -> int:
    parts = str(time_str or "").strip().split(":")
    if len(parts) < 2:
        return SIMU15_DEFAULT_EVENT_SLOT
    h, m = int(parts[0]), int(parts[1])
    return min(SLOTS_PER_DAY - 1, max(0, h * 4 + round(m / 15)))


def road_weight(level: int | str | None) -> int:
    try:
        lv = int(level or 0)
    except (TypeError, ValueError):
        lv = 0
    return ROAD_WEIGHT.get(lv, 1)


def load_network() -> tuple[dict[int, set[int]], dict[int, int]]:
    node_links: dict[int, set[int]] = defaultdict(set)
    link_nodes: dict[int, tuple[int, int]] = {}
    link_level: dict[int, int] = {}
    with LINK_INFO.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            lid = int(row["link_id"])
            fn, tn = int(row["from_node"]), int(row["to_node"])
            link_nodes[lid] = (fn, tn)
            link_level[lid] = road_weight(row.get("LEVEL"))
            node_links[fn].add(lid)
            node_links[tn].add(lid)
    adj: dict[int, set[int]] = defaultdict(set)
    for lid, (fn, tn) in link_nodes.items():
        for node in (fn, tn):
            for other in node_links[node]:
                if other != lid:
                    adj[lid].add(other)
    return adj, link_level


def multi_source_hops(sources: list[int], adj: dict[int, set[int]]) -> dict[int, int]:
    dist: dict[int, int] = {}
    q: deque[int] = deque()
    for s in sources:
        if s not in dist:
            dist[s] = 0
            q.append(s)
    while q:
        u = q.popleft()
        d = dist[u]
        if d >= MAX_HOPS:
            continue
        for v in adj.get(u, ()):
            if v not in dist:
                dist[v] = d + 1
                q.append(v)
    return dist


def decay_weight(hop: int | None) -> float:
    if hop is None or hop < 0:
        return 0.0
    if hop == 0:
        return 1.0
    return max(0.0, 1.0 - (hop / DECAY_RADIUS) ** 1.2)


def seeded_poisson(lam: float, link_id: int, slot: int, simu_no: int) -> int:
    if lam <= 1e-9:
        return 0
    rng = random.Random(simu_no * 997 + link_id * 7919 + slot * 104729)
    L = math.exp(-lam)
    k = 0
    p = 1.0
    while p > L:
        k += 1
        p *= rng.random()
        if k > 128:
            break
    return k - 1


def resolve_event_recovery_slots(measures: list[dict]) -> int:
    max_min = 60
    for row in measures:
        if not str(row.get("prohibited_lanes", "")).strip():
            continue
        raw = str(row.get("duration", "")).strip()
        if raw:
            try:
                max_min = max(max_min, int(raw))
            except ValueError:
                pass
    return max(4, round(max_min / 15))


def perturb_delay_slots(hop: int | None) -> int:
    if hop is None or hop < 0:
        return SLOTS_PER_DAY
    return hop * HOP_DELAY_SLOTS


def perturb_time_weight(slot: int, effective_event_slot: int, recovery_slots: int) -> float:
    slots_since = slot - effective_event_slot
    if slots_since < 0:
        return 0.0
    return math.exp(-slots_since / recovery_slots)


def poisson_magnitude(link_id: int, slot: int, simu_no: int, road_w: int, hop_w: float) -> float:
    lam = POISSON_BASE * road_w * hop_w
    if lam <= 1e-9:
        return 0.0
    k = seeded_poisson(lam, link_id, slot, simu_no)
    return abs((k - lam) / (lam + 1.0)) * PERTURB_SCALE


def load_measures(simu_no: int) -> list[dict]:
    rows = []
    with MEASURES.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            if int(row["simu_no"]) != simu_no:
                continue
            rows.append(row)
    return rows


def resolve_sources_and_event(measures: list[dict]) -> tuple[list[int], int]:
    prohibited = [int(r["link_id"]) for r in measures if str(r.get("prohibited_lanes", "")).strip()]
    if prohibited:
        starts = [parse_time_to_slot(r.get("start_time", "")) for r in measures if r.get("prohibited_lanes", "")]
        return prohibited, min(starts) if starts else SIMU15_DEFAULT_EVENT_SLOT
    toll = [int(r["link_id"]) for r in measures if str(r.get("fee_amount", "")).strip()]
    if toll:
        return toll, SIMU15_DEFAULT_EVENT_SLOT
    return SIMU15_DEFAULT_LINKS[:], SIMU15_DEFAULT_EVENT_SLOT


def synthesize(simu_no: int, out_path: Path) -> None:
    measures = load_measures(simu_no)
    sources, event_slot = resolve_sources_and_event(measures)
    recovery_slots = resolve_event_recovery_slots(measures)
    adj, link_level = load_network()
    hop_dist = multi_source_hops(sources, adj)

    out_rows = []
    with BASELINE.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            lid = int(row["LINK_ID"])
            slot = slot_from_timeint(row["TIMEINT"])
            hop_w = decay_weight(hop_dist.get(lid))
            hop = hop_dist.get(lid)
            if hop_w <= 0:
                out_rows.append(dict(row))
                continue
            effective_event_slot = event_slot + perturb_delay_slots(hop)
            if slot < effective_event_slot:
                out_rows.append(dict(row))
                continue
            road_w = link_level.get(lid, 1)
            base_mag = poisson_magnitude(lid, slot, simu_no, road_w, hop_w)
            time_w = perturb_time_weight(slot, effective_event_slot, recovery_slots)
            mag = base_mag * time_w
            r = dict(row)
            for col, lo, sign in (
                ("VOLUME(ALL)", 0.0, -1),
                ("SPEED(ALL)", 5.0, -1),
                ("DENSITY(ALL)", 0.0, 1),
            ):
                if row.get(col, "").strip():
                    v = float(row[col])
                    if v > 0:
                        factor = 1.0 - mag if sign < 0 else 1.0 + mag
                        r[col] = f"{max(lo, v * factor):.2f}"
            if row.get("DELAYREL(ALL)", "").strip():
                d = float(row["DELAYREL(ALL)"])
                if d > 0:
                    r["DELAYREL(ALL)"] = f"{max(0.1, d * (1.0 + mag)):.2f}"
            out_rows.append(r)

    fieldnames = list(out_rows[0].keys()) if out_rows else []
    with out_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(out_rows)
    print(f"Wrote {out_path} ({len(out_rows)} rows, sources={sources}, event_slot={event_slot})")


def main() -> int:
    parser = argparse.ArgumentParser(description="Baseline + Poisson perturbation plan CSV")
    parser.add_argument("--simu", type=int, default=15, help="simu_no (default 15)")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    out = DATA / f"link_results_{args.simu}.csv"
    if out.exists() and not args.force:
        raise SystemExit(f"Refuse to overwrite {out}; use --force")
    if not BASELINE.is_file():
        raise SystemExit(f"Missing {BASELINE}")
    synthesize(args.simu, out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
