import { useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { angleDiff, loadVision, median, readFace } from "./vision.js";

// Watches the student's camera during the exam and sends what it sees to the server every 2 seconds.
export function useMonitor(sid, enabled) {
  const video = useRef(null);
  const [status, setStatus] = useState("Starting camera...");

  useEffect(() => {
    if (!enabled) return;
    let stop = false, stream, timer;
    const queue = [], calib = [];
    let base = null, lastObj = 0, lastSend = 0, lastCheck = 0, lastFrame = 0;

    async function send() {
      const batch = queue.splice(0);
      if (!batch.length) return;
      try {
        await api(`/student/sessions/${sid}/signals`, { method: "POST", body: { samples: batch.slice(-200) } });
        setStatus("Monitoring active");
      } catch (e) {
        queue.unshift(...batch);              // keep the data and retry when the connection returns
        queue.splice(0, Math.max(0, queue.length - 300));
        setStatus("Connection problem. Monitoring continues on this device");
      }
    }

    function sendFrame() {   // a small picture so faculty can see the student
      const v = video.current, c = document.createElement("canvas");
      c.width = 240; c.height = Math.round((240 * v.videoHeight) / v.videoWidth);
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      api(`/student/sessions/${sid}/frame`, { method: "POST", body: { image: c.toDataURL("image/jpeg", 0.6) } }).catch(() => {});
    }

    async function recheck() {
      const v = video.current, c = document.createElement("canvas");
      c.width = 320; c.height = Math.round((320 * v.videoHeight) / v.videoWidth);
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      api(`/student/sessions/${sid}/recheck`, { method: "POST", body: { image: c.toDataURL("image/jpeg", 0.8) } }).catch(() => {});
    }

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        stream.getVideoTracks()[0].onended = () => setStatus("Camera disconnected");
        video.current.srcObject = stream;
        await video.current.play();
        const keepAwake = () => navigator.wakeLock?.request("screen").catch(() => {});   // stop the phone screen from sleeping
        keepAwake();
        document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && keepAwake());
        const { face, objects } = await loadVision();
        setStatus("Monitoring active");

        const tick = () => {
          if (stop) return;
          try {
            const v = video.current, now = Date.now();
            if (v.readyState >= 2) {
              const f = readFace(face.detectForVideo(v, performance.now()));
              if (!base && f.n === 1) {                       // first 15 frames set what "looking at the screen" means
                calib.push(f);
                if (calib.length === 15) base = { yaw: median(calib.map((x) => x.yaw)), pitch: median(calib.map((x) => x.pitch)) };
              }
              const away = !!base && f.n === 1 &&
                (Math.abs(angleDiff(f.yaw, base.yaw)) > 25 || Math.abs(angleDiff(f.pitch, base.pitch)) > 20 || f.eyes > 0.6);
              let objs = null, persons = null;
              if (now - lastObj >= 1000) {
                lastObj = now;
                const det = objects.detectForVideo(v, performance.now()).detections.map((d) => d.categories[0]);
                objs = det.filter((c) => c.categoryName !== "person").map((c) => ({ l: c.categoryName, s: c.score }));
                persons = det.filter((c) => c.categoryName === "person").length;
              }
              queue.push({ t: now, faces: f.n, away, objs, persons });
              if (now - lastSend >= 2000) { lastSend = now; send(); }
              if (now - lastFrame >= 5000) { lastFrame = now; sendFrame(); }
              if (now - lastCheck >= 30000) { lastCheck = now; recheck(); }
            }
          } catch (e) { /* skip this frame */ }
          timer = setTimeout(tick, 300);
        };
        tick();
      } catch (e) {
        setStatus(e.name === "NotAllowedError" ? "Camera blocked. Allow it in your browser settings" : "Camera problem: " + e.message);
      }
    })();

    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [sid, enabled]);

  return { video, status };
}
