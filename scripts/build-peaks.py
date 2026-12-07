"""Build src/peaks.json from the Natural Earth elevation-point shapefiles in data/.

Keeps named mountains only. Each peak is [name, lon, lat, elevation m, rank]: rank is the
World file's scalerank (1 = most important); the CONUS file has no rank, so its peaks get 10
and appear last. Sorted by rank, then height, which is the order labels claim space in.

    python -m pip install pyshp
    python scripts/build-peaks.py
"""
import json
import pathlib
import shapefile

root = pathlib.Path(__file__).resolve().parent.parent
sources = [("Elev-Points-World", None), ("Elev-Points-CONUS", 10)]

peaks = []
for name, fixed_rank in sources:
    reader = shapefile.Reader(str(root / "data" / name), encoding="utf-8")
    for rec, shape in zip(reader.records(), reader.shapes()):
        r = rec.as_dict()
        label = r["name"].strip()
        # featurecla has typos ("mountaon", "mountsin") and mixed case
        if not label or not r["featurecla"].lower().startswith("mo"):
            continue
        lon, lat = shape.points[0]
        rank = fixed_rank if fixed_rank is not None else int(r["scalerank"])
        peaks.append([label, round(lon, 4), round(lat, 4), int(round(r["elevation"])), rank])

peaks.sort(key=lambda p: (p[4], -p[3]))
out = root / "src" / "peaks.json"
out.write_text(json.dumps(peaks, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"{len(peaks)} peaks -> {out.relative_to(root)} ({out.stat().st_size // 1024} KB)")
