import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "./api.js";
import { Button, Card, Error } from "./ui.jsx";
import { angleDiff, loadVision, median, readFace } from "./vision.js";

const NOTICE_VERSION = "v1";

// opens the front camera and can take a photo of the current frame
function useCamera() {
  const video = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let stream;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      .then((s) => { stream = s; video.current.srcObject = s; return video.current.play(); })
      .then(() => setReady(true))
      .catch((e) => setError(e.name === "NotAllowedError"
        ? "Camera permission was denied. Allow the camera in your browser settings, then reload."
        : "Could not open the camera: " + (e.message || "not available over this connection")));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);
  const snap = () => {
    const v = video.current, c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    return c.toDataURL("image/jpeg", 0.85);
  };
  return { video, ready, error, snap };
}

const Preview = ({ cam }) => (
  <video ref={cam.video} playsInline muted className="mb-4 w-full -scale-x-100 rounded-xl bg-black" />
);

export function Consent() {
  const nav = useNavigate();
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState("");
  async function accept() {
    try { await api("/consent", { method: "POST", body: { notice_version: NOTICE_VERSION } }); nav("/student/enroll"); }
    catch (e) { setError(e.message); }
  }
  return (
    <Card>
      <h2 className="mb-3 text-2xl font-bold">Privacy Notice</h2>
      <div className="mb-4 max-h-80 space-y-3 overflow-y-auto rounded-lg bg-[#0d1b36] p-4 text-sm text-slate-200">
        <p><b>What we collect.</b> Photos from your camera when you register your face and when you start an exam. Registration photos are turned into a face template, which is a list of numbers, and then encrypted. The photos themselves are not saved.</p>
        <p><b>Why.</b> To check that the person taking the exam is the registered student. Later versions will also alert your instructor to possible irregularities during the exam, such as no face in view, another person, looking away, or prohibited objects.</p>
        <p><b>Who sees it.</b> Your instructors for the exam and the system administrators. Alerts are only for human review. They are not proof of cheating, and no penalty is automatic.</p>
        <p><b>How long.</b> Your face template is deleted when you withdraw consent or at the end of the school term.</p>
        <p><b>Your rights.</b> Under the Data Privacy Act of 2012 you may access, correct, object to, and withdraw your data. Contact: [Cebu Eastern College Data Protection Officer, details to be added].</p>
        <p><b>If you decline.</b> Ask your instructor for another way to take the exam.</p>
      </div>
      <Error text={error} />
      <label className="mb-4 block text-sm"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I have read this notice and agree to the use of my face data as described.</label>
      <div className="flex gap-3"><Button disabled={!agree} onClick={accept}>I agree</Button><Link to="/student" className="p-3 text-slate-300">Not now</Link></div>
    </Card>
  );
}

const STEPS = ["Look straight at the camera", "Turn your head slightly to the left", "Turn your head slightly to the right"];

export function Enroll() {
  const nav = useNavigate();
  const cam = useCamera();
  const [shots, setShots] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true); setError("");
    try { await api("/face/enroll", { method: "POST", body: { images: shots } }); nav("/student"); }
    catch (e) { setError(e.message); setShots([]); }
    finally { setBusy(false); }
  }

  return (
    <Card>
      <h2 className="mb-1 text-2xl font-bold">Register your face</h2>
      <p className="mb-3 text-sm text-slate-300">Sit in good light, with only you in view. Take 3 photos.</p>
      <Error text={error || cam.error} />
      <Preview cam={cam} />
      {shots.length < 3 ? (
        <>
          <p className="mb-3">Photo {shots.length + 1} of 3: {STEPS[shots.length]}</p>
          <Button disabled={!cam.ready} onClick={() => setShots([...shots, cam.snap()])}>Take photo</Button>
        </>
      ) : (
        <>
          <div className="mb-3 flex gap-2">{shots.map((s, i) => <img key={i} src={s} className="h-20 -scale-x-100 rounded" />)}</div>
          <div className="flex gap-3"><Button disabled={busy} onClick={save}>{busy ? "Checking..." : "Save my face"}</Button>
            <button className="text-slate-300" onClick={() => setShots([])}>Retake</button></div>
        </>
      )}
    </Card>
  );
}

const MESSAGES = {
  no_face: "No face found. Move into view and face the camera.",
  multiple_faces: "More than one face is visible. Only you should be in view.",
  mismatch: "We could not match you to your registered face. Improve the light and try again.",
};

const PROMPTS = ["Look straight at the camera", "Slowly turn your head to one side", "Now turn to the other side", "Look straight again"];

export function Verify() {
  const { sid } = useParams();
  const nav = useNavigate();
  const cam = useCamera();
  const [step, setStep] = useState(-1);    // -1 = loading the face tools
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);

  async function check() {
    try {
      const r = await api("/face/verify", { method: "POST", body: { session_id: sid, image: cam.snap() } });
      if (r.result === "match") { setMsg("Identity confirmed. Starting your exam..."); setTimeout(() => nav("/student/exam/" + sid), 800); }
      else { setError(MESSAGES[r.result]); setStep(4); }
    } catch (e) { setError(e.message); setStep(4); }
  }

  // liveness: the student must turn their head both ways and return to the front before the photo is checked
  useEffect(() => {
    if (!cam.ready) return;
    let stop = false, timer, current = 0, center = null, dir = 0;
    const seen = [];
    setStep(-1); setError("");
    loadVision().then(({ face }) => {
      setStep(0);
      const tick = () => {
        if (stop) return;
        try {
          const f = readFace(face.detectForVideo(cam.video.current, performance.now()));
          if (f.n === 1) {
            if (current === 0) {
              seen.push(f.yaw);
              if (seen.length >= 8) { center = median(seen); current = 1; setStep(1); }
            } else {
              const y = angleDiff(f.yaw, center);
              if (current === 1 && Math.abs(y) > 20) { dir = Math.sign(y); current = 2; setStep(2); }
              else if (current === 2 && Math.sign(y) === -dir && Math.abs(y) > 20) { current = 3; setStep(3); }
              else if (current === 3 && Math.abs(y) < 8) { current = 4; setStep(4); stop = true; check(); return; }
            }
          }
        } catch (e) { /* skip frame */ }
        timer = setTimeout(tick, 120);
      };
      tick();
    }).catch((e) => setError("Could not load the face tools: " + e.message));
    return () => { stop = true; clearTimeout(timer); };
  }, [cam.ready, round]);

  return (
    <Card>
      <h2 className="mb-1 text-2xl font-bold">Identity verification</h2>
      <p className="mb-3 text-sm text-slate-300">Sit alone in good light. Follow the instructions.</p>
      <Error text={error || cam.error} />
      {msg && <p className="mb-4 rounded-lg bg-green-900/60 p-3 text-green-200">{msg}</p>}
      <Preview cam={cam} />
      <p className="mb-4 text-lg font-medium">{step < 0 ? "Loading face tools..." : step < 4 ? PROMPTS[step] : msg || (error ? "" : "Checking...")}</p>
      <div className="flex gap-3">
        {error && step === 4 && <Button onClick={() => setRound(round + 1)}>Try again</Button>}
        <Link to="/student" className="p-3 text-slate-300">Back</Link>
      </div>
    </Card>
  );
}
