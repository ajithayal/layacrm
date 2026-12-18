"""Run a local deployment and restore drill without access to the application volume."""

import os, secrets, subprocess, time, uuid
from urllib.request import urlopen
import json


def run():
    token = "laya-check-" + uuid.uuid4().hex[:10]
    env = dict(
        os.environ,
        POSTGRES_PASSWORD=secrets.token_hex(30),
        CRM_TENANCY="1",
        CRM_BOOTSTRAP=secrets.token_urlsafe(30),
    )
    db = token + "-pg"
    web = token + "-api"
    env["DATABASE_URL"] = (
        "postgresql+pg8000://postgres:"
        + env["POSTGRES_PASSWORD"]
        + "@"
        + db
        + ":5432/postgres"
    )

    def docker(*args, body=None):
        return subprocess.run(
            ["docker", *args],
            capture_output=True,
            env=env,
            check=True,
            input=body,
            timeout=180,
        ).stdout

    def sql(database, query):
        return (
            docker(
                "exec",
                db,
                "psql",
                "-U",
                "postgres",
                "-d",
                database,
                "-At",
                "-v",
                "ON_ERROR_STOP=1",
                "-c",
                query,
            )
            .decode()
            .strip()
        )

    def ready(check):
        for i in range(60):
            try:
                if check():
                    return
            except (OSError, subprocess.CalledProcessError):
                pass
            time.sleep(1)
        raise RuntimeError("Service failed readiness")

    docker("network", "create", token)
    created = []
    try:
        docker(
            "run",
            "-d",
            "--name",
            db,
            "--network",
            token,
            "-e",
            "POSTGRES_PASSWORD",
            "postgres:16-alpine",
        )
        created.append(db)
        ready(
            lambda: docker(
                "exec", db, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"
            )
        )
        docker(
            "run",
            "-d",
            "--name",
            web,
            "--network",
            token,
            "-e",
            "DATABASE_URL",
            "-e",
            "CRM_TENANCY",
            "-e",
            "CRM_BOOTSTRAP",
            "-p",
            "127.0.0.1::8010",
            "layacrm:acceptance",
        )
        created.append(web)
        url = "http://" + docker("port", web, "8010/tcp").decode().strip()

        def get(path):
            with urlopen(url + path, timeout=4) as r:
                return r.read()

        ready(lambda: json.loads(get("/api/v1/entry"))["bootstrap"])
        assert b'id="root"' in get("/") and get("/manifest.webmanifest")
        assert sql("postgres", "select count(*) from laya_control.migrations") == "9"
        print("PASS local Docker API and client startup on PostgreSQL 16", flush=True)
        sql(
            "postgres",
            "insert into laya_control.events(event) values ('local restore marker')",
        )
        backup = docker(
            "exec", db, "pg_dump", "-U", "postgres", "-Fc", "--no-owner", "postgres"
        )
        sql("postgres", "create database verification")
        docker(
            "exec",
            "-i",
            db,
            "pg_restore",
            "-U",
            "postgres",
            "--no-owner",
            "--exit-on-error",
            "-d",
            "verification",
            body=backup,
        )
        assert (
            sql(
                "verification",
                "select count(*) from laya_control.events where event='local restore marker'",
            )
            == "1"
        )
        assert sql("verification", "select count(*) from laya_control.plans") == "7"
        assert sql(
            "verification",
            "select count(*) from pg_policies where schemaname='laya_shared'",
        ) == sql(
            "postgres",
            "select count(*) from pg_policies where schemaname='laya_shared'",
        )
        print(
            "PASS isolated pg_restore, application plans, marker and policy count",
            flush=True,
        )
    finally:
        for name in reversed(created):
            docker("rm", "-f", "-v", name)
        docker("network", "rm", token)


if __name__ == "__main__":
    run()
