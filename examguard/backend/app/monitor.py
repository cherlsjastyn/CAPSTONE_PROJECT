import base64
import copy
from datetime import timedelta
from typing import Literal
import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from .database import get_db
from .exams import my_session
from .face import THRESHOLD, active_consent, embed, fernet, find_faces, read_image, similarity
from .models import (Alert, AlertEvidence, AuditLog, Exam, ExamSession, FaceTemplate, LiveFrame, MonitorState,
                     MonitoringRecord, Setting, User, new_id, now)
from .security import require
import json

router = APIRouter(prefix="/api", tags=["monitoring"])
student = require("student")
faculty = require("faculty")

# Starting values. Tune them with real tests.
RULES = {"face_missing_s": 5, "second_person_s": 3, "gaze_away_s": 4, "departures": 5,
         "object_hits": 6, "object_window": 10, "cooldown_s": 60, "lost_after_s": 20}

LIMITS = {"face_missing_s": (2, 60), "second_person_s": (1, 60), "gaze_away_s": (2, 60), "departures": (2, 20),
          "object_hits": (2, 10), "object_window": (5, 30), "cooldown_s": (10, 600), "lost_after_s": (10, 120)}


def load_rules(db: Session) -> dict:
    row = db.get(Setting, "rules")
    return {**RULES, **(row.value if row else {})}


class Obj(BaseModel):
    l: str = Field(max_length=30)
    s: float


class Sample(BaseModel):
    t: int                                   # milliseconds
    faces: int = Field(ge=0, le=10)
    away: bool = False
    objs: list[Obj] | None = Field(None, max_length=20)   # None = no object check this time
    persons: int | None = Field(None, ge=0, le=20)


class Signals(BaseModel):
    samples: list[Sample] = Field(max_length=200)


class Recheck(BaseModel):
    image: str


class Frame(BaseModel):
    image: str


def raise_alert(db: Session, sid: str, attach: bool = True, **fields):
    """Saves an alert and attaches the student's newest camera frame as its still image."""
    alert = Alert(id=new_id(), session_id=sid, **fields)
    db.add(alert)
    frame = db.get(LiveFrame, sid) if attach else None
    if frame:
        db.flush()
        db.add(AlertEvidence(alert_id=alert.id, image=frame.image))


class Review(BaseModel):
    status: Literal["reviewed", "dismissed", "confirmed"]
    remarks: str | None = Field(None, max_length=1000)


def run_rules(st: dict, s: Sample, R: dict) -> list[dict]:
    """Turns raw detections into incidents: a detection must last or repeat before it raises an alert."""
    out, t = [], s.t / 1000
    for k in ("start", "last", "hist"):
        st.setdefault(k, {})
    st.setdefault("departs", [])

    def held(key, cond):
        if not cond:
            st["start"].pop(key, None)
            return 0.0
        return t - st["start"].setdefault(key, t)

    def fire(key, category, severity, text, conf=None):
        if t - st["last"].get(key, -1e9) < R["cooldown_s"]:
            return
        st["last"][key] = t
        out.append({"category": category, "severity": severity, "confidence": conf, "explanation": text})

    d = held("noface", s.faces == 0)
    if d >= R["face_missing_s"]:
        fire("noface", "face_missing", "medium", f"Face out of view for {int(d)} seconds")

    if s.persons is not None:
        st["persons"] = s.persons
    d = held("second", s.faces >= 2 or st.get("persons", 0) >= 2)
    if d >= R["second_person_s"]:
        fire("second", "second_person", "high", f"A second person was in view for {int(d)} seconds")

    away = s.away and s.faces == 1
    d = held("away", away)
    if away and not st.get("was_away"):
        st["departs"] = [x for x in st["departs"] if t - x < 60] + [t]
    st["was_away"] = away
    if d >= R["gaze_away_s"]:
        fire("away", "gaze_away", "medium", f"Looking away from the screen for {int(d)} seconds")
    elif len(st["departs"]) >= R["departures"]:
        fire("departs", "gaze_away", "medium", f"Looked away {len(st['departs'])} times within one minute")

    if s.objs is not None:
        for label in ("cell phone", "book"):
            hit = max((o.s for o in s.objs if o.l == label), default=0.0)
            hist = (st["hist"].get(label, []) + [round(hit, 3)])[-R["object_window"]:]
            st["hist"][label] = hist
            n = sum(1 for x in hist if x > 0)
            if n >= R["object_hits"]:
                fire("obj:" + label, "unauthorized_object", "high",
                     f"{label.capitalize()} seen in {n} of the last {len(hist)} checks", max(hist))
    return out


