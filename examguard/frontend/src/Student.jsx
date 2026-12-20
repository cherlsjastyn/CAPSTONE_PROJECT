import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "./api.js";
import { useMonitor } from "./Monitor.jsx";
import { Button, Card, Error, Field } from "./ui.jsx";

const fmt = (t) => (t ? new Date(t).toLocaleString() : "");
const input = "w-full rounded-lg border border-slate-600 bg-[#0d1b36] p-3 text-white";

export function StudentHome({ user, logout }) {
  const nav = useNavigate();
  const [exams, setExams] = useState([]);
  const [results, setResults] = useState([]);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [face, setFace] = useState(null);
  useEffect(() => {
    api("/consent/status").then(setFace).catch(() => {});
    api("/student/exams").then(setExams).catch((e) => setError(e.message));
    api("/student/results").then(setResults).catch(() => {});
  }, []);

  async function enter(e) {
    e.preventDefault();
    setError("");
    try {
      const { session_id } = await api("/student/exams/enter", { method: "POST", body: { code } });
      nav("/student/exam/" + session_id);
    } catch (err) { setError(err.message); }
  }

  return (
    <Card wide>
      <div className="mb-4 flex items-center justify-between">
        <div><h2 className="text-2xl font-bold">Welcome, {user.full_name}</h2></div>
        <Button onClick={logout}>Logout</Button>
      </div>
      {face && !face.consented && (
        <p className="mb-4 rounded-lg bg-yellow-900/60 p-3 text-yellow-100">Before your first exam, read the privacy notice and register your face. <Link className="underline" to="/student/consent">Start</Link></p>
      )}
      {face?.consented && !face.enrolled && (
        <p className="mb-4 rounded-lg bg-yellow-900/60 p-3 text-yellow-100">Your face is not registered yet. <Link className="underline" to="/student/enroll">Register now</Link></p>
      )}
      {face?.enrolled && (
        <p className="mb-4 text-sm text-green-300">Face registered. <button className="text-slate-300 underline" onClick={async () => {
          if (window.confirm("Withdraw consent and delete your face data? You will not be able to take exams until you register again.")) {
            await api("/consent", { method: "DELETE" }); setFace({ ...face, consented: false, enrolled: false });
          }
        }}>Withdraw consent</button></p>
      )}
      <form onSubmit={enter} className="mb-6 max-w-sm">
        <Error text={error} />
        <Field label="Enter the exam code from your instructor" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC123" required />
        <Button>Enter exam</Button>
      </form>
      <h3 className="mb-2 font-semibold">Your exams</h3>
      {exams.length === 0 ? <p className="mb-6 text-slate-400">No exams are open for your section.</p> : (
        <ul className="mb-6 space-y-2">
          {exams.map((x) => (
            <li key={x.id} className="rounded-lg bg-[#0d1b36] p-3 text-sm">
              <b>{x.title}</b> {x.subject && `· ${x.subject}`} · {x.duration_min} min · attempts {x.attempts_used}/{x.max_attempts}
              <div className="text-slate-400">Open {fmt(x.opens_at)} to {fmt(x.closes_at)}</div>
            </li>
          ))}
        </ul>
      )}
      <h3 className="mb-2 font-semibold">History</h3>
      <table className="w-full text-left text-sm">
        <thead className="text-slate-400"><tr><th className="p-2">Exam</th><th>Attempt</th><th>Status</th><th>Submitted</th><th>Score</th></tr></thead>
        <tbody>
          {results.map((r, i) => (
            <tr key={i} className="border-t border-slate-700">
              <td className="p-2">{r.exam}</td><td>{r.attempt}</td><td>{r.status}</td><td>{fmt(r.submitted_at)}</td>
              <td>{r.score !== null ? `${r.score} / ${r.max_points}` : r.status === "submitted" ? "Hidden or waiting for grading" : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function TakeExam() {
  const { sid } = useParams();
  const nav = useNavigate();
  const [exam, setExam] = useState(null);
  const [left, setLeft] = useState(null);
  const [status, setStatus] = useState("All answers saved");
  const [error, setError] = useState("");
  const [, redraw] = useState(0);
  const mon = useMonitor(sid, !!exam);
  const answers = useRef({});
  const pending = useRef(new Set());
  const timers = useRef({});
  const offset = useRef(0);   // server clock minus this device's clock
  const finishing = useRef(false);

  useEffect(() => {
    api("/student/sessions/" + sid).then((d) => {
      if (d.status !== "in_progress") return nav("/student");
      offset.current = new Date(d.server_time) - Date.now();
      d.questions.forEach((q) => { answers.current[q.id] = q.answer || {}; });
      setExam(d);
    }).catch((e) => (e.message === "Identity check needed" ? nav("/student/verify/" + sid) : setError(e.message)));
  }, [sid]);

  // send every unsaved answer; if the connection fails, keep them and try again
  async function flush() {
    for (const qid of [...pending.current]) {
      const a = answers.current[qid];
      try {
        await api(`/student/sessions/${sid}/answers/${qid}`, { method: "PUT", body: { option_id: a.option_id || null, text: a.text ?? null } });
        pending.current.delete(qid);
      } catch (e) {
        setStatus("No connection. Your answers are kept and will be sent again");
        return false;
      }
    }
    setStatus("All answers saved");
    return true;
  }

  function change(qid, patch, now) {
    answers.current[qid] = { ...answers.current[qid], ...patch };
    pending.current.add(qid);
    setStatus("Saving...");
    redraw((n) => n + 1);
    clearTimeout(timers.current[qid]);
    timers.current[qid] = setTimeout(flush, now ? 0 : 700);
  }

  async function finish() {
    if (finishing.current) return;
    finishing.current = true;
    await flush();
    try { await api(`/student/sessions/${sid}/submit`, { method: "POST" }); nav("/student"); }
    catch (e) { finishing.current = false; setError(e.message); }
  }

  useEffect(() => {
    if (!exam) return;
    const t = setInterval(() => {
      const ms = new Date(exam.ends_at) - (Date.now() + offset.current);
      setLeft(ms);
      if (ms <= 0) finish();
      else if (pending.current.size) flush();   // retry after a lost connection
    }, 1000);
    return () => clearInterval(t);
  }, [exam]);

  if (error && !exam) return <Card><Error text={error} /></Card>;
  if (!exam) return null;
  const secs = Math.max(0, Math.floor((left ?? 0) / 1000));
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

  const isDone = (q) => { const a = answers.current[q.id] || {}; return a.option_id || (a.text && a.text.trim()); };
  const answered = exam.questions.filter(isDone).length;

  return (
    <Card wide>
      <div className="fixed bottom-3 right-3 z-20 w-28 rounded-lg bg-black p-1 text-center text-[10px] text-slate-300">
        <video ref={mon.video} playsInline muted className="w-full -scale-x-100 rounded" />
        {mon.status}
      </div>
      <div className="sticky top-0 z-10 mb-4 flex items-center justify-between rounded-lg bg-[#172a4d] py-2">
        <div><h2 className="text-xl font-bold">{exam.title}</h2><p className="text-xs text-slate-400">{status}</p></div>
        <div className={`text-2xl font-mono ${secs < 60 ? "text-red-400" : ""}`}>{clock}</div>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {exam.questions.map((q, i) => (
          <a key={q.id} href={"#q-" + i}
            onClick={(e) => { e.preventDefault(); document.getElementById("q-" + i)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
            className={`h-9 w-9 rounded-lg text-center text-sm leading-9 ${isDone(q) ? "bg-green-700" : "bg-[#0d1b36] ring-1 ring-slate-600"}`}>
            {i + 1}
          </a>
        ))}
        <span className="ml-2 self-center text-sm text-slate-400">{answered} of {exam.questions.length} answered</span>
      </div>
      {exam.instructions && <p className="mb-4 whitespace-pre-line text-slate-300">{exam.instructions}</p>}
      <Error text={error} />
      {exam.questions.map((q, i) => {
        const a = answers.current[q.id] || {};
        return (
          <div key={q.id} id={"q-" + i} className="mb-4 scroll-mt-24 rounded-xl bg-[#0d1b36] p-4">
            <p className="mb-2 font-medium">{i + 1}. {q.text} <span className="text-sm text-slate-400">({q.points} pts)</span></p>
            {q.options.map((o) => (
              <label key={o.id} className="mb-1 block rounded-lg p-2 hover:bg-[#172a4d]">
                <input type="radio" name={q.id} checked={a.option_id === o.id} onChange={() => change(q.id, { option_id: o.id }, true)} /> {o.text}
              </label>
            ))}
            {q.type === "identification" && <input className={input} value={a.text || ""} onChange={(e) => change(q.id, { text: e.target.value })} />}
            {(q.type === "enumeration" || q.type === "essay") && (
              <textarea className={input} rows={q.type === "essay" ? 6 : 3} value={a.text || ""}
                placeholder={q.type === "enumeration" ? "Separate answers with commas or new lines" : ""}
                onChange={(e) => change(q.id, { text: e.target.value })} />
            )}
          </div>
        );
      })}
      <Button onClick={() => window.confirm("Submit your exam now?") && finish()}>Submit exam</Button>
    </Card>
  );
}
