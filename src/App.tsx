import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";

interface ProcessInfo {
  pid: string;
  name: string;
  cpu: number;
  memory_kb: number;
}

interface ProcessDetails extends ProcessInfo {
  status: string;
  executable: string;
  cwd: string;
  cmdline: string[];
}

interface ProcessTreeNode {
  pid: string;
  name: string;
  children: ProcessTreeNode[];
}

interface UsagePoint {
  t: number;
  cpu: number;
  mem_mb: number;
}

// ---------- Tree component ----------

function ProcessTree({ node }: { node: ProcessTreeNode }) {
  return (
    <li>
      <span>
        {node.name} (PID {node.pid})
      </span>
      {node.children && node.children.length > 0 && (
        <ul>
          {node.children.map((child) => (
            <ProcessTree key={child.pid} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

// ---------- Generic tiny line chart (for total usage) ----------

function MiniLineChart({
  data,
  type,
  label,
  unit,
}: {
  data: UsagePoint[];
  type: "cpu" | "mem";
  label: string;
  unit: string;
}) {
  const width = 320;
  const height = 80;

  if (data.length === 0) {
    return (
      <div className="chart-card">
        <div className="chart-header">
          <span>{label}</span>
          <span className="chart-value">– {unit}</span>
        </div>
        <div className="chart-empty">No data yet. Hit “Refresh Processes”.</div>
      </div>
    );
  }

  const latest = data[data.length - 1];
  const values = data.map((d) => (type === "cpu" ? d.cpu : d.mem_mb));
  const maxVal = Math.max(...values, 1);

  const points = values
    .map((v, idx) => {
      const x =
        data.length === 1 ? width / 2 : (idx / (data.length - 1)) * width;
      const y = height - (v / maxVal) * height;
      return `${x},${y}`;
    })
    .join(" ");

  const displayValue =
    type === "cpu" ? latest.cpu.toFixed(1) : latest.mem_mb.toFixed(1);

  return (
    <div className="chart-card">
      <div className="chart-header">
        <span>{label}</span>
        <span className="chart-value">
          {displayValue} {unit}
        </span>
      </div>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ background: "rgba(15,23,42,0.9)", borderRadius: 8 }}
      >
        <line
          x1={0}
          y1={height - 1}
          x2={width}
          y2={height - 1}
          stroke="#4b5563"
          strokeWidth={1}
        />
        <polyline
          fill="none"
          stroke="#22c55e"
          strokeWidth={2}
          points={points}
        />
      </svg>
    </div>
  );
}

// ---------- Sparkline for a single process (per row) ----------

function Sparkline({
  history,
  kind,
}: {
  history: UsagePoint[];
  kind: "cpu" | "mem";
}) {
  const width = 80;
  const height = 24;

  if (!history || history.length < 2) return null;

  const values = history.map((h) => (kind === "cpu" ? h.cpu : h.mem_mb));
  const maxVal = Math.max(...values, 1);

  const points = values
    .map((v, idx) => {
      const x =
        history.length === 1 ? width / 2 : (idx / (history.length - 1)) * width;
      const y = height - (v / maxVal) * height;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="sparkline"
    >
      <polyline
        fill="none"
        stroke={kind === "cpu" ? "#22c55e" : "#38bdf8"}
        strokeWidth={1.5}
        points={points}
      />
    </svg>
  );
}

// ---------- Main App ----------

function App() {
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [selectedPid, setSelectedPid] = useState<string | null>(null);
  const [details, setDetails] = useState<ProcessDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");

  const [killMessage, setKillMessage] = useState("");

  // Search term: FILTERS the table
  const [searchTerm, setSearchTerm] = useState("");

  // Suspension tracking + messages
  const [statusMessage, setStatusMessage] = useState("");
  const [suspended, setSuspended] = useState<Record<string, boolean>>({}); // pid -> true

  // Tree view state
  const [tree, setTree] = useState<ProcessTreeNode | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState("");

  // Pagination: how many filtered processes are visible
  const [visibleCount, setVisibleCount] = useState(10);

  // Usage history for TOTAL graphs
  const [usageHistory, setUsageHistory] = useState<UsagePoint[]>([]);

  // Usage history for EACH process: pid -> [UsagePoint...]
  const [procHistory, setProcHistory] = useState<
    Record<string, UsagePoint[]>
  >({});

  // Sorting
  type SortColumn = "pid" | "name" | "cpu" | "memory";
  const [sortBy, setSortBy] = useState<SortColumn>("pid");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  function handleSort(column: SortColumn) {
    if (sortBy === column) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(column);
      setSortDirection("asc");
    }
  }

  function renderSortIndicator(column: SortColumn) {
    if (sortBy !== column) return null;
    return (
      <span style={{ marginLeft: 4 }}>
        {sortDirection === "asc" ? "▲" : "▼"}
      </span>
    );
  }

  async function loadProcesses() {
    try {
      setLoading(true);
      setError("");
      const result = await invoke<ProcessInfo[]>("list_processes");
      setProcesses(result);

      // keep suspended flags only for live processes
      setSuspended((prev) => {
        const next: Record<string, boolean> = {};
        for (const p of result) {
          if (prev[p.pid]) next[p.pid] = true;
        }
        return next;
      });

      // ---- update TOTAL graphs ----
      const totalCpu = result.reduce((sum, p) => sum + p.cpu, 0);
      const totalMemKb = result.reduce((sum, p) => sum + p.memory_kb, 0);
      const totalMemMb = totalMemKb / 1024;
      const now = Date.now();

      setUsageHistory((prev) => {
        const next = [...prev, { t: now, cpu: totalCpu, mem_mb: totalMemMb }];
        if (next.length > 60) next.shift();
        return next;
      });

      // ---- update PER-PROCESS history ----
      setProcHistory((prev) => {
        const next: Record<string, UsagePoint[]> = {};
        for (const p of result) {
          const prevArr = prev[p.pid] ?? [];
          const point: UsagePoint = {
            t: now,
            cpu: p.cpu,
            mem_mb: p.memory_kb / 1024,
          };
          const arr = [...prevArr, point];
          if (arr.length > 60) arr.shift();
          next[p.pid] = arr;
        }
        return next;
      });

      // reset visible count on manual refresh
      setVisibleCount(10);
    } catch (err) {
      console.error(err);
      setError(`Error: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function loadDetails(pid: string) {
    try {
      setSelectedPid(pid);
      setDetails(null);
      setDetailsError("");
      setDetailsLoading(true);

      const result = await invoke<ProcessDetails | null>(
        "get_process_details",
        { pid }
      );
      if (!result) {
        setDetailsError("Process not found (it may have exited).");
      } else {
        setDetails(result);
      }
    } catch (err) {
      console.error(err);
      setDetailsError(`Error: ${String(err)}`);
    } finally {
      setDetailsLoading(false);
    }
  }

  async function kill(pid: string) {
    pid = pid.trim();
    try {
      setKillMessage("");
      setStatusMessage("");
      setError("");
      const killedCount = await invoke<number>("kill_by_PID", { pid });
      setKillMessage(`Killed ${killedCount} processes matching "${pid}".`);
      await loadProcesses();
    } catch (err) {
      console.error(err);
      setError(`Error: ${String(err)}`);
    }
  }

  async function suspendProcess(pid: string, name: string) {
    try {
      setError("");
      setKillMessage("");
      const ok = await invoke<boolean>("suspend_process", { pid });
      if (!ok) {
        setError(`Failed to suspend ${name} (PID ${pid}).`);
        return;
      }

      setSuspended((prev) => ({ ...prev, [pid]: true }));
      setStatusMessage(`Suspended ${name} (PID ${pid}).`);
    } catch (err) {
      console.error(err);
      setError(`Error: ${String(err)}`);
    }
  }

  async function resumeProcess(pid: string, name: string) {
    try {
      setError("");
      setKillMessage("");
      const ok = await invoke<boolean>("resume_process", { pid });
      if (!ok) {
        setError(`Failed to resume ${name} (PID ${pid}).`);
        return;
      }

      setSuspended((prev) => {
        const next = { ...prev };
        delete next[pid];
        return next;
      });
      setStatusMessage(`Resumed ${name} (PID ${pid}).`);
    } catch (err) {
      console.error(err);
      setError(`Error: ${String(err)}`);
    }
  }

  async function viewProcessTree(pid: string, name: string) {
    try {
      setTreeLoading(true);
      setTreeError("");
      setTree(null);
      const result = await invoke<ProcessTreeNode | null>("get_process_tree", {
        pid,
      });
      if (!result) {
        setTreeError(`Could not build process tree for ${name} (PID ${pid}).`);
        return;
      }
      setTree(result);
    } catch (err) {
      console.error(err);
      setTreeError(`Error: ${String(err)}`);
    } finally {
      setTreeLoading(false);
    }
  }

  useEffect(() => {
    loadProcesses();
  }, []);

  // FILTER
  const filteredProcesses = processes.filter((p) => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return true;
    return (
      p.name.toLowerCase().includes(term) ||
      p.pid.toString().toLowerCase().includes(term)
    );
  });

  // SORT (including CPU & memory asc/desc)
  const sortedProcesses = [...filteredProcesses].sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case "pid":
        cmp = Number(a.pid) - Number(b.pid);
        break;
      case "name":
        cmp = a.name.localeCompare(b.name);
        break;
      case "cpu":
        cmp = a.cpu - b.cpu;
        break;
      case "memory":
        cmp = a.memory_kb - b.memory_kb;
        break;
    }
    return sortDirection === "asc" ? cmp : -cmp;
  });

  // Pagination: visible slice of sorted + filtered processes
  const visibleProcesses = sortedProcesses.slice(0, visibleCount);
  const canLoadMore = visibleCount < sortedProcesses.length;

  return (
    <main className="app-container">
      <h1>OS Process Viewer</h1>
      <p>
        List, <b>search</b>, inspect, kill, suspend, resume, view{" "}
        <b>process tree</b>, see <b>per-process CPU & memory graphs</b>, and
        sort by <b>CPU / Memory ascending or descending</b>.
      </p>

      {/* ====== TOTAL GRAPHS ====== */}
      <div className="charts-row">
        <MiniLineChart
          data={usageHistory}
          type="cpu"
          label="Total CPU (sum of all processes)"
          unit="%"
        />
        <MiniLineChart
          data={usageHistory}
          type="mem"
          label="Total Memory (sum of all processes)"
          unit="MB"
        />
      </div>

      {/* ====== TOOLBAR ====== */}
      <div className="toolbar" style={{ flexWrap: "wrap", gap: "0.75rem" }}>
        <button onClick={loadProcesses} disabled={loading}>
          {loading ? "Loading..." : "Refresh Processes (+ update graphs)"}
        </button>

        {/* SEARCH */}
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setVisibleCount(10); // reset pagination on new search
          }}
          placeholder='Search by name or PID (e.g. "python", "8080")'
          style={{
            padding: "0.3rem 0.5rem",
            borderRadius: "6px",
            border: "1px solid #4b5563",
            background: "#020617",
            color: "#e5e7eb",
            minWidth: "260px",
          }}
        />

        {error && <span className="error">{error}</span>}
        {killMessage && (
          <span style={{ color: "#22c55e", fontSize: "0.9rem" }}>
            {killMessage}
          </span>
        )}
        {statusMessage && (
          <span style={{ color: "#38bdf8", fontSize: "0.9rem" }}>
            {statusMessage}
          </span>
        )}
      </div>

      {/* ====== TABLE ====== */}
      <table className="proc-table">
        <thead>
          <tr>
            <th
              className="sortable-header"
              onClick={() => handleSort("pid")}
            >
              PID {renderSortIndicator("pid")}
            </th>
            <th
              className="sortable-header"
              onClick={() => handleSort("name")}
            >
              Name {renderSortIndicator("name")}
            </th>
            <th>Status</th>
            <th
              className="right sortable-header"
              onClick={() => handleSort("cpu")}
            >
              CPU % {renderSortIndicator("cpu")}
            </th>
            <th
              className="right sortable-header"
              onClick={() => handleSort("memory")}
            >
              Memory (KB) {renderSortIndicator("memory")}
            </th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {visibleProcesses.map((p) => (
            <tr
              key={p.pid}
              className={p.pid === selectedPid ? "selected" : ""}
            >
              <td>{p.pid}</td>
              <td>{p.name}</td>
              <td>
                {suspended[p.pid] ? (
                  <span style={{ color: "#facc15" }}>Suspended</span>
                ) : (
                  "-"
                )}
              </td>
              <td className="right">
                {p.cpu.toFixed(1)}
                <Sparkline history={procHistory[p.pid] || []} kind="cpu" />
              </td>
              <td className="right">
                {p.memory_kb}
                <Sparkline history={procHistory[p.pid] || []} kind="mem" />
              </td>
              <td>
                <button
                  style={{ marginRight: "0.25rem" }}
                  onClick={() => loadDetails(p.pid)}
                >
                  Details
                </button>
                <button
                  style={{ marginRight: "0.25rem" }}
                  onClick={() => suspendProcess(p.pid, p.name)}
                >
                  Suspend
                </button>
                <button
                  style={{ marginRight: "0.25rem" }}
                  onClick={() => resumeProcess(p.pid, p.name)}
                >
                  Resume
                </button>
                <button
                  style={{ marginRight: "0.25rem" }}
                  onClick={() => viewProcessTree(p.pid, p.name)}
                >
                  View Tree
                </button>
                <button
                  onClick={() => kill(p.pid)}
                  style={{
                    backgroundColor: "#7f1d1d",
                    borderColor: "#b91c1c",
                  }}
                >
                  Kill
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {sortedProcesses.length === 0 && !loading && !error && (
        <p>No processes match your search.</p>
      )}

      {/* Load more button */}
      {canLoadMore && (
        <div style={{ marginTop: "0.5rem" }}>
          <button onClick={() => setVisibleCount((c) => c + 10)}>
            Load 10 more ({visibleCount}/{sortedProcesses.length})
          </button>
        </div>
      )}

      {/* ====== DETAILS PANEL ====== */}
      {selectedPid && (
        <div className="details-panel">
          <h2>Process details (PID {selectedPid})</h2>

          {detailsLoading && <p>Loading details...</p>}
          {detailsError && <p className="error">{detailsError}</p>}

          {details && (
            <div className="details-grid">
              <div>
                <strong>Name:</strong> {details.name}
              </div>
              <div>
                <strong>Status:</strong> {details.status}
              </div>
              <div>
                <strong>CPU:</strong> {details.cpu.toFixed(1)}%
              </div>
              <div>
                <strong>Memory:</strong> {details.memory_kb} KB
              </div>
              <div className="full">
                <strong>Executable:</strong> {details.executable}
              </div>
              <div className="full">
                <strong>Working dir:</strong> {details.cwd}
              </div>
              <div className="full">
                <strong>Command line:</strong>{" "}
                {details.cmdline && details.cmdline.length
                  ? details.cmdline.join(" ")
                  : "(none)"}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====== TREE PANEL ====== */}
      <div className="tree-panel">
        <h2>Process Tree</h2>
        {treeLoading && <p>Loading process tree...</p>}
        {treeError && <p className="error">{treeError}</p>}
        {!treeLoading && !treeError && tree && (
          <ul className="tree-list">
            <ProcessTree node={tree} />
          </ul>
        )}
        {!treeLoading && !treeError && !tree && (
          <p>Select “View Tree” on a process to see its hierarchy.</p>
        )}
      </div>
    </main>
  );
}

export default App;
