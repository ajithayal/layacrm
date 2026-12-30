import { useEffect, useState, useRef } from "react";
import { api, type Item } from "./main";
import "./serverManager.css";
import {
  Server,
  Activity,
  ShieldCheck,
  Cpu,
  Database,
  HardDrive,
  TriangleAlert,
  Network,
  Clock,
  Power,
  Layers,
  Settings,
  CalendarDays,
  RefreshCw,
  Maximize,
  PanelLeft,
  ArrowRight,
  Plus,
  Upload,
  Search,
} from "lucide-react";
const serverNav = [
  "Dashboard",
  "Server Inventory",
  "Hypervisors",
  "Virtual Machines",
  "Server Groups",
  "Live Monitoring",
  "Hardware Health",
  "Configuration",
  "Connection Testing",
  "Activity Logs",
];
const powerNav = [
  "Dashboard",
  "Manual Power Control",
  "Scheduler",
  "UPS Manager",
  "PDU Manager",
  "Power Sequence",
  "Automation Rules",
  "Notifications",
  "Gateway Manager",
  "Automation Testing",
  "Execution History",
  "Settings",
];
const detailNav = [
  "Overview",
  "Hardware",
  "Operating System",
  "Performance",
  "Storage & RAID",
  "Network",
  "Power & Temperature",
  "Virtual Machines",
  "Services & Processes",
  "Configuration",
  "Validation",
  "Event Logs",
];
type Reading = {
  time: string;
  version: number;
  mode: string;
  cpu?: number;
  ram?: number;
  disk?: number;
  temperature?: number;
  watts?: number;
  power?: string;
  health?: string;
  failures: number;
};
type Snapshot = {
  monitor?: { enabled: boolean; interval: number };
  version: number;
  status: string;
  savedAt?: string;
  values: Config["values"];
  samples: Reading[];
  report?: Config["report"];
  jobs: {
    id: string;
    start: string;
    frequency: string;
    action: string;
    state: string;
  }[];
};
const stamp = (s?: string) => (s ? new Date(s).toLocaleString() : "Never");
const show = (v: unknown): string =>
  v === null || v === undefined || v === ""
    ? "—"
    : typeof v === "boolean"
      ? v
        ? "Yes"
        : "No"
      : Array.isArray(v)
        ? v.map(show).join(" · ") || "—"
        : typeof v === "object"
          ? Object.entries(v)
              .map(([k, x]) => k + " " + show(x))
              .join(", ")
          : String(v);
