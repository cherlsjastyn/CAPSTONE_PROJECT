import random
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session
from .database import get_db
from .models import (Answer, AuditLog, Exam, ExamSession, FaceTemplate, LiveFrame, MonitoringRecord,
                     Question, QuestionOption, StudentProfile, User, new_id, now)
from .security import require

router = APIRouter(prefix="/api", tags=["exams"])
faculty = require("faculty")
student = require("student")
PH = timezone(timedelta(hours=8))  # times without a zone are read as Philippine time
CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


# ---------- request shapes ----------
class OptionIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    is_correct: bool = False


class QuestionIn(BaseModel):
    type: Literal["mcq", "truefalse", "identification", "enumeration", "essay"]
    text: str = Field(min_length=1, max_length=5000)
    points: float = Field(1, gt=0, le=100)
    options: list[OptionIn] = []  # choices, or the accepted answers

    @model_validator(mode="after")
    def check(self):
        right = sum(o.is_correct for o in self.options)
        if self.type == "mcq" and (len(self.options) < 2 or right != 1):
            raise ValueError("Multiple choice needs 2 or more options and exactly 1 correct")
        if self.type == "truefalse" and (len(self.options) != 2 or right != 1):
            raise ValueError("True or false needs 2 options and exactly 1 correct")
        if self.type in ("identification", "enumeration") and not self.options:
            raise ValueError("Add at least one accepted answer")
        return self


class ExamIn(BaseModel):
    title: str = Field(min_length=1, max_length=150)
    subject: str = Field("", max_length=150)
    instructions: str = ""
    section_id: int
    duration_min: int = Field(ge=1, le=600)
    opens_at: datetime
    closes_at: datetime
    max_attempts: int = Field(1, ge=1, le=5)
    shuffle_q: bool = False
    shuffle_opt: bool = False
    show_score: bool = True
    status: Literal["draft", "published"] = "draft"
    questions: list[QuestionIn] = Field(min_length=1)


class AnswerIn(BaseModel):
    option_id: str | None = None
    text: str | None = Field(None, max_length=5000)


class Enter(BaseModel):
    code: str = Field(max_length=12)


class Score(BaseModel):
    score: float = Field(ge=0)


# ---------- helpers ----------
def aware(t: datetime) -> datetime:
    return t if t.tzinfo else t.replace(tzinfo=PH)


def own_exam(db: Session, exam_id: str, user: User) -> Exam:
    exam = db.get(Exam, exam_id)
    if not exam or exam.faculty_id != user.id:
        raise HTTPException(404, "Exam not found")
    return exam


def has_sessions(db: Session, exam_id: str) -> bool:
    return db.scalar(select(func.count()).select_from(ExamSession).where(ExamSession.exam_id == exam_id)) > 0


def wipe_questions(db: Session, exam_id: str):
    ids = db.scalars(select(Question.id).where(Question.exam_id == exam_id)).all()
    if ids:
        db.execute(delete(QuestionOption).where(QuestionOption.question_id.in_(ids)))
        db.execute(delete(Question).where(Question.exam_id == exam_id))


def fill(db: Session, exam: Exam, data: ExamIn):
    for f in ("title", "subject", "instructions", "section_id", "duration_min", "max_attempts",
              "shuffle_q", "shuffle_opt", "show_score", "status"):
        setattr(exam, f, getattr(data, f))
    exam.opens_at, exam.closes_at = aware(data.opens_at), aware(data.closes_at)
    if exam.closes_at <= exam.opens_at:
        raise HTTPException(400, "Closing time must be after opening time")
    if not exam.code:
        while True:
            exam.code = "".join(secrets.choice(CODE_CHARS) for _ in range(6))
            if not db.scalar(select(Exam.id).where(Exam.code == exam.code)):
                break
    db.add(exam)
    db.flush()
    wipe_questions(db, exam.id)
    for i, q in enumerate(data.questions):
        row = Question(id=new_id(), exam_id=exam.id, type=q.type, text=q.text, points=q.points, position=i)
        db.add(row)
        db.flush()
        for j, o in enumerate(q.options):
            db.add(QuestionOption(question_id=row.id, text=o.text.strip(), position=j,
                                  is_correct=o.is_correct or q.type in ("identification", "enumeration")))
    db.commit()


