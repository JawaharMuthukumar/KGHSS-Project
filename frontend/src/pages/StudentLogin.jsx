import { useEffect, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import Container from "../components/ui/Container";
import Icon from "../components/ui/Icon";
import SEO from "../components/utility/SEO";
import Turnstile, { useTurnstile } from "../components/utility/Turnstile";
import { useAuth } from "../context/AuthContext";
import { afterLoginPath } from "../lib/loginRedirect";
import { api, ApiError } from "../lib/apiClient";
import { translateMessage, useStudentLanguage, useT } from "../i18n";
import LanguageSwitch from "../i18n/LanguageSwitch";

export default function StudentLogin() {
  const [selected, setSelected] = useState(null);
  // English / Tamil: chosen here (or later in the portal menu), remembered on this phone.
  useStudentLanguage();

  return (
    <>
      <SEO
        title="Student Login"
        description="Student login for Government Higher Secondary School, Kangayampalayam."
      />

      {/* my-auto (not items-center) centres short content but lets tall content scroll from its top instead of clipping it. */}
      <section className="bg-navy-dark h-full overflow-y-auto flex py-6">
        <div className="my-auto w-full">
          <Container>
            <div className="max-w-3xl mx-auto flex justify-end mb-3">
              <LanguageSwitch tone="dark" />
            </div>
            {selected ? (
              <SignInCard classInfo={selected} onBack={() => setSelected(null)} />
            ) : (
              <ClassPicker onSelect={setSelected} />
            )}
          </Container>
        </div>
      </section>
    </>
  );
}

function groupClasses(classes, t) {
  const secondary = classes.filter((c) => c.grade < 11).sort((a, b) => a.grade - b.grade || a.section.localeCompare(b.section));
  const groups = [];
  if (secondary.length) groups.push({ key: "6-10", title: t("Classes 6 – 10"), items: secondary, cols: "sm:grid-cols-5" });
  for (const grade of [11, 12]) {
    const items = classes.filter((c) => c.grade === grade).sort((a, b) => a.code.localeCompare(b.code));
    if (items.length) groups.push({ key: grade, title: t("Higher Secondary · Class {grade}", { grade }), items, cols: "sm:grid-cols-3 lg:grid-cols-6" });
  }
  return groups;
}

function ClassPicker({ onSelect }) {
  const { t } = useT();
  const [classes, setClasses] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api
      .get("/public/classes")
      .then((data) => {
        if (!cancelled) setClasses(data);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load the class list. Please try again."); // translated when shown
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const groups = classes ? groupClasses(classes, t) : [];

  return (
    <div className="max-w-3xl mx-auto bg-white/[0.04] border border-white/10 rounded-3xl p-6">
      <span className="flex items-center justify-center w-12 h-12 rounded-2xl text-white shrink-0 mb-4 bg-heritage-gradient">
        <Icon name="GraduationCap" size={22} />
      </span>
      <h1 className="font-heading font-bold text-white text-xl mb-1">{t("Student Login")}</h1>
      <p className="text-sm text-white/55 leading-relaxed mb-5">
        {t("Pick your class to sign in with your Register Number.")}
      </p>

      {error && <p className="text-sm text-red-300 mb-4">{t(error)}</p>}
      {!classes && !error && <p className="text-sm text-white/50">{t("Loading classes…")}</p>}

      <div className="flex flex-col gap-4">
        {groups.map((group) => (
          <div key={group.key}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40 mb-2">
              {group.title}
            </p>
            <div className={`grid grid-cols-2 ${group.cols} gap-2`}>
              {group.items.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => onSelect(item)}
                  className="text-left bg-white/5 hover:bg-white/10 border border-white/10 hover:border-gold/40 rounded-xl px-3 py-2.5 transition-colors duration-150"
                >
                  <span className="block font-heading font-bold text-sm text-white">
                    {item.grade}
                    <span className="text-gold-light">{item.section}</span>
                  </span>
                  <span className="block text-[11px] text-white/45 mt-0.5 truncate">
                    {item.group_name || item.code}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SignInCard({ classInfo, onBack }) {
  const { t } = useT();
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({ register: "", password: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const turnstile = useTurnstile();

  const handleChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!turnstile.ready) return setError(t("Please wait for the security check to finish."));
    setError("");
    setSubmitting(true);
    try {
      const user = await login({
        username: form.register.trim(),
        password: form.password,
        classCode: classInfo.code,
        role: "student",
        turnstileToken: turnstile.token,
      });
      navigate(afterLoginPath(location.state, user), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? translateMessage(err.message) : t("Something went wrong. Please try again."));
      turnstile.reset(); // each token works once
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm text-white/60 hover:text-white mb-4 transition-colors"
      >
        <Icon name="ArrowLeft" size={15} />
        {t("Change class")}
      </button>

      <div className="bg-white/[0.04] border border-white/10 rounded-3xl p-6">
        <div className="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl px-4 py-3 mb-5">
          <span className="flex items-center justify-center w-10 h-10 rounded-xl bg-heritage-gradient text-gold-light shrink-0">
            <Icon name="GraduationCap" size={19} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-white/40">{t("Signing in as")}</p>
            <p className="text-sm font-bold text-white">
              {t("Class")} {classInfo.grade}
              {classInfo.section}
              {classInfo.group_name && <span className="text-white/55 font-medium"> · {classInfo.group_name}</span>}
            </p>
          </div>
        </div>

        <h1 className="font-heading font-bold text-white text-xl mb-1">{t("Student Sign In")}</h1>
        <p className="text-sm text-white/55 mb-5">{t("Use your Admission Number (or Register Number) and password to continue.")}</p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <label className="block text-xs font-semibold text-white/70 mb-1.5" htmlFor="register">
              {t("Admission Number")}
            </label>
            <input
              id="register"
              name="register"
              type="text"
              required
              autoComplete="username"
              placeholder={t("e.g. 12345")}
              value={form.register}
              onChange={handleChange}
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder:text-white/30 focus:border-gold outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-white/70 mb-1.5" htmlFor="password">
              {t("Password")}
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                placeholder={t("Enter your password")}
                value={form.password}
                onChange={handleChange}
                className="w-full px-4 py-3 pr-11 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder:text-white/30 focus:border-gold outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? t("Hide password") : t("Show password")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/70 transition-colors"
              >
                <Icon name={showPassword ? "EyeOff" : "Eye"} size={17} />
              </button>
            </div>
          </div>

          <Turnstile turnstile={turnstile} theme="dark" action="login-student" />

          {error && (
            <p className="flex items-center gap-1.5 text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
              <Icon name="CircleAlert" size={14} />
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !turnstile.ready}
            className="flex items-center justify-center gap-2 bg-gold text-navy-dark font-semibold text-sm py-3.5 rounded-full hover:bg-gold-light transition-colors mt-1 disabled:opacity-60"
          >
            {submitting ? <Icon name="Loader2" size={16} className="animate-spin" /> : <Icon name="ArrowRight" size={16} />}
            {submitting ? t("Signing in…") : t("Sign In")}
          </button>
        </form>

        <p className="text-xs text-white/40 text-center mt-5">
          {t("Lost access or number changed?")}{" "}
          <Link to="/contact" className="text-gold-light hover:text-gold font-semibold transition-colors">
            {t("Contact your Class Teacher")}
          </Link>
        </p>
      </div>
    </div>
  );
}