const measure = (n: unknown, u = "%") => (typeof n === "number" ? n + u : "—");
function serverRow(item: Item, s?: Snapshot) {
  const a = item.asset!,
    v = s?.values || {},
    r = s?.report,
    h = r?.hardware || {},
    o = r?.os || {},
    u = r?.ups || {};
  const stale =
    !!r &&
    Date.now() - Date.parse(r.time) >
      Math.max(60000, Number(s?.monitor?.interval || v.poll || 30) * 3000);
  const test = (name: string) =>
    r?.results.find((x) => x.name.startsWith(name))?.status || "Not tested";
  const state =
    v.maintenance || o.maintenance
      ? "Maintenance"
      : stale
        ? "Stale"
        : h.power === "On"
          ? "Online"
          : h.power === "Off"
            ? "Powered off"
            : h.power === "PoweringOn" || h.power === "PoweringOff"
              ? String(h.power)
              : "Unknown";
  const guests = Array.isArray(o.guests)
    ? (o.guests as { name: string; power: string }[])
    : [];
  const tag = String(a.tag || "#" + item.id);
  const cols: Record<string, string> = {
    "Server name": String(v.hostname || item.title),
    "Asset ID": tag,
    Manufacturer: show(a.make),
    Model: show(a.model),
    "Serial number": show(a.serial),
    Customer: show(a.customer),
    Branch: show(a.branch || a.site),
    "Server IP": show(v.ip),
    "iDRAC IP": show(v.idrac),
    "Operating system": show(v.os),
    "Power state": state,
    "iDRAC connection": test("iDRAC"),
    "OS connection": test("OS authentication"),
    CPU: measure(o.cpu),
    RAM: measure(o.ram),
    Storage: measure(o.disk),
    Temperature: measure(s?.samples.at(-1)?.temperature, " °C"),
    Health: show(h.health),
    UPS: show(u.source),
    Configuration: s?.status || "Draft",
    "Last check": stamp(r?.time),
  };
  return {
    item,
    id: item.id,
    tag,
    v,
    r,
    h,
    o,
    u,
    guests,
    state,
    stale,
    s,
    cols,
    test,
    hyper: String(v.transport).startsWith("VMware"),
    group: String(v.group || "Ungrouped"),
  };
}
type NodeRow = ReturnType<typeof serverRow>;
function Facts({ values }: { values: Record<string, unknown> }) {
  return (
    <div className="smFacts">
      {Object.entries(values).map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{show(v)}</strong>
        </div>
      ))}
    </div>
  );
}
function Trends({ nodes }: { nodes: NodeRow[] }) {
  const [span, setSpan] = useState(1440),
    [from, start] = useState(""),
    [to, end] = useState("");
  const samples = nodes
    .flatMap((n) => n.s?.samples || [])
    .filter((x) =>
      span
        ? Date.parse(x.time) >= Date.now() - span * 60000
        : (!from || Date.parse(x.time) >= Date.parse(from)) &&
          (!to || Date.parse(x.time) < Date.parse(to) + 86400000),
    )
    .sort((a, b) => a.time.localeCompare(b.time));
  const series = [
    ["cpu", "CPU", "%"],
    ["ram", "Memory", "%"],
    ["disk", "Storage", "%"],
    ["temperature", "Temperature", " °C"],
    ["watts", "Power", " W"],
    ["failures", "Failed checks", ""],
  ] as const;
  return (
    <section className="card">
      <div className="row">
        <h3>Reading history</h3>
        <select
          aria-label="History range"
          value={span}
          onChange={(e) => setSpan(+e.target.value)}
        >
          {[15, 30, 60, 360, 1440, 10080, 43200, 0].map((x, i) => (
            <option key={x} value={x}>
              {
                [
                  "15 minutes",
                  "30 minutes",
                  "1 hour",
                  "6 hours",
                  "24 hours",
                  "7 days",
                  "30 days",
                  "Custom dates",
                ][i]
              }
            </option>
          ))}
        </select>
        {!span && (
          <>
            <input
              type="date"
              aria-label="From"
              value={from}
              onChange={(e) => start(e.target.value)}
            />
            <input
              type="date"
              aria-label="Through"
              value={to}
              onChange={(e) => end(e.target.value)}
            />
          </>
        )}
      </div>
      {!samples.length ? (
        <p>
          No readings in this range. Finish configuration and run a read-only
          check to collect a sample.
        </p>
      ) : (
        <>
          <small>
            Last 48 reported values per metric across selected servers, in check
            order
          </small>
          <div className="smFacts">
            {series.map(([key, label, unit]) => {
              const points = samples
                  .filter((x) => typeof x[key] === "number")
                  .slice(-48),
                max = Math.max(
                  unit === "%" ? 100 : 1,
                  ...points.map((x) => Number(x[key])),
                );
              return (
                <div key={key}>
                  <small>{label}</small>
                  <strong>
                    {points.length
                      ? measure(points.at(-1)?.[key], unit)
                      : "Not reported"}
                  </strong>
                  <span className="smBars">
                    {points.map((x, i) => (
                      <i
                        key={i}
                        title={stamp(x.time) + " · " + measure(x[key], unit)}
                        style={{
                          height:
                            Math.max(2, (100 * Number(x[key])) / max) + "%",
                        }}
                      />
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
const defaultCols = [
  "Server name",
  "Asset ID",
  "Power state",
  "Health",
  "Configuration",
];
function Inventory({
  nodes,
  details,
  edit,
  canExport,
  storage,
}: {
  nodes: NodeRow[];
  details: (n: NodeRow) => void;
  edit: (n: NodeRow) => void;
  canExport: boolean;
  storage: string;
}) {
  const [saved] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(storage) || "{}") || {};
    } catch {
      return {};
    }
  });
  const [q, search] = useState<string>(saved.q || ""),
    [power, filter] = useState<string>(saved.power || ""),
    [group, groupBy] = useState<string>(saved.group || ""),
    [cards, toggle] = useState(false),
    [cols, change] = useState<string[]>(saved.cols || defaultCols),
    [order, sort] = useState("Server name"),
    [reverse, flip] = useState(false),
    [page, go] = useState(0),
    [ids, pick] = useState<number[]>([]),
    [error, fail] = useState("");
  const list = nodes
    .filter(
      (n) =>
        (!power || power === n.state) &&
        (!group || n.group === group) &&
        Object.values(n.cols).join(" ").toLowerCase().includes(q.toLowerCase()),
    )
    .sort(
      (a, b) =>
        a.cols[order].localeCompare(b.cols[order], undefined, {
          numeric: true,
        }) * (reverse ? -1 : 1),
    );
  const index = Math.min(page, Math.max(0, Math.ceil(list.length / 12) - 1)),
    rows = list.slice(index * 12, index * 12 + 12),
    chosen = list.filter((x) => ids.includes(x.id));
  const box = (n: NodeRow) => (
    <input
      type="checkbox"
      aria-label={"Select " + n.tag}
      checked={ids.includes(n.id)}
      onChange={(e) =>
        pick(e.target.checked ? [...ids, n.id] : ids.filter((x) => x !== n.id))
      }
    />
  );
  async function download(excel: boolean) {
    try {
      fail("");
      const res = await fetch("/api/v1/assets/reports/export", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Laya": "web" },
        body: JSON.stringify({
          view: "report",
          excel,
          ids: (chosen.length ? chosen : list).map((x) => x.id),
        }),
      });
      if (!res.ok) throw Error();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = "Server assets." + (excel ? "xlsx" : "csv");
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch {
      fail("Export unavailable. Check your selection and export permission.");
    }
  }
  return (
    <section className="card">
      <div className="row">
        <button
          onClick={() => {
            try {
              localStorage.setItem(
                storage,
                JSON.stringify({ q, power, group, cols }),
              );
              fail("Saved on this browser.");
            } catch {
              fail("Browser storage unavailable.");
            }
          }}
        >
          Save filters
        </button>
        <button
          onClick={() => {
            search("");
            filter("");
            groupBy("");
            change(defaultCols);
            go(0);
            pick([]);
            fail("");
            try {
              localStorage.removeItem(storage);
            } catch {
              fail("Browser storage unavailable.");
            }
          }}
        >
          Reset filters
        </button>
        <Search size={16} />
        <input
          type="search"
          placeholder="Find a server"
          value={q}
          onChange={(e) => {
            go(0);
            search(e.target.value);
          }}
        />
        <select
          aria-label="Power state"
          value={power}
          onChange={(e) => {
            go(0);
            filter(e.target.value);
          }}
        >
          <option value="">All states</option>
          {Array.from(new Set(nodes.map((x) => x.state))).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label="Group"
          value={group}
          onChange={(e) => {
            go(0);
            groupBy(e.target.value);
          }}
        >
          <option value="">All groups</option>
          {Array.from(new Set(nodes.map((x) => x.group))).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <button onClick={() => toggle(!cards)}>
          {cards ? "Table" : "Cards"}
        </button>
        {canExport &&
          list.length > 0 &&
          [false, true].map((x) => (
            <button key={String(x)} onClick={() => download(x)}>
              {x ? "Excel" : "CSV"} · {chosen.length || list.length}
            </button>
          ))}
      </div>
      <details>
        <summary>Columns · {cols.length}</summary>
        <div className="row">
          {Object.keys(nodes[0]?.cols || {}).map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={cols.includes(k)}
                disabled={k === "Server name"}
                onChange={(e) =>
                  change(
                    e.target.checked
                      ? [...cols, k]
                      : cols.filter((x) => x !== k),
                  )
                }
              />
              {k}
            </label>
          ))}
        </div>
      </details>
      {error && <p role="alert">{error}</p>}
      {!rows.length ? (
        <p>
          No matching servers. Check the filters or register a Server device in
          Asset Inventory.
        </p>
      ) : cards ? (
        <div className="smFacts">
          {rows.map((n) => (
            <article className="card" key={n.id}>
              {box(n)}
              <button onClick={() => details(n)}>
                {n.cols["Server name"]}
              </button>
              {cols.slice(1).map((k) => (
                <p key={k}>
                  {k} · {n.cols[k]}
                </p>
              ))}
              <button onClick={() => edit(n)}>Configure</button>
            </article>
          ))}
        </div>
      ) : (
        <div className="smResults">
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    aria-label="Select page"
                    type="checkbox"
                    checked={rows.every((n) => ids.includes(n.id))}
                    onChange={(e) =>
                      pick(
                        e.target.checked
                          ? Array.from(
                              new Set([...ids, ...rows.map((x) => x.id)]),
                            )
                          : ids.filter((id) => !rows.some((n) => n.id === id)),
                      )
                    }
                  />
                </th>
                {cols.map((k) => (
                  <th key={k}>
                    <button
                      className="smLink"
                      onClick={() => {
                        sort(k);
                        flip(k === order && !reverse);
                      }}
                    >
                      {k}
                      {k === order ? (reverse ? " ↓" : " ↑") : ""}
                    </button>
                  </th>
                ))}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => (
                <tr key={n.id}>
                  <td>{box(n)}</td>
                  {cols.map((k) => (
                    <td key={k}>
                      {k === "Server name" ? (
                        <button className="smLink" onClick={() => details(n)}>
                          {n.cols[k]}
                        </button>
                      ) : (
                        n.cols[k]
                      )}
                    </td>
                  ))}
                  <td>
                    <button onClick={() => edit(n)}>Configure</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="row">
        <small>
          {list.length} servers · Page {index + 1}
        </small>
        <button disabled={!index} onClick={() => go(index - 1)}>
          Previous
        </button>
        <button
          disabled={index * 12 + 12 >= list.length}
          onClick={() => go(index + 1)}
        >
          Next page
        </button>
      </div>
    </section>
  );
}

function Detail({
  n,
  edit,
  open,
}: {
  n: NodeRow;
  edit: (stage: number) => void;
  open: (r: Item) => void;
}) {
  const [tab, choose] = useState(0);
  const { cols, h, o, v, u, r } = n;
  const panels = [
    cols,
    h,
    o,
    {},
    { Storage: h.storage, RAID: h.raid, Datastores: o.datastores },
    { "Server IP": v.ip, "Management IP": v.idrac, Protocol: v.transport },
    {
      Power: h.power,
      Watts: h.watts,
      Temperature: h.temperatures,
      Fans: h.fans,
      PSU: h.psu,
      UPS: u,
    },
    { "Virtual machines": n.guests },
    {
      Services: v.services,
      "Failed services": o.missing,
      "Active users": o.users,
    },
    v,
    Object.fromEntries(
      (r?.results || []).map((x) => [x.name, x.status + " " + x.guidance]),
    ),
    {},
  ];
  return (
    <section className="card">
      <div className="row">
        <Server />
        <h3>
          {n.tag} · {cols["Server name"]}
        </h3>
        <button onClick={() => open(n.item)}>Asset details</button>
        <button onClick={() => edit(6)}>Test connection</button>
        <button className="primary" onClick={() => edit(1)}>
          Edit configuration
        </button>
      </div>
      <p>
        {cols.Manufacturer} {cols.Model} · {cols["Serial number"]} · {n.state} ·
        Last check {stamp(r?.time)}
      </p>
      <div className="row">
        {detailNav.map((x, i) => (
          <button key={x} aria-pressed={tab === i} onClick={() => choose(i)}>
            {x}
          </button>
        ))}
      </div>
      {tab === 3 ? (
        <Trends nodes={[n]} />
      ) : tab === 11 ? (
        <History nodes={[n]} />
      ) : Object.keys(panels[tab]).length ? (
        <Facts values={panels[tab]} />
      ) : (
        <p>No readings reported for this section.</p>
      )}
    </section>
  );
}
function Scenario({ nodes }: { nodes: NodeRow[] }) {
  const [rid, choose] = useState(0),
    [message, msg] = useState("");
  const node = nodes.find((n) => n.id === rid) || nodes[0];
  if (!node) return null;
  const fields = [
    ["charge", "Battery (%)", 100],
    ["runtime", "Runtime (s)", 86400],
    ["duration", "Shutdown duration (s)", 86400],
    ["margin", "Safety margin (s)", 3600],
    ["recovered", "Recovered charge (%)", 100],
    ["stable", "Stable utility supply (s)", 86400],
  ] as const;
  return (
    <section className="card">
      <h3>UPS outage and recovery simulation</h3>
      <p>
        Use hypothetical readings to evaluate thresholds. This preview cannot
        send commands or activate a rule.
      </p>
      <form
        onChange={() => msg("")}
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            const result = await api(
              "assets/servers/" + node.id + "/scenario",
              {
                version: node.s?.version,
                ...Object.fromEntries(
                  fields.map(([k]) => [k, Number(f.get(k))]),
                ),
              },
            );
            msg(
              node.tag +
                " · Outage: " +
                result.outage +
                " · Recovery: " +
                result.recovery +
                " · " +
                (result.remaining < 0
                  ? "Shortfall " + -result.remaining
                  : "Spare time " + result.remaining) +
                " s" +
                (result.protected ? " · Protected target" : ""),
            );
          } catch (e) {
            msg((e as Error).message);
          }
        }}
      >
        <label>
          Simulation target
          <select value={node.id} onChange={(e) => choose(+e.target.value)}>
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.tag}
              </option>
            ))}
          </select>
        </label>
        <div className="smFields">
          {fields.map(([k, label, max]) => (
            <label key={k}>
              {label}
              <input required name={k} type="number" min="0" max={max} />
            </label>
          ))}
        </div>
        <button type="submit" className="primary">
          Simulate outage
        </button>
        <p role="status">{message}</p>
      </form>
    </section>
  );
}
function Monitoring({ node, refresh }: { node: NodeRow; refresh: () => void }) {
  const [seconds, setSeconds] = useState(node.s?.monitor?.interval || 60),
    [notice, msg] = useState(""),
    [busy, wait] = useState(false);
  const enabled = node.s?.monitor?.enabled === true;
  async function update(on: boolean) {
    wait(true);
    try {
      await api(
        "assets/servers/" + node.id + "/monitor",
        { version: node.s?.version, interval: seconds, enabled: on },
        "PUT",
      );
      msg(
        on
          ? "Requested. Requires an authorized monitoring worker."
          : "Monitoring paused.",
      );
      refresh();
    } catch (e) {
      msg((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="row">
      <label>
        Poll interval (s)
        <input
          type="number"
          min="15"
          max="86400"
          value={seconds}
          onChange={(e) => setSeconds(+e.target.value)}
        />
      </label>
      <button
        disabled={busy || !node.s?.version || seconds < 15 || seconds > 86400}
        onClick={() => update(!enabled)}
      >
        {enabled ? "Pause monitoring" : "Request monitoring"}
      </button>
      {enabled && seconds !== node.s?.monitor?.interval && (
        <button disabled={busy} onClick={() => update(true)}>
          Update interval
        </button>
      )}
      <small role="status">
        {notice ||
          (!node.s?.version
            ? "Configure and validate first."
            : enabled
              ? "Requested · check the latest reading time."
              : "Polling off")}
      </small>
    </div>
  );
}
function History({ nodes }: { nodes: NodeRow[] }) {
  const records = nodes
    .flatMap((n) => (n.s?.samples || []).map((x) => ({ ...x, tag: n.tag })))
    .sort((a, b) => b.time.localeCompare(a.time));
  return (
    <section className="card">
      <h3>Check history</h3>
      {!records.length && <p>No recorded connection checks.</p>}
      {records.map((x, i) => (
        <p key={i}>
          {stamp(x.time)} · {x.tag} · Revision {x.version} · {x.mode} ·{" "}
          {x.failures} failed
        </p>
      ))}
    </section>
  );
}
type Props = {
  rows: Item[];
  power: boolean;
  createAsset?: () => void;
  importAssets?: () => void;
  exportAllowed?: boolean;
  data: import("./main").Workspace;
  refresh: () => Promise<void>;
  open: (r: Item) => void;
};
export default function ServerManager({
  rows,
  power,
  createAsset,
  importAssets,
  exportAllowed,
  refresh: refreshAssets,
  data,
  open,
}: Props) {
  const servers = rows.filter(
    (r) =>
      r.asset?.type === "Server" && (r.asset.mode || "Device") === "Device",
  );
  const key = servers.map((x) => x.id).join(",");
  const nav = power ? powerNav : serverNav;
  const [page, route] = useState(0),
    [selected, select] = useState(0),
    [revision, refresh] = useState(0),
    [fleet, load] = useState<Record<number, Snapshot>>({}),
    [error, fail] = useState(""),
    [busy, wait] = useState(true),
    [interval, poll] = useState(60),
    [updated, stampAt] = useState(""),
    [filter, narrow] = useState(""),
    [start, setStart] = useState(0),
    [collapsed, collapse] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  function go(i: number, n?: NodeRow, f = "", step = 0) {
    if (
      start &&
      panel.current?.querySelector("[data-dirty=true]") &&
      !confirm("Discard unsaved changes?")
    )
      return;
    route(i);
    narrow(f);
    select(n?.id || 0);
    setStart(step);
    if (start || i === 0) refresh((x) => x + 1);
  }
  useEffect(() => {
    const abort = new AbortController();
    async function fetchFleet() {
      wait(true);
      fail("");
      const batch: Record<number, Snapshot> = {};
      try {
        const ids = key ? key.split(",").map(Number) : [];
        for (let i = 0; i < ids.length; i += 50)
          Object.assign(
            batch,
            await api(
              "assets/servers/overview/batch",
              { ids: ids.slice(i, i + 50) },
              "POST",
              abort.signal,
            ),
          );
        if (!abort.signal.aborted) {
          load(batch);
          stampAt(new Date().toLocaleTimeString());
        }
      } catch (e) {
        if (!abort.signal.aborted) {
          load({});
          fail((e as Error).message);
        }
      } finally {
        if (!abort.signal.aborted) wait(false);
      }
    }
    void fetchFleet();
    return () => abort.abort();
  }, [key, revision]);
  useEffect(() => {
    if (!interval || busy || start) return;
    const timer = setTimeout(() => refresh((x) => x + 1), interval * 1000);
    return () => clearTimeout(timer);
  }, [interval, busy, start, revision]);
  const nodes = servers.map((x) => serverRow(x, fleet[x.id])),
    active = selected ? nodes.find((n) => n.id === selected) : nodes[0];
  const edit = (n: NodeRow, step = 1) => go(power ? page : 7, n, "", step);
  const match: Record<string, (n: NodeRow) => boolean> = {
    "Physical servers": () => true,
    Online: (n) => n.state === "Online",
    "Powered off": (n) => n.state === "Powered off",
    Unknown: (n) => n.state === "Unknown",
    Stale: (n) => n.stale,
    "Virtual machines": (n) => !!n.guests.length,
    Hypervisors: (n) => n.hyper,
    Healthy: (n) => !n.stale && n.h.health === "OK",
    Critical: (n) => !n.stale && n.h.health === "Critical",
    Warning: (n) => !n.stale && n.h.health === "Warning",
    Maintenance: (n) => n.state === "Maintenance",
    "Needs setup": (n) => n.s?.status === "Draft",
    "UPS connected": (n) => n.v.ups !== "None" && !!n.v.ups,
    "Low battery": (n) =>
      !n.stale &&
      typeof n.u.percent === "number" &&
      n.u.percent <= Number(n.v.warning),
    "Approved schedules": (n) =>
      !!n.s?.jobs.some((j) => j.state === "Approved"),
    "Pending review": (n) => !!n.s?.jobs.some((j) => j.state === "Pending"),
    "Failed checks": (n) => !!n.r?.results.some((x) => x.status === "FAIL"),
    "Dry runs passed": (n) => n.s?.status === "Dry-run Passed",
  };
  const metrics = power
    ? [
        "Physical servers",
        "Online",
        "Powered off",
        "UPS connected",
        "Low battery",
        "Approved schedules",
        "Pending review",
        "Failed checks",
        "Dry runs passed",
        "Unknown",
        "Maintenance",
        "Needs setup",
      ]
    : Object.keys(match).slice(0, 12);
  const visible = filter ? nodes.filter(match[filter]) : nodes;
  const jobs = Array.from(
    new Map(
      nodes.flatMap((n) => n.s?.jobs || []).map((j) => [j.id, j]),
    ).values(),
  );
  const inventory = (items: NodeRow[]) => (
    <Inventory
      key={page + filter}
      nodes={items}
      details={(n) => go(-1, n)}
      edit={(n) => edit(n)}
      canExport={!!exportAllowed}
      storage={"sm.filters." + data.company?.slug + "." + data.user.id}
    />
  );
  const list = (
    items: NodeRow[],
    render: (n: NodeRow) => React.ReactNode,
    stage: number,
    label = "Configure",
  ) => (
    <section className="card">
      {!items.length ? (
        <p>No matching servers. Link a server to begin.</p>
      ) : (
        items.map((n) => (
          <article key={n.id} className="smLine">
            <button className="smLink" onClick={() => go(-1, n)}>
              {n.tag}
            </button>
            <div>{render(n)}</div>
            <button onClick={() => edit(n, stage)}>{label}</button>
          </article>
        ))
      )}
    </section>
  );
  const body = () => {
    if (selected && !active)
      return (
        <p role="status">
          The selected server is outside this view.{" "}
          <button onClick={() => go(0)}>Dashboard</button>
        </p>
      );
    if (start && active)
      return (
        <Wizard
          key={active.id + ":" + start}
          rid={active.id}
          servers={servers}
          power={false}
          initial={start === -1 ? 0 : start}
          cancel={() => go(page)}
        />
      );
    if (page === -1 && active)
      return <Detail n={active} edit={(s) => edit(active, s)} open={open} />;
    if (page === 0)
      return (
        <>
          <div className="smMetrics">
            {metrics.map((label, i) => {
              const subset = nodes.filter(match[label]),
                Icon = [
                  Server,
                  Activity,
                  Power,
                  Network,
                  Clock,
                  Layers,
                  Database,
                  ShieldCheck,
                  TriangleAlert,
                  Activity,
                  Settings,
                  Cpu,
                ][i];
              return (
                <button
                  key={label}
                  data-metric={label}
                  onClick={() =>
                    go(!power && i === 5 ? 3 : 1, undefined, label)
                  }
                >
                  <Icon size={19} />
                  <strong>
                    {label === "Virtual machines"
                      ? subset.reduce((a, n) => a + n.guests.length, 0)
                      : label === "Approved schedules" ||
                          label === "Pending review"
                        ? jobs.filter(
                            (j) =>
                              j.state ===
                              (label === "Pending review"
                                ? "Pending"
                                : "Approved"),
                          ).length
                        : subset.length}
                  </strong>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <div className="smSplit">
            <section className="card">
              <h3>{power ? "Scheduled simulations" : "Server readiness"}</h3>
              {power ? (
                jobs.length ? (
                  jobs.slice(0, 6).map((j) => (
                    <p key={j.id}>
                      {stamp(j.start)} · {j.action} · {j.state}
                    </p>
                  ))
                ) : (
                  <p>No simulation schedules.</p>
                )
              ) : (
                nodes.slice(0, 6).map((n) => (
                  <div className="smLine" key={n.id}>
                    <button className="smLink" onClick={() => go(-1, n)}>
                      {n.tag}
                    </button>
                    <span>
                      {n.state} · {n.s?.status}
                    </span>
                    <button onClick={() => edit(n, -1)}>
                      {n.s?.status === "Draft"
                        ? "Continue configuration"
                        : "Edit configuration"}
                    </button>
                  </div>
                ))
              )}
              <button onClick={() => go(power ? 2 : 1)}>
                {power ? "Scheduler" : "Open inventory"}{" "}
                <ArrowRight size={14} />
              </button>
            </section>
            <section className="card">
              <h3>{power ? "UPS overview" : "Power state"}</h3>
              {power ? (
                nodes.some(match["UPS connected"]) ? (
                  nodes.filter(match["UPS connected"]).map((n) => (
                    <p key={n.id}>
                      {n.tag} · {show(n.u.source)} · {measure(n.u.percent)}{" "}
                      {n.stale ? "· Stale" : ""}
                    </p>
                  ))
                ) : (
                  <p>No UPS mapped. Configure the UPS protocol in step 5.</p>
                )
              ) : (
                Array.from(new Set(nodes.map((n) => n.state))).map((k) => {
                  const count = nodes.filter((n) => n.state === k).length;
                  return (
                    <div className="smLine" key={k}>
                      <span>{k}</span>
                      <progress value={count} max={nodes.length} />
                      <strong>{count}</strong>
                    </div>
                  );
                })
              )}
              <button onClick={() => go(power ? 3 : 6)}>
                {power ? "UPS Manager" : "Hardware Health"}{" "}
                <ArrowRight size={14} />
              </button>
            </section>
          </div>
          {!power && <Trends nodes={nodes} />}
        </>
      );
    if (page === 1 && !power) return inventory(visible);
    if (!power)
      switch (page) {
        case 2:
          return (
            <>
              <p>
                Choose VMware vCenter or ESXi in Operating System Configuration
                to link a host.
              </p>
              {list(
                nodes,
                (n) =>
                  n.hyper
                    ? show(n.v.transport) + " · " + n.guests.length + " VMs"
                    : "No VMware connection",
                3,
                "Configure host",
              )}
            </>
          );
        case 3:
          return list(
            visible.filter((n) => n.hyper),
            (n) => show(n.guests) || "No guests",
            6,
            "Validation",
          );
        case 4:
          return list(
            [...nodes].sort((a, b) => a.group.localeCompare(b.group)),
            (n) => n.group + " · " + n.v.role,
            1,
            "Edit group",
          );
        case 5:
          return (
            <>
              <Trends nodes={nodes} />
              {list(
                nodes,
                (n) => (
                  <>
                    {n.state +
                      " · CPU " +
                      measure(n.o.cpu) +
                      " · RAM " +
                      measure(n.o.ram) +
                      " · Disk " +
                      measure(n.o.disk) +
                      " · " +
                      stamp(n.r?.time)}
                    <Monitoring
                      node={n}
                      refresh={() => refresh((x) => x + 1)}
                    />
                  </>
                ),
                6,
                "Check readings",
              )}
            </>
          );
        case 6:
          return list(
            nodes,
            (n) =>
              "Health " +
              show(n.h.health) +
              " · RAID " +
              show(n.h.raid) +
              " · " +
              n.cols.Temperature +
              " · " +
              stamp(n.r?.time),
            4,
            "Discovery",
          );
        case 7:
          return list(
            nodes,
            (n) =>
              n.s?.status +
              " · Revision " +
              n.s?.version +
              " · Saved " +
              stamp(n.s?.savedAt),
            1,
            "Edit configuration",
          );
        case 8:
          return list(
            nodes,
            (n) => (
              <>
                {n.r?.results.map((x) => (
                  <p key={x.name}>
                    {x.name} · {x.status} · {x.durationMs} ms {x.guidance}
                  </p>
                )) || "Not tested"}
              </>
            ),
            6,
            "Review tests",
          );
        case 9:
          return <History nodes={nodes} />;
      }
    switch (page) {
      case 1:
        return (
          <>
            <p>
              Power on, graceful shutdown and restart are locked. Only dry runs
              are available after validation.
            </p>
            {list(
              visible,
              (n) => n.state + " · " + n.s?.status,
              7,
              "Review simulation",
            )}
          </>
        );
      case 2:
        return active ? (
          <>
            <label>
              Server asset
              <select
                value={active.id}
                onChange={(e) => select(+e.target.value)}
              >
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.tag}
                  </option>
                ))}
              </select>
            </label>
            <Wizard
              key={active.id}
              rid={active.id}
              power
              servers={servers}
              initial={1}
              cancel={() => go(0)}
            />
          </>
        ) : (
          <p>Configure a workload before scheduling a simulation.</p>
        );
      case 3:
        return list(
          nodes,
          (n) => (
            <>
              {show(n.v.upsName)} · {n.v.ups} · {show(n.u.source)} · Battery{" "}
              {measure(n.u.percent)} · Runtime {measure(n.u.seconds, " s")} ·{" "}
              {stamp(n.r?.time)}
            </>
          ),
          5,
          "Set up UPS",
        );
      case 4:
        return list(
          nodes,
          (n) => "PDU / outlet · " + show(n.v.pdu),
          5,
          "Map outlet",
        );
      case 5:
        return list(
          nodes,
          (n) => (
            <>
              Dependencies ·{" "}
              {String(n.v.dependencies || "")
                .split(",")
                .map((x) => nodes.find((m) => m.id === +x)?.tag)
                .filter(Boolean)
                .join(", ") || "None mapped"}
              <p>
                Startup order · {show(n.r?.startupOrder)} / Shutdown order ·{" "}
                {show(n.r?.shutdownOrder)}
              </p>
            </>
          ),
          5,
          "Edit dependencies",
        );
      case 6:
        return list(
          nodes,
          (n) => (
            <>
              Warning {n.v.warning}% · Critical {n.v.critical}% · Recovery{" "}
              {n.v.recover}% · Stable supply {n.v.stable}s
              <p>Automatic execution disabled</p>
            </>
          ),
          5,
          "Edit thresholds",
        );
      case 7:
        return list(
          nodes,
          (n) =>
            "Delivery · " +
            n.test("Notifications") +
            " · " +
            (n.r?.results.find((x) => x.name === "Notifications")?.guidance ||
              "No delivery channel verified."),
          6,
          "View checks",
        );
      case 8:
        return (
          <>
            <p>
              Gateway service heartbeats are unavailable. Assign a dedicated
              gateway role, then follow scripts/install-server-gateway.sh on the
              separate gateway host. Leave the endpoint allowlist empty until
              approved.
            </p>
            {list(nodes, (n) => show(n.v.role), 1, "Set role")}
          </>
        );
      case 9:
        return (
          <>
            <Scenario nodes={nodes} />
            {list(
              nodes,
              (n) =>
                n.r?.simulation?.join(" → ") ||
                "No simulation on this revision",
              7,
              "Review dry run",
            )}
          </>
        );
      case 10:
        return (
          <>
            <section className="card">
              <h3>Simulation schedules</h3>
              {jobs.map((j) => (
                <p key={j.id}>
                  {j.action} · {stamp(j.start)} · {j.state}
                </p>
              ))}
              <p>No live execution worker connected.</p>
            </section>
            <History nodes={nodes} />
          </>
        );
      case 11:
        return list(
          nodes,
          (n) =>
            "Maintenance · " +
            show(n.v.maintenance) +
            " · Poll interval " +
            n.v.poll +
            " s",
          5,
          "Power settings",
        );
    }
  };
  return (
    <div className="serverManager" ref={panel}>
      <div className="smHead">
        <div>
          <small>
            {power ? "Power Automation" : "Server Manager"} /{" "}
            {start ? "Configuration" : nav[page] || "Server details"}
          </small>
          <h2>
            {start
              ? active?.tag
              : page === 0
                ? power
                  ? "Power overview"
                  : "Infrastructure overview"
                : nav[page] || "Server details"}
          </h2>
        </div>
        <div className="row smControls">
          {!start && (
            <button
              title="Toggle section navigation"
              onClick={() => collapse(!collapsed)}
            >
              <PanelLeft size={16} />
            </button>
          )}
          <button
            title="Full screen"
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : panel.current?.requestFullscreen()
            }
          >
            <Maximize size={16} />
          </button>
          {!start && (
            <>
              <select
                aria-label="Refresh saved data"
                value={interval}
                onChange={(e) => poll(+e.target.value)}
              >
                {[0, 15, 30, 60, 300].map((t) => (
                  <option key={t} value={t}>
                    {t ? "Every " + t + "s" : "Manual"}
                  </option>
                ))}
              </select>
              <button
                disabled={busy}
                onClick={() =>
                  refreshAssets()
                    .then(() => refresh((x) => x + 1))
                    .catch((e) => fail(e.message))
                }
              >
                <RefreshCw size={15} /> Refresh data
              </button>
            </>
          )}
        </div>
      </div>
      {!collapsed && !start && (
        <div
          role="navigation"
          className="smNav"
          aria-label="Section navigation"
        >
          {nav.map((x, i) => (
            <button
              key={x}
              aria-pressed={page === i && !start}
              onClick={() => go(i)}
            >
              {x}
            </button>
          ))}
        </div>
      )}
      {!start && (
        <div className="smHead">
          <small>
            {power ? "Live power operations are disabled. " : ""}Saved checks
            only · Refreshed {updated || "—"}
          </small>
          {!start && (page === 0 || page === 1) && (
            <div className="row">
              {power ? (
                <button className="primary" onClick={() => go(2)}>
                  <CalendarDays size={15} /> Create schedule
                </button>
              ) : (
                <>
                  {createAsset && (
                    <button className="primary" onClick={createAsset}>
                      <Plus size={15} /> Add Server
                    </button>
                  )}
                  <button onClick={() => go(7)}>Link existing asset</button>
                  {importAssets && (
                    <button onClick={importAssets}>
                      <Upload size={15} /> Import servers
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
      {filter && <button onClick={() => narrow("")}>{filter} ×</button>}
      {!servers.length && (
        <p className="card">
          No eligible servers. Register an individual asset with category Server
          or check your current filters.
        </p>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : busy && !updated ? (
        <div className="smLoading" role="status">
          Loading server records…
        </div>
      ) : (
        body()
      )}
    </div>
  );
}
type Config = {
  report?: {
    ups?: Record<string, unknown>;
    simulation?: string[];
    startupOrder?: number[];
    shutdownOrder?: number[];
    time: string;
    mode: string;
    hardware: Record<string, unknown>;
    os: Record<string, unknown>;
    results: {
      name: string;
      status: string;
      durationMs: number;
      guidance: string;
    }[];
  };
  fields: Record<
    string,
    [number, string, string | string[], string | boolean, boolean]
  >;
  values: Record<string, string | boolean>;
  identity: Record<string, string>;
  saved: string[];
  stages: string[];
  stage: number;
  status: string;
  version: number;
  savedAt?: string;
};
function Wizard({
  rid,
  servers,
  power,
  initial,
  cancel,
}: {
  rid: number;
  servers: Item[];
  power: boolean;
  initial: number;
  cancel: () => void;
}) {
  const [cfg, set] = useState<Config>(),
    [secrets, secret] = useState<Record<string, string>>({}),
    [errors, fail] = useState<Record<string, string>>({}),
    [message, msg] = useState(""),
    [busy, wait] = useState(false);
  const path = "assets/servers/" + rid;
  useEffect(() => {
    const abort = new AbortController();
    api(path, undefined, "GET", abort.signal)
      .then((x) => set({ ...x, stage: initial || x.stage }))
      .catch((e) => {
        if (!abort.signal.aborted) msg(e.message);
      });
    return () => abort.abort();
  }, [path, initial]);
  if (!cfg) return <p role="status">{message || "Loading configuration…"}</p>;
  const { values, stage, fields, identity, report } = cfg;
  if (power) return <Schedules rid={rid} servers={servers} cfg={cfg} />;
  function change(k: string, v: string | boolean) {
    const update = { ...values };
    if (fields[k][2] === "password") secret({ ...secrets, [k]: String(v) });
    else update[k] = v;
    if (k === "transport")
      update.port = v === "SSH" ? "22" : v === "WinRM HTTPS" ? "5986" : "443";
    set({ ...cfg!, values: update, status: "Unsaved changes" });
    const remaining = { ...errors };
    delete remaining[k];
    fail(remaining);
    msg("");
  }
  async function save(finish = false, next = false) {
    wait(true);
    msg("");
    try {
      const result = await api(
        path,
        {
          values,
          secrets: Object.fromEntries(
            Object.entries(secrets).filter(([, v]) => v),
          ),
          stage: next ? stage + 1 : stage,
          version: cfg!.version,
          finish,
        },
        "PUT",
      );
      if (result.errors) {
        fail(result.errors);
        set({ ...cfg!, stage: fields[Object.keys(result.errors)[0]][0] });
        msg("Check the highlighted fields.");
        return;
      }
      set(result);
      secret({});
      fail({});
      msg(
        finish ? "Configuration saved. Validation required." : "Draft saved.",
      );
    } catch (e) {
      msg((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function check(mode: string) {
    wait(true);
    msg("");
    try {
      set({ ...(await api(path + "/check/" + mode, {}, "POST")), stage });
    } catch (e) {
      msg((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const ready = !["Draft", "Unsaved changes"].includes(cfg.status);
  function progress(i: number) {
    const entries = Object.entries(fields).filter(([, f]) => f[0] === i);
    if (entries.some(([k]) => errors[k])) return "Fix";
    if (i === 6 && report?.results.some((x) => x.status === "FAIL"))
      return "Failed";
    if (cfg!.status === "Unsaved changes") return "Pending";
    if (i === 4) return report?.hardware.serial ? "Checked" : "Pending";
    if (i >= 6)
      return (i === 6 &&
        ["Validated", "Dry-run Passed"].includes(cfg!.status)) ||
        (i === 7 && cfg!.status === "Dry-run Passed")
        ? "Passed"
        : "Pending";
    return cfg!.version &&
      entries.every(([k, f]) => !f[4] || values[k] || cfg!.saved.includes(k))
      ? "Saved"
      : "Pending";
  }
  const done = cfg.stages.filter((_, i) =>
    ["Saved", "Passed", "Checked"].includes(progress(i + 1)),
  ).length;
  return (
    <fieldset
      className="smWizard"
      disabled={busy}
      data-dirty={cfg.status === "Unsaved changes"}
    >
      <div
        className="smSteps"
        role="group"
        aria-label="Server configuration stages"
      >
        <strong>
          Step {stage} of 8 · {Math.round((done * 100) / 8)}% complete
        </strong>
        <progress value={done} max={8} />
        {cfg.stages.map((name, i) => (
          <button
            key={name}
            aria-current={stage === i + 1 ? "step" : undefined}
            onClick={() => set({ ...cfg, stage: i + 1 })}
          >
            {i + 1}. {name}
            <small>{progress(i + 1)}</small>
          </button>
        ))}
      </div>
      <section className="card">
        <small>
          {cfg.status} · Revision {cfg.version} · Saved {stamp(cfg.savedAt)}
        </small>
        <h3>{cfg.stages[stage - 1]}</h3>
        {[1, 4, 8].includes(stage) && (
          <Facts
            values={{
              "Asset ID": identity.tag,
              "Serial number": identity.serial,
              Model: identity.model,
              Manufacturer: identity.make,
            }}
          />
        )}
        <div className="smFields">
          {Object.entries(fields)
            .filter(([, f]) => f[0] === stage)
            .map(([k, [, label, kind, , required]]) => (
              <label key={k}>
                {label}
                {required ? " *" : ""}
                {Array.isArray(kind) ? (
                  <select
                    value={String(values[k])}
                    onChange={(e) => change(k, e.target.value)}
                  >
                    {kind.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                ) : kind === "assets" ? (
                  <select
                    multiple
                    value={String(values[k]).split(",")}
                    onChange={(e) =>
                      change(
                        k,
                        Array.from(
                          e.target.selectedOptions,
                          (o) => o.value,
                        ).join(","),
                      )
                    }
                  >
                    {servers
                      .filter((n) => n.id !== rid)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.asset?.tag} · {n.title}
                        </option>
                      ))}
                  </select>
                ) : kind === "checkbox" ? (
                  <input
                    type="checkbox"
                    checked={!!values[k]}
                    onChange={(e) => change(k, e.target.checked)}
                  />
                ) : kind === "password" ? (
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={secrets[k] || ""}
                    placeholder={
                      cfg.saved.includes(k)
                        ? "Stored · enter to replace"
                        : "Enter credential"
                    }
                    onChange={(e) => change(k, e.target.value)}
                  />
                ) : (
                  <input
                    value={String(values[k] ?? "")}
                    onChange={(e) => change(k, e.target.value)}
                  />
                )}
                {errors[k] && <span role="alert">{errors[k]}</span>}
              </label>
            ))}
        </div>
        {stage === 4 && (
          <p>
            Compare the discovered service tag with the registered serial before
            activation.
          </p>
        )}
        {stage === 5 && (
          <p>
            Redfish startup and graceful OS shutdown only. Force-off is
            disabled.
          </p>
        )}
        {[2, 3, 4, 6].includes(stage) && (
          <>
            <p>
              {ready
                ? "Read-only checks require approved endpoints."
                : "Save a complete configuration before testing."}
            </p>
            <div className="row">
              {Object.entries({
                connect: "Test Connection",
                authenticate: "Test Authentication",
                discover: "Discover Hardware",
                permissions: "Validate Permissions",
                all: "Test All Connections",
              }).map(([k, label]) => (
                <button key={k} disabled={!ready} onClick={() => check(k)}>
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        {stage === 7 && (
          <>
            <button disabled={!ready} onClick={() => check("all")}>
              Read-only validation
            </button>
            <button
              disabled={!["Validated", "Dry-run Passed"].includes(cfg.status)}
              onClick={() => check("simulate")}
            >
              Run dry simulation
            </button>
            <p>Live tests are locked. No real power commands are enabled.</p>
            {ready && report?.simulation?.map((x, i) => <p key={i}>{x}</p>)}
          </>
        )}
        {ready && report && [2, 3, 4, 6, 7].includes(stage) && (
          <>
            <p>Read-only · {stamp(report.time)}</p>
            <div className="smResults">
              <table>
                <thead>
                  <tr>
                    <th>Check</th>
                    <th>Result</th>
                    <th>Time</th>
                    <th>Guidance</th>
                  </tr>
                </thead>
                <tbody>
                  {report.results.map((x) => (
                    <tr key={x.name}>
                      <td>{x.name}</td>
                      <td>{x.status}</td>
                      <td>{x.durationMs} ms</td>
                      <td>{x.guidance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Facts
              values={{ ...report.hardware, ...report.os, ...report.ups }}
            />
            <a
              download={"validation-" + rid + ".json"}
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(
                  JSON.stringify({ identity, report }, null, 2),
                )
              }
            >
              Download validation report
            </a>
          </>
        )}
        {stage === 8 && (
          <>
            <p>
              Activation remains locked until validation, simulation and
              approved testing pass.
            </p>
            <Facts
              values={Object.fromEntries(
                Object.entries(fields).map(([k, [, label, kind]]) => [
                  label,
                  kind === "password"
                    ? secrets[k]
                      ? "Pending replacement"
                      : cfg.saved.includes(k)
                        ? "Stored"
                        : "Missing"
                    : values[k],
                ]),
              )}
            />
          </>
        )}
        <div className="smFooter">
          <p role="status">{message}</p>
          <div className="row">
            <button onClick={cancel}>Cancel</button>
            <button
              disabled={stage === 1}
              onClick={() => set({ ...cfg, stage: stage - 1 })}
            >
              Previous
            </button>
            <button onClick={() => save()}>Save draft</button>
            {stage < 8 && (
              <>
                <button onClick={() => set({ ...cfg, stage: stage + 1 })}>
                  Next
                </button>
                <button onClick={() => save(false, true)}>
                  Save &amp; next
                </button>
              </>
            )}
            <button className="primary" onClick={() => save(true)}>
              Save configuration
            </button>
          </div>
        </div>
      </section>
    </fieldset>
  );
}
function Schedules({
  rid,
  servers,
  cfg,
}: {
  rid: number;
  servers: Item[];
  cfg: Config;
}) {
  const [items, update] = useState<
      (Snapshot["jobs"][number] & { count: number; canApprove: boolean })[]
    >([]),
    [note, msg] = useState(""),
    [frequency, choose] = useState("Once"),
    [zone, setZone] = useState("+05:30"),
    [busy, wait] = useState(false);
  const path = "assets/servers/" + rid + "/schedules";
  const reload = () =>
    api(path)
      .then(update)
      .catch((e) => msg(e.message));
  useEffect(() => {
    void reload();
  }, [path]);
  async function act(suffix: string, body: object) {
    wait(true);
    try {
      const data = await api(path + suffix, body);
      await reload();
      msg(
        data.slots
          ? "Pending review · " + data.slots.slice(0, 4).join(" · ")
          : data.state,
      );
    } catch (e) {
      msg((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset className="card" disabled={busy}>
      <h3>Simulation schedules</h3>
      <Facts
        values={{
          Group: cfg.values.group,
          UPS: cfg.values.ups,
          Maintenance: cfg.values.maintenance,
          Status: cfg.status,
        }}
      />
      {cfg.status === "Draft" ? (
        <p>Save a complete configuration in Server Manager first.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void act("", {
              frequency,
              action: f.get("action"),
              version: cfg.version,
              start: f.get("start") + ":00" + zone,
              end: f.get("end") + ":00" + zone,
              advance: Number(f.get("advance")),
              retries: Number(f.get("retries")),
              targets: [rid, ...f.getAll("targets").map(Number)],
              cron: f.get("cron") || "",
              holidays: String(f.get("dates"))
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean),
            });
          }}
        >
          <div className="smFields">
            <label>
              Operation
              <select name="action">
                <option>Startup</option>
                <option>Shutdown</option>
                <option>Restart</option>
              </select>
            </label>
            <label>
              Repeat
              <select
                value={frequency}
                onChange={(e) => choose(e.target.value)}
              >
                {["Once", "Daily", "Weekly", "Monthly", "Cron"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            {frequency === "Cron" && (
              <label>
                Cron (UTC)
                <input required name="cron" placeholder="0 8 * * 1-5" />
              </label>
            )}
            <label>
              Time zone
              <select value={zone} onChange={(e) => setZone(e.target.value)}>
                <option value="+05:30">Asia/Kolkata</option>
                <option value="Z">UTC</option>
              </select>
            </label>
            <label>
              Window start
              <input type="datetime-local" name="start" required />
            </label>
            <label>
              Window end
              <input type="datetime-local" name="end" required />
            </label>
            <label>
              Advance notice (min)
              <input
                type="number"
                min="0"
                max="1440"
                name="advance"
                required
                defaultValue="15"
              />
            </label>
            <label>
              Retry limit
              <input
                type="number"
                name="retries"
                min="0"
                max="3"
                required
                defaultValue="0"
              />
            </label>
            <label>
              Excluded dates (UTC)
              <input name="dates" placeholder="YYYY-MM-DD, YYYY-MM-DD" />
            </label>
            <label>
              Other servers in this schedule
              <select multiple name="targets">
                {servers
                  .filter((n) => n.id !== rid)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.asset?.tag}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <button type="submit">Submit for review</button>
        </form>
      )}
      <p role="status">{note}</p>
      {items.map((j) => (
        <div key={j.id} className="row">
          <strong>
            {j.action} · {j.frequency}
          </strong>
          {stamp(j.start)} · {j.count} runs · {j.state}
          {(j.state === "Pending" && j.canApprove
            ? ["Approve"]
            : j.state === "Paused" && j.canApprove
              ? ["Resume"]
              : j.state === "Approved"
                ? ["Pause"]
                : []
          )
            .concat(j.state !== "Cancelled" ? ["Cancel"] : [])
            .map((a) => (
              <button key={a} onClick={() => act("/" + j.id + "/" + a, {})}>
                {a}
              </button>
            ))}
        </div>
      ))}
    </fieldset>
  );
}