def exam_detail(db: Session, exam: Exam):
    out = {c: getattr(exam, c) for c in ("id", "title", "subject", "instructions", "code", "section_id",
           "duration_min", "opens_at", "closes_at", "max_attempts", "shuffle_q", "shuffle_opt",
           "show_score", "status")}
    out["questions"] = []
    for q in db.scalars(select(Question).where(Question.exam_id == exam.id).order_by(Question.position)):
        opts = db.scalars(select(QuestionOption).where(QuestionOption.question_id == q.id)
                          .order_by(QuestionOption.position))
        out["questions"].append({"id": q.id, "type": q.type, "text": q.text, "points": float(q.points),
                                 "options": [{"text": o.text, "is_correct": o.is_correct} for o in opts]})
    return out


# ---------- grading ----------
def norm(t: str | None) -> str:
    return re.sub(r"\s+", " ", (t or "").strip().casefold())


def grade(q: Question, a: Answer | None, opts: list[QuestionOption]) -> float | None:
    points = float(q.points)
    if q.type == "essay":
        return None  # a faculty member grades essays
    if q.type in ("mcq", "truefalse"):
        right = next((o.id for o in opts if o.is_correct), None)
        return points if a and a.option_id == right else 0.0
    accepted = {norm(o.text) for o in opts}
    if q.type == "identification":
        return points if a and norm(a.answer_text) in accepted else 0.0
    given = {norm(x) for x in re.split(r"[,;\n]+", a.answer_text or "") if x.strip()} if a else set()
    return round(points * len(given & accepted) / len(accepted), 2)


def session_total(db: Session, sid: str) -> float:
    total = db.scalar(select(func.coalesce(func.sum(Answer.final_score), 0)).where(Answer.session_id == sid))
    return float(total)


def finalize(db: Session, s: ExamSession):
    questions = db.scalars(select(Question).where(Question.exam_id == s.exam_id)).all()
    opts = db.scalars(select(QuestionOption).where(QuestionOption.question_id.in_([q.id for q in questions]))).all()
    saved = {a.question_id: a for a in db.scalars(select(Answer).where(Answer.session_id == s.id))}
    for q in questions:
        a = saved.get(q.id) or Answer(session_id=s.id, question_id=q.id)
        a.auto_score = a.final_score = grade(q, saved.get(q.id), [o for o in opts if o.question_id == q.id])
        db.add(a)
    db.flush()
    db.execute(delete(LiveFrame).where(LiveFrame.session_id == s.id))   # no camera frame is kept after the exam
    s.status, s.submitted_at, s.score = "submitted", now(), session_total(db, s.id)
    db.commit()


def close_if_expired(db: Session, s: ExamSession):
    if s.status == "in_progress" and now() > s.ends_at + timedelta(seconds=5):
        finalize(db, s)


def my_session(db: Session, sid: str, user: User) -> ExamSession:
    s = db.get(ExamSession, sid)
    if not s or s.student_id != user.id:
        raise HTTPException(404, "Session not found")
    close_if_expired(db, s)
    return s


# ---------- faculty ----------
@router.post("/exams", status_code=201)
def create_exam(data: ExamIn, user: User = Depends(faculty), db: Session = Depends(get_db)):
    exam = Exam(faculty_id=user.id, code="")
    fill(db, exam, data)
    return exam_detail(db, exam)


@router.get("/exams")
def my_exams(user: User = Depends(faculty), db: Session = Depends(get_db)):
    rows = db.scalars(select(Exam).where(Exam.faculty_id == user.id).order_by(Exam.opens_at.desc()))
    return [{"id": e.id, "title": e.title, "code": e.code, "status": e.status, "section_id": e.section_id,
             "opens_at": e.opens_at, "closes_at": e.closes_at} for e in rows]


@router.get("/exams/{exam_id}")
def get_exam(exam_id: str, user: User = Depends(faculty), db: Session = Depends(get_db)):
    return exam_detail(db, own_exam(db, exam_id, user))


@router.put("/exams/{exam_id}")
def update_exam(exam_id: str, data: ExamIn, user: User = Depends(faculty), db: Session = Depends(get_db)):
    exam = own_exam(db, exam_id, user)
    if has_sessions(db, exam_id):
        raise HTTPException(409, "Students have already started this exam, so it cannot be edited")
    fill(db, exam, data)
    return exam_detail(db, exam)


@router.delete("/exams/{exam_id}", status_code=204)
def delete_exam(exam_id: str, user: User = Depends(faculty), db: Session = Depends(get_db)):
    exam = own_exam(db, exam_id, user)
    if has_sessions(db, exam_id):
        raise HTTPException(409, "Students have already started this exam, so it cannot be deleted")
    wipe_questions(db, exam_id)
    db.delete(exam)
    db.commit()


