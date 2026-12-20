# ExamGuard frontend, step 1

## Install Node.js (once)
    winget install OpenJS.NodeJS.LTS
Close and reopen PowerShell, then check: `node --version`

## Set up
Put this `frontend` folder next to `backend` (D:\CAPSTONE_PROJECT\examguard\frontend), then:

    cd D:\CAPSTONE_PROJECT\examguard\frontend
    npm install react react-dom react-router-dom
    npm install -D vite @vitejs/plugin-react tailwindcss @tailwindcss/vite

## Run (two terminals)
Terminal 1, the backend (keep it running):

    cd D:\CAPSTONE_PROJECT\examguard\backend
    .venv\Scripts\python -m uvicorn app.main:app --reload

Terminal 2, the frontend:

    cd D:\CAPSTONE_PROJECT\examguard\frontend
    npm run dev

Open http://localhost:5173

## Try it
1. Faculty: log in with your admin email. You land on User Management.
2. Add a section, then add a faculty account.
3. Log out. Open Student, choose Create account, register.
4. Log in as admin, open "pending", click Activate.
5. Log in as the student. Try opening /admin: you are sent back to the student page.

## Common errors
- "npm is not recognized": reopen PowerShell after installing Node.
- Page loads but login fails with a network error: the backend terminal is not running.
- PowerShell blocks npm scripts: run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, answer Y, retry.
