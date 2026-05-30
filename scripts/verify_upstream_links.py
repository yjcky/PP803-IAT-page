#!/usr/bin/env python3
"""Verify upstream link detection snapshots."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from link_topology import find_upstream_links, load_base_links

# Snapshots from base_link_info topology (2026-05-30)
EXPECTED = {
    1: {
        "leftLinkId": 10001,
        "upperLeftLinkId": 1004122,
    },
    11086: {
        "leftLinkId": 1530,
        "upperLeftLinkId": 1530,
    },
    392: {
        "leftLinkId": 10452,
        "upperLeftLinkId": 10452,
    },
}


def main() -> int:
    links, node_links = load_base_links()
    failed = 0
    for incident_id, want in EXPECTED.items():
        got = find_upstream_links(incident_id, links, node_links)
        for key, val in want.items():
            if got.get(key) != val:
                print(f"FAIL link_id={incident_id} {key}: got {got.get(key)}, want {val}")
                failed += 1
                break
        else:
            print(f"OK link_id={incident_id}: { {k: got[k] for k in want} }")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
