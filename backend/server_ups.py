"""Read-only UPS-MIB and TLS-required NUT inventory."""

import asyncio
import socket
import ssl
import shlex


async def snmp(cfg, password):
    from pysnmp.hlapi.v3arch.asyncio import (
        SnmpEngine,
        UsmUserData,
        UdpTransportTarget,
        ContextData,
        ObjectType,
        ObjectIdentity,
        get_cmd,
        usmHMAC192SHA256AuthProtocol,
        usmAesCfb128Protocol,
    )

    engine = SnmpEngine()
    try:
        auth = UsmUserData(
            cfg["upsUser"],
            password("upsPassword"),
            password("privacy"),
            authProtocol=usmHMAC192SHA256AuthProtocol,
            privProtocol=usmAesCfb128Protocol,
        )
        target = await UdpTransportTarget.create(
            (cfg["upsIp"], 161), timeout=3, retries=1
        )
        oids = (
            "1.3.6.1.2.1.33.1.4.1.0",
            "1.3.6.1.2.1.33.1.2.3.0",
            "1.3.6.1.2.1.33.1.2.4.0",
        )
        error, status, _, pairs = await get_cmd(
            engine,
            auth,
            target,
            ContextData(),
            *(ObjectType(ObjectIdentity(oid)) for oid in oids),
            lookupMib=False
        )
        if error or status:
            raise ConnectionError("UPS communication failed")
        source, minutes, percent = [int(pair[1]) for pair in pairs]
        return sample({3: "online", 5: "battery"}.get(source), minutes * 60, percent)
    finally:
        engine.close_dispatcher()


def nut(cfg, password, policy):
    def send(sock, line):
        if any(x in line for x in "\r\n"):
            raise ValueError("Invalid NUT input")
        sock.sendall((line + "\n").encode())
        reply = bytearray()
        while len(reply) < 4096:
            part = sock.recv(1)
            if not part:
                break
            if part == b"\n":
                return shlex.split(reply.decode())
            reply.extend(part)
        raise ConnectionError("NUT response incomplete")

    ctx = ssl.create_default_context(cafile=policy.get("ca"))
    with socket.create_connection((cfg["upsIp"], 3493), timeout=5) as sock:
        if send(sock, "STARTTLS") != ["OK", "STARTTLS"]:
            raise ConnectionError("TLS required")
        with ctx.wrap_socket(sock, server_hostname=cfg["upsIp"]) as tls:
            for key, value in [
                ("USERNAME", cfg["upsUser"]),
                ("PASSWORD", password("upsPassword")),
            ]:
                if (
                    not value
                    or any(c.isspace() for c in value)
                    or send(tls, key + " " + value) != ["OK"]
                ):
                    raise PermissionError("NUT authentication failed")

            def get(name):
                reply = send(tls, "GET VAR " + cfg["upsName"] + " " + name)
                if reply[:3] != ["VAR", cfg["upsName"], name] or len(reply) != 4:
                    raise ValueError("Missing UPS value")
                return reply[-1]

            flags = get("ups.status").split()
            source = "battery" if "OB" in flags else "online" if "OL" in flags else None
            return sample(
                source, int(get("battery.runtime")), float(get("battery.charge"))
            )


def sample(source, seconds, percent):
    if source not in ("online", "battery") or not (
        0 <= percent <= 100 and seconds >= 0
    ):
        raise ValueError("Untrusted UPS telemetry")
    return dict(source=source, seconds=seconds, percent=percent)


def poll(cfg, policy, password):
    is_snmp = cfg["ups"] == "SNMPv3"
    rule = policy("ups", cfg["upsIp"], 161 if is_snmp else 3493)
    return asyncio.run(snmp(cfg, password)) if is_snmp else nut(cfg, password, rule)


def transition(cfg, previous, telemetry, now):
    """Produce one intent on a threshold transition. Never actuate from telemetry."""
    state = dict(previous)
    if not telemetry:
        state.pop("stableSince", None)
        state["lost"] = True
        return state, None if previous.get("lost") else "communication failure"
    state["lost"] = False
    charge = telemetry["percent"]
    if telemetry["source"] == "battery":
        state.pop("stableSince", None)
        for name, battery, minutes in [
            ("critical", "critical", "runtime"),
            ("warning", "warning", "warnRuntime"),
        ]:
            if telemetry["seconds"] <= int(cfg[minutes]) * 60 or charge <= int(
                cfg[battery]
            ):
                if state.get("critical") or state.get(name):
                    return state, None
                state[name] = True
                return state, name
        return state, None
    if charge < int(cfg["recover"]):
        state.pop("stableSince", None)
        return state, None
    if now - state.setdefault("stableSince", now) >= int(cfg["stable"]):
        if state.get("critical") or state.get("warning"):
            return {}, (
                "recovery review"
                if cfg["recovery"] and state.get("critical")
                else "power restored"
            )
    return state, None
