import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "./api.js";
import { Button, Card, Error, Field } from "./ui.jsx";

const fmt = (t) => (t ? new Date(t).toLocaleString() : "");
const localInput = (t) => {
  const d = new Date(t), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const input = "w-full rounded-lg border border-slate-600 bg-[#0d1b36] p-3 text-white";

export function FacultyHome({ user, logout }) {
  const [exams, setExams] = useState([]);
  const [error, setError] = useState("");
  const load = () => api("/exams").then(setExams).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function remove(id) {
    if (!window.confirm("Delete this exam?")) return;
    try { await api("/exams/" + id, { method: "DELETE" }); load(); } catch (e) { setError(e.message); }
  }

  return (
    <Card wide>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">Faculty Dashboard</h2>
          <p className="text-sm text-slate-400">Signed in as {user.full_name}</p>
        </div>
        <div className="flex gap-2">
          <Link to="/faculty/live" className="rounded-lg bg-green-700 px-4 py-3">Live monitoring</Link>
          <Link to="/faculty/new" className="rounded-lg bg-blue-600 px-4 py-3">+ Create exam</Link>
          <Button onClick={logout}>Logout</Button>
        </div>
      </div>
      <Error text={error} />
      {exams.length === 0 ? <p className="text-slate-400">No exams yet.</p> : (
        <table className="w-full text-left text-sm">
          <thead className="text-slate-400"><tr><th className="p-2">Title</th><th>Code</th><th>Status</th><th>Opens</th><th>Closes</th><th></th></tr></thead>
          <tbody>
            {exams.map((e) => (
              <tr key={e.id} className="border-t border-slate-700">
                <td className="p-2">{e.title}</td>
                <td className="font-mono text-lg">{e.code}</td>
                <td>{e.status}</td><td>{fmt(e.opens_at)}</td><td>{fmt(e.closes_at)}</td>
                <td className="space-x-3">
                  <Link className="text-blue-300" to={"/faculty/exams/" + e.id}>Results</Link>
                  <Link className="text-blue-300" to={"/faculty/exams/" + e.id + "/incidents"}>Incidents</Link>
                  <Link className="text-blue-300" to={"/faculty/exams/" + e.id + "/edit"}>Edit</Link>
                  <button className="text-red-400" onClick={() => remove(e.id)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

const blank = (type) => ({
  type, text: "", points: 1,
  options:
    type === "truefalse" ? [{ text: "True", is_correct: true }, { text: "False", is_correct: false }]
    : type === "mcq" ? [{ text: "", is_correct: true }, { text: "", is_correct: false }]
    : type === "essay" ? [] : [{ text: "", is_correct: true }],
});

function QuestionEditor({ q, n, onChange, onRemove }) {
  const set = (patch) => onChange({ ...q, ...patch });
  const setOpt = (i, patch) => set({ options: q.options.map((o, k) => (k === i ? { ...o, ...patch } : o)) });
  const pick = (i) => set({ options: q.options.map((o, k) => ({ ...o, is_correct: k === i })) });
  const choice = q.type === "mcq" || q.type === "truefalse";

  return (
    <div className="mb-4 rounded-xl bg-[#0d1b36] p-4">
      <div className="mb-2 flex gap-2">
        <select className={input} value={q.type} onChange={(e) => onChange({ ...blank(e.target.value), text: q.text, points: q.points })}>
          <option value="mcq">Multiple choice</option>
          <option value="truefalse">True or false</option>
          <option value="identification">Identification</option>
          <option value="enumeration">Enumeration</option>
          <option value="essay">Essay (graded by you)</option>
        </select>
        <input className={input + " !w-24"} type="number" min="1" title="Points" value={q.points}
          onChange={(e) => set({ points: e.target.value })} />
        <button type="button" className="text-red-400" onClick={onRemove}>Remove</button>
      </div>
      <textarea className={input + " mb-2"} placeholder={`Question ${n + 1}`} value={q.text}
        onChange={(e) => set({ text: e.target.value })} required />
      {!choice && q.type !== "essay" && (
        <p className="mb-1 text-sm text-slate-400">
          {q.type === "enumeration" ? "Accepted items (a student gets points for each one listed)" : "Accepted answers"}
        </p>
      )}
      {q.options.map((o, i) => (
        <div key={i} className="mb-2 flex items-center gap-2">
          {choice && <input type="radio" name={"correct" + n} checked={o.is_correct} onChange={() => pick(i)} title="Correct answer" />}
          <input className={input} value={o.text} readOnly={q.type === "truefalse"}
            placeholder={choice ? "Option" : "Answer"} onChange={(e) => setOpt(i, { text: e.target.value })} />
          {q.type !== "truefalse" && q.options.length > (choice ? 2 : 1) && (
            <button type="button" className="text-red-400" onClick={() => set({ options: q.options.filter((_, k) => k !== i) })}>x</button>
          )}
        </div>
      ))}
      {q.type !== "truefalse" && q.type !== "essay" && (
        <button type="button" className="text-sm text-blue-300"
          onClick={() => set({ options: [...q.options, { text: "", is_correct: false }] })}>+ Add {choice ? "option" : "answer"}</button>
      )}
    </div>
  );
}

export function ExamBuilder() {
  const nav = useNavigate();
  const { id } = useParams();   // present when editing
  const [sections, setSections] = useState([]);
  const [error, setError] = useState("");
  const [f, setF] = useState({ title: "", subject: "", instructions: "", section_id: "", duration_min: 30,
    opens_at: "", closes_at: "", max_attempts: 1, shuffle_q: false, shuffle_opt: false, show_score: true, status: "published" });
  const [questions, setQuestions] = useState([blank("mcq")]);
  useEffect(() => { api("/auth/sections").then(setSections).catch(() => {}); }, []);
  useEffect(() => {
    if (!id) return;
    api("/exams/" + id).then((x) => {
      setF({ title: x.title, subject: x.subject, instructions: x.instructions, section_id: String(x.section_id),
        duration_min: x.duration_min, opens_at: localInput(x.opens_at), closes_at: localInput(x.closes_at),
        max_attempts: x.max_attempts, shuffle_q: x.shuffle_q, shuffle_opt: x.shuffle_opt, show_score: x.show_score, status: x.status });
      setQuestions(x.questions.map((q) => ({ type: q.type, text: q.text, points: q.points, options: q.options })));
    }).catch((e) => setError(e.message));
  }, [id]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    setError("");
    try {
      const body = {
        ...f, section_id: Number(f.section_id), duration_min: Number(f.duration_min), max_attempts: Number(f.max_attempts),
        questions: questions.map((q) => ({
          type: q.type, text: q.text, points: Number(q.points),
          options: q.options.filter((o) => o.text.trim()).map((o) => ({ text: o.text, is_correct: o.is_correct })),
        })),
      };
      const exam = await api(id ? "/exams/" + id : "/exams", { method: id ? "PUT" : "POST", body });
      window.alert((id ? "Exam updated. " : "Exam created. ") + "Exam code: " + exam.code);
      nav("/faculty");
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Card wide>
      <h2 className="mb-4 text-2xl font-bold">{id ? "Edit Exam" : "Create New Exam"}</h2>
      <form onSubmit={save}>
        <Error text={error} />
        <div className="grid gap-x-4 md:grid-cols-2">
          <Field label="Exam title" value={f.title} onChange={set("title")} required />
          <Field label="Subject" value={f.subject} onChange={set("subject")} />
          <label className="mb-4 block"><span className="mb-1 block text-sm text-slate-300">Section</span>
            <select className={input} value={f.section_id} onChange={set("section_id")} required>
              <option value="">Choose a section</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.school_year})</option>)}
            </select></label>
          <Field label="Time limit (minutes)" type="number" min="1" value={f.duration_min} onChange={set("duration_min")} required />
          <Field label="Opens at" type="datetime-local" value={f.opens_at} onChange={set("opens_at")} required />
          <Field label="Closes at" type="datetime-local" value={f.closes_at} onChange={set("closes_at")} required />
          <Field label="Attempts allowed" type="number" min="1" max="5" value={f.max_attempts} onChange={set("max_attempts")} />
          <label className="mb-4 block"><span className="mb-1 block text-sm text-slate-300">Status</span>
            <select className={input} value={f.status} onChange={set("status")}>
              <option value="published">Published (students can enter)</option><option value="draft">Draft</option>
            </select></label>
        </div>
        <label className="mb-4 block"><span className="mb-1 block text-sm text-slate-300">Instructions</span>
          <textarea className={input} value={f.instructions} onChange={set("instructions")} /></label>
        <div className="mb-6 flex flex-wrap gap-6 text-sm">
          <label><input type="checkbox" checked={f.shuffle_q} onChange={set("shuffle_q")} /> Shuffle questions</label>
          <label><input type="checkbox" checked={f.shuffle_opt} onChange={set("shuffle_opt")} /> Shuffle options</label>
          <label><input type="checkbox" checked={f.show_score} onChange={set("show_score")} /> Show score to students</label>
        </div>
        <h3 className="mb-2 text-lg font-semibold">Questions</h3>
        {questions.map((q, i) => (
          <QuestionEditor key={i} q={q} n={i} onChange={(v) => setQuestions(questions.map((x, k) => (k === i ? v : x)))}
            onRemove={() => setQuestions(questions.filter((_, k) => k !== i))} />
        ))}
        <button type="button" className="mb-6 text-blue-300" onClick={() => setQuestions([...questions, blank("mcq")])}>+ Add question</button>
        <div className="flex gap-3"><Button>Save exam</Button><Link to="/faculty" className="p-3 text-slate-300">Cancel</Link></div>
      </form>
    </Card>
  );
}

function ScoreRow({ a, onSave }) {
  const [v, setV] = useState(a.score ?? "");
  return (
    <div className="mb-3 rounded-lg bg-[#0d1b36] p-3 text-sm">
      <p className="font-medium">{a.question} <span className="text-slate-400">({a.type}, {a.points} pts)</span></p>
      <p>Student: {a.student_answer || <i className="text-slate-500">no answer</i>}</p>
      {a.type !== "essay" && <p className="text-slate-400">Correct: {a.correct.join(", ")}</p>}
      {a.answer_id ? (
        <div className="mt-2 flex items-center gap-2">
          <input className={input + " !w-24"} type="number" step="0.5" min="0" max={a.points} value={v} onChange={(e) => setV(e.target.value)} />
          <button className="text-blue-300" onClick={() => onSave(a.answer_id, v)}>Save score</button>
          {a.score === null && <span className="text-yellow-400">needs grading</span>}
        </div>
      ) : <p className="text-slate-500">Not answered</p>}
    </div>
  );
}

export function ExamResults() {
  const { id } = useParams();
  const [rows, setRows] = useState([]);
  const [detail, setDetail] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState("");
  const loadRows = () => api(`/exams/${id}/results`).then(setRows).catch((e) => setError(e.message));
  useEffect(() => { loadRows(); }, [id]);

  const view = async (sid) => {
    setOpen(sid);
    try { setDetail(await api("/sessions/" + sid)); } catch (e) { setError(e.message); }
  };
  async function saveScore(aid, v) {
    setError("");
    try { await api(`/answers/${aid}/score`, { method: "PATCH", body: { score: Number(v) } }); await view(open); loadRows(); }
    catch (e) { setError(e.message); }
  }

  return (
    <Card wide>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-2xl font-bold">Exam Results</h2>
        <Link to="/faculty" className="text-blue-300">Back</Link>
      </div>
      <Error text={error} />
      <table className="w-full text-left text-sm">
        <thead className="text-slate-400"><tr><th className="p-2">Student</th><th>ID</th><th>Attempt</th><th>Status</th><th>Score</th><th></th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.session_id} className="border-t border-slate-700">
              <td className="p-2">{r.student}</td><td>{r.student_no}</td><td>{r.attempt}</td><td>{r.status}</td>
              <td>{r.score === null ? "-" : `${r.score} / ${r.max_points}`}{r.essays_waiting > 0 && <span className="ml-2 text-yellow-400">{r.essays_waiting} to grade</span>}</td>
              <td>{r.status === "submitted" && <button className="text-blue-300" onClick={() => view(r.session_id)}>Review</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="mt-2 text-slate-400">No one has taken this exam yet.</p>}
      {detail && open && (
        <div className="mt-6">
          <h3 className="mb-2 font-semibold">Answers (you can change any score)</h3>
          {detail.answers.map((a, i) => <ScoreRow key={i + ":" + (a.score ?? "x")} a={a} onSave={saveScore} />)}
        </div>
      )}
    </Card>
  );
}

const LABELS = { face_missing: "Face not detected", second_person: "Another person", gaze_away: "Looking away",
  unauthorized_object: "Unauthorized object", identity_mismatch: "Identity mismatch", monitoring_lost: "Monitoring lost" };

export function LiveMonitor() {
  const [data, setData] = useState({ students: [], alerts: [], stamp: 0 });
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let stop = false;
    const load = () => api("/faculty/live").then((d) => { if (!stop) { setData({ ...d, stamp: Date.now() }); setError(""); } }).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 3000);
    return () => { stop = true; clearInterval(t); };
  }, [tick]);

  async function mark(id, status) {
    const remarks = status === "confirmed" ? window.prompt("Remarks (optional)") : null;
    try { await api("/faculty/alerts/" + id, { method: "PATCH", body: { status, remarks } }); setTick(tick + 1); }
    catch (e) { setError(e.message); }
  }
  const fresh = data.alerts.filter((a) => a.status === "new");
  const shown = showAll ? data.alerts : fresh;
  const color = { monitoring: "text-green-400", "signal lost": "text-red-400", "setting up": "text-yellow-400" };

  return (
    <Card wide>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-2xl font-bold">Live Monitoring</h2>
        <Link to="/faculty" className="text-blue-300">Back</Link>
      </div>
      <Error text={error} />
      <div className="mb-4 grid grid-cols-2 gap-4 text-center">
        <div className="rounded-xl bg-[#0d1b36] p-4"><div className="text-3xl font-bold">{data.students.length}</div>Taking an exam now</div>
        <div className="rounded-xl bg-[#0d1b36] p-4"><div className="text-3xl font-bold text-red-400">{fresh.length}</div>New alerts</div>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {data.students.map((s) => (
          <div key={s.session_id} className="rounded-lg bg-[#0d1b36] p-2 text-sm">
            <div className="mb-1 flex aspect-[4/3] items-center justify-center overflow-hidden rounded bg-black text-xs text-slate-500">
              {s.state === "monitoring" ? (
                <img src={`/api/faculty/frame/${s.session_id}?t=${data.stamp}`} className="h-full w-full object-cover" alt=""
                  onError={(e) => { e.currentTarget.style.display = "none"; }} />
              ) : "no camera image"}
            </div>
            <div className="truncate font-medium">{s.student}</div>
            <div className="truncate text-xs text-slate-400">{s.exam}</div>
            <div className={color[s.state]}>{s.state}</div>
          </div>
        ))}
      </div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-semibold">Alerts</h3>
        <button className="text-sm text-blue-300" onClick={() => setShowAll(!showAll)}>{showAll ? "Show new only" : "Show all"}</button>
      </div>
      <p className="mb-3 text-xs text-slate-400">Alerts are AI observations for your review. They are not proof of cheating.</p>
      {shown.length === 0 && <p className="text-slate-400">No alerts.</p>}
      {shown.map((a) => (
        <div key={a.id} className={`mb-3 rounded-lg border-l-4 bg-[#0d1b36] p-3 text-sm ${a.severity === "high" ? "border-red-500" : "border-yellow-500"}`}>
          <div className="flex justify-between"><b>{LABELS[a.category] || a.category}</b><span className="text-slate-400">{fmt(a.created_at)}</span></div>
          <div>{a.student} · {a.exam}</div>
          <div className="text-slate-300">{a.explanation}{a.confidence !== null && ` (model score ${a.confidence})`}</div>
          {a.has_image && <details><summary className="cursor-pointer text-blue-300">View image</summary><img loading="lazy" src={`/api/faculty/alerts/${a.id}/image`} className="mt-2 w-64 rounded" alt="" /></details>}
          {a.status === "new" ? (
            <div className="mt-2 space-x-4">
              <button className="text-blue-300" onClick={() => mark(a.id, "reviewed")}>Mark reviewed</button>
              <button className="text-slate-300" onClick={() => mark(a.id, "dismissed")}>Dismiss</button>
              <button className="text-red-400" onClick={() => mark(a.id, "confirmed")}>Confirm violation</button>
            </div>
          ) : <div className="mt-1 text-slate-400">{a.status}{a.remarks && `: ${a.remarks}`}</div>}
        </div>
      ))}
    </Card>
  );
}

export function ExamIncidents() {
  const { id } = useParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api(`/exams/${id}/incidents`).then(setD).catch((e) => setError(e.message)); }, [id]);
  if (!d) return <Card><Error text={error} /></Card>;
  const chip = (label, n, cls = "") => <div key={label} className="rounded-xl bg-[#0d1b36] p-4 text-center"><div className={`text-2xl font-bold ${cls}`}>{n}</div><div className="text-sm text-slate-300">{label}</div></div>;
  return (
    <Card wide>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-2xl font-bold">Incidents: {d.title}</h2>
        <Link to="/faculty" className="text-blue-300">Back</Link>
      </div>
      <p className="mb-4 text-xs text-slate-400">AI alerts are observations for review. Only alerts you marked "confirmed" count as violations.</p>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {chip("Total alerts", d.total)}
        {chip("Confirmed", d.by_status.confirmed || 0, "text-red-400")}
        {chip("Dismissed", d.by_status.dismissed || 0)}
        {chip("Not yet reviewed", d.by_status.new || 0, "text-yellow-400")}
      </div>
      <h3 className="mb-2 font-semibold">By type</h3>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
        {Object.entries(d.by_category).map(([k, n]) => chip(LABELS[k] || k, n))}
      </div>
      <h3 className="mb-2 font-semibold">By student</h3>
      <table className="mb-6 w-full text-left text-sm">
        <thead className="text-slate-400"><tr><th className="p-2">Student</th><th>ID</th><th>Alerts</th><th>Confirmed</th></tr></thead>
        <tbody>{d.students.map((s) => <tr key={s.student_no} className="border-t border-slate-700"><td className="p-2">{s.student}</td><td>{s.student_no}</td><td>{s.alerts}</td><td>{s.confirmed}</td></tr>)}</tbody>
      </table>
      <h3 className="mb-2 font-semibold">History</h3>
      <table className="w-full text-left text-sm">
        <thead className="text-slate-400"><tr><th className="p-2">Time</th><th>Student</th><th>Type</th><th>Detail</th><th>Status</th></tr></thead>
        <tbody>{d.alerts.map((a) => (
          <tr key={a.id} className="border-t border-slate-700"><td className="p-2">{fmt(a.created_at)}</td><td>{a.student}</td><td>{LABELS[a.category] || a.category}</td><td>{a.explanation}</td><td>{a.status}{a.remarks && `: ${a.remarks}`}</td></tr>
        ))}</tbody>
      </table>
      {d.alerts.length === 0 && <p className="mt-2 text-slate-400">No alerts for this exam.</p>}
    </Card>
  );
}
