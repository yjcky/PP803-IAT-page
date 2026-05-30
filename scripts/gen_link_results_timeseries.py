#!/usr/bin/env python3
"""Generate 15-minute (96-step) link_results CSV files for PP803-IAT-page."""
from __future__ import annotations

import argparse
import csv
import math
import random
import re
import shutil
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
LINK_INFO = DATA / "base_link_info.csv"
TEMPLATE_CSV = DATA / "link_results_0.csv.bak"
OUT_BASELINE = DATA / "link_results_0.csv"
SEED = 20260525
SLOTS_PER_DAY = 96
SLOT_SECONDS = 900

FIELDNAMES = [
    "TIMEINT",
    "LINKEVALSEGMENT",
    "LINK_ID",
    "DENSITY(ALL)",
    "DELAYREL(ALL)",
    "SPEED(ALL)",
    "VOLUME(ALL)",
]

# Calibrated to legacy single-period demo magnitudes
MEDIAN_VOL = 196.41
MEDIAN_SPD = 34.12
MEDIAN_DELAY = 48.0  # seconds (link-level typical)


def upsample_hourly_to_slots(hourly: list[float], steps: int = SLOTS_PER_DAY) -> list[float]:
    """Hold each hourly value for 4× 15min slots (0–24h coverage)."""
    per_hour = steps // 24
    out: list[float] = []
    for v in hourly:
        out.extend([v] * per_hour)
    return out[:steps]


def build_diurnal_profile(steps: int = SLOTS_PER_DAY, seed: int = SEED) -> dict[str, list[float]]:
    """Normalized flow/speed/delay in [0,1]; 24h bimodal curve, 15min-sampled."""
    rng = random.Random(seed)

    def gauss(h: float, center: float, width: float, amp: float) -> float:
        return amp * math.exp(-0.5 * ((h - center) / width) ** 2)

    hourly_flow = []
    for hour in range(24):
        am = gauss(hour, 8.0, 1.6, 1.0)
        pm = gauss(hour, 18.0, 1.6, 0.95)
        midday = 0.42 if 9 <= hour <= 15 else 0.0
        night = 0.12
        hourly_flow.append(night + am + pm + midday)

    hfmin, hfmax = min(hourly_flow), max(hourly_flow)
    hourly_flow = [(f - hfmin) / (hfmax - hfmin) for f in hourly_flow]
    flow = upsample_hourly_to_slots(hourly_flow, steps)

    speed = []
    for slot, fv in enumerate(flow):
        h = slot / (steps / 24.0)
        base = 1.0 - 0.42 * fv
        if 7 <= h < 10 or 17 <= h < 20:
            base -= 0.06
        speed.append(max(0.35, min(1.0, base)))
    smin, smax = min(speed), max(speed)
    speed = [(s - smin) / (smax - smin) for s in speed]

    delay = []
    for slot, fv in enumerate(flow):
        h = slot / (steps / 24.0)
        d = 0.05 + 0.9 * (fv**1.15)
        if 10 <= h <= 15:
            d += rng.uniform(-0.04, 0.06)
        delay.append(d)
    dmin, dmax = min(delay), max(delay)
    delay = [(d - dmin) / (dmax - dmin) for d in delay]

    return {"flow": flow, "speed": speed, "delay": delay}


def timeint_for_slot(slot: int) -> str:
    start = slot * SLOT_SECONDS
    return f"{start}-{start + SLOT_SECONDS}"


def fmt_delay(v: float) -> str:
    return f"{max(0.0, min(v, 7200.0)):.2f}"


def segment_length(seg_id: str) -> float:
    parts = seg_id.split("-")
    if len(parts) < 3:
        return 1.0
    try:
        return max(float(parts[-1]) - float(parts[-2]), 1.0)
    except ValueError:
        return 1.0


