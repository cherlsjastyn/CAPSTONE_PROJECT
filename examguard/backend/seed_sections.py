# Creates sections 1 to 15. Safe to run again.
# It also removes unused "BSIT ..." sections made earlier (sections with students or exams are kept).
from sqlalchemy import select
from app.database import Base, SessionLocal, engine
from app.models import Exam, Section, StudentProfile

Base.metadata.create_all(engine)
YEAR = "2026-2027"
NAMES = [str(n) for n in range(1, 16)]

with SessionLocal() as db:
    removed = 0
    for s in db.scalars(select(Section).where(Section.name.like("BSIT%"))).all():
        used = db.scalar(select(StudentProfile.user_id).where(StudentProfile.section_id == s.id)) \
            or db.scalar(select(Exam.id).where(Exam.section_id == s.id))
        if not used:
            db.delete(s)
            removed += 1
    db.commit()
    have = {(s.name, s.school_year) for s in db.scalars(select(Section))}
    new = [Section(name=n, school_year=YEAR) for n in NAMES if (n, YEAR) not in have]
    db.add_all(new)
    db.commit()
print(f"Added {len(new)} sections, removed {removed} unused old ones")
