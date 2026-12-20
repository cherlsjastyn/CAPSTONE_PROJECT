# Phase 5: test on a phone, and live camera images for faculty

1. Extract the zip over your project (choose Replace). Restart the backend. The frontend reloads by itself.

## Part A: live images on your laptop
1. Student: log in, enter an exam code, finish verification.
2. Faculty (another browser or a private window): Live monitoring. The student's card shows their camera picture, refreshed every few seconds.
3. Student: cause an alert (leave the view for 6 seconds). On the faculty page, click "View image" under the alert.
4. Student: submit the exam. The student's live picture disappears.

## Part B: test on your phone
1. Install the tunnel tool once, then reopen PowerShell:

    winget install Cloudflare.cloudflared

2. With the backend and frontend running, open a third terminal:

    cloudflared tunnel --url http://localhost:5173

3. It prints an address like https://something.trycloudflare.com. Open it in Chrome on your Android phone (or Safari on an iPhone).
4. Log in as a test student, enter an exam code, and allow the camera.
5. Prop the phone on a stand at arm's length and take a short test exam while a faculty browser watches Live monitoring.

Notes:
- The address is public while the tunnel runs. Use test accounts only, and press Ctrl+C in that terminal when done.
- The first load on a phone takes longer because the AI models download.
- If the phone gets hot or the picture is choppy, tell me the phone model.
- Keep the phone screen on. The app asks the phone not to sleep, but not every browser allows it.
