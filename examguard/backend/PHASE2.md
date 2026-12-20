# Phase 2 (backend): exams

Copy `models.py`, `main.py` and `exams.py` into `backend\app`, replacing the old ones.
Stop the server (Ctrl+C) and start it again. The new tables are created automatically.

## Try it at http://localhost:8000/docs
1. Log in as admin. Add a faculty account (POST /api/admin/staff) and make sure a section exists.
2. POST /api/auth/logout, then log in as that faculty.
3. POST /api/exams with this body. Change section_id and the dates so the exam is open now:

```json
{
  "title": "IAS Quiz 1", "section_id": 1, "duration_min": 20,
  "opens_at": "2026-12-18T00:00:00", "closes_at": "2026-12-31T23:59:00",
  "status": "published", "shuffle_q": true, "shuffle_opt": true,
  "questions": [
    {"type": "mcq", "text": "1 + 1 = ?", "points": 1, "options": [
      {"text": "1"}, {"text": "2", "is_correct": true}, {"text": "3"}]},
    {"type": "truefalse", "text": "The sky is green.", "points": 1, "options": [
      {"text": "True"}, {"text": "False", "is_correct": true}]},
    {"type": "identification", "text": "Capital of the Philippines?", "points": 2, "options": [
      {"text": "Manila"}]},
    {"type": "enumeration", "text": "Name two primary colors.", "points": 2, "options": [
      {"text": "red"}, {"text": "blue"}, {"text": "yellow"}]},
    {"type": "essay", "text": "Explain what a firewall does.", "points": 5}
  ]
}
```
Copy the `code` in the reply.

4. Log out. Log in as the approved student. Run GET /api/student/exams, then POST /api/student/exams/enter with `{"code": "YOURCODE"}`.
5. GET /api/student/sessions/{id} shows the questions with no correct answers.
6. PUT /api/student/sessions/{id}/answers/{question_id} with `{"option_id": "..."}` or `{"text": "Manila"}`.
7. POST /api/student/sessions/{id}/submit. Then GET /api/student/results (score stays hidden while an essay is ungraded).
8. Log in as faculty. GET /api/exams/{exam_id}/results, GET /api/sessions/{session_id}, then PATCH /api/answers/{answer_id}/score with `{"score": 4}` for the essay.

## Rules built in
- The timer is on the server. Answers are rejected 5 seconds after time is up, and the exam is then submitted automatically.
- Enumeration is graded by the share of accepted answers listed, in any order.
- An exam with student sessions cannot be edited or deleted.
- Wrong exam codes are limited to 10 per 15 minutes.

## Common errors
- 422: a field is missing or the question rules are broken. The message names it.
- 404 "Exam code not found": the student's section must match the exam's section, and the exam must be published.
- 403 "has not opened yet": check opens_at. Times without a zone are read as Philippine time.
