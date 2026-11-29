"""Packs pokemon_auto_chess/ into pokemon_auto_chess.apworld (a zip Archipelago loads from custom_worlds/)."""

import zipfile
from pathlib import Path

HERE = Path(__file__).parent
WORLD = HERE / "pokemon_auto_chess"
OUT = HERE / "pokemon_auto_chess.apworld"

with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as zf:
    for path in sorted(WORLD.rglob("*")):
        if path.is_file() and "__pycache__" not in path.parts:
            zf.write(path, path.relative_to(HERE).as_posix())
print(f"Wrote {OUT}")
