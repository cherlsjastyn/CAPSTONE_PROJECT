from fastapi import FastAPI
from . import admin, auth, exams, face, monitor
from .database import Base, engine

Base.metadata.create_all(engine)  # creates missing tables
app = FastAPI(title="ExamGuard API")
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(exams.router)
app.include_router(face.router)
app.include_router(monitor.router)
