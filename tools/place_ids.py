import math
import re


def slug(text):
    text = text.lower().translate(str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "é": "e"}))
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def assign_ids(found, atlas, prefix):
    """Match OSM identities before allocating slugs, even when entries were reordered or renamed."""
    old = {p["osm"]: p for p in atlas.get("places", [])}
    retired = dict(atlas.get("retired", {}))
    known = {**retired, **{key: p["id"] for key, p in old.items()}}
    used = set(known.values())
    missing = old.keys() - {p["osm"] for p in found}
    result = []
    for p in found:
        identifier = known.get(p["osm"])
        if identifier is None:
            # OSM contributors sometimes redraw a node as a building.
            same = [key for key in missing if old[key]["name"] == p["name"] and old[key]["category"] == p["category"]
                    and math.hypot(old[key]["x"] - p["x"], old[key]["y"] - p["y"]) <= 25]
            if len(same) == 1:
                identifier = known[same[0]]
                missing.remove(same[0])
            else:
                name = p["name"] if p["name"] != p["kind"] else f"{p['kind']} {p.get('near') or p.get('address', '')}"
                base = prefix + (slug(name) or slug(p["osm"]))
                identifier, n = base, 2
                while identifier in used:
                    identifier, n = f"{base}-{n}", n + 1
                used.add(identifier)
        retired.pop(p["osm"], None)
        result.append({"id": identifier, **p})
    retired.update({key: known[key] for key in sorted(missing)})
    if len({p["id"] for p in result}) != len(found):
        raise ValueError("Duplicate place IDs")
    return result, retired


def check_removals(key, before, after):
    lost = {p["id"] for p in before} - {p["id"] for p in after}
    if len(lost) > len(before) * 0.1:
        raise ValueError(f"{key}: {len(lost)} of {len(before)} places disappeared (limit 10%): {sorted(lost)[:10]}")