def load_state(db: Session, sid: str) -> MonitorState:
    return db.get(MonitorState, sid) or MonitorState(session_id=sid, state={})


@router.post("/student/sessions/{sid}/signals")
def signals(sid: str, data: Signals, user: User = Depends(student), db: Session = Depends(get_db)):
    s = my_session(db, sid, user)
    if s.status != "in_progress":
        raise HTTPException(409, "The exam is not in progress")
    row = load_state(db, sid)
    st = copy.deepcopy(row.state or {})
    rules = load_rules(db)
    for sample in sorted(data.samples, key=lambda x: x.t):
        for a in run_rules(st, sample, rules):
            raise_alert(db, sid, **a)
    row.state, row.updated_at = st, now()
    db.add(row)
    db.commit()
    return {"ok": True}


@router.post("/student/sessions/{sid}/recheck")
def recheck(sid: str, data: Recheck, user: User = Depends(student), db: Session = Depends(get_db)):
    s = my_session(db, sid, user)
    template = db.get(FaceTemplate, user.id)
    if s.status != "in_progress" or not template or not active_consent(db, user):
        raise HTTPException(409, "Cannot check identity now")
    img = read_image(data.image)
    faces = find_faces(img)
    if len(faces) != 1:
        return {"counted": False}   # missing or extra faces are handled by the signals
    stored = [np.array(v, dtype=np.float32).reshape(1, -1) for v in json.loads(fernet().decrypt(template.embeddings_encrypted))]
    live = embed(img, faces[0])
    score = max(similarity(live, v) for v in stored)
    row = load_state(db, sid)
    st = copy.deepcopy(row.state or {})
    st["id_fail"] = 0 if score >= THRESHOLD else st.get("id_fail", 0) + 1
    if st["id_fail"] >= 3:
        st["id_fail"] = 0
        raise_alert(db, sid, category="identity_mismatch", severity="high", confidence=round(score, 3),
                    explanation="The face did not match the registered student in 3 checks in a row")
    row.state, row.updated_at = st, now()
    db.add(row)
    db.commit()
    return {"counted": True}


@router.get("/faculty/live")
def live(user: User = Depends(faculty), db: Session = Depends(get_db)):
    t = now()
    rules = load_rules(db)
    rows = db.execute(select(ExamSession, Exam, User, MonitorState)
                      .join(Exam, Exam.id == ExamSession.exam_id).join(User, User.id == ExamSession.student_id)
                      .outerjoin(MonitorState, MonitorState.session_id == ExamSession.id)
                      .where(Exam.faculty_id == user.id, ExamSession.status == "in_progress")).all()
    verified = set(db.scalars(select(MonitoringRecord.session_id).where(
        MonitoringRecord.event_type == "identity_verified", MonitoringRecord.session_id.in_([r[0].id for r in rows]))))
    students = []
    for s, e, u, m in rows:
        if s.id not in verified or not m:
            students.append({"session_id": s.id, "student": u.full_name, "exam": e.title, "state": "setting up"})
            continue
        gap = (t - m.updated_at).total_seconds()
        if gap <= rules["lost_after_s"]:
            state = "monitoring"
        else:
            state = "signal lost"
            st = copy.deepcopy(m.state or {})
            if t.timestamp() - st.get("lost_at", 0) > 120:   # one alert per outage
                st["lost_at"] = t.timestamp()
                m.state = st
                raise_alert(db, s.id, attach=False, category="monitoring_lost", severity="medium",
                            explanation=f"No camera signal for {int(gap)} seconds")
        students.append({"session_id": s.id, "student": u.full_name, "exam": e.title, "state": state})
    old = select(Alert.id).join(ExamSession, ExamSession.id == Alert.session_id).join(
        Exam, Exam.id == ExamSession.exam_id).where(Exam.closes_at < t - timedelta(hours=24))
    db.execute(delete(AlertEvidence).where(AlertEvidence.alert_id.in_(old)))   # retention: 24 hours after the exam closes
    db.commit()
    alerts = db.execute(select(Alert, User, Exam).join(ExamSession, ExamSession.id == Alert.session_id)
                        .join(Exam, Exam.id == ExamSession.exam_id).join(User, User.id == ExamSession.student_id)
                        .where(Exam.faculty_id == user.id).order_by(Alert.created_at.desc()).limit(50)).all()
    with_image = set(db.scalars(select(AlertEvidence.alert_id).where(AlertEvidence.alert_id.in_([a.id for a, _, _ in alerts]))))
    return {"students": students,
            "alerts": [{"id": a.id, "student": u.full_name, "exam": e.title, "category": a.category,
                        "severity": a.severity, "confidence": None if a.confidence is None else float(a.confidence),
                        "explanation": a.explanation, "status": a.status, "remarks": a.remarks,
                        "created_at": a.created_at, "has_image": a.id in with_image} for a, u, e in alerts]}


