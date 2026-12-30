"""Server configuration contract shared by the wizard and validation worker."""

import re
from ipaddress import IPv4Address
from pydantic import BaseModel, ConfigDict, Field, SecretStr

STAGES = [
    "Basic Server Information",
    "iDRAC Configuration",
    "Operating System Configuration",
    "Hardware and Network Discovery",
    "UPS and Power Configuration",
    "Connection Validation",
    "Power Operation Testing",
    "Review and Activation",
]
# Stage, label, input kind / options, initial value, required for configuration.
FIELDS = {
    "group": (1, "Server group", "text", "", True),
    "role": (
        1,
        "Infrastructure role",
        ["Workload", "Gateway", "Management network"],
        "Workload",
        True,
    ),
    "idrac": (2, "iDRAC IP address", "ip", "", True),
    "https": (2, "HTTPS port", "port", "443", True),
    "managerUser": (2, "iDRAC username", "text", "", True),
    "managerPassword": (2, "iDRAC password", "password", "", True),
    "managerMac": (2, "Management MAC address", "mac", "", False),
    "version": (2, "iDRAC version", "text", "", False),
    "trust": (2, "TLS trust", ["System CA", "Customer CA"], "System CA", True),
    "timeout": (2, "Connection timeout (s)", "seconds", "10", True),
    "retries": (2, "Retries", "retry", "1", True),
    "protocol": (2, "Management protocol", ["Redfish HTTPS"], "Redfish HTTPS", True),
    "ip": (3, "Server IP address", "ip", "", True),
    "hostname": (3, "Hostname", "host", "", True),
    "mac": (3, "LAN MAC address", "mac", "", False),
    "os": (3, "Operating system", "text", "", True),
    "transport": (
        3,
        "Connection protocol",
        ["SSH", "WinRM HTTPS", "VMware vCenter", "VMware ESXi"],
        "SSH",
        True,
    ),
    "port": (3, "Connection port", "port", "22", True),
    "user": (3, "OS username", "text", "", True),
    "osPassword": (3, "OS password", "password", "", False),
    "keyRef": (3, "SSH key reference", "reference", "", False),
    "domain": (3, "Authentication domain", "host", "", False),
    "shutdown": (3, "Request graceful shutdown permission", "checkbox", False, False),
    "osTimeout": (3, "OS connection timeout (s)", "seconds", "10", True),
    "services": (
        4,
        "Health checks (comma-separated service names)",
        "names",
        "",
        False,
    ),
    "ups": (5, "UPS protocol", ["None", "SNMPv3", "NUT"], "None", True),
    "upsIp": (5, "UPS IP address", "ip", "", False),
    "upsUser": (5, "UPS username", "text", "", False),
    "upsPassword": (5, "UPS authentication password", "password", "", False),
    "privacy": (5, "SNMPv3 privacy password", "password", "", False),
    "upsName": (5, "UPS identifier", "reference", "", False),
    "pdu": (5, "PDU / outlet", "text", "", False),
    "poll": (5, "Polling interval (s)", "seconds", "30", True),
    "warning": (5, "Warning battery (%)", "percent", "40", True),
    "critical": (5, "Critical battery (%)", "percent", "20", True),
    "recover": (5, "Recovery battery (%)", "percent", "80", True),
    "warnRuntime": (5, "Warning runtime (min)", "seconds", "20", True),
    "runtime": (5, "Critical runtime (min)", "seconds", "10", True),
    "stable": (5, "Stable power delay (s)", "seconds", "300", True),
    "start": (5, "Startup timeout (s)", "seconds", "600", True),
    "stop": (5, "Shutdown timeout (s)", "seconds", "300", True),
    "dependencies": (5, "Depends on server asset IDs", "assets", "", False),
    "fallback": (5, "Allow Redfish graceful fallback", "checkbox", False, False),
    "wol": (5, "Allow Wake-on-LAN", "checkbox", False, False),
    "maintenance": (5, "Maintenance mode", "checkbox", False, False),
    "recovery": (5, "Request automatic recovery", "checkbox", False, False),
}
LIMITS = {
    "seconds": (1, 86400),
    "percent": (1, 100),
    "port": (1, 65535),
    "retry": (0, 5),
}
SECRETS = {k for k, f in FIELDS.items() if f[2] == "password"}


class Draft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int = Field(ge=0)
    stage: int = Field(ge=1, le=8)
    values: dict[str, str | bool]
    secrets: dict[str, SecretStr] = Field(default_factory=dict)
    finish: bool = False


def defaults():
    return {k: f[3] for k, f in FIELDS.items() if k not in SECRETS}


