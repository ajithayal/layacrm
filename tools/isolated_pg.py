"""Run the local tenant checks on a temporary PostgreSQL cluster on loopback."""

import os, secrets, socket, subprocess, sys, tempfile
from pathlib import Path

bin_dir = Path(os.environ.get("QA_PG_BIN", r"C:\Program Files\PostgreSQL\19\bin"))
root = Path.cwd()
with tempfile.TemporaryDirectory(prefix="laya-qa-") as folder:
    work = Path(folder)
    with socket.socket() as probe:
        # Reserve a free loopback port for the isolated cluster.
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    password = secrets.token_hex(24)
    (work / ".env").write_text("POSTGRES_PASSWORD=" + password + "\n")
    (work / "pwd").write_text(password + "\n")
    env = dict(
        os.environ,
        CRM_PRIVATE_DIR=str(work / "private"),
        QA_PG_PORT=str(port),
        QA_PASSWORD=password,
        PYTHONPATH=str(root),
    )
    data = work / "data"

    def pg(program, *args):
        subprocess.run([bin_dir / program, "-D", data, *args], check=True)

    pg(
        "initdb.exe",
        "-U",
        "laya",
        "--encoding=UTF8",
        "--locale=C",
        "--auth=scram-sha-256",
        "--pwfile",
        work / "pwd",
    )
    pg(
        "pg_ctl.exe",
        "-o",
        f"-h 127.0.0.1 -p {port}",
        "-l",
        work / "postgres.log",
        "-w",
        "start",
    )
    try:
        for phase in sys.argv[1:] or ["after", "test"]:
            if phase == "test":
                subprocess.run(
                    [sys.executable, "-m", "unittest", "-v", "backend.test_tenants"],
                    cwd=work,
                    env=env,
                    check=True,
                )
            else:
                subprocess.run(
                    [sys.executable, "-m", "tools.tenant_fixture", phase],
                    env=env,
                    check=True,
                )
    finally:
        pg("pg_ctl.exe", "-w", "stop")
