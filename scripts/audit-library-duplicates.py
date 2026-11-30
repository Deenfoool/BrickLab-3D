#!/usr/bin/env python3
"""Read-only BrickLab library audit. Never deletes parts or rewrites projects."""
import argparse
from collections import defaultdict
from functools import lru_cache
import gzip
import hashlib
import json
from pathlib import Path
import re
from decimal import Decimal

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()

def norm_number(value):
    n = Decimal(value)
    if not n.is_finite():
        raise ValueError("nonfinite coordinate")
    return "0" if not n else str(n.normalize())

def model_key(name):
    name = name.lower().replace("\\", "/")
    if name.startswith("s/"):
        return "parts/" + name
    if name.startswith("48/"):
        return "p/" + name
    return name

@lru_cache(maxsize=12)
def pack(path):
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        return {k.lower(): v for k, v in json.load(handle).items()}

def mpd(path):
    files = {}
    current = None
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if line.upper().startswith("0 FILE "):
            current = line[7:].strip().lower().replace("\\", "/")
            files[current] = []
        elif line.upper().startswith("0 NOFILE"):
            current = None
        elif current is not None:
            files[current].append(line)
    return {k: "\n".join(v) for k, v in files.items()}

class Fingerprint:
    """Conservative recursive LDraw structure hash, in original local coordinates.
    Retains BFC, geometry, material codes and rendering directives. It is not
    a tessellation-independent mesh equivalence proof."""
    def __init__(self, *sources):
        self.sources = sources
        self.memo = {}
        self.active = set()

    def get(self, name):
        key = model_key(name)
        for source in self.sources:
            for candidate in (key, name.lower().replace("\\", "/")):
                if candidate in source:
                    return source[candidate]
        raise KeyError(key)

    def visit(self, name, ignore_color=False):
        key = (model_key(name), ignore_color)
        if key in self.memo:
            return self.memo[key]
        if key in self.active:
            raise ValueError("cyclic LDraw reference: " + name)
        self.active.add(key)
        try:
            records = []
            for line in self.get(name).splitlines():
                fields = line.strip().split(maxsplit=14)
                if not fields:
                    continue
                op = fields[0]
                if op == "0":
                    meta = " ".join(line.strip().split())
                    if re.match(r"0 (?:BFC\b|!TEXMAP\b|!:|!COLOUR\b|!DATA\b|!LDCAD\b|!LEOCAD\b)", meta, re.I):
                        records.append(meta)
                    continue
                if op not in ("1", "2", "3", "4", "5"):
                    raise ValueError("unknown line type " + op)
                if op == "1":
                    if len(fields) != 15:
                        raise ValueError("invalid subfile reference")
                    records.append([op, "*" if ignore_color else fields[1],
                                    *map(norm_number, fields[2:14]),
                                    self.visit(fields[14], ignore_color)])
                else:
                    values = line.split()
                    expected = {"2": 8, "3": 11, "4": 14, "5": 14}[op]
                    if len(values) != expected:
                        raise ValueError("invalid primitive")
                    records.append([op, "*" if ignore_color else values[1],
                                    *map(norm_number, values[2:])])
            if not any(isinstance(v, list) for v in records):
                raise ValueError("empty geometry: " + name)
            result = digest(records)
            self.memo[key] = result
            return result
        finally:
            self.active.remove(key)

def grouped(rows, key, unique_ids=False):
    result = defaultdict(list)
    for row in rows:
        value = row.get(key)
        if value:
            result[value].append(row)
    return [v for v in result.values() if
            (len({r["id"] for r in v}) if unique_ids else len(v)) > 1]

def load_ports(root):
    catalog = root / "catalog"
    bundles = [("technic", read(catalog / "snap-profiles.json"),
                read(catalog / "snap-parts.json"))]
    for family in ("plate", "slope", "tile", "remaining"):
        data = read(catalog / ("system-" + family + "-connectors.json"))
        bundles.append(("system-" + family, data, data["parts"]))
    results = defaultdict(dict)
    for family, data, parts in bundles:
        for design, entries in parts.items():
            decoded = sorted(json.dumps([data["types"][port[1]], data["locations"][port[2]]],
                                        sort_keys=True, separators=(",", ":")) for port in entries)
            results[design][family] = digest(decoded) if decoded else None
    for design, ports in read(catalog / "technic.json").items():
        results[design]["curated"] = digest(ports) if ports else None
    return results

