"""Read-only adapters. Only fixed, operator-approved endpoints are reachable."""

import re
import ssl
import json
import os
from ipaddress import ip_address, ip_network
import httpx


def approved(tenant, rid, channel, host, port):
    # The operator, not the configuration form, decides where a credential may go.
    targets = json.loads(os.environ.get("LAYA_SERVER_TARGETS") or "{}")
    policy = targets.get(f"{tenant}/{rid}/{channel}", {})
    if policy.get("endpoint") != f"{host}:{port}" or not any(
        ip_address(host) in ip_network(net) for net in policy.get("networks", [])
    ):
        raise PermissionError("Endpoint outside management policy")
    return policy


def redfish_client(cfg, password, policy):
    ca = policy.get("ca") if cfg["trust"] == "Customer CA" else None
    if cfg["trust"] == "Customer CA" and not ca:
        raise PermissionError("Customer CA missing")
    ctx = ssl.create_default_context(cafile=ca)
    return httpx.Client(
        base_url=f"https://{cfg['idrac']}:{cfg['https']}",
        auth=(cfg["managerUser"], password),
        follow_redirects=False,
        transport=httpx.HTTPTransport(verify=ctx, retries=int(cfg["retries"])),
        trust_env=False,
        timeout=min(20, int(cfg["timeout"])),
    )


def discover(client, mode="discover"):
    budget = 96

    def get(path, optional=False):
        nonlocal budget
        budget -= 1
        if (
            budget < 0
            or not re.fullmatch(r"/redfish/v1/[A-Za-z0-9_./:-]*", path)
            or ".." in path
        ):
            raise ValueError("Invalid Redfish resource")
        with client.stream("GET", path) as response:
            if optional and response.status_code == 404:
                return {}
            response.raise_for_status()
            data = bytearray()
            for chunk in response.iter_bytes():
                if len(data) + len(chunk) > 1048576:
                    raise ValueError("Resource too large")
                data.extend(chunk)
            return json.loads(data)

    def link(obj, key):
        return (obj.get(key) or {}).get("@odata.id")

    def members(path):
        data = get(path)
        if data.get("Members@odata.nextLink") or len(data["Members"]) > 32:
            raise ValueError("Collection exceeds discovery limits")
        return [get(item["@odata.id"]) for item in data["Members"]]

    root = get("/redfish/v1/")
    if mode == "connect":
        return {"version": root["RedfishVersion"]}
    systems = members(link(root, "Systems"))
    if len(systems) != 1:
        raise ValueError("Ambiguous system")
    system = systems[0]
    if mode == "authenticate":
        return {"id": system["Id"]}
    managers = members(link(root, "Managers"))
    chassis = members(link(root, "Chassis"))
    reset = system.get("Actions", {}).get("#ComputerSystem.Reset", {})
    actions = reset.get("ResetType@Redfish.AllowableValues", [])
    if not actions and reset.get("@Redfish.ActionInfo"):
        info = get(reset["@Redfish.ActionInfo"])
        actions = next(
            (
                p.get("AllowableValues", [])
                for p in info["Parameters"]
                if p.get("Name") == "ResetType"
            ),
            [],
        )
    result = dict(
        system=system["Id"],
        managers=[m["Id"] for m in managers],
        chassis=[c["Id"] for c in chassis],
        firmware=[m.get("FirmwareVersion") for m in managers],
        serial=system.get("SerialNumber"),
        serviceTag=(
            ((system.get("Oem") or {}).get("Dell") or {})
            .get("DellSystem", {})
            .get("ServiceTag")
            or system.get("SerialNumber")
        ),
        model=system.get("Model"),
        cpu=system.get("ProcessorSummary"),
        memory=system.get("MemorySummary"),
        health=system.get("Status", {}).get("Health"),
        power=system.get("PowerState"),
        actions=actions,
        storage=[],
        raid=[],
        psu=[],
        fans=[],
        temperatures=[],
    )
    if link(system, "Storage"):
        for unit in members(link(system, "Storage")):
            result["storage"].append(
                dict(id=unit["Id"], drives=len(unit.get("Drives", [])))
            )
            if link(unit, "Volumes"):
                result["raid"].extend(
                    v.get("RAIDType") for v in members(link(unit, "Volumes"))
                )
    for item in chassis:
        for key, fields in (
            ("Thermal", (("Fans", "fans"), ("Temperatures", "temperatures"))),
            ("Power", (("PowerSupplies", "psu"),)),
        ):
            if link(item, key):
                values = get(link(item, key), optional=True)
                for meter in values.get("PowerControl") or []:
                    watts = meter.get("PowerConsumedWatts")
                    if type(watts) in (float, int) and watts >= 0:
                        result.setdefault("watts", watts)
                for field, dest in fields:
                    result[dest].extend(
                        {
                            k: x[k]
                            for k in (
                                "Name",
                                "Reading",
                                "ReadingCelsius",
                                "PowerCapacityWatts",
                                "Status",
                            )
                            if k in x
                        }
                        for x in values.get(field, [])
                    )
    return result