@router.get("/exams/{exam_id}/results")
def exam_results(exam_id: str, user: User = Depends(faculty), db: Session = Depends(get_db)):
    own_exam(db, exam_id, user)
    max_points = float(db.scalar(select(func.coalesce(func.sum(Question.points), 0)).where(Question.exam_id == exam_id)))
    out = []
    for s in db.scalars(select(ExamSession).where(ExamSession.exam_id == exam_id)):
        close_if_expired(db, s)
        who = db.get(User, s.student_id)
        waiting = db.scalar(select(func.count()).select_from(Answer).where(
            Answer.session_id == s.id, Answer.final_score.is_(None))) if s.status == "submitted" else 0
        out.append({"session_id": s.id, "student": who.full_name, "student_no": who.login_id,
                    "attempt": s.attempt_no, "status": s.status, "submitted_at": s.submitted_at,
                    "score": None if s.score is None else float(s.score), "max_points": max_points,
                    "essays_waiting": waiting})
    return out


@router.get("/sessions/{sid}")
def grading_view(sid: str, user: User = Depends(faculty), db: Session = Depends(get_db)):
    s = db.get(ExamSession, sid)
    if not s:
        raise HTTPException(404, "Session not found")
    own_exam(db, s.exam_id, user)
    out = []
    for q in db.scalars(select(Question).where(Question.exam_id == s.exam_id).order_by(Question.position)):
        opts = db.scalars(select(QuestionOption).where(QuestionOption.question_id == q.id)).all()
        a = db.scalar(select(Answer).where(Answer.session_id == sid, Answer.question_id == q.id))
        given = a.answer_text if a else None
        if a and a.option_id:
            given = next((o.text for o in opts if o.id == a.option_id), None)
        out.append({"answer_id": a.id if a else None, "type": q.type, "question": q.text,
                    "points": float(q.points), "student_answer": given,
                    "correct": [o.text for o in opts if o.is_correct],
                    "score": None if not a or a.final_score is None else float(a.final_score)})
    return {"status": s.status, "score": None if s.score is None else float(s.score), "answers": out}


@router.patch("/answers/{aid}/score")
def set_score(aid: str, data: Score, user: User = Depends(faculty), db: Session = Depends(get_db)):
    a = db.get(Answer, aid)
    s = db.get(ExamSession, a.session_id) if a else None
    if not s:
        raise HTTPException(404, "Answer not found")
    own_exam(db, s.exam_id, user)
    if s.status != "submitted":
        raise HTTPException(409, "The exam is still in progress")
    if data.score > float(db.get(Question, a.question_id).points):
        raise HTTPException(400, "Score is higher than the question's points")
    a.final_score = data.score  # faculty can also override automatic scores
    db.flush()
    s.score = session_total(db, s.id)
    db.add(AuditLog(actor=user.login_id, action="set_score", target=aid))
    db.commit()
    return {"session_score": float(s.score)}


# ---------- student ----------
@router.get("/student/exams")
def available_exams(user: User = Depends(student), db: Session = Depends(get_db)):
    profile = db.get(StudentProfile, user.id)
    rows = db.scalars(select(Exam).where(Exam.section_id == profile.section_id, Exam.status == "published",
                                         Exam.closes_at > now()).order_by(Exam.opens_at))
    used = {e: n for e, n in db.execute(select(ExamSession.exam_id, func.count()).where(
        ExamSession.student_id == user.id).group_by(ExamSession.exam_id))}
    return [{"id": e.id, "title": e.title, "subject": e.subject, "duration_min": e.duration_min,
             "opens_at": e.opens_at, "closes_at": e.closes_at,
             "attempts_used": used.get(e.id, 0), "max_attempts": e.max_attempts} for e in rows]