def load_link_attrs() -> dict[int, dict]:
    links = {}
    with open(LINK_INFO, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            lid = int(row["link_id"])
            pts = re.findall(r"([\d.]+)\s+([\d.]+)", row["wkt_geom"] or "")
            cx = cy = 0.0
            if pts:
                xs = [float(p[0]) for p in pts]
                ys = [float(p[1]) for p in pts]
                cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
            links[lid] = {
                "lanes": max(int(row["NUMLANES"] or 1), 1),
                "length": max(float(row["LENGTH2D"] or 100), 10.0),
                "free_spd": max(float(row["FREESPD"] or 60), 20.0),
                "cx": cx,
                "cy": cy,
            }
    if links:
        mx = sum(v["cx"] for v in links.values()) / len(links)
        my = sum(v["cy"] for v in links.values()) / len(links)
        for info in links.values():
            dist = math.hypot(info["cx"] - mx, info["cy"] - my)
            info["centrality"] = 1.0 + max(0.0, 1.0 - dist / 2500.0) * 0.35
    return links


def load_segment_template(path: Path) -> list[dict]:
    """One row per segment from existing single-period CSV."""
    rows = []
    with open(path, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            rows.append(
                {
                    "LINKEVALSEGMENT": row["LINKEVALSEGMENT"],
                    "LINK_ID": int(row["LINK_ID"]),
                }
            )
    return rows


def jitter(link_id: int, slot: int, seed: int = SEED) -> float:
    rng = random.Random(seed + link_id * 97 + slot * 13)
    return 1.0 + rng.uniform(-0.03, 0.03)


def link_scales(link_id: int, info: dict) -> tuple[float, float, float]:
    lane_f = 0.55 + 0.12 * min(info["lanes"], 6)
    len_f = 0.7 + info["length"] / 1200.0
    vol_scale = MEDIAN_VOL * lane_f * len_f * info.get("centrality", 1.0)
    spd_scale = MEDIAN_SPD * (0.85 + 0.03 * min(info["free_spd"] / 30.0, 2.0))
    delay_scale = MEDIAN_DELAY * (1.1 - 0.04 * min(info["lanes"], 4))
    return vol_scale, spd_scale, delay_scale


def write_baseline(out_path: Path, template_path: Path, force: bool) -> None:
    if out_path.exists() and not force:
        raise SystemExit(f"Refuse to overwrite {out_path}; use --force")

    profile = build_diurnal_profile(SLOTS_PER_DAY)
    links = load_link_attrs()
    template = load_segment_template(template_path)

    rows_out = []
    for slot in range(SLOTS_PER_DAY):
        timeint = timeint_for_slot(slot)
        pf = profile["flow"][slot]
        ps = profile["speed"][slot]
        pd = profile["delay"][slot]
        for seg in template:
            lid = seg["LINK_ID"]
            info = links.get(lid)
            if not info:
                continue
            slen = segment_length(seg["LINKEVALSEGMENT"])
            seg_frac = slen / max(info["length"], 1.0)
            j = jitter(lid, slot)

            vol_s, spd_s, del_s = link_scales(lid, info)
            vol = max(0.0, pf * vol_s * seg_frac * j)
            if vol <= 0.01:
                rows_out.append(
                    {
                        "TIMEINT": timeint,
                        "LINKEVALSEGMENT": seg["LINKEVALSEGMENT"],
                        "LINK_ID": lid,
                        "DENSITY(ALL)": "0.0",
                        "DELAYREL(ALL)": "",
                        "SPEED(ALL)": "",
                        "VOLUME(ALL)": "0.0",
                    }
                )
                continue

            # 速度按 FREESPD 比例标定，使路网着色落在 20–120 km/h 图例区间
            spd_factor = 0.48 + 0.52 * ps
            spd = min(info["free_spd"], max(18.0, info["free_spd"] * spd_factor * j))
            delay = max(0.1, pd * del_s * j)
            width = max(info["lanes"] * 3.5, 3.5)
            density = vol / max(spd * width * 0.12, 0.5)

            rows_out.append(
                {
                    "TIMEINT": timeint,
                    "LINKEVALSEGMENT": seg["LINKEVALSEGMENT"],
                    "LINK_ID": lid,
                    "DENSITY(ALL)": f"{density:.2f}",
                    "DELAYREL(ALL)": fmt_delay(delay),
                    "SPEED(ALL)": f"{spd:.2f}",
                    "VOLUME(ALL)": f"{vol:.2f}",
                }
            )

    with open(out_path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDNAMES)
        w.writeheader()
        w.writerows(rows_out)

    link_ids = {r["LINK_ID"] for r in rows_out}
    timeints = {r["TIMEINT"] for r in rows_out}
    print(f"Wrote {out_path} ({len(rows_out)} rows, {len(link_ids)} links, {len(timeints)} TIMEINTs)")


def apply_plan_impacts(
    baseline_path: Path,
    out_path: Path,
    accidents: list[int],
    toll: int | None,
    seed: int = SEED,
) -> None:
    import gen_demo_plan as gdp

    random.seed(seed)
    links, adj = gdp.load_network()
    vol_f, den_f, spd_f, delay_add, delay_mul = gdp.build_impacts(accidents, toll, adj)

    rows_out = []
    with open(baseline_path, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            lid = int(row["LINK_ID"])
            r = dict(row)
            volv = float(row["VOLUME(ALL)"] or 0)
            if volv <= 0:
                rows_out.append(r)
                continue

            den = float(row["DENSITY(ALL)"] or 0) * den_f[lid]
            spd = float(row["SPEED(ALL)"] or 0) * spd_f[lid]
            delv = gdp.parse_delay(row["DELAYREL(ALL)"]) or 30.0
            delv = delv * delay_mul[lid] + delay_add[lid]
            volv = volv * vol_f[lid]

            r["DENSITY(ALL)"] = f"{den:.2f}"
            r["SPEED(ALL)"] = f"{spd:.2f}"
            r["DELAYREL(ALL)"] = gdp.fmt_delay(delv)
            r["VOLUME(ALL)"] = f"{volv:.2f}"
            rows_out.append(r)

    with open(out_path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDNAMES)
        w.writeheader()
        w.writerows(rows_out)
    print(f"Wrote {out_path} ({len(rows_out)} rows)")


def generate_plan(simu_no: int, force: bool) -> None:
    out_path = DATA / f"link_results_{simu_no}.csv"
    if out_path.exists() and not force:
        raise SystemExit(f"Refuse to overwrite {out_path}; use --force")

    if not OUT_BASELINE.exists():
        raise SystemExit("Run --baseline first")

    if simu_no == 1:
        apply_plan_impacts(OUT_BASELINE, out_path, accidents=[1], toll=2)
        return

    raise SystemExit(f"Use gen_demo_plan.py for simu_no={simu_no}")


def validate_baseline(path: Path) -> None:
    with open(LINK_INFO, encoding="utf-8-sig") as f:
        expected = {int(r["link_id"]) for r in csv.DictReader(f)}
    timeints = set()
    links = set()
    n = 0
    with open(path, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            n += 1
            links.add(int(row["LINK_ID"]))
            timeints.add(row["TIMEINT"])
    if links != expected:
        missing = len(expected - links)
        extra = len(links - expected)
        raise SystemExit(f"LINK_ID mismatch: missing={missing} extra={extra}")
    if len(timeints) != SLOTS_PER_DAY:
        raise SystemExit(f"Expected {SLOTS_PER_DAY} TIMEINTs, got {len(timeints)}")
    print(f"Validation OK: {n} rows, {len(links)} links")


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate 96-step (15min) link_results CSVs")
    parser.add_argument("--baseline", action="store_true", help="Generate link_results_0.csv")
    parser.add_argument("--plan", type=int, metavar="N", help="Generate link_results_N.csv (simu 1)")
    parser.add_argument("--force", action="store_true", help="Overwrite output files")
    parser.add_argument(
        "--template",
        type=Path,
        default=TEMPLATE_CSV,
        help="Segment template CSV (default: current link_results_0.csv)",
    )
    args = parser.parse_args()

    if args.baseline:
        tpl = args.template
        if not tpl.is_file():
            raise SystemExit(f"Template not found: {tpl}")
        write_baseline(OUT_BASELINE, tpl, args.force)
        validate_baseline(OUT_BASELINE)
        return 0

    if args.plan is not None:
        generate_plan(args.plan, args.force)
        return 0

    parser.print_help()
    return 1


if __name__ == "__main__":
    sys.exit(main())