def run(root):
    data = read(root / "catalog/parts-library.json")
    rows = []
    errors = []
    models = root / "assets/ldraw"
    core = mpd(models / "technic.mpd")
    ports = load_ports(root)
    alias_map = defaultdict(set)
    for section in data["sections"]:
        for target, aliases in section.get("aliases", {}).items():
            for alias in aliases:
                alias_map[alias].add(target)
        current = None
        engine = None
        for position, entry in enumerate(section["parts"]):
            design, group, title, russian, asset, *rest = entry
            row = dict(id=design, section=section["id"], group=group, title=title,
                       preview=position, pack=asset, name_key=" ".join(title.lower().split()),
                       ports=ports.get(design, {}))
            rows.append(row)
            try:
                common = rest[0] if rest else "common"
                key = (section["assetPath"], asset, common)
                if key != current:
                    if asset is None:
                        engine = Fingerprint(core)
                    else:
                        folder = models / section["assetPath"]
                        engine = Fingerprint(pack(folder / (asset + ".json.gz")),
                                             pack(folder / (common + ".json.gz")))
                    current = key
                row["geometry"] = engine.visit(design + ".dat")
                row["without_material"] = engine.visit(design + ".dat", True)
            except (OSError, KeyError, ValueError, ArithmeticError, IndexError) as exc:
                errors.append({"id": design, "section": section["id"], "error": str(exc)})
    same_id = grouped(rows, "id")
    same_name = grouped(rows, "name_key", True)
    same_geo = grouped(rows, "geometry", True)
    same_shape = grouped(rows, "without_material", True)
    internal = [r for r in rows if re.search(r"\b(?:body assembly|case|housing|battery lid|battery holder|gasket|piston rod)\b",
                r["title"], re.I) and r["group"] in ("power", "pneumatics", "other")]
    def brief(row):
        return {k: row[k] for k in ("id", "section", "group", "title", "preview", "pack", "ports", "geometry", "without_material") if k in row}
    def group_report(groups):
        return [list(map(brief, group)) for group in groups]
    def verdict(group):
        models_match = len({r.get("geometry") for r in group}) == 1 and all(r.get("geometry") for r in group)
        # Different families use different rendering / runtime rules. Keep Technic's
        # registry entry for exact-ID collisions (the current editor gives it priority).
        return {"parts": list(map(brief, group)), "structural_match": bool(models_match),
                "connector_records_equal": bool(all(r["ports"] for r in group) and
                    all(r["ports"] == group[0]["ports"] for r in group)),
                "action": "review_library_visibility_only"}
    return {
        "source": data["source"],
        "summary": {"catalog_rows": len(rows), "unique_ids": len({r["id"] for r in rows}),
                    "same_id_groups": len(same_id), "same_name_distinct_id_groups": len(same_name),
                    "structural_match_distinct_id_groups": len(same_geo),
                    "material_agnostic_match_distinct_id_groups": len(same_shape),
                    "internal_component_candidates": len(internal),
                    "geometry_rows_checked": sum("geometry" in r for r in rows),
                    "geometry_errors": len(errors),
                    "ambiguous_aliases": sum(len(v) > 1 for v in alias_map.values())},
        "same_id": [verdict(g) for g in same_id],
        "same_name": [verdict(g) for g in same_name],
        "same_structure": [verdict(g) for g in same_geo],
        "same_structure_ignoring_material": group_report(same_shape),
        "internal_component_candidates": list(map(brief, internal)),
        "ambiguous_aliases": {k: sorted(v) for k, v in alias_map.items() if len(v) > 1},
        "errors": errors,
        "limitations": [
            "Structural hash is conservative; nonidentical fingerprints do not prove different meshes.",
            "Material-agnostic groups are review candidates, never aliases.",
            "Connector hashes compare packaged records, not all runtime overrides or kinematic behavior.",
            "No saved cloud projects or live database were read or modified.",
            "No automatic deletions or migrations are performed."
        ]
    }

if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--root", type=Path, default=Path.cwd())
    cli.add_argument("--output", type=Path, required=True)
    args = cli.parse_args()
    report = run(args.root.resolve())
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["summary"], ensure_ascii=False, indent=2))
    print("\n=== EXACT-ID COLLISIONS BY FAMILY ===")
    counts = defaultdict(int)
    for g in report["same_id"]:
        counts[" / ".join(r["section"] + ":" + r["group"] for r in g["parts"])] += 1
    for key, count in sorted(counts.items()):
        print(count, key)
    print("\n=== IDENTICAL STRUCTURE, DIFFERENT IDS ===")
    for group in report["same_structure"]:
        parts = group["parts"]
        print(" | ".join(r["id"] + " " + r["title"] for r in parts),
              "[connector records equal]" if group["connector_records_equal"] else "[check connectors]")
    print("\n=== SAME NAME, DIFFERENT IDS ===")
    for group in report["same_name"]:
        print(" | ".join(r["id"] + " " + r["title"] for r in group["parts"]),
              "[same structure]" if group["structural_match"] else "[not proven identical]")
    print("\n=== GEOMETRY READ ERRORS (first 20) ===")
    for e in report["errors"][:20]:
        print(e)
    print("\nFull report:", args.output)
