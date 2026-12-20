# ExamGuard, Phase 1: accounts and database

## Install (PowerShell)
    winget install Python.Python.3.12
    winget install -i PostgreSQL.PostgreSQL.17
Remember the `postgres` password you set in the installer. Reopen PowerShell.

## Set up
Unzip into C:\dev, then:

    & "C:\Program Files\PostgreSQL\17\bin\createdb.exe" -U postgres examguard
    cd C:\dev\examguard\backend
    py -3.12 -m venv .venv
    .venv\Scripts\python -m pip install -r requirements.txt
    Copy-Item .env.example .env
    notepad .env          # put your PostgreSQL password in DATABASE_URL
    .venv\Scripts\python create_admin.py

## Run
    .venv\Scripts\python -m uvicorn app.main:app --reload
Open http://localhost:8000/docs.

## Try it
1. POST /api/auth/login with your admin email.
2. POST /api/admin/sections, for example BSIT 1-A, 2026-2027.
3. POST /api/auth/register as a student. The status is `pending`.
4. GET /api/admin/users?status=pending, then PATCH that user to `active`.
5. Log out, then log in as the student. /api/admin/users now returns 403.

## Files
- database.py: connection. models.py: tables.
- security.py: password hashing, sessions, role checks.
- auth.py: register, login, logout. admin.py: sections, staff, approval, password reset.

## Common errors
- "password authentication failed": fix the password in .env. Write @ as %40.
- "database does not exist": run the createdb line.
- KeyError DATABASE_URL: run commands from the backend folder, with .env present.
