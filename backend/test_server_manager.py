import unittest
from .server_config import FIELDS, SECRETS, STAGES, defaults, validate


class WizardTests(unittest.TestCase):
    def test_draft(self):
        self.assertEqual(len(STAGES), 8)
        self.assertFalse(defaults().keys() & SECRETS)
        self.assertEqual(validate(defaults(), []), {})
        self.assertFalse(defaults()["recovery"])
        self.assertIn("idrac", validate(defaults(), [], True))

    def test_invalid(self):
        bad = dict(
            port="65536", ip="localhost", mac="123", idrac="127.0.0.1", retries="-1"
        )
        self.assertEqual(set(validate(dict(defaults(), **bad), [])), set(bad))

    def test_complete(self):
        cfg = dict(
            defaults(),
            group="Storage",
            idrac="10.0.0.1",
            ip="10.0.0.2",
            managerUser="monitor",
            user="metrics",
            hostname="test",
            os="Linux",
        )
        self.assertFalse(validate(cfg, SECRETS, True))
        cfg.update(critical="50", wol=True)
        self.assertEqual(set(validate(cfg, SECRETS, True)), {"critical", "mac"})


import httpx
from .server_probe import discover, approved


class RedfishTests(unittest.TestCase):
    def test_dynamic_ids(self):
        root = "/redfish/v1/"
        data = {root: {"RedfishVersion": "1.9"}}
        for key in ["Systems", "Chassis", "Managers"]:
            url = root + key
            data[root][key] = {"@odata.id": url}
            data[url] = {"Members": [{"@odata.id": url + "/test.32"}]}
            data[url + "/test.32"] = {"Id": "test.32"}
        data[root + "Systems/test.32"].update(
            SerialNumber="DEMO",
            Actions={
                "#ComputerSystem.Reset": {"ResetType@Redfish.AllowableValues": ["On"]}
            },
        )

        def handler(request):
            self.assertEqual(request.method, "GET")
            return httpx.Response(200, json=data[request.url.path])

        with httpx.Client(
            base_url="https://example.invalid", transport=httpx.MockTransport(handler)
        ) as c:
            result = discover(c)
            self.assertEqual(result["actions"], ["On"])
            self.assertEqual(result["managers"], ["test.32"])
            data[root]["Systems"]["@odata.id"] = "https://wrong.invalid/"
            with self.assertRaises(ValueError):
                discover(c)

    def test_unapproved(self):
        with self.assertRaises(PermissionError):
            approved("demo", 123, "idrac", "192.0.2.3", 443)

    def test_auth(self):
        with httpx.Client(
            base_url="https://example.invalid",
            transport=httpx.MockTransport(lambda r: httpx.Response(401)),
        ) as c:
            with self.assertRaises(httpx.HTTPStatusError):
                discover(c)


from .server_os import match_identity, summary


class OSTests(unittest.TestCase):
    def test_serial(self):
        self.assertTrue(match_identity("AB1", "ab1", " AB1 "))
        self.assertFalse(match_identity("AB1", "AB2", "AB1"))
        self.assertFalse(match_identity(None, None, None))

    def test_service(self):
        example = dict(
            serial="AB1",
            hostname="test",
            cpu=50,
            ram=10,
            disk=10,
            users=0,
            services=["db"],
        )
        data = summary(example, ["web", "db"])
        self.assertEqual(data["missing"], ["web"])
        self.assertFalse(data["shutdown"])


from .server_config import retained, Draft


class CredentialTests(unittest.TestCase):
    def test_binding(self):
        old = dict(values=defaults(), saved=["managerPassword", "osPassword"])
        self.assertEqual(
            retained(old, dict(defaults(), ip="10.0.0.2")), {"managerPassword"}
        )
        self.assertEqual(
            retained(old, dict(defaults(), managerUser="new")), {"osPassword"}
        )
        request = Draft(
            version=0, values={}, stage=1, secrets={"osPassword": "synthetic-secret"}
        )
        self.assertNotIn("synthetic-secret", request.model_dump_json())


from .server_config import dependencies, plan


class PowerTests(unittest.TestCase):
    def test_graph(self):
        peers = {
            2: dict(defaults(), dependencies="3"),
            3: dict(defaults(), role="Gateway"),
        }
        root = dict(defaults(), dependencies="2")
        self.assertEqual(dependencies(1, root, peers.get), [2, 1])
        peers[2]["dependencies"] = "1"
        with self.assertRaises(ValueError):
            dependencies(1, root, peers.get)

    def test_no_force(self):
        cfg = dict(defaults(), shutdown=True)
        self.assertNotIn("force", str(plan(cfg, "On")).lower())
        for role in ["Gateway", "Management network"]:
            with self.assertRaises(ValueError):
                plan(dict(cfg, role=role), "On")


from contextlib import nullcontext
from .server_validation import validate_server


def simulate(fail=None, serial="DEMO", permission=True):
    def test(*args):
        if fail:
            raise fail
        return nullcontext()

    return validate_server(
        dict(
            values=dict(defaults(), shutdown=True),
            identity={"serial": "DEMO"},
            version=1,
        ),
        "all",
        lambda *args: {},
        lambda k: "synthetic",
        lambda c, m: dict(serial="DEMO", serviceTag="DEMO", actions=["On"], power="On"),
        lambda *args: dict(serial=serial, shutdown=permission, missing=[]),
        test,
        lambda *args, **kw: nullcontext(),
    )