def validate(values, saved, complete=False):
    errors = {}
    for key, (_, label, kind, _, required) in FIELDS.items():
        v = values.get(key, "")
        if kind == "password":
            if complete and required and key not in saved:
                errors[key] = "Credential required."
            continue
        if kind == "checkbox":
            if type(v) is not bool:
                errors[key] = "Choose yes or no."
            continue
        if not v and isinstance(v, str):
            if complete and required:
                errors[key] = "Required."
            continue
        ok = isinstance(v, str) and len(v) <= 200 and v.isprintable() and v == v.strip()
        if ok and isinstance(kind, list):
            ok = v in kind
        elif ok and kind in LIMITS:
            lo, hi = LIMITS[kind]
            ok = bool(re.fullmatch("[0-9]{1,5}", v)) and lo <= int(v) <= hi
        elif ok and kind == "ip":
            try:
                ip = IPv4Address(v)
                ok = not (
                    ip.is_multicast
                    or ip.is_loopback
                    or ip.is_unspecified
                    or ip.is_link_local
                    or ip.is_reserved
                )
            except ValueError:
                ok = False
        elif ok and kind == "mac":
            ok = bool(
                re.fullmatch(r"(?i)[0-9a-f]{2}([:-])[0-9a-f]{2}(\1[0-9a-f]{2}){4}", v)
            )
        elif ok and kind in ("host", "reference", "names"):
            ok = all(
                re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*", x.strip())
                for x in (v.split(",") if kind == "names" else [v])
            )
        elif ok and kind == "assets":
            ok = bool(re.fullmatch(r"[1-9]\d{0,8}(,[1-9]\d{0,8})*", v))
        if not ok:
            errors[key] = "Invalid " + label.lower() + "."
    if complete and not errors:
        if values["idrac"] == values["ip"]:
            errors["ip"] = "Use a separate OS address."
        if "osPassword" not in saved and not (
            values["transport"] == "SSH" and values["keyRef"]
        ):
            errors["osPassword"] = "Provide an OS credential."
        if values["wol"] and not values["mac"]:
            errors["mac"] = "Wake-on-LAN needs the LAN MAC."
        if values["ups"] != "None":
            for k in ("upsIp", "upsUser", "upsName", "upsPassword", "privacy"):
                if k == "privacy" and values["ups"] != "SNMPv3":
                    continue
                if k not in saved if k in SECRETS else not values[k]:
                    errors[k] = "Required for this UPS."
        if (
            not int(values["critical"])
            < int(values["warning"])
            < int(values["recover"])
        ):
            errors["critical"] = "Use critical < warning < recovery."
        if int(values["runtime"]) >= int(values["warnRuntime"]):
            errors["runtime"] = "Critical runtime must be below warning."
    return errors


def retained(old, values):
    """Never forward an old credential to an edited destination or principal."""
    scopes = {
        "managerPassword": ("idrac", "https", "managerUser", "trust"),
        "osPassword": ("ip", "port", "user", "domain", "transport", "keyRef"),
        "upsPassword": ("ups", "upsIp", "upsUser", "upsName"),
        "privacy": ("ups", "upsIp", "upsUser", "upsName"),
    }
    return {
        k for k in old["saved"] if all(old["values"][f] == values[f] for f in scopes[k])
    }


def dependencies(rid, values, lookup):
    visited, active, sequence = set(), set(), []

    def visit(node, cfg):
        if node in active or len(active) > 50 or len(visited) > 200:
            raise ValueError("Invalid dependency graph")
        if node in visited:
            return
        active.add(node)
        for peer in filter(None, cfg["dependencies"].split(",")):
            visit(int(peer), lookup(int(peer)))
        active.remove(node)
        visited.add(node)
        if cfg["role"] == "Workload":
            sequence.append(node)

    visit(rid, values)
    return sequence


def plan(cfg, power):
    if (
        cfg["role"] != "Workload"
        or cfg["maintenance"]
        or not cfg["shutdown"]
        or power != "On"
    ):
        raise ValueError("Workload must be on, authorized and outside maintenance mode")
    return [
        "Notify affected users",
        "Graceful OS shutdown",
        f"Verify Off within {cfg['stop']} s",
        "Approved Redfish startup",
        f"Verify On within {cfg['start']} s",
        "Check OS and services",
    ]


def simulate_cycle(cfg, observations):
    """Evaluate a supplied timeline without dispatching any actuator commands."""
    sequence = plan(cfg, observations["power"])
    for key, timeout in (("offAfter", "stop"), ("onAfter", "start")):
        if observations.get(key) is None or not 0 <= observations[key] <= int(
            cfg[timeout]
        ):
            raise TimeoutError(timeout + " timeout")
    if not observations["healthy"]:
        raise ValueError("Application health failed")
    return sequence
