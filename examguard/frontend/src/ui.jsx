export const Card = ({ children, wide }) => (
  <div className="min-h-screen flex items-center justify-center p-4">
    <div className={`w-full ${wide ? "max-w-5xl" : "max-w-md"} rounded-2xl bg-[#172a4d] p-6 shadow-xl`}>
      {children}
    </div>
  </div>
);

export const Field = ({ label, ...props }) => (
  <label className="block mb-4">
    <span className="block mb-1 text-sm text-slate-300">{label}</span>
    <input {...props} className="w-full rounded-lg border border-slate-600 bg-[#0d1b36] p-3 text-white" />
  </label>
);

export const Button = ({ className = "", ...props }) => (
  <button
    {...props}
    className={`rounded-lg bg-blue-600 px-4 py-3 font-medium text-white hover:bg-blue-500 disabled:opacity-50 ${className}`}
  />
);

export const Error = ({ text }) =>
  text ? <p className="mb-4 rounded-lg bg-red-900/60 p-3 text-sm text-red-200">{text}</p> : null;