class EngineTests(unittest.TestCase):
    def test_synthetic(self):
        self.assertNotIn("FAIL", str(simulate()))
        self.assertIn("FAIL", str(simulate(serial="OTHER")))
        self.assertIn("FAIL", str(simulate(permission=False)))

    def test_network(self):
        result = simulate(fail=TimeoutError("synthetic-secret"))
        self.assertIn("Timed out", str(result))
        self.assertNotIn("synthetic-secret", str(result))


from types import SimpleNamespace as NS
from .server_os import vmware_summary


class VMwareTests(unittest.TestCase):
    def test_host(self):
        hw = NS(
            serialNumber="DEMO", cpuMhz=1000, numCpuCores=4, memorySize=8192 * 1048576
        )
        stats = NS(overallCpuUsage=2000, overallMemoryUsage=1024)
        host = NS(
            name="esx.test",
            hardware=NS(systemInfo=hw),
            summary=NS(hardware=hw, quickStats=stats),
            datastore=[
                NS(name="DS", summary=NS(accessible=True, capacity=100, freeSpace=25))
            ],
            runtime=NS(inMaintenanceMode=False, connectionState="connected"),
            vm=[NS(name="QA", runtime=NS(powerState="poweredOn"))],
        )
        data = vmware_summary(host, False)
        self.assertEqual(
            (data["cpu"], data["disk"], data["guests"][0]["power"]),
            (50, 75, "poweredOn"),
        )
        self.assertFalse(data["shutdown"])


from .server_ups import sample, transition


class UPSTests(unittest.TestCase):
    def test_outage(self):
        cfg = defaults()
        critical = sample("battery", 120, 90)
        stable = sample("online", 7200, 90)
        state, event = transition(cfg, {}, critical, 1)
        self.assertEqual(event, "critical")
        self.assertIsNone(transition(cfg, state, critical, 5)[1])
        state, _ = transition(cfg, state, stable, 10)
        state, event = transition(cfg, state, None, 300)
        self.assertEqual(event, "communication failure")
        self.assertIsNone(transition(cfg, state, None, 305)[1])
        state, event = transition(cfg, state, stable, 311)
        self.assertIsNone(event)
        self.assertEqual(transition(cfg, state, stable, 612)[1], "power restored")


from .server_schedule import Schedule, occurrences
from datetime import datetime, timezone


class ScheduleTests(unittest.TestCase):
    def test_calendar(self):
        now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        for frequency, count in [
            ("Once", 1),
            ("Weekly", 2),
            ("Monthly", 1),
            ("Daily", 9),
            ("Cron", 2),
        ]:
            s = Schedule(
                version=1,
                action="Startup",
                frequency=frequency,
                start="2026-02-01T08:00:00Z",
                end="2026-02-11T08:00:00Z",
                targets=[1],
                holidays=["2026-02-03"],
                cron="0 8 * * 0",
            )
            if frequency == "Cron":
                try:
                    import croniter
                except ImportError:
                    continue
            self.assertEqual(len(occurrences(s, now)), count)


from .server_gateway import Gateway
from cryptography.fernet import Fernet
from tempfile import TemporaryDirectory
from pathlib import Path


class GatewayTests(unittest.TestCase):
    def test_offline_restart(self):
        with TemporaryDirectory() as tmp:
            key = Fernet.generate_key()
            db = Path(tmp) / "gw.db"
            w = Gateway(db, key)
            job = dict(
                id="abc",
                role="Workload",
                state="Approved",
                mode="simulate",
                expires=1000,
                action="Restart",
                rid=2,
                version=3,
                validatedVersion=3,
                serial="SERVER",
                values=dict(defaults(), ups="SNMPv3"),
                slots=["1970-01-01T00:01:00Z"],
                credentials={"upsPassword": "test-only-secret"},
            )
            w.cache(job)

            def offline(*args):
                raise TimeoutError()

            w.tick(60, offline)
            w.db.close()
            self.assertNotIn(b"test-only-secret", db.read_bytes())
            w = Gateway(db, key)
            w.tick(91, offline)
            self.assertEqual(
                [e["kind"] for e in w.history()],
                ["simulation", "communication failure"],
            )
            with self.assertRaises(ValueError):
                w.cache(dict(job, role="Gateway"))
            w.db.close()


from .server_config import simulate_cycle


class CycleTests(unittest.TestCase):
    def test_timeouts(self):
        cfg = dict(defaults(), shutdown=True)
        sample = dict(power="On", offAfter=120, onAfter=180, healthy=True)
        self.assertTrue(simulate_cycle(cfg, sample))
        for key in ["offAfter", "onAfter"]:
            with self.assertRaises(TimeoutError):
                simulate_cycle(cfg, {**sample, key: 1000})
        with self.assertRaises(ValueError):
            simulate_cycle(cfg, dict(sample, healthy=False))
