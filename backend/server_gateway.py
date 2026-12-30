"""Offline, simulation-only gateway. No power command transport is installed."""

import os
import sqlite3
import time
import json
from pathlib import Path
from datetime import datetime
from cryptography.fernet import Fernet
from .server_ups import poll, transition
from .server_probe import approved


class Gateway:
    def __init__(self, path, key):
        self.box = Fernet(key)
        self.db = sqlite3.connect(path)
        self.db.executescript("""
        create table if not exists rules (id text primary key, payload blob not null);
        create table if not exists events (id text primary key, payload blob not null);
        """)

    def seal(self, item):
        return self.box.encrypt(json.dumps(item).encode())

    def read(self, blob):
        return json.loads(self.box.decrypt(blob))

    def cache(self, job):
        if (
            job["state"] != "Approved"
            or job["role"] != "Workload"
            or job["mode"] != "simulate"
        ):
            raise ValueError("Only approved workload simulations")
        if job["version"] != job["validatedVersion"] or not job["serial"]:
            raise ValueError("Invalid identity or revision")
        with self.db:
            self.db.execute(
                "insert into rules values(?,?)", (job["id"], self.seal(job))
            )

    def emit(self, ident, info):
        self.db.execute(
            "insert or ignore into events values(?,?)", (ident, self.seal(info))
        )

    def tick(self, now, monitor=poll):
        for key, blob in self.db.execute("select id,payload from rules").fetchall():
            j = self.read(blob)
            if (
                j["state"] != "Approved"
                or j["mode"] != "simulate"
                or now >= j["expires"]
            ):
                continue
            with self.db:
                for stamp in j["slots"]:
                    due = datetime.fromisoformat(stamp).timestamp()
                    if due <= now < due + 60:
                        self.emit(
                            key + "/" + stamp,
                            dict(
                                kind="simulation",
                                action=j["action"],
                                at=stamp,
                                server=j["rid"],
                            ),
                        )
                cfg = j["values"]
                if cfg["ups"] == "None" or j.get("next", 0) > now:
                    continue
                try:

                    def rule(channel, host, port):
                        return approved(j["tenant"], j["rid"], channel, host, port)

                    sample = monitor(cfg, rule, lambda k: j["credentials"][k])
                except Exception:
                    sample = None
                state, event = transition(cfg, j.get("previous", {}), sample, now)
                if event:
                    self.emit(
                        key + "/ups/" + str(now),
                        dict(kind=event, at=now, server=j["rid"]),
                    )
                j.update(previous=state, next=now + int(cfg["poll"]))
                self.db.execute(
                    "update rules set payload=? where id=?", (self.seal(j), key)
                )

    def history(self):
        return [
            self.read(row[0])
            for row in self.db.execute("select payload from events order by rowid")
        ]


def main():
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--import-file", type=Path, help="Locally authorized encrypted simulation file"
    )
    parser.add_argument("--history", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    root = Path(os.environ.get("LAYA_GATEWAY_DIR", "/var/lib/laya-gateway"))
    key = (
        Path(os.environ.get("LAYA_GATEWAY_KEY", "/etc/laya-gateway/key"))
        .read_bytes()
        .strip()
    )
    worker = Gateway(root / "gateway.sqlite", key)
    if args.import_file:
        worker.cache(worker.read(args.import_file.read_bytes()))
    elif args.history:
        print(json.dumps(worker.history()))
    else:
        while True:
            worker.tick(int(time.time()))
            time.sleep(5)


if __name__ == "__main__":
    main()
