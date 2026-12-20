import base64
import json
import os
import threading
from itertools import combinations
from pathlib import Path

import cv2
import numpy as np
from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from .database import get_db
from .exams import my_session
from .models import Consent, FaceTemplate, MonitoringRecord, MonitorState, User, now
from .security import require

router = APIRouter(prefix="/api", tags=["face"])
student = require("student")
MODELS = Path(__file__).resolve().parent.parent / "models"
THRESHOLD = 0.363   # OpenCV's suggested cosine threshold for SFace. Tune it with your own tests.
SAME_PERSON = 0.4   # how alike the registration photos must be to each other
NOTICE_VERSION = "v1"
lock = threading.Lock()
_models = {}


def models():
    if not _models:
        try:
            _models["det"] = cv2.FaceDetectorYN.create(str(MODELS / "face_detection_yunet_2023mar.onnx"), "", (320, 320), 0.8, 0.3, 5000)
            _models["rec"] = cv2.FaceRecognizerSF.create(str(MODELS / "face_recognition_sface_2021dec.onnx"), "")
        except cv2.error:
            raise HTTPException(500, "Face models are missing. Run download_models.py in the backend folder")
    return _models["det"], _models["rec"]


def fernet() -> Fernet:
    key = os.getenv("FACE_KEY")
    if not key:
        raise HTTPException(500, "FACE_KEY is missing in .env")
    return Fernet(key.encode())


def read_image(data_url: str):
    b64 = data_url.split(",", 1)[-1]
    if len(b64) > 3_000_000:
        raise HTTPException(413, "Image is too large")
    img = cv2.imdecode(np.frombuffer(base64.b64decode(b64), np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(400, "That is not a valid image")
    return img


def find_faces(img):
    det, _ = models()
    h, w = img.shape[:2]
    with lock:
        det.setInputSize((w, h))
        _, faces = det.detect(img)
    return [] if faces is None else [f for f in faces if f[14] >= 0.8]


def embed(img, face):
    _, rec = models()
    with lock:
        return rec.feature(rec.alignCrop(img, face))


def similarity(a, b) -> float:
    _, rec = models()
    with lock:
        return float(rec.match(a, b, cv2.FaceRecognizerSF_FR_COSINE))


def active_consent(db: Session, user: User):
    return db.scalar(select(Consent).where(Consent.user_id == user.id, Consent.withdrawn_at.is_(None)))


class ConsentIn(BaseModel):
    notice_version: str


class EnrollIn(BaseModel):
    images: list[str] = Field(min_length=3, max_length=5)


class VerifyIn(BaseModel):
    session_id: str
    image: str


@router.get("/consent/status")
def consent_status(user: User = Depends(student), db: Session = Depends(get_db)):
    return {"consented": bool(active_consent(db, user)), "enrolled": bool(db.get(FaceTemplate, user.id)),
            "notice_version": NOTICE_VERSION}


@router.post("/consent", status_code=201)
def give_consent(data: ConsentIn, user: User = Depends(student), db: Session = Depends(get_db)):
    if data.notice_version != NOTICE_VERSION:
        raise HTTPException(400, "The privacy notice was updated. Reload the page")
    if not active_consent(db, user):
        db.add(Consent(user_id=user.id, notice_version=NOTICE_VERSION))
        db.commit()
    return {"consented": True}


@router.delete("/consent", status_code=204)
def withdraw_consent(user: User = Depends(student), db: Session = Depends(get_db)):
    c = active_consent(db, user)
    if c:
        c.withdrawn_at = now()
    template = db.get(FaceTemplate, user.id)
    if template:
        db.delete(template)   # withdrawing consent deletes the face data
    db.commit()


@router.post("/face/enroll")
def enroll(data: EnrollIn, user: User = Depends(student), db: Session = Depends(get_db)):
    if not active_consent(db, user):
        raise HTTPException(403, "Please accept the privacy notice first")
    vectors = []
    for i, image in enumerate(data.images, 1):
        img = read_image(image)
        faces = find_faces(img)
        if len(faces) != 1:
            raise HTTPException(400, f"Photo {i}: exactly one face must be visible (found {len(faces)})")
        vectors.append(embed(img, faces[0]))
    if any(similarity(a, b) < SAME_PERSON for a, b in combinations(vectors, 2)):
        raise HTTPException(400, "The photos do not look like the same person. Try again in better light")
    blob = fernet().encrypt(json.dumps([v.flatten().tolist() for v in vectors]).encode())
    template = db.get(FaceTemplate, user.id) or FaceTemplate(user_id=user.id)
    template.embeddings_encrypted, template.model_version, template.created_at = blob, "sface-2021dec", now()
    db.add(template)   # only numbers are stored, never the photos
    db.commit()
    return {"enrolled": True}


@router.post("/face/verify")
def verify(data: VerifyIn, user: User = Depends(student), db: Session = Depends(get_db)):
    s = my_session(db, data.session_id, user)
    if s.status != "in_progress":
        raise HTTPException(409, "This exam is already submitted")
    template = db.get(FaceTemplate, user.id)
    if not active_consent(db, user) or not template:
        raise HTTPException(403, "Register your face first")
    faces = find_faces(read_image(data.image))
    if len(faces) != 1:
        return {"result": "no_face" if not faces else "multiple_faces", "score": None}
    stored = [np.array(v, dtype=np.float32).reshape(1, -1) for v in json.loads(fernet().decrypt(template.embeddings_encrypted))]
    live = embed(read_image(data.image), faces[0])
    score = max(similarity(live, v) for v in stored)
    ok = score >= THRESHOLD
    db.add(MonitoringRecord(session_id=s.id, event_type="identity_verified" if ok else "identity_failed",
                            detail={"score": round(score, 3)}))
    if ok:   # monitoring starts counting from a verified identity
        m = db.get(MonitorState, s.id) or MonitorState(session_id=s.id, state={})
        m.updated_at = now()
        db.add(m)
    db.commit()
    return {"result": "match" if ok else "mismatch", "score": round(score, 3)}
