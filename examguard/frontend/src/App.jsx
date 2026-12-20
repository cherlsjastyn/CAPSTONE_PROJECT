import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { api } from "./api.js";
import Admin from "./Admin.jsx";
import { Landing, Login, Register } from "./Auth.jsx";
import { ExamBuilder, ExamResults, ExamIncidents, FacultyHome, LiveMonitor } from "./Faculty.jsx";
import { Consent, Enroll, Verify } from "./Face.jsx";
import { StudentHome, TakeExam } from "./Student.jsx";

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  // restore the login after a page reload
  useEffect(() => {
    api("/auth/me").then(setUser).catch(() => {}).finally(() => setReady(true));
  }, []);

  const logout = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
  };
  // only let the right role see a page
  const guard = (role, page) =>
    !user ? <Navigate to="/" /> : user.role !== role ? <Navigate to={"/" + user.role} /> : page;

  if (!ready) return null;
  return (
    <Routes>
      <Route path="/" element={user ? <Navigate to={"/" + user.role} /> : <Landing />} />
      <Route path="/login/student" element={<Login portal="student" setUser={setUser} />} />
      <Route path="/login/faculty" element={<Login portal="faculty" setUser={setUser} />} />
      <Route path="/register" element={<Register />} />
      <Route path="/student" element={guard("student", <StudentHome user={user} logout={logout} />)} />
      <Route path="/student/consent" element={guard("student", <Consent />)} />
      <Route path="/student/enroll" element={guard("student", <Enroll />)} />
      <Route path="/student/verify/:sid" element={guard("student", <Verify />)} />
      <Route path="/student/exam/:sid" element={guard("student", <TakeExam />)} />
      <Route path="/faculty" element={guard("faculty", <FacultyHome user={user} logout={logout} />)} />
      <Route path="/faculty/live" element={guard("faculty", <LiveMonitor />)} />
      <Route path="/faculty/new" element={guard("faculty", <ExamBuilder />)} />
      <Route path="/faculty/exams/:id/incidents" element={guard("faculty", <ExamIncidents />)} />
      <Route path="/faculty/exams/:id/edit" element={guard("faculty", <ExamBuilder />)} />
      <Route path="/faculty/exams/:id" element={guard("faculty", <ExamResults />)} />
      <Route path="/admin" element={guard("admin", <Admin user={user} logout={logout} />)} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
}
