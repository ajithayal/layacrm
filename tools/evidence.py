"""Summarize the disposable demo and browser test artifacts without credentials."""

import json, statistics, time, math
from pathlib import Path
import httpx

docs = Path("docs")


def read(file):
    return json.loads((docs / file).read_text(encoding="utf8"))


def measurements():
    local = "http://127.0.0.1:8010"
    with httpx.Client(base_url=local, trust_env=False, timeout=20) as c:
        schema = c.get("/openapi.json").raise_for_status().json()
        (docs / "api-v1.json").write_text(json.dumps(schema, indent=2))
        items = []
        for route in ["/", "/api/v1/entry", "/api/v1/status"]:
            elapsed = []
            for i in range(21):
                start = time.perf_counter()
                c.get(route).raise_for_status()
                if i:
                    elapsed.append(1000 * (time.perf_counter() - start))
            items.append(
                [
                    route,
                    round(statistics.median(elapsed), 1),
                    round(sorted(elapsed)[math.ceil(0.95 * len(elapsed)) - 1], 1),
                ]
            )
    return items, len(schema["paths"])


def main():
    counts = read("role-checks.json")
    roles = read("role-pages.json")
    api = {r["role"]: r["checks"] for r in counts["checks"]}
    assert len(api) == len(roles) == 28 and all(
        r["role"] in api and not r["errors"] and len(r["widths"]) == 2 for r in roles
    )
    tests = []
    for name in ["business", "tenant-after"]:
        data = read("visual/" + name + "-audit.json")
        issues = sum(len(row["issues"]) for row in data["rows"])
        tests.append(f"{name} | {len(data['rows'])} | {issues} | {len(data['events'])}")
        assert not issues and all(
            event[1:] == [401, "/api/v1/workspace"] for event in data["events"]
        )
    text = [
        "# Role verification and demo directory",
        "",
        "Each identity uses the temporary password in the demo session file. Choose cedar or ocean. The platform administrator signs in through Platform administrator login. Internal profiles combine the existing hierarchy with access profiles. The owner uses MD access and the managing director uses CEO access. A menu entry describes navigation, not unconditional authority to perform every action.",
        "",
        "| Role | Demo account | API checks passed | Visible pages in Chrome |",
        "|---|---|---|---|",
    ]
    for role in roles:
        job = role["role"]
        email = {"Platform Super Admin": "platform", "Organization Admin": "admin"}.get(
            job, job.lower().replace(" ", "-")
        ) + "@example.org"
        pages = ", ".join(role["pages"]) or (
            "Platform console" if job == "Platform Super Admin" else job + " portal"
        )
        text.append(" | ".join([job, email, ", ".join(api[job]), pages]))
    text += [
        "",
        "All 28 sign-ins rendered at 1440 and 390 pixels. The owner sweep opened each of its sidebar pages. Customer and vendor checks submitted a request. Other identities were checked at dashboard level. Password recovery, edits, approvals, deletion, exports and direct links were sampled separately and are not proven for every identity.",
        "",
        "## Seed totals per tenant",
        "",
        "| Register | Rows |",
        "|---|---:|",
    ]
    text.extend(f"{key} | {value}" for key, value in counts["perOrganization"].items())
    text += [
        "",
        f"Total of {sum(counts['perOrganization'].values()):,} register entries, plus 9,000 attendance punches, 50 reviews and 450 mobile reports. The seed creates 50 internal staff, two external identities and a separate administrator for each organization.",
    ]
    (docs / "role-matrix.md").write_text("\n".join(text) + "\n", "utf8")
    samples, num = measurements()
    results = [
        "# Local verification measurements",
        "",
        "The responsive sweeps include expected signed-out workspace responses. Each measurement is a page state at one viewport.",
        "",
        "| Sweep | Checks | Layout findings | Expected HTTP 401 events |",
        "|---|---:|---:|---:|",
        *tests,
        "",
        "## Local HTTP timings",
        "",
        "20 sequential requests per route on a warm loopback connection, after one warm-up. These timings exclude rendering, authentication, concurrent traffic and remote networks. They establish a baseline only.",
        "",
        "| Route | Median ms | p95 ms |",
        "|---|---:|---:|",
    ]
    results.extend(" | ".join(map(str, row)) for row in samples)
    results += [
        "",
        f"The running API exposed {num} documented paths. See [OpenAPI schema](api-v1.json).",
    ]
    (docs / "measurements.md").write_text("\n".join(results) + "\n", "utf8")
    print(tests, samples, num)


if __name__ == "__main__":
    main()
