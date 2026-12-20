import { useEffect, useState } from "react";
import { api } from "./api.js";
import { Button, Card, Error, Field } from "./ui.jsx";

export default function Admin({ user, logout }) {
  const [users, setUsers] = useState([]);
  const [sections, setSections] = useState([]);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [section, setSection] = useState({ name: "", school_year: "" });
  const [staff, setStaff] = useState({ email: "", full_name: "", password: "", role: "faculty" });

  const load = () => {
    api(`/admin/users?page=${page}${filter ? "&status=" + filter : ""}`).then(setUsers).catch((e) => setError(e.message));
    api("/auth/sections").then(setSections).catch(() => {});
  };
  useEffect(load, [page, filter]);

  // run an action, then refresh the list
  const run = (fn) => async (e) => {
    e?.preventDefault();
    setError("");
    try { await fn(); load(); } catch (err) { setError(err.message); }
  };
  const change = (id, body) => run(() => api("/admin/users/" + id, { method: "PATCH", body }));

  return (
    <Card wide>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">User Management</h2>
          <p className="text-sm text-slate-400">Signed in as {user.full_name}</p>
        </div>
        <Button onClick={logout}>Logout</Button>
      </div>
      <Error text={error} />

      <div className="mb-3 flex gap-2">
        {["", "pending", "active", "disabled"].map((s) => (
          <button key={s} onClick={() => { setPage(1); setFilter(s); }}
            className={`rounded-lg px-3 py-1 text-sm ${filter === s ? "bg-blue-600" : "bg-[#0d1b36]"}`}>
            {s || "all"}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-slate-400"><tr><th className="p-2">Name</th><th>Login ID</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-slate-700">
                <td className="p-2">{u.full_name}</td><td>{u.login_id}</td><td>{u.role}</td><td>{u.status}</td>
                <td className="space-x-2">
                  {u.status !== "active" && <button className="text-green-400" onClick={change(u.id, { status: "active" })}>Activate</button>}
                  {u.status === "active" && u.id !== user.id && <button className="text-red-400" onClick={change(u.id, { status: "disabled" })}>Disable</button>}
                  <button className="text-blue-300" onClick={() => {
                    const p = window.prompt("New password (8+ characters) for " + u.full_name);
                    if (p) change(u.id, { new_password: p })();
                  }}>Reset password</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex gap-2 text-sm">
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page}</span>
        <button disabled={users.length < 50} onClick={() => setPage(page + 1)}>Next</button>
      </div>

      <div className="mt-8 grid gap-8 md:grid-cols-2">
        <form onSubmit={run(() => api("/admin/sections", { method: "POST", body: section }))}>
          <h3 className="mb-2 font-semibold">Add section</h3>
          <Field label="Name (e.g. BSIT 1-A)" value={section.name} onChange={(e) => setSection({ ...section, name: e.target.value })} required />
          <Field label="School year (e.g. 2026-2027)" value={section.school_year} onChange={(e) => setSection({ ...section, school_year: e.target.value })} required />
          <Button>Add section</Button>
          <p className="mt-2 text-sm text-slate-400">Existing: {sections.map((s) => s.name).join(", ") || "none"}</p>
        </form>
        <form onSubmit={run(() => api("/admin/staff", { method: "POST", body: staff }))}>
          <h3 className="mb-2 font-semibold">Add faculty or admin</h3>
          <Field label="Email" value={staff.email} onChange={(e) => setStaff({ ...staff, email: e.target.value })} required />
          <Field label="Full name" value={staff.full_name} onChange={(e) => setStaff({ ...staff, full_name: e.target.value })} required />
          <Field label="Password (8+ characters)" type="password" value={staff.password} onChange={(e) => setStaff({ ...staff, password: e.target.value })} required />
          <select className="mb-4 w-full rounded-lg border border-slate-600 bg-[#0d1b36] p-3"
            value={staff.role} onChange={(e) => setStaff({ ...staff, role: e.target.value })}>
            <option value="faculty">Faculty</option><option value="admin">Admin</option>
          </select>
          <Button>Add user</Button>
        </form>
      </div>
      <Thresholds />
      <Audit />
    </Card>
  );
}

const NAMES = {
  face_missing_s: "Face not detected: seconds before an alert",
  second_person_s: "Another person in view: seconds before an alert",
  gaze_away_s: "Looking away: seconds before an alert",
  departures: "Looking away: number of times in one minute",
  object_hits: "Phone or book: detections needed",
  object_window: "Phone or book: out of the last N checks",
  cooldown_s: "Same alert at most once every (seconds)",
  lost_after_s: "Camera signal lost after (seconds)",
};

function Thresholds() {
  const [vals, setVals] = useState(null);
  const [limits, setLimits] = useState({});
  const [msg, setMsg] = useState("");
  useEffect(() => { api("/admin/settings").then((d) => { setVals(d.values); setLimits(d.limits); }).catch((e) => setMsg(e.message)); }, []);
  async function save(e) {
    e.preventDefault();
    try { await api("/admin/settings", { method: "PUT", body: { values: vals } }); setMsg("Saved. New values apply to alerts from now on."); }
    catch (err) { setMsg(err.message); }
  }
  if (!vals) return <Error text={msg} />;
  return (
    <form onSubmit={save} className="mt-8">
      <h3 className="mb-1 font-semibold">AI alert thresholds</h3>
      <p className="mb-3 text-sm text-slate-400">Lower values raise more alerts. Change them only after testing.</p>
      <div className="grid gap-x-6 md:grid-cols-2">
        {Object.keys(NAMES).map((k) => (
          <label key={k} className="mb-3 block text-sm">
            <span className="mb-1 block text-slate-300">{NAMES[k]} ({limits[k]?.[0]} to {limits[k]?.[1]})</span>
            <input type="number" className="w-full rounded-lg border border-slate-600 bg-[#0d1b36] p-2"
              value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: Number(e.target.value) })} />
          </label>
        ))}
      </div>
      <Button>Save thresholds</Button>
      {msg && <span className="ml-3 text-sm text-slate-300">{msg}</span>}
    </form>
  );
}

function Audit() {
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (open) api("/admin/audit").then(setRows).catch(() => {}); }, [open]);
  return (
    <div className="mt-8">
      <button className="font-semibold text-blue-300" onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"} audit log</button>
      {open && (
        <table className="mt-2 w-full text-left text-sm">
          <thead className="text-slate-400"><tr><th className="p-2">Time</th><th>User</th><th>Action</th><th>Target</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i} className="border-t border-slate-700"><td className="p-2">{new Date(r.created_at).toLocaleString()}</td><td>{r.actor}</td><td>{r.action}</td><td>{r.target}</td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
