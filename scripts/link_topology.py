#!/usr/bin/env python3
"""Road link upstream (upper-left / left / lower-left) detection for incident propagation."""
from __future__ import annotations

import csv
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE_LINK_CSV = ROOT / "data" / "base_link_info.csv"


def parse_wkt(wkt: str) -> list[tuple[float, float]]:
    match = re.search(r"\(\(([^)]+)\)\)", wkt or "")
    if not match:
        return []
    coords: list[tuple[float, float]] = []
    for part in match.group(1).split(","):
        bits = part.strip().split()
        if len(bits) >= 2:
            coords.append((float(bits[0]), float(bits[1])))
    return coords


def centroid(coords: list[tuple[float, float]]) -> tuple[float, float]:
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    return sum(xs) / len(xs), sum(ys) / len(ys)


def load_base_links(path: Path = BASE_LINK_CSV) -> tuple[dict[int, dict], dict[int, set[int]]]:
    links: dict[int, dict] = {}
    node_links: dict[int, set[int]] = defaultdict(set)
    with path.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            try:
                link_id = int(row["link_id"])
                from_node = int(row["from_node"])
                to_node = int(row["to_node"])
            except (KeyError, ValueError):
                continue
            coords = parse_wkt(row.get("wkt_geom", ""))
            if len(coords) < 2:
                continue
            links[link_id] = {
                "from_node": from_node,
                "to_node": to_node,
                "coords": coords,
            }
            node_links[from_node].add(link_id)
            node_links[to_node].add(link_id)
    return links, node_links


def find_upstream_links(
    incident_link_id: int,
    links: dict[int, dict] | None = None,
    node_links: dict[int, set[int]] | None = None,
) -> dict[str, int | None]:
    if links is None or node_links is None:
        links, node_links = load_base_links()
    incident = links.get(incident_link_id)
    if not incident:
        return {
            "leftLinkId": None,
            "topLinkId": None,
            "upperLeftLinkId": None,
            "lowerLeftLinkId": None,
        }

    cx, cy = centroid(incident["coords"])
    adjacent: set[int] = set()
    for node in (incident["from_node"], incident["to_node"]):
        adjacent |= node_links.get(node, set())
    adjacent.discard(incident_link_id)

    left_candidates: list[tuple[int, float, float, float]] = []
    for lid in adjacent:
        other = links[lid]
        lx, ly = centroid(other["coords"])
        if lx >= cx:
            continue
        dist = (lx - cx) ** 2 + (ly - cy) ** 2
        left_candidates.append((lid, lx, ly, dist))

    upper_left: int | None = None
    lower_left: int | None = None
    left_id: int | None = None
    upper_dist = lower_dist = mid_dist = float("inf")

    for lid, _lx, ly, dist in left_candidates:
        if ly < cy and dist < upper_dist:
            upper_dist, upper_left = dist, lid
        if ly > cy and dist < lower_dist:
            lower_dist, lower_left = dist, lid
        y_diff = abs(ly - cy)
        if y_diff < mid_dist:
            mid_dist, left_id = y_diff, lid

    return {
        "leftLinkId": left_id,
        "topLinkId": upper_left,
        "upperLeftLinkId": upper_left,
        "lowerLeftLinkId": lower_left,
    }
