"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { http } from "@/lib/http";
import { Lock, Mail, User } from "lucide-react";
import { AuthField } from "@/components/auth/AuthField";
import AvatarInput from "@/components/auth/AvatarInput";
import { PasswordChecklist } from "@/components/auth/PasswordChecklist";

type Mode = "login" | "register" | "forgot";
const MODE_INDEX: Record<Mode, number> = { login: 0, register: 1, forgot: 2 };
const backendUrl = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000").replace(/\/+$/, "");

function safeNextPath(value: string | null) {
  const fallback = "/dashboard";

  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }

  try {
    const url = new URL(value, "https://conectado.local");

    if (url.origin !== "https://conectado.local") {
      return fallback;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

const REDIRECT_ERRORS: Record<string, string> = {
  google: "Não foi possível entrar com o Google. Tente novamente ou use e-mail e senha.",
  google_cancelled: "A entrada com o Google foi cancelada.",
  google_unavailable: "O login com Google está indisponível no momento. Entre com e-mail e senha.",
  blocked: "Esta conta está bloqueada. Entre em contato com o suporte para mais informações.",
};

type ApiError = Record<string, string[] | string>;

function normalizeErrors(data: any): {
  global: string[];
  fields: Record<string, string[]>;
} {
  const global: string[] = [];
  const fields: Record<string, string[]> = {};

  if (!data) return { global: ["Erro desconhecido."], fields };

  if (typeof data === "string") {
    return { global: [data], fields };
  }

  const obj: ApiError = data;

  for (const key of Object.keys(obj)) {
    const value = obj[key];
    const msgs = Array.isArray(value) ? value.map(String) : [String(value)];

    if (key === "non_field_errors" || key === "detail") {
      global.push(...msgs);
      continue;
    }

    fields[key] = msgs;
  }

  if (global.length === 0 && Object.keys(fields).length === 0) {
    global.push("Não foi possível concluir. Verifique os dados e tente novamente.");
  }

  return { global, fields };
}

function sanitizeUsername(raw: string) {
  return (raw ?? "")
    .replace(/[^a-zA-Z0-9._-]/g, "")
    .slice(0, 30);
}

function suggestUsernameFromEmail(currentEmail: string) {
  const localPart = (currentEmail.split("@")[0] ?? "").trim();
  const safe = sanitizeUsername(localPart);
  return safe || "usuario";
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [nextPath, setNextPath] = useState("/dashboard");

  const [googleEnabled, setGoogleEnabled] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNextPath(safeNextPath(params.get("next")));
    if (params.get("cadastro") === "1") setMode("register");
    setError(REDIRECT_ERRORS[params.get("error") ?? ""] ?? null);
    let active = true;
    http.get<{ google: boolean }>("/api/auth/providers/")
      .then(({ data }) => { if (active) setGoogleEnabled(data.google === true); })
      .catch(() => { /* Sem resposta, o login por e-mail continua disponível. */ });
    return () => { active = false; };
  }, []);

  const panelRefs = useRef<(HTMLElement | null)[]>([]);
  const [containerHeight, setContainerHeight] = useState<number | "auto">("auto");

  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => {
      const active = panelRefs.current[MODE_INDEX[mode]];
      if (active) setContainerHeight(active.offsetHeight);
    });
    return () => cancelAnimationFrame(id);
  });

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [username, setUsername] = useState("");
  const [usernameDirty, setUsernameDirty] = useState(false);
  const [emailHasAt, setEmailHasAt] = useState(false);
  const [password1, setPassword1] = useState("");
  const [password2, setPassword2] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [globalErrors, setGlobalErrors] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const [resetEmail, setResetEmail] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);

  const loginEmail = async () => {
    setLoading(true);
    setError(null);
    try {
      await http.post("/api/auth/login/", { email, password });
      router.replace(nextPath);
    } catch (err: unknown) {
      const data = (err as { response?: { data?: { detail?: string | string[]; code?: string | string[] } } }).response?.data;
      const detail = Array.isArray(data?.detail) ? data.detail[0] : data?.detail;
      setError(data?.code === "account_blocked" || data?.code?.[0] === "account_blocked"
        ? "Esta conta está bloqueada. Entre em contato com o suporte para mais informações."
        : detail || "E-mail ou senha inválidos.");
    } finally {
      setLoading(false);
    }
  };

  const loginGoogle = () => {
    const next = encodeURIComponent(nextPath);
    window.location.href = `${backendUrl}/accounts/google/login/?next=${next}`;
  };

  const canSubmit = useMemo(() => {
    const passOk =
      password1 === password2 &&
      password1.length >= 8 &&
      /[a-z]/.test(password1) &&
      /[A-Z]/.test(password1) &&
      /[0-9]/.test(password1) &&
      /[^A-Za-z0-9]/.test(password1) &&
      !/^\d+$/.test(password1);

    const userOk = username.trim().length >= 3;
    const emailOk = email.includes("@") && email.trim().length > 3;

    return passOk && userOk && emailOk && acceptedTerms;
  }, [acceptedTerms, email, username, password1, password2]);

  const submitRegister = async () => {
    setRegisterLoading(true);
    setGlobalErrors([]);
    setFieldErrors({});

    try {
      await http.post("/api/auth/registration/", {
        username: username.trim(),
        email: email.trim(),
        password1,
        password2,
        accepted_terms: acceptedTerms,
      });

      if (avatarFile) {
        const form = new FormData();
        form.append("avatar", avatarFile);
        await http.post("/api/profile/avatar/", form, {
          headers: { "Content-Type": "multipart/form-data" },
        });
      }

      router.replace(nextPath);
    } catch (e: any) {
      const { global, fields } = normalizeErrors(e?.response?.data);
      setGlobalErrors(global);
      setFieldErrors(fields);
    } finally {
      setRegisterLoading(false);
    }
  };

  const sendReset = async () => {
    setResetLoading(true);
    try {
      await http.post("/api/password/reset/", { email: resetEmail });
      setResetSent(true);
    } finally {
      setResetLoading(false);
    }
  };

  const subtitles: Record<Mode, string> = {
    login: "Acesse para continuar",
    register: "Crie sua conta grátis e comece a estudar",
    forgot: "Enviaremos um link para redefinir sua senha",
  };

  const primaryButton =
    "h-12 w-full rounded-xl bg-blue-700 text-sm font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500";
  const textLink =
    "font-semibold text-blue-700 underline-offset-2 hover:underline dark:text-blue-300";

  const googleSection = (divider: string) => googleEnabled ? (
    <>
    <button
      onClick={loginGoogle}
      className="mt-6 flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-slate-300! bg-white! text-sm font-semibold text-slate-800! transition hover:bg-slate-50! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 active:scale-[0.99] dark:border-slate-600! dark:bg-slate-800! dark:text-slate-100! dark:hover:bg-slate-700!"
      type="button"
    >
      <GoogleLogo />
      Continue com sua conta Google
    </button>
    <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">Ao continuar com o Google, você aceita os <a href="/termos-de-uso" className="underline">Termos de Uso</a> e a <a href="/privacidade" className="underline">Política de Privacidade</a>.</p>
    <div className="my-6 flex items-center gap-3">
      <div className="h-px flex-1 bg-slate-200 dark:bg-slate-600" />
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{divider}</span>
      <div className="h-px flex-1 bg-slate-200 dark:bg-slate-600" />
    </div>
    </>
  ) : <div className="mt-6" />;

  return (
    <main className="relative min-h-screen bg-slate-950">
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-cover bg-center"
        style={{ backgroundImage: 'url("/backgrounds/background_2.png")' }}
      />
      <div aria-hidden="true" className="fixed inset-0 bg-black/40 dark:bg-slate-950/70" />
      <div className="relative z-10 mx-auto flex min-h-screen max-w-7xl items-center justify-center px-4 py-8">
        <div className="w-full max-w-lg">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl sm:p-9 dark:border-slate-700! dark:bg-slate-900!">
            <div className="text-center">
              <Image src="/logos/logo.png" alt="" width={72} height={72} className="mx-auto h-18 w-18 object-contain" unoptimized />
              <h1 className="mt-4 text-2xl font-bold text-balance text-slate-900 dark:text-white">
                Bem-vindo ao Conectado em Concursos
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                {subtitles[mode]}
              </p>
            </div>

            <div
              className="-mx-1 overflow-hidden"
              style={{
                height: containerHeight === "auto" ? undefined : containerHeight,
                transition: "height 300ms ease",
              }}
            >
              <div
                className="flex items-start transition-transform duration-300 ease-in-out"
                style={{ transform: `translateX(-${MODE_INDEX[mode] * 100}%)` }}
              >
                <section
                  ref={(el) => {
                    panelRefs.current[0] = el;
                  }}
                  aria-hidden={mode !== "login"}
                  inert={mode === "register" || mode === "forgot"}
                  className="w-full shrink-0 px-1 pb-1"
                >
                  {googleSection("ou")}
                  {error && (
                    <div role="alert" className="mb-4 rounded-lg border border-red-200! bg-red-50! px-4 py-3 text-sm text-red-700! dark:border-red-800! dark:bg-red-950! dark:text-red-200!">
                      {error}
                    </div>
                  )}
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void loginEmail();
                    }}
                    className="space-y-4"
                  >
                    <AuthField label="E-mail" icon={Mail}
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          placeholder="seu_email@example.com"
                          type="email"
                          autoComplete="email"
                          required
                    />
                    <AuthField label="Senha" icon={Lock}
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          placeholder="••••••••"
                          type="password"
                          autoComplete="current-password"
                          required
                    />
                    <button
                      disabled={loading}
                      className={primaryButton}
                      type="submit"
                    >
                      {loading ? "Entrando..." : "Entrar"}
                    </button>
                  </form>
                  <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
                    <button
                      type="button"
                      onClick={() => setMode("forgot")}
                      className="text-slate-600 transition hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-100"
                    >
                      Esqueceu sua senha?
                    </button>
                    <div className="text-slate-600 dark:text-slate-400">
                      Não tem conta?{" "}
                      <button
                        type="button"
                        onClick={() => setMode("register")}
                        className={textLink}
                      >
                        Cadastre-se
                      </button>
                    </div>
                  </div>
                </section>

                <section
                  ref={(el) => {
                    panelRefs.current[1] = el;
                  }}
                  aria-hidden={mode !== "register"}
                  inert={mode === "login" || mode === "forgot"}
                  className="w-full shrink-0 px-1 pb-1"
                >
                  {googleSection("ou cadastre-se com e-mail")}

                  {globalErrors.length > 0 && (
                    <div role="alert" className="mb-4 rounded-xl border border-red-200! dark:border-red-800! bg-red-50! dark:bg-red-950! p-4">
                      <div className="text-sm font-semibold text-red-700 dark:text-red-300">
                        Não foi possível criar a conta
                      </div>
                      <ul className="mt-2 text-sm text-red-700 dark:text-red-300 list-disc pl-5 space-y-1">
                        {globalErrors.map((m, i) => (
                          <li key={i}>{m}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="space-y-4">
                    <div>
                      <AvatarInput
                          displayName={username || email}
                          value={avatarFile}
                          onChange={setAvatarFile}
                        />
                    </div>

                    <AuthField label="E-mail" icon={Mail} errors={fieldErrors.email}
                          value={email}
                          onChange={(e) => {
                            const nextEmail = e.target.value;
                            setEmail(nextEmail);

                            if (usernameDirty) {
                              setEmailHasAt(nextEmail.includes("@"));
                              return;
                            }

                            const hasAt = nextEmail.includes("@");

                            if (!hasAt) {
                              setUsername(sanitizeUsername(nextEmail));
                              setEmailHasAt(false);
                              return;
                            }

                            if (!emailHasAt) {
                              setUsername(suggestUsernameFromEmail(nextEmail));
                            }

                            setEmailHasAt(true);
                          }}
                          placeholder="voce@exemplo.com"
                          type="email"
                          autoComplete="email"
                    />

                    <AuthField label="Nome de usuário" icon={User} errors={fieldErrors.username} hint="Sugerido a partir do seu e-mail. Você pode mudar."
                          value={username}
                          onChange={(e) => {
                            const v = sanitizeUsername(e.target.value);
                            setUsername(v);
                            setUsernameDirty(v.length > 0);
                          }}
                          placeholder="seu_usuario"
                          type="text"
                          autoComplete="username"
                    />

                    <AuthField label="Senha" icon={Lock} errors={fieldErrors.password1}
                          value={password1}
                          onChange={(e) => setPassword1(e.target.value)}
                          placeholder="••••••••"
                          type="password"
                          autoComplete="new-password"
                    />

                    <AuthField label="Confirmar senha" icon={Lock} errors={fieldErrors.password2}
                          value={password2}
                          onChange={(e) => setPassword2(e.target.value)}
                          placeholder="••••••••"
                          type="password"
                          autoComplete="new-password"
                    />

                    <PasswordChecklist password={password1} confirm={password2} />

                    <div>
                      <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-600 dark:text-slate-300">
                        <input checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-blue-600" type="checkbox" />
                        <span>Li e aceito os <a href="/termos-de-uso" className="font-medium text-blue-700 underline hover:no-underline dark:text-blue-300">Termos de Uso</a> e a <a href="/privacidade" className="font-medium text-blue-700 underline hover:no-underline dark:text-blue-300">Política de Privacidade</a>.</span>
                      </label>
                      {fieldErrors.accepted_terms?.length ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.accepted_terms.join(" ")}</p> : null}
                    </div>

                    <button
                      onClick={submitRegister}
                      disabled={registerLoading || !canSubmit}
                      className={primaryButton}
                      type="button"
                    >
                      {registerLoading ? "Criando conta..." : "Criar conta"}
                    </button>
                  </div>

                  <div className="mt-6 text-sm text-slate-600 dark:text-slate-400">
                    Já tem conta?{" "}
                    <button
                      type="button"
                      onClick={() => setMode("login")}
                      className={textLink}
                    >
                      Entrar
                    </button>
                  </div>
                </section>

                <section
                  ref={(el) => {
                    panelRefs.current[2] = el;
                  }}
                  aria-hidden={mode !== "forgot"}
                  inert={mode === "login" || mode === "register"}
                  className="w-full shrink-0 px-1 pb-1"
                >
                  {resetSent ? (
                    <div className="mt-6 rounded-lg border border-emerald-200! bg-emerald-50! px-4 py-3 text-sm text-emerald-800! dark:border-emerald-800! dark:bg-emerald-950! dark:text-emerald-200!">
                      Se esse e-mail existir, você receberá um link de redefinição.
                    </div>
                  ) : (
                    <div className="mt-6 space-y-3">
                      <AuthField label="E-mail" icon={Mail}
                            value={resetEmail}
                            onChange={(e) => setResetEmail(e.target.value)}
                            placeholder="seu_email@example.com"
                            type="email"
                            autoComplete="email"
                      />
                      <button
                        onClick={sendReset}
                        disabled={resetLoading}
                        className={primaryButton}
                        type="button"
                      >
                        {resetLoading ? "Enviando..." : "Enviar link"}
                      </button>
                    </div>
                  )}

                  <div className="mt-6 text-sm">
                    <button
                      type="button"
                      onClick={() => setMode("login")}
                      className="text-slate-600 dark:text-slate-400 hover:underline"
                    >
                      Voltar para o login
                    </button>
                  </div>
                </section>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