@router.patch("/faculty/alerts/{aid}")
def review(aid: str, data: Review, user: User = Depends(faculty), db: Session = Depends(get_db)):
    a = db.get(Alert, aid)
    s = db.get(ExamSession, a.session_id) if a else None
    exam = db.get(Exam, s.exam_id) if s else None
    if not exam or exam.faculty_id != user.id:
        raise HTTPException(404, "Alert not found")
    a.status, a.remarks, a.reviewed_at = data.status, data.remarks, now()
    db.add(AuditLog(actor=user.login_id, action="review_alert:" + data.status, target=aid))
    db.commit()
    return {"status": a.status}


@router.post("/student/sessions/{sid}/frame", status_code=204)
def upload_frame(sid: str, data: Frame, user: User = Depends(student), db: Session = Depends(get_db)):
    s = my_session(db, sid, user)
    if s.status != "in_progress":
        raise HTTPException(409, "The exam is not in progress")
    raw = base64.b64decode(data.image.split(",", 1)[-1])
    if len(raw) > 200_000 or raw[:2] != b"\xff\xd8":
        raise HTTPException(400, "Invalid frame")
    row = db.get(LiveFrame, sid) or LiveFrame(session_id=sid)
    row.image, row.updated_at = raw, now()
    db.add(row)
    db.commit()


def own_session_for_faculty(db: Session, sid: str, user: User):
    s = db.get(ExamSession, sid)
    exam = db.get(Exam, s.exam_id) if s else None
    if not exam or exam.faculty_id != user.id:
        raise HTTPException(404, "Not found")


@router.get("/faculty/frame/{sid}")
def faculty_frame(sid: str, user: User = Depends(faculty), db: Session = Depends(get_db)):
    own_session_for_faculty(db, sid, user)
    f = db.get(LiveFrame, sid)
    if not f:
        raise HTTPException(404, "No frame")
    return Response(f.image, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get("/faculty/alerts/{aid}/image")
def alert_image(aid: str, user: User = Depends(faculty), db: Session = Depends(get_db)):
    a = db.get(Alert, aid)
    if not a:
        raise HTTPException(404, "Not found")
    own_session_for_faculty(db, a.session_id, user)
    ev = db.get(AlertEvidence, aid)
    if not ev:
        raise HTTPException(404, "No image")
    return Response(ev.image, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


def alert_row(a, u):
    return {"id": a.id, "student": u.full_name, "student_no": u.login_id, "category": a.category,
            "severity": a.severity, "confidence": None if a.confidence is None else float(a.confidence),
            "explanation": a.explanation, "status": a.status, "remarks": a.remarks, "created_at": a.created_at}


@router.get("/exams/{exam_id}/incidents")
def incidents(exam_id: str, user: User = Depends(faculty), db: Session = Depends(get_db)):
    exam = db.get(Exam, exam_id)
    if not exam or exam.faculty_id != user.id:
        raise HTTPException(404, "Exam not found")
    rows = db.execute(select(Alert, User).join(ExamSession, ExamSession.id == Alert.session_id)
                      .join(User, User.id == ExamSession.student_id)
                      .where(ExamSession.exam_id == exam_id).order_by(Alert.created_at)).all()
    by_category, by_status, per = {}, {}, {}
    for a, u in rows:
        by_category[a.category] = by_category.get(a.category, 0) + 1
        by_status[a.status] = by_status.get(a.status, 0) + 1
        p = per.setdefault(u.id, {"student": u.full_name, "student_no": u.login_id, "alerts": 0, "confirmed": 0})
        p["alerts"] += 1
        p["confirmed"] += a.status == "confirmed"
    return {"title": exam.title, "total": len(rows), "by_category": by_category, "by_status": by_status,
            "students": sorted(per.values(), key=lambda x: -x["alerts"]),
            "alerts": [alert_row(a, u) for a, u in rows]}
