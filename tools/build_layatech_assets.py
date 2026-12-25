"""Build the Laya Tech asset release locally. Never overwrite the running site."""

from pathlib import Path
import os
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
# Reuse the installed sign-in, platform, external portals and non-Laya workspaces.
INSTALLED = "3047d9b"


def edit(code, before, after):
    if code.count(before) != 1:
        raise RuntimeError("Workspace entry changed. Review release mapping: " + before)
    return code.replace(before, after)


def build():
    scratch = ROOT / ".local"
    scratch.mkdir(exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix="layatech-assets-", dir=scratch))
    print(folder, flush=True)
    archive = folder / "installed.tar"
    subprocess.run(
        ["git", "archive", "--format=tar", f"--output={archive}", INSTALLED,
         "src", "public", "index.html", "package.json", "tsconfig.json", "vite.config.js"],
        cwd=ROOT, check=True,
    )
    subprocess.run(["tar", "-xf", str(archive)], cwd=folder, check=True)
    src = folder / "src"
    scoped = src / "layatech"
    shutil.copytree(ROOT / "src", scoped)
    # Only the authenticated internal workspace needs the updated Home. Avoid
    # mounting a second React root or registering another service worker.
    module = scoped / "main.tsx"
    code = module.read_text(encoding="utf-8")
    code = edit(code, "function Home({", "export default function Home({")
    start = code.index("function Application()")
    end = code.index("function ArchiveList(", start)
    module.write_text(code[:start] + code[end:], encoding="utf-8")
    main = src / "main.tsx"
    code = main.read_text(encoding="utf-8")
    code = edit(code, "function Application() {", """
import { lazy, Suspense } from 'react'
const AssetWorkspace = lazy(() => import('./layatech/main'))
const Callback = lazy(() => import('./layatech/AssetFlow').then(
  m => ({default: m.MailboxResult})
))
function WorkspaceHome(props: Parameters<typeof Home>[0]) {
  return props.data.company?.slug === 'layatech'
    ? <Suspense fallback={<div role="status">Opening LAYA CRMâ€¦</div>}>
        <AssetWorkspace {...props} />
      </Suspense>
    : <Home {...props} />
}
function Application() {""")
    code = edit(code, "<Home\n        data={data}", "<WorkspaceHome\n        data={data}")
    code = edit(code, ".render(<Application />)", """.render(
  location.pathname === '/mail/callback'
    ? <Suspense fallback={null}><Callback /></Suspense>
    : <Application />
)""")
    # Use the same self-service profile inside the existing Laya Tech partner page.
    code = edit(code, "const AssetWorkspace = lazy", """const PartnerProfile = lazy(() => import('./layatech/MyProfile').then(
  m => ({default: m.MyProfile})
))
const AssetWorkspace = lazy""")
    code = edit(code, "        ) : kind === '@profile' ? (", """        ) : kind === '@profile' && data.company?.slug === 'layatech' ? (
          <Suspense fallback={null}><PartnerProfile user={data.user} company={data.company.display} /></Suspense>
        ) : kind === '@profile' ? (""")
    main.write_text(code, encoding="utf-8")
    modules = ROOT / "node_modules"
    subprocess.run(["node", modules / "typescript/bin/tsc", "--noEmit"], cwd=folder, check=True)
    subprocess.run(["node", modules / "vite/bin/vite.js", "build"], cwd=folder,
                   env={**os.environ, "VITE_ASSET_QUEUE_COMPAT": "0"}, check=True)
    print("Verified local build:", folder / "dist")


if __name__ == "__main__":
    build()
