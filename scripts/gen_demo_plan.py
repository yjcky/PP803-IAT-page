#!/usr/bin/env python3
"""Generate demo plan result CSV with distance-decay traffic impacts."""
import csv
import math
import random
import re
from collections import defaultdict, deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
BASE = DATA / "link_results_0.csv"
LINK_INFO = DATA / "base_link_info.csv"


def parse_delay(s):
    if not s or not str(s).strip():
        return None
    return float(str(s).replace("%", "").replace(" ", ""))


def fmt_delay(v):
    return f"{max(0.0, min(v, 7200.0)):.2f}"


def load_network():
    links = {}
    with open(LINK_INFO, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            lid = int(row["link_id"])
            pts = re.findall(r"([\d.]+)\s+([\d.]+)", row["wkt_geom"])
            if not pts:
                continue
            xs = [float(p[0]) for p in pts]
            ys = [float(p[1]) for p in pts]
            links[lid] = {
                "fn": int(row["from_node"]),
                "tn": int(row["to_node"]),
                "lanes": int(row["NUMLANES"] or 1),
                "cx": sum(xs) / len(xs),
                "cy": sum(ys) / len(ys),
            }

    adj = defaultdict(set)
    node_links = defaultdict(set)
    for lid, info in links.items():
        node_links[info["fn"]].add(lid)
        node_links[info["tn"]].add(lid)
    for lid, info in links.items():
        for node in (info["fn"], info["tn"]):
            for other in node_links[node]:
                if other != lid:
                    adj[lid].add(other)
    return links, adj


def bfs_distances(start, adj, max_hops=8):
    dist = {start: 0}
    q = deque([start])
    while q:
        u = q.popleft()
        if dist[u] >= max_hops:
            continue
        for v in adj[u]:
            if v not in dist:
                dist[v] = dist[u] + 1
                q.append(v)
    return dist


def min_graph_dist(a, b, adj):
    return bfs_distances(a, adj, 12).get(b, 99)


def decay(dist, radius=5):
    """Impact weight: 1.0 at source, ~0 at radius hops."""
    if dist < 0:
        return 0.0
    if dist == 0:
        return 1.0
    return max(0.0, 1.0 - (dist / radius) ** 1.2)


def load_baseline_stats():
    vol = defaultdict(float)
    base_delay = defaultdict(lambda: {"w": 0.0, "d": 0.0})
    with open(BASE, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            lid = int(row["LINK_ID"])
            v = float(row["VOLUME(ALL)"] or 0)
            if v > 0:
                vol[lid] += v
            seg = row["LINKEVALSEGMENT"].split("-")
            sl = float(seg[-1]) - float(seg[-2]) if len(seg) >= 3 else 1.0
            dv = parse_delay(row["DELAYREL(ALL)"])
            if dv is not None:
                base_delay[lid]["d"] += dv * sl
                base_delay[lid]["w"] += sl
    return vol, base_delay


def network_center(links, vol):
    active = [lid for lid in links if vol.get(lid, 0) > 0]
    if not active:
        return 0.0, 0.0, 1.0
    mx = sum(links[lid]["cx"] for lid in active) / len(active)
    my = sum(links[lid]["cy"] for lid in active) / len(active)
    dists = sorted(
        math.hypot(links[lid]["cx"] - mx, links[lid]["cy"] - my) for lid in active
    )
    radius = dists[min(len(dists) - 1, int(len(dists) * 0.55))]
    return mx, my, max(radius, 1.0)


def central_candidates(links, vol, mx, my, radius, min_volume=500, min_lanes=3):
    return [
        lid
        for lid in links
        if vol.get(lid, 0) >= min_volume
        and links[lid]["lanes"] >= min_lanes
        and math.hypot(links[lid]["cx"] - mx, links[lid]["cy"] - my) <= radius
    ]


def quadrant_of(lid, links, mx, my):
    cx, cy = links[lid]["cx"], links[lid]["cy"]
    if cx < mx and cy < my:
        return "NW"
    if cx >= mx and cy < my:
        return "NE"
    if cx < mx:
        return "SW"
    return "SE"


def pick_from_quadrant(quadrants, quad, picked, links, vol, adj, mx, my, central_radius, min_xy_sep=320):
    def score(lid):
        dist = math.hypot(links[lid]["cx"] - mx, links[lid]["cy"] - my)
        central_boost = 1.0 + max(0.0, (central_radius - dist) / max(central_radius, 1.0))
        return vol[lid] * central_boost

    ranked = sorted(quadrants.get(quad, []), key=score, reverse=True)
    for lid in ranked:
        if lid in picked:
            continue
        if any(
            math.hypot(links[lid]["cx"] - links[p]["cx"], links[lid]["cy"] - links[p]["cy"])
            < min_xy_sep
            for p in picked
        ):
            continue
        if any(min_graph_dist(lid, p, adj) < 4 for p in picked):
            continue
        return lid
    return None


def pick_event_links(links, adj, vol, seed=20260525):
    random.seed(seed)
    mx, my, radius = network_center(links, vol)
    # Prefer the dense central grid rather than peripheral arterials.
    central_radius = min(radius, 600)
    candidates = central_candidates(links, vol, mx, my, central_radius, min_volume=450)
    if len(candidates) < 3:
        central_radius = min(radius, 750)
        candidates = central_candidates(links, vol, mx, my, central_radius, min_volume=400)
    if len(candidates) < 3:
        central_radius = radius
        candidates = central_candidates(links, vol, mx, my, central_radius, min_volume=400)

    quadrants = defaultdict(list)
    for lid in candidates:
        quadrants[quadrant_of(lid, links, mx, my)].append(lid)

    quad_cycle = ["SW", "SE", "NW", "NE"]
    random.shuffle(quad_cycle)

    accidents = []
    for quad in quad_cycle:
        if len(accidents) >= 2:
            break
        lid = pick_from_quadrant(
            quadrants, quad, accidents, links, vol, adj, mx, my, central_radius, min_xy_sep=350
        )
        if lid is not None:
            accidents.append(lid)

    if len(accidents) < 2:
        ranked = sorted(
            candidates,
            key=lambda lid: (
                math.hypot(links[lid]["cx"] - mx, links[lid]["cy"] - my),
                -vol[lid],
            ),
        )
        for lid in ranked:
            if len(accidents) >= 2:
                break
            if lid in accidents:
                continue
            if any(
                math.hypot(links[lid]["cx"] - links[p]["cx"], links[lid]["cy"] - links[p]["cy"])
                < 380
                for p in accidents
            ):
                continue
            accidents.append(lid)

    toll = None
    for quad in ["NE", "NW", "SE", "SW"]:
        lid = pick_from_quadrant(
            quadrants, quad, accidents, links, vol, adj, mx, my, central_radius, min_xy_sep=280
        )
        if lid is not None:
            toll = lid
            break

    if toll is None:
        scored = []
        for lid in candidates:
            if lid in accidents:
                continue
            min_xy = min(
                math.hypot(links[lid]["cx"] - links[acc]["cx"], links[lid]["cy"] - links[acc]["cy"])
                for acc in accidents
            )
            if min_xy >= 280:
                scored.append((min_xy, vol[lid], lid))
        if scored:
            scored.sort(reverse=True)
            toll = scored[0][2]

    return accidents, toll, (mx, my, central_radius)


def prohibited_lanes_for(link_info):
    lanes = max(link_info["lanes"], 1)
    if lanes <= 1:
        return "1"
    close = min(2, lanes - 1)
    nums = list(range(1, close + 1))
    return ",".join(str(n) for n in nums)


def build_impacts(accidents, toll, adj):
    vol_factor = defaultdict(lambda: 1.0)
    den_factor = defaultdict(lambda: 1.0)
    spd_factor = defaultdict(lambda: 1.0)
    delay_add = defaultdict(float)
    delay_mul = defaultdict(lambda: 1.0)

    for acc in accidents:
        dist_map = bfs_distances(acc, adj, max_hops=6)
        for lid, hop in dist_map.items():
            w = decay(hop, radius=5)
            if w <= 0:
                continue
            if hop == 0:
                vol_factor[lid] *= random.uniform(0.72, 0.82)
                den_factor[lid] *= random.uniform(1.75, 2.15)
                spd_factor[lid] *= random.uniform(0.48, 0.58)
                delay_add[lid] += random.uniform(78, 88)
                delay_mul[lid] *= random.uniform(4.0, 6.0)
            elif hop == 1:
                vol_boost = 1.0 + w * random.uniform(0.15, 0.32)
                den_boost = 1.0 + w * random.uniform(0.22, 0.42)
                spd_cut = 1.0 - w * random.uniform(0.10, 0.22)
                vol_factor[lid] *= vol_boost
                den_factor[lid] *= den_boost
                spd_factor[lid] *= max(0.5, spd_cut)
                delay_add[lid] += w * random.uniform(52, 72)
                delay_mul[lid] *= 1.0 + w * random.uniform(2.0, 4.0)
            else:
                vol_boost = 1.0 + w * random.uniform(0.08, 0.20)
                den_boost = 1.0 + w * random.uniform(0.12, 0.28)
                spd_cut = 1.0 - w * random.uniform(0.04, 0.12)
                vol_factor[lid] *= vol_boost
                den_factor[lid] *= den_boost
                spd_factor[lid] *= max(0.55, spd_cut)
                delay_add[lid] += w * random.uniform(12, 32)
                delay_mul[lid] *= 1.0 + w * random.uniform(1.2, 2.5)

    if toll is not None:
        dist_map = bfs_distances(toll, adj, max_hops=6)
        for lid, hop in dist_map.items():
            w = decay(hop, radius=5)
            if w <= 0:
                continue
            if hop == 0:
                vol_factor[lid] *= random.uniform(0.62, 0.74)
                den_factor[lid] *= random.uniform(0.68, 0.82)
                spd_factor[lid] *= random.uniform(1.06, 1.16)
                delay_mul[lid] *= max(0.25, 1.0 - random.uniform(0.45, 0.65))
            elif hop == 1:
                vol_boost = 1.0 + w * random.uniform(0.12, 0.26)
                den_boost = 1.0 + w * random.uniform(0.14, 0.32)
                spd_cut = 1.0 - w * random.uniform(0.06, 0.14)
                vol_factor[lid] *= vol_boost
                den_factor[lid] *= den_boost
                spd_factor[lid] *= max(0.55, spd_cut)
                delay_add[lid] += w * random.uniform(28, 48)
                delay_mul[lid] *= 1.0 + w * random.uniform(1.2, 2.2)
            else:
                vol_boost = 1.0 + w * random.uniform(0.06, 0.16)
                den_boost = 1.0 + w * random.uniform(0.08, 0.22)
                spd_cut = 1.0 - w * random.uniform(0.03, 0.10)
                vol_factor[lid] *= vol_boost
                den_factor[lid] *= den_boost
                spd_factor[lid] *= max(0.6, spd_cut)
                delay_add[lid] += w * random.uniform(8, 22)
                delay_mul[lid] *= 1.0 + w * random.uniform(0.6, 1.4)

    return vol_factor, den_factor, spd_factor, delay_add, delay_mul


def aggregate(path):
    d = defaultdict(lambda: {"vol": 0, "w": 0, "dens": 0, "spd": 0, "del": 0})
    with open(path, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            lid = int(row["LINK_ID"])
            seg = row["LINKEVALSEGMENT"].split("-")
            sl = float(seg[-1]) - float(seg[-2]) if len(seg) >= 3 else 1
            vol = float(row["VOLUME(ALL)"] or 0)
            if vol <= 0:
                continue
            d[lid]["vol"] += vol
            for k, attr in [("DENSITY(ALL)", "dens"), ("SPEED(ALL)", "spd")]:
                v = float(row[k] or 0)
                d[lid][attr] += v * sl
            dv = parse_delay(row["DELAYREL(ALL)"])
            if dv is not None:
                d[lid]["del"] += dv * sl
                d[lid]["w"] += sl
    return d


def write_measures(accidents, toll, links, simu_no=15, result_file=None):
    if result_file is None:
        result_file = f"link_results_{simu_no}.csv"
    rows = []
    for lid in accidents:
        rows.append(
            {
                "simu_no": simu_no,
                "link_id": lid,
                "is_prohibited": 1,
                "prohibited_lanes": prohibited_lanes_for(links[lid]),
                "has_congestion_fee": 0,
                "fee_amount": "",
                "RESULT_FILE": result_file,
            }
        )
    if toll is not None:
        rows.append(
            {
                "simu_no": simu_no,
                "link_id": toll,
                "is_prohibited": 0,
                "prohibited_lanes": "",
                "has_congestion_fee": 1,
                "fee_amount": 5.0,
                "RESULT_FILE": result_file,
            }
        )
    return rows


def merge_link_measures(new_rows):
    path = DATA / "link_measures.csv"
    with open(path, encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    rows = [r for r in rows if int(r["simu_no"]) != 15]
    rows.extend(new_rows)
    fieldnames = [
        "simu_no",
        "link_id",
        "is_prohibited",
        "prohibited_lanes",
        "has_congestion_fee",
        "fee_amount",
        "RESULT_FILE",
    ]
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(rows)


def load_measures_for_simu(simu_no: int):
    """Read accident/toll link ids from link_measures.csv for a simu_no."""
    path = DATA / "link_measures.csv"
    accidents = []
    toll = None
    with open(path, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            if int(row["simu_no"]) != simu_no:
                continue
            lid = int(row["link_id"])
            if row.get("is_prohibited") in ("1", 1, True):
                accidents.append(lid)
            elif row.get("has_congestion_fee") in ("1", 1, True):
                toll = lid
    return accidents, toll


def generate_result(
    out_path,
    seed=20260525,
    simu_no: int = 15,
    merge_measures: bool = False,
    accidents=None,
    toll=None,
):
    random.seed(seed)
    links, adj = load_network()
    vol, _ = load_baseline_stats()
    if accidents is None or (not accidents and toll is None):
        accidents, toll, center_info = pick_event_links(links, adj, vol, seed=seed)
    else:
        mx, my, radius = network_center(links, vol)
        center_info = (mx, my, radius)
    if len(accidents) < 1 and toll is None:
        raise RuntimeError("Could not pick accident links")

    mx, my, central_radius = center_info

    vol_f, den_f, spd_f, delay_add, delay_mul = build_impacts(accidents, toll, adj)

    rows_out = []
    with open(BASE, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            lid = int(row["LINK_ID"])
            r = dict(row)
            volv = float(row["VOLUME(ALL)"] or 0)
            if volv <= 0:
                rows_out.append(r)
                continue

            den = float(row["DENSITY(ALL)"] or 0) * den_f[lid]
            spd = float(row["SPEED(ALL)"] or 0) * spd_f[lid]
            delv = parse_delay(row["DELAYREL(ALL)"]) or 30.0
            delv = delv * delay_mul[lid] + delay_add[lid]
            volv = volv * vol_f[lid]

            r["DENSITY(ALL)"] = f"{den:.2f}"
            r["SPEED(ALL)"] = f"{spd:.2f}"
            r["DELAYREL(ALL)"] = fmt_delay(delv)
            r["VOLUME(ALL)"] = f"{volv:.2f}"
            rows_out.append(r)

    with open(out_path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rows_out[0].keys())
        w.writeheader()
        w.writerows(rows_out)

    if merge_measures:
        measure_rows = write_measures(accidents, toll, links, simu_no=simu_no)
        merge_link_measures(measure_rows)

    b, a = aggregate(BASE), aggregate(out_path)
    impacted = set()
    for acc in accidents:
        impacted.update(bfs_distances(acc, adj, 3).keys())
    if toll is not None:
        impacted.update(bfs_distances(toll, adj, 3).keys())

    print(f"Network center: ({mx:.0f}, {my:.0f}), central radius: {central_radius:.0f}")
    print(f"Accidents: {accidents}")
    for lid in accidents:
        d = math.hypot(links[lid]["cx"] - mx, links[lid]["cy"] - my)
        print(
            f"  link {lid}: vol={vol[lid]:.0f}, "
            f"pos=({links[lid]['cx']:.0f},{links[lid]['cy']:.0f}), dist_center={d:.0f}"
        )
    print(f"Toll: {toll}")
    if toll is not None:
        d = math.hypot(links[toll]["cx"] - mx, links[toll]["cy"] - my)
        print(
            f"  link {toll}: vol={vol[toll]:.0f}, "
            f"pos=({links[toll]['cx']:.0f},{links[toll]['cy']:.0f}), dist_center={d:.0f}"
        )
    print(f"Wrote {out_path} ({len(rows_out)} rows)")
    print("LINK | hop | base_delay | plan_delay | base_vol | plan_vol | color band")
    for lid in sorted(impacted):
        if b[lid]["w"] == 0:
            continue
        bd = b[lid]["del"] / b[lid]["w"]
        ad = a[lid]["del"] / a[lid]["w"]
        hop = min(
            [bfs_distances(acc, adj, 3).get(lid, 99) for acc in accidents]
            + ([bfs_distances(toll, adj, 3).get(lid, 99)] if toll else [])
        )
        band = "green" if ad < 70 else ("yellow" if ad < 85 else "red")
        print(
            f"{lid:6} | {hop:3} | {bd:8.2f}% | {ad:8.2f}% | "
            f"{b[lid]['vol']:8.0f} | {a[lid]['vol']:8.0f} | {band}"
        )


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Generate plan result from 24h baseline")
    parser.add_argument(
        "--simu",
        type=int,
        default=15,
        help="simu_no (default 15; uses link_measures when available)",
    )
    parser.add_argument(
        "--merge-measures",
        action="store_true",
        help="Rewrite link_measures.csv for picked links",
    )
    args = parser.parse_args()
    acc, toll = load_measures_for_simu(args.simu)
    out = DATA / f"link_results_{args.simu}.csv"
    generate_result(
        out,
        simu_no=args.simu,
        merge_measures=args.merge_measures,
        accidents=acc if acc else None,
        toll=toll,
    )
