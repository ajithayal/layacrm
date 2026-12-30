"""Read-only validation. Failure messages never include raw exceptions or responses."""

from datetime import datetime, timezone
import socket
import time
import httpx
from .server_os import match_identity, inspect_os
from .server_probe import redfish_client, discover


def validate_server(
    cfg,
    mode,
    policy,
    password,
    probe=discover,
    os_probe=inspect_os,
    controller=redfish_client,
    tcp=socket.create_connection,
    ups_probe=None,
):
    v = cfg["values"]
    report = dict(
        time=datetime.now(timezone.utc).isoformat(),
        version=cfg["version"],
        mode=mode,
        results=[],
        hardware={},
        os={},
    )

    def add(name, status, hint="", elapsed=0):
        report["results"].append(
            dict(name=name, status=status, guidance=hint, durationMs=elapsed)
        )

    def run(name, fn, hint):
        start = time.monotonic()
        try:
            result = fn()
            status = "PASS"
            hint = ""
        except (TimeoutError, httpx.TimeoutException):
            status, result = "FAIL", None
            hint = "Timed out. Check routing and the timeout."
        except httpx.HTTPStatusError as error:
            status, result = "FAIL", None
            hint = f"HTTP {error.response.status_code}. " + hint
        except Exception:
            status, result = "FAIL", None
        add(name, status, hint, round((time.monotonic() - start) * 1000))
        return result

    def device():
        rule = policy("idrac", v["idrac"], v["https"])
        with tcp((v["idrac"], int(v["https"])), timeout=min(int(v["timeout"]), 10)):
            pass
        with controller(v, password("managerPassword"), rule) as client:
            return probe(client, mode)

    def operating_system():
        rule = policy("os", v["ip"], v["port"])
        return os_probe(
            v,
            None if v["transport"] == "SSH" and v["keyRef"] else password("osPassword"),
            rule,
        )

    add("Address, port and MAC formats", "PASS")
    hw = run(
        "iDRAC TCP / TLS / Redfish",
        device,
        "Check the endpoint allowlist, certificate, login and Redfish read access.",
    )
    if hw:
        report["hardware"] = hw
    if mode == "connect":
        return report
    add(
        "System read access",
        "PASS" if hw else "FAIL",
        "" if hw else "Verify the service account.",
    )
    if mode == "authenticate":
        return report
    actions = (hw or {}).get("actions", [])
    required = {"On"} | ({"GracefulShutdown"} if v["fallback"] else set())
    add(
        "Reset capabilities",
        "PASS" if required.issubset(actions) else "FAIL",
        "" if required.issubset(actions) else "Check advertised reset actions.",
    )
    if mode == "discover":
        return report
    os = run(
        "OS authentication and discovery",
        operating_system,
        "Check OS adapter, trust, management policy and read permissions.",
    )
    report["os"] = os or {}
    serial = cfg["identity"]["serial"]
    identity = bool(
        hw
        and os
        and match_identity(serial, hw["serial"], os["serial"])
        and match_identity(serial, hw["serviceTag"], os["serial"])
    )
    add(
        "CRM / service tag / BIOS identity",
        "PASS" if identity else "FAIL",
        "" if identity else "Reconcile serials before testing power.",
    )
    permitted = bool(
        os and os["shutdown"] and v["shutdown"] and not os.get("maintenance")
    )
    add(
        "OS shutdown permission",
        "PASS" if permitted else "FAIL",
        "" if permitted else "Review the service account shutdown policy.",
    )
    add(
        "Service health",
        "PASS" if os and not os["missing"] else "FAIL",
        "" if os and not os["missing"] else "Review configured OS services.",
    )
    if mode == "permissions":
        return report
    if v["ups"] == "None":
        add("UPS", "SKIPPED", "No UPS mapped.")
    elif ups_probe:
        report["ups"] = run(
            "UPS", ups_probe, "Check UPS connection and authentication."
        )
    else:
        add("UPS", "NOT TESTED", "Install the UPS adapter.")
    add(
        "Notifications",
        "NOT TESTED",
        "Confirm delivery before authorizing live operations.",
    )
    add("Power-changing commands", "SKIPPED", "Read-only validation.")
    return report
