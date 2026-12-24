"""Build the Laya Tech detail-only release without deploying other pending UI work."""

import os
import shutil
import subprocess
from pathlib import Path
from tempfile import mkdtemp

ROOT = Path(__file__).resolve().parents[1]
# This revision reproduces the installed port-80 inventory and shell byte for byte.
BASE = "3047d9b"


def build():
    scratch = ROOT / ".local"
    scratch.mkdir(exist_ok=True)
    folder = Path(mkdtemp(prefix="view-build-", dir=scratch))
    print(folder, flush=True)
    archive = folder / "base.tar"
    subprocess.run(
        ["git", "archive", "--format=tar", f"--output={archive}", BASE,
         "src", "public", "index.html", "package.json", "tsconfig.json", "vite.config.js"],
        cwd=ROOT, check=True,
    )
    subprocess.run(["tar", "-xf", str(archive)], cwd=folder, check=True)
    src = folder / "src"
    (src / "AssetPage.tsx").rename(src / "OriginalAssetPage.tsx")
    for name in ("AssetPage.tsx", "AssetView.tsx", "assetView.css"):
        shutil.copyfile(ROOT / "src" / name, src / name)
    # Keep all old routes and use the original add, update and sticker flows.
    # The server supplies the authenticated company, independent of the login URL.
    (src / "AssetEntry.tsx").write_text(
        """import type { ComponentProps } from 'react'
import { AssetPage as Original } from './OriginalAssetPage'
import { AssetPage as Detail } from './AssetPage'

export function AssetPage(props: ComponentProps<typeof Original>) {
  const showDetail = props.data.company?.slug === 'layatech' &&
    props.item && !props.startEditing && !props.center && !props.resume
  return showDetail ? <Detail {...props} /> : <Original {...props} />
}
""", encoding="utf-8")
    main = src / "main.tsx"
    code = main.read_text(encoding="utf-8")
    entry = "import { AssetPage } from './AssetPage'"
    if code.count(entry) != 1:
        raise RuntimeError("Review the installed asset entry before building")
    main.write_text(code.replace(entry, entry.replace("./AssetPage", "./AssetEntry")),
                    encoding="utf-8")
    modules = ROOT / "node_modules"
    subprocess.run(["node", modules / "typescript/bin/tsc", "--noEmit"], cwd=folder, check=True)
    subprocess.run(["node", modules / "vite/bin/vite.js", "build"], cwd=folder,
                   env={**os.environ, "VITE_ASSET_QUEUE_COMPAT": "1"}, check=True)
    print("Local build only:", folder / "dist")


if __name__ == "__main__":
    build()
