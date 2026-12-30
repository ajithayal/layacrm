"""Fixed read-only inventory probes. No user-supplied shell commands."""

import json
import ssl

# Only aggregate user counts are returned. No personal session details.
LINUX = r"""python3 - <<'PY'
import os,json,subprocess,shutil,time,socket
def read(path):
    with open(path) as f:return f.read().strip()
def cpu():
    a=list(map(int,read('/proc/stat').splitlines()[0].split()[1:9]))
    return sum(a),a[3]+a[4]
a,b=cpu()
time.sleep(.25)
c,d=cpu()
m={r.split(':')[0]:int(r.split()[1]) for r in read('/proc/meminfo').splitlines() if r.startswith(('MemTotal:','MemAvailable:'))}
disk=shutil.disk_usage('/')
services=subprocess.check_output(['systemctl','list-units','--type=service','--state=running','--no-legend','--no-pager'],text=True)
print(json.dumps(dict(serial=read('/sys/class/dmi/id/product_serial'),hostname=socket.gethostname(),
    cpu=round(100*(1-(d-b)/max(c-a,1)),1),ram=round(100*(1-m['MemAvailable']/m['MemTotal']),1),
    disk=round(100*disk.used/disk.total,1),users=len(subprocess.check_output(['who']).splitlines()),
    services=[x.split()[0].removesuffix('.service') for x in services.splitlines() if x.strip()],
    shutdown=bool(shutil.which('sudo')) and subprocess.call(['sudo','-n','-l','/usr/bin/systemctl','poweroff'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)==0)))
PY"""
WINDOWS = r"""
$ErrorActionPreference='Stop'
$o=Get-CimInstance Win32_OperatingSystem
$d=Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$env:SystemDrive'"
@{serial=(Get-CimInstance Win32_BIOS).SerialNumber;hostname=$env:COMPUTERNAME
cpu=(Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
ram=100*(1-$o.FreePhysicalMemory/$o.TotalVisibleMemorySize)
disk=100*(1-$d.FreeSpace/$d.Size)
users=@(Get-CimInstance Win32_LogonSession -Filter 'LogonType=2 OR LogonType=10').Count
services=@(Get-Service | Where-Object Status -eq Running | Select-Object -ExpandProperty Name)
shutdown=[bool](whoami /priv | Select-String 'SeShutdownPrivilege')
} | ConvertTo-Json -Compress
"""


def match_identity(crm, controller, os):
    serials = [str(v or "").strip().upper() for v in (crm, controller, os)]
    return len(set(serials)) == 1 and serials[0] not in {
        "",
        "NA",
        "N/A",
        "NONE",
        "UNKNOWN",
        "DEFAULT STRING",
        "TO BE FILLED BY O.E.M.",
        "0",
        "-",
    }


def inspect_os(cfg, password, policy):
    host, port = cfg["ip"], int(cfg["port"])
    timeout = min(30, int(cfg["osTimeout"]))
    if cfg["transport"] == "SSH":
        import paramiko

        key = cfg["keyRef"]
        with paramiko.SSHClient() as client:
            client.load_host_keys(policy["knownHosts"])
            client.set_missing_host_key_policy(paramiko.RejectPolicy())
            client.connect(
                host,
                port=port,
                username=cfg["user"],
                password=None if key else password,
                key_filename=policy["keys"][key] if key else None,
                timeout=timeout,
                banner_timeout=timeout,
                auth_timeout=timeout,
                look_for_keys=False,
                allow_agent=False,
            )
            _, stdout, _ = client.exec_command(LINUX, timeout=timeout)
            data = json.loads(stdout.read(131072))
    elif cfg["transport"] == "WinRM HTTPS":
        import winrm

        name = (cfg["domain"] + "\\" if cfg["domain"] else "") + cfg["user"]
        session = winrm.Session(
            f"https://{host}:{port}/wsman",
            auth=(name, password),
            transport="ntlm",
            server_cert_validation="validate",
            proxy=None,
            ca_trust_path=policy.get("ca"),
            operation_timeout_sec=timeout,
            read_timeout_sec=timeout + 5,
        )
        result = session.run_ps(WINDOWS)
        if result.status_code:
            raise PermissionError("OS inventory unavailable")
        data = json.loads(result.std_out)
    else:
        return vmware(cfg, password, policy)
    wanted = [x.strip() for x in cfg["services"].split(",") if x.strip()]
    return summary(data, wanted)


def summary(data, wanted):
    out = {
        key: data[key] for key in ("serial", "hostname", "cpu", "ram", "disk", "users")
    }
    if any(not 0 <= float(out[k]) <= 100 for k in ("cpu", "ram", "disk")):
        raise ValueError("Bad sample")
    out["shutdown"] = data.get("shutdown") is True
    out["missing"] = sorted(set(wanted) - set(data["services"]))
    return out


def vmware(cfg, password, policy):
    from pyVim.connect import SmartConnect, Disconnect
    from pyVmomi import vim

    session = SmartConnect(
        host=cfg["ip"],
        port=int(cfg["port"]),
        user=cfg["user"],
        pwd=password,
        sslContext=ssl.create_default_context(cafile=policy.get("ca")),
        httpConnectionTimeout=min(30, int(cfg["osTimeout"])),
    )
    try:
        content = session.RetrieveContent()
        expected = (
            "VirtualCenter" if cfg["transport"] == "VMware vCenter" else "HostAgent"
        )
        if content.about.apiType != expected:
            raise ValueError("Unexpected vSphere endpoint")
        view = content.viewManager.CreateContainerView(
            content.rootFolder, [vim.HostSystem], True
        )
        try:
            hosts = [h for h in view.view if h.name.lower() == cfg["hostname"].lower()]
            if len(hosts) != 1:
                raise ValueError("Select a unique ESXi hostname")
            host = hosts[0]
            permission = content.authorizationManager.HasPrivilegeOnEntity(
                host, content.sessionManager.currentSession.key, ["Host.Config.Power"]
            )
            return vmware_summary(host, list(permission) == [True])
        finally:
            view.Destroy()
    finally:
        Disconnect(session)


def vmware_summary(host, allowed):
    hardware = host.summary.hardware
    stats = host.summary.quickStats
    volumes = [
        dict(name=s.name, free=s.summary.freeSpace, capacity=s.summary.capacity)
        for s in host.datastore
        if s.summary.accessible
    ]
    capacity = sum(v["capacity"] for v in volumes)
    return dict(
        serial=host.hardware.systemInfo.serialNumber,
        hostname=host.name,
        shutdown=allowed,
        maintenance=host.runtime.inMaintenanceMode,
        cpu=round(
            100 * stats.overallCpuUsage / (hardware.cpuMhz * hardware.numCpuCores), 1
        ),
        ram=round(100 * stats.overallMemoryUsage * 1048576 / hardware.memorySize, 1),
        disk=(
            round(100 * (1 - sum(v["free"] for v in volumes) / capacity), 1)
            if capacity
            else None
        ),
        datastores=volumes,
        guests=[dict(name=vm.name, power=str(vm.runtime.powerState)) for vm in host.vm],
        missing=[] if str(host.runtime.connectionState) == "connected" else ["ESXi"],
    )
