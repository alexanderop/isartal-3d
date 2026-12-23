# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy"]
# ///
"""Split the first town for the opening flight. Run after rebuilding its .bin."""

import gzip
import json
import struct
from pathlib import Path

import numpy as np


def write(target, header, sections):
    body = bytearray()
    layout = {}
    for key, values in sections.items():
        layout[key] = [len(body), values.size, values.dtype.str[1:]]
        body.extend(values.tobytes())
        body.extend(bytes(-len(body) % 4))
    head = json.dumps({**header, "sections": layout}, ensure_ascii=False).encode()
    head += b" " * (-len(head) % 4)
    target.write_bytes(gzip.compress(struct.pack("<I", len(head)) + head + body, mtime=0))


def split(model):
    raw = gzip.decompress(model.read_bytes())
    length, = struct.unpack_from("<I", raw)
    header = json.loads(raw[4:4 + length])
    sections = {
        key: np.frombuffer(raw, "<" + dtype, count, 4 + length + start)
        for key, (start, count, dtype) in header.pop("sections").items()
    }
    details = {key: sections[key] for key in ["buildingCounts", "buildingVertices", "buildingIndices", "treeChunks", "trees"]}
    # Thin each forest block independently so the first frame covers the entire town.
    chunks = sections["treeChunks"].reshape(3, -1).copy()
    offsets = np.cumsum(chunks[2], dtype=int)
    trees = np.split(sections["trees"].reshape(4, -1), offsets[:-1], axis=1)
    sections["trees"] = np.concatenate([block[:, ::5] for block in trees], axis=1)
    chunks[2] = (chunks[2] + 4) // 5
    sections["treeChunks"] = chunks
    # Match the oriented footprints painted by ground.ts. Keep every building in
    # its original slot, including its origin, total height, use and roof colour.
    counts = sections["buildingCounts"].reshape(2, -1)[0]
    corners = sections["buildingVertices"].reshape(3, -1)
    boxes = []
    cursor = 0
    for count in counts:
        x, y, z = corners[:, cursor:cursor + int(count)]
        cursor += int(count)
        angle = np.arctan2(float(y[1]), float(x[1]))
        c, s = np.cos(angle), np.sin(angle)
        u, v = x * c + y * s, y * c - x * s
        a = np.array([u.min(), u.max(), u.max(), u.min()])
        b = np.array([v.min(), v.min(), v.max(), v.max()])
        boxes.append([np.tile(a * c - b * s, 2), np.tile(a * s + b * c, 2), np.repeat([z.max(), z.min()], 4)])
    indices = [0, 1, 2, 0, 2, 3]
    for i in range(4):
        j = (i + 1) % 4
        indices.extend([i, i + 4, j, j, i + 4, j + 4])
    sections["buildingCounts"] = np.repeat([8, len(indices) // 3], len(boxes)).astype("<u2")
    sections["buildingVertices"] = np.rint(np.concatenate(boxes, axis=1)).astype("<i2")
    sections["buildingIndices"] = np.tile(np.diff(indices, prepend=0), len(boxes)).astype("<i2")
    write(model.parent.parent / "landscape.bin", header, sections)
    write(model.parent.parent / "details.bin", {}, details)


if __name__ == "__main__":
    split(Path(__file__).resolve().parents[1] / "src/data/towns/geretsried.bin")
