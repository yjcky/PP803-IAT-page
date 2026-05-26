#!/usr/bin/env python3
"""Generate incident_speed_series.csv for ±3h propagation charts."""
from __future__ import annotations

import csv
import math
import re
from collections import defaultdict
from pathlib import Path

from link_topology import find_upstream_links, load_base_links

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT_CSV = DATA / "incident_speed_series.csv"
PLANS_CSV = DATA / "plans.csv"
MEASURES_CSV = DATA / "link_measures.csv"

OFFSETS = list(range(-180, 181, 5))
FIELDNAMES = ["simu_no", "link_id", "role", "offset_min", "speed_kmh"]


def parse_bool(val: str) -> bool:
    return str(val).strip().lower() in ("1", "true", "yes")


def parse_event_hour(event_time: str) -> int:
    m = re.match(r"(\d{1,2}):(\d{2})", (event_time or "").strip())
    if not m:
        return 8
    return max(0, min(23, int(m.group(1))))


def load_plans() -> dict[int, int]:
    hours: dict[int, int] = {}
    with PLANS_CSV.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            try:
                simu = int(row["simu_no"])
            except (KeyError, ValueError):
                continue
            hours[simu] = parse_event_hour(row.get("event_time", ""))
    return hours


def load_prohibited_by_simu() -> dict[int, list[int]]:
    out: dict[int, list[int]] = defaultdict(list)
    with MEASURES_CSV.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            if not parse_bool(row.get("is_prohibited", "")):
                continue
            try:
                simu = int(row["simu_no"])
                link_id = int(row["link_id"])
            except (KeyError, ValueError):
                continue
            if link_id not in out[simu]:
                out[simu].append(link_id)
    return out


def segment_length(seg_id: str) -> float:
    parts = str(seg_id).split("-")
    try:
        last = float(parts[-1])
        return last if last > 0 else 1.0
    except (ValueError, IndexError):
        return 1.0


def link_speed_at_hour(result_path: Path, link_id: int, hour: int) -> float:
    timeint = f"{hour * 3600}-{hour * 3600 + 3600}"
    num = 0.0
    den = 0.0
    with result_path.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            if int(row.get("LINK_ID", -1)) != link_id:
                continue
            if row.get("TIMEINT", "").strip() != timeint:
                continue
            try:
                spd = float(row["SPEED(ALL)"])
            except (KeyError, ValueError):
                continue
            seg_len = segment_length(row.get("LINKEVALSEGMENT", "1"))
            num += spd * seg_len
            den += seg_len
    if den <= 0:
        return 55.0
    return num / den


def speed_profile(
    role: str,
    base_speed: float,
    lag_min: int = 0,
) -> list[float]:
    """Synthetic speeds for offset_min in OFFSETS."""
    normal = max(30.0, min(75.0, base_speed * 1.05))
    low = max(25.0, normal * (0.72 if role == "incident" else 0.82))
    out: list[float] = []
    for off in OFFSETS:
        t = off - lag_min
        if t < -30:
            v = normal + 2.0 * math.sin(off / 40.0)
        elif t < 0:
            v = normal - 3.0 * (1.0 + t / 30.0)
        elif t <= 50:
            drop = 1.0 - t / 50.0
            v = low + (normal - low) * drop * 0.35
        elif t <= 90:
            v = low + (normal - low) * ((t - 50.0) / 40.0)
        else:
            v = normal + math.sin(off / 35.0)
        out.append(round(max(20.0, min(80.0, v)), 2))
    return out


def main() -> int:
    links, node_links = load_base_links()
    plan_hours = load_plans()
    prohibited = load_prohibited_by_simu()
    rows: list[dict] = []

    for simu_no, incident_links in sorted(prohibited.items()):
        plan_path = DATA / f"link_results_{simu_no}.csv"
        if not plan_path.is_file():
            print(f"skip simu_no={simu_no}: missing {plan_path.name}")
            continue
        hour = plan_hours.get(simu_no, 8)

        for incident_id in incident_links:
            up = find_upstream_links(incident_id, links, node_links)
            roles: list[tuple[str, int | None, int]] = [
                ("incident", incident_id, 0),
                ("upstream_left", up["leftLinkId"], 0),
                ("upstream_top", up["topLinkId"], 12),
            ]
            seen_links: set[int] = set()
            for role, link_id, lag in roles:
                if link_id is None or link_id in seen_links:
                    continue
                seen_links.add(link_id)
                base = link_speed_at_hour(plan_path, link_id, hour)
                speeds = speed_profile(role, base, lag_min=lag)
                for off, spd in zip(OFFSETS, speeds):
                    rows.append(
                        {
                            "simu_no": simu_no,
                            "link_id": link_id,
                            "role": role,
                            "offset_min": off,
                            "speed_kmh": spd,
                        }
                    )

    OUT_CSV.parent.mkdir(parents=True, exist_ok=True)
    with OUT_CSV.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDNAMES)
        writer.writeheader()
        writer.writerows(rows)

    size_kb = OUT_CSV.stat().st_size / 1024
    print(f"Wrote {len(rows)} rows to {OUT_CSV} ({size_kb:.1f} KB)")
    if size_kb >= 200:
        print("WARN: file exceeds 200KB target")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
