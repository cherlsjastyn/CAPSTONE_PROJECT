from getpass import getpass
from app.database import Base, SessionLocal, engine
from app.models import User
from app.security import hasher

Base.metadata.create_all(engine)
email = input("Admin email: ").strip()
password = getpass("Password (8+ characters): ")
if len(password) < 8:
    raise SystemExit("Password too short")
with SessionLocal() as db:
    db.add(User(login_id=email, full_name="Administrator", role="admin",
                status="active", password_hash=hasher.hash(password)))
    db.commit()
print("Admin created")
