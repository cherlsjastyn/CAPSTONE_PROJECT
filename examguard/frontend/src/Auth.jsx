import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "./api.js";
import { Button, Card, Error, Field } from "./ui.jsx";

export function Landing() {
  return (
    <Card>
      <h1 className="text-center text-3xl font-bold">EXAMGUARD</h1>
      <p className="mb-6 text-center text-slate-300">Cebu Eastern College, Inc. · AI-Integrated Solution</p>
      <div className="grid grid-cols-2 gap-4">
        <Link to="/login/student" className="rounded-xl bg-[#0d1b36] p-6 text-center hover:ring-2 ring-blue-500">
          <div className="text-xl font-semibold">Student</div>
          <div className="text-sm text-slate-400">Take your exam</div>
        </Link>
        <Link to="/login/faculty" className="rounded-xl bg-[#0d1b36] p-6 text-center hover:ring-2 ring-blue-500">
          <div className="text-xl font-semibold">Faculty</div>
          <div className="text-sm text-slate-400">Monitor sessions</div>
        </Link>
      </div>
    </Card>
  );
}

export function Login({ portal, setUser }) {
  const [form, setForm] = useState({ login_id: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const student = portal === "student";

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const user = await api("/auth/login", { method: "POST", body: form });
      setUser(user);
      nav("/" + user.role);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-2xl font-bold">{student ? "Student Login" : "Faculty and Admin Login"}</h2>
      <p className="mb-6 text-slate-300">Enter your credentials to proceed</p>
      <form onSubmit={submit}>
        <Error text={error} />
        <Field label={student ? "Student ID" : "Email"} value={form.login_id}
          onChange={(e) => setForm({ ...form, login_id: e.target.value })} required />
        <Field label="Password" type="password" value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        <Button className="w-full" disabled={busy}>{busy ? "Logging in..." : "Login"}</Button>
      </form>
      <div className="mt-4 flex justify-between text-sm text-blue-300">
        <Link to="/">Back to landing</Link>
        {student && <Link to="/register">Create account</Link>}
      </div>
    </Card>
  );
}

export function Register() {
  const [sections, setSections] = useState([]);
  const [form, setForm] = useState({ student_no: "", full_name: "", password: "", section_id: "" });
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => { api("/auth/sections").then(setSections).catch(() => {}); }, []);

  async function submit(e) {
    e.preventDefault();
    setError("");
    try {
      await api("/auth/register", { method: "POST", body: { ...form, section_id: Number(form.section_id) } });
      setDone(true);
    } catch (err) {
      setError(err.message);
    }
  }

  if (done)
    return (
      <Card>
        <h2 className="text-2xl font-bold">Registration sent</h2>
        <p className="my-4 text-slate-300">Your account needs approval before you can log in.</p>
        <Link to="/login/student" className="text-blue-300">Back to login</Link>
      </Card>
    );

  return (
    <Card>
      <h2 className="mb-4 text-2xl font-bold">Student Registration</h2>
      <form onSubmit={submit}>
        <Error text={error} />
        <Field label="Student ID" value={form.student_no} onChange={(e) => setForm({ ...form, student_no: e.target.value })} required />
        <Field label="Full name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required />
        <Field label="Password (8+ characters)" type="password" minLength={8} value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        <label className="block mb-4">
          <span className="block mb-1 text-sm text-slate-300">Section</span>
          <select className="w-full rounded-lg border border-slate-600 bg-[#0d1b36] p-3" required
            value={form.section_id} onChange={(e) => setForm({ ...form, section_id: e.target.value })}>
            <option value="">Choose your section</option>
            {sections.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.school_year})</option>)}
          </select>
        </label>
        <Button className="w-full">Register</Button>
      </form>
      <Link to="/login/student" className="mt-4 block text-sm text-blue-300">Back to login</Link>
    </Card>
  );
}