@router.post("/student/exams/enter")
def enter_exam(data: Enter, user: User = Depends(student), db: Session = Depends(get_db)):
    recent = db.scalar(select(func.count()).select_from(AuditLog).where(
        AuditLog.actor == user.login_id, AuditLog.action == "code_failed",
        AuditLog.created_at > now() - timedelta(minutes=15)))
    if recent >= 10:
        raise HTTPException(429, "Too many wrong codes. Try again in 15 minutes")
    exam = db.scalar(select(Exam).where(Exam.code == data.code.strip().upper(), Exam.status == "published"))
    profile = db.get(StudentProfile, user.id)
    if not exam or exam.section_id != profile.section_id:
        db.add(AuditLog(actor=user.login_id, action="code_failed"))
        db.commit()
        raise HTTPException(404, "Exam code not found")
    if not db.get(FaceTemplate, user.id):
        raise HTTPException(403, "Register your face first")
    t = now()
    if t < exam.opens_at:
        raise HTTPException(403, "This exam has not opened yet")
    if t >= exam.closes_at:
        raise HTTPException(403, "This exam is closed")
    mine = db.scalars(select(ExamSession).where(ExamSession.exam_id == exam.id,
                                                ExamSession.student_id == user.id)).all()
    for s in mine:
        close_if_expired(db, s)
        if s.status == "in_progress":
            return {"session_id": s.id}  # resume
    if len(mine) >= exam.max_attempts:
        raise HTTPException(403, "You have used all your attempts")
    questions = db.scalars(select(Question).where(Question.exam_id == exam.id).order_by(Question.position)).all()
    if exam.shuffle_q:
        random.shuffle(questions)
    order = []
    for q in questions:
        ids = [o.id for o in db.scalars(select(QuestionOption).where(QuestionOption.question_id == q.id)
                                        .order_by(QuestionOption.position))]
        if exam.shuffle_opt and q.type == "mcq":
            random.shuffle(ids)
        order.append({"q": q.id, "o": ids})
    s = ExamSession(exam_id=exam.id, student_id=user.id, attempt_no=len(mine) + 1, question_order=order,
                    ends_at=min(t + timedelta(minutes=exam.duration_min), exam.closes_at))
    db.add(s)
    db.commit()
    return {"session_id": s.id}


@router.get("/student/sessions/{sid}")
def take_exam(sid: str, user: User = Depends(student), db: Session = Depends(get_db)):
    s = my_session(db, sid, user)
    if s.status != "in_progress":
        return {"status": s.status}
    if not db.scalar(select(MonitoringRecord.id).where(MonitoringRecord.session_id == sid,
                                                       MonitoringRecord.event_type == "identity_verified")):
        raise HTTPException(403, "Identity check needed")
    exam = db.get(Exam, s.exam_id)
    qs = {q.id: q for q in db.scalars(select(Question).where(Question.exam_id == s.exam_id))}
    opts = {o.id: o for o in db.scalars(select(QuestionOption).where(QuestionOption.question_id.in_(list(qs))))}
    saved = {a.question_id: a for a in db.scalars(select(Answer).where(Answer.session_id == s.id))}
    items = []
    for item in s.question_order:
        q, a = qs[item["q"]], saved.get(item["q"])
        items.append({"id": q.id, "type": q.type, "text": q.text, "points": float(q.points),
                      "options": [{"id": i, "text": opts[i].text} for i in item["o"]]
                      if q.type in ("mcq", "truefalse") else [],  # correct answers are never sent
                      "answer": {"option_id": a.option_id, "text": a.answer_text} if a else None})
    return {"status": s.status, "title": exam.title, "instructions": exam.instructions,
            "ends_at": s.ends_at, "server_time": now(), "questions": items}


@router.put("/student/sessions/{sid}/answers/{qid}", status_code=204)
def save_answer(sid: str, qid: str, data: AnswerIn, user: User = Depends(student), db: Session = Depends(get_db)):
    s = my_session(db, sid, user)
    if s.status != "in_progress":
        raise HTTPException(409, "Time is up. Your exam was submitted")
    q = db.get(Question, qid)
    if not q or q.exam_id != s.exam_id:
        raise HTTPException(404, "Question not found")
    if data.option_id:
        o = db.get(QuestionOption, data.option_id)
        if not o or o.question_id != qid:
            raise HTTPException(400, "Invalid option")
    a = db.scalar(select(Answer).where(Answer.session_id == sid, Answer.question_id == qid))
    if not a:
        a = Answer(session_id=sid, question_id=qid)
    a.option_id, a.answer_text = data.option_id, data.text
    db.add(a)
    db.commit()


@router.post("/student/sessions/{sid}/submit")
def submit_exam(sid: str, user: User = Depends(student), db: Session = Depends(get_db)):
    s = my_session(db, sid, user)
    if s.status == "in_progress":
        finalize(db, s)
    return {"status": s.status}


@router.get("/student/results")
def my_results(user: User = Depends(student), db: Session = Depends(get_db)):
    out = []
    for s in db.scalars(select(ExamSession).where(ExamSession.student_id == user.id).order_by(ExamSession.started_at.desc())):
        close_if_expired(db, s)
        exam = db.get(Exam, s.exam_id)
        waiting = db.scalar(select(func.count()).select_from(Answer).where(
            Answer.session_id == s.id, Answer.final_score.is_(None)))
        shown = s.status == "submitted" and exam.show_score and waiting == 0
        out.append({"exam": exam.title, "attempt": s.attempt_no, "status": s.status,
                    "submitted_at": s.submitted_at, "score": float(s.score) if shown else None,
                    "max_points": float(db.scalar(select(func.sum(Question.points)).where(Question.exam_id == exam.id)))
                    if shown else None})
    return out
