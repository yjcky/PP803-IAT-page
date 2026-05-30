#!/usr/bin/env python3
"""Generate incident_speed_series.csv for incident propagation charts."""
from __future__ import annotations

import csv
import math
from collections import defaultdict
from pathlib import Path

from link_topology import find_upstream_links, load_base_links

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT_CSV = DATA / "incident_speed_series.csv"
MEASURES_CSV = DATA / "link_measures.csv"

FIELDNAMES = ["simu_no", "link_id", "role", "offset_min", "speed_kmh"]

ROLE_SPECS: list[tuple[str, int]] = [
    ("incident", 0),
    ("upstream_upper_left", 8),
    ("upstream_left", 12),
    ("upstream_lower_left", 18),
]


def parse_bool(val: str) -> bool:
    return str(val).strip().lower() in ("1", "true", "yes")


def load_prohibited_by_simu() -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = defaultdict(list)
    with MEASURES_CSV.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            if not str(row.get("prohibited_lanes", "")).strip():
                continue
            try:
                simu = int(row["simu_no"])
                link_id = int(row["link_id"])
            except (KeyError, ValueError):
                continue
            duration_raw = str(row.get("duration", "")).strip()
            duration_min = 60
            if duration_raw:
                try:
                    duration_min = max(15, round(int(duration_raw) / 15) * 15)
                except ValueError:
                    duration_min = 60
            start_time = str(row.get("start_time", "")).strip()
            out[simu].append(
                {
                    "link_id": link_id,
                    "duration_min": duration_min,
                    "start_time": start_time,
                }
            )
    return out


def segment_length(seg_id: str) -> float:
    parts = str(seg_id).split("-")
    try:
        last = float(parts[-1])
        return last if last > 0 else 1.0
    except (ValueError, IndexError):
        return 1.0


def link_speed_baseline(result_path: Path, link_id: int) -> float:
    """Typical daytime speed from slot 32 (08:00) if available."""
    timeint = "28800-29700"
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


def speed_at_offset(
    role: str,
    offset_min: int,
    duration_min: int,
    base_speed: float,
    lag_min: int,
) -> float:
    normal = max(30.0, min(75.0, base_speed * 1.05))
    t = offset_min - lag_min

    if role == "incident":
        if t < -30:
            v = normal + 1.5 * math.sin(offset_min / 35.0)
        elif t < 0:
            v = normal * (1.0 - 0.08 * (1.0 + t / 30.0))
        elif t <= duration_min:
            drop = 0.35 + 0.45 * (1.0 - t / max(duration_min, 1))
            v = normal * drop
        elif t <= duration_min + 45:
            recover = (t - duration_min) / 45.0
            v = normal * (0.35 + 0.65 * recover)
        else:
            v = normal + math.sin(offset_min / 40.0)
    else:
        pre = 0.92 if role == "upstream_upper_left" else 0.95 if role == "upstream_left" else 0.88
        if t < -20:
            v = normal * (1.0 + 0.02 * math.sin((offset_min + lag_min) / 28.0))
        elif t < 0:
            v = normal * (1.0 - (1.0 - pre) * (1.0 + t / 20.0))
        elif t <= duration_min + 20:
            depth = 0.78 if role == "upstream_upper_left" else 0.84 if role == "upstream_left" else 0.8
            mid = duration_min * 0.45
            if t <= mid:
                v = normal * (1.0 - (1.0 - depth) * (t / max(mid, 1)))
            else:
                v = normal * (depth + (1.0 - depth) * ((t - mid) / max(duration_min - mid, 1)))
        else:
            v = normal * (0.98 + 0.02 * math.sin(offset_min / 32.0))

    return round(max(18.0, min(82.0, v)), 2)


def main() -> int:
    links, node_links = load_base_links()
    prohibited = load_prohibited_by_simu()
    rows: list[dict] = []

    for simu_no, incidents in sorted(prohibited.items()):
        plan_path = DATA / f"link_results_{simu_no}.csv"
        if not plan_path.is_file():
            print(f"skip simu_no={simu_no}: missing {plan_path.name}")
            continue

        for incident in incidents:
            incident_id = incident["link_id"]
            duration_min = incident["duration_min"]
            window_min = -60
            window_max = duration_min + 60
            offsets = list(range(window_min, window_max + 1, 5))

            up = find_upstream_links(incident_id, links, node_links)
            role_links: list[tuple[str, int | None, int]] = [
                ("incident", incident_id, 0),
                ("upstream_upper_left", up["upperLeftLinkId"], 8),
                ("upstream_left", up["leftLinkId"], 12),
                ("upstream_lower_left", up["lowerLeftLinkId"], 18),
            ]
            seen: set[int] = set()
            for role, link_id, lag in role_links:
                if link_id is None or link_id in seen:
                    continue
                seen.add(link_id)
                base = link_speed_baseline(plan_path, link_id)
                for off in offsets:
                    spd = speed_at_offset(role, off, duration_min, base, lag)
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
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
