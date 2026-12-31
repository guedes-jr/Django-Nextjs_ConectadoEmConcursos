"use client";

import { LogoutLink } from "@/components/notifications/LogoutLink";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Bell, BookOpen, Brain, Calculator, CalendarDays, ChartColumn, ChevronDown, ClipboardList, FileText, Gift, HelpCircle, History, Landmark, LayoutDashboard, ListChecks, LogOut, Menu, MessageSquare, Newspaper, NotebookPen, PenLine, Presentation, ReceiptText, RotateCcw, Send, Shield, Star, Trophy, User, Users, X } from "lucide-react";
import { useMe } from "@/lib/useMe";
import { backendUrl } from "@/lib/admin";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { getStudyAlerts, type StudyAlerts } from "@/lib/studies";
import { AvatarPreset } from "@/components/profile/AvatarPreset";

const primary = [
  { label: "Painel", href: "/dashboard", icon: LayoutDashboard },
  { label: "Questões", href: "/questions", icon: ListChecks },
  { label: "Provas", href: "/exams", icon: FileText },
  { label: "Simulados", href: "/simulations", icon: ClipboardList },
  { label: "Área de Estudos", href: "/study", icon: CalendarDays },
];
const groups = [
  { title: "Concursos e conteúdos", items: [
    { label: "Concursos", href: "/concursos", icon: Landmark },
    { label: "Raio-X das bancas", href: "/raio-x", icon: ChartColumn },
    { label: "Notícias", href: "/noticias", icon: Newspaper },
    { label: "Artigos", href: "/artigos", icon: BookOpen },
  ] },
  { title: "Estudos & planejamento", items: [
    { label: "Caderno de Erros", href: "/erros", icon: RotateCcw },
    { label: "Cadernos de Questões", href: "/notebooks", icon: ClipboardList },
    { label: "Discursivas", href: "/discursivas", icon: PenLine },
    { label: "Meus Flashcards", href: "/flashcards", icon: Brain },
    { label: "Minhas Anotações", href: "/notes", icon: NotebookPen },
    { label: "Resumos", href: "/summaries", icon: FileText },
    { label: "ChatIA", href: "/chatIA", icon: MessageSquare },
    { label: "Criar Planejamento de Estudos", href: "/study", icon: CalendarDays },
    { label: "Minhas Dúvidas", href: "/chatIA", icon: HelpCircle },
  ] },
  { title: "Utilitários", items: [
    { label: "Calculadora mental", href: "/calculadora-mental", icon: Calculator },
    { label: "Lousa Mágica", href: "/lousa", icon: Presentation },
  ] },
  { title: "Desempenho & estatísticas", items: [
    { label: "Relatórios", href: "/reports", icon: ChartColumn },
    { label: "Minhas Estatísticas", href: "/statistics", icon: ChartColumn },
    { label: "Ranking de Usuários", href: "/ranking", icon: Trophy },
  ] },
  { title: "Comunidade", items: [
    { label: "Indique amigos", href: "/indicar", icon: Gift },
    { label: "Pessoas", href: "/people", icon: Users },
    { label: "Fórum", href: "/forum", icon: MessageSquare },
    { label: "Feed de Atividades", href: "/feed", icon: ListChecks },
  ] },
  { title: "Quizzes", items: [
    { label: "Quiz de Inglês", href: "/quizzes/english", icon: BookOpen },
    { label: "Quiz de Matemática", href: "/quizzes/math", icon: BookOpen },
    { label: "Quiz de Raciocínio Lógico", href: "/quizzes/logic", icon: BookOpen },
  ] },
  { title: "Simulados extras", items: [
    { label: "Simulados Digital", href: "/simulations", icon: ClipboardList },
    { label: "Histórico de Simulações", href: "/simulations/history", icon: History },
    { label: "Revisão de Simulados", href: "/simulations/review", icon: ListChecks },
  ] },
];

export function AppHeader() {
  const pathname = usePathname();
  const { me } = useMe();
  const [openMore, setOpenMore] = useState(false);
  const [openUser, setOpenUser] = useState(false);
  const [openMobile, setOpenMobile] = useState(false);
  const [openAlerts, setOpenAlerts] = useState(false);
  const [alerts, setAlerts] = useState<Pick<StudyAlerts, "blocks_today" | "reviews_due" | "exam_in_days" | "plan_ending" | "can_subscribe" | "referrals" | "essays">>({ blocks_today: 0, reviews_due: 0, exam_in_days: null, plan_ending: null, can_subscribe: false, referrals: false, essays: false });
  useEffect(() => { setOpenMore(false); setOpenUser(false); setOpenMobile(false); setOpenAlerts(false); }, [pathname]);
  useEffect(() => {
    let alive = true;
    const load = () => void getStudyAlerts().then((data) => { if (alive) setAlerts(data); }).catch(() => undefined);
    load();
    const interval = window.setInterval(load, 60000);
    // Depois de assinar ou testar um plano, o topo atualiza na hora.
    window.addEventListener("assinatura-atualizada", load);
    return () => { alive = false; window.clearInterval(interval); window.removeEventListener("assinatura-atualizada", load); };
  }, []);
  const hidden = [!alerts.referrals && "/indicar", !alerts.essays && "/discursivas"];
  const visibleGroups = groups.map((group) => ({ ...group, items: group.items.filter((item) => !hidden.includes(item.href)) }));
  const ending = alerts.plan_ending;
  const alertCount = alerts.blocks_today + alerts.reviews_due + (ending ? 1 : 0);
  const endingText = ending && `${ending.trial ? "Seu teste grátis" : `Seu plano ${ending.plan}`} ${ending.ended ? "terminou" : ending.days === 0 ? "termina hoje" : `termina em ${ending.days} dia${ending.days > 1 ? "s" : ""}`}. ${ending.trial ? "Assinar" : ending.ended ? "Assinar de novo" : "Renovar"}`;
  const name = [me?.first_name, me?.last_name].filter(Boolean).join(" ") || me?.username || "Minha conta";
  const avatar = me?.use_preset_as_profile ? null : me?.avatar || me?.social_avatar;
  return <header className="reference-topbar safe-top relative z-[100] bg-blue-600 text-white shadow-sm">
    <div className="mx-auto grid min-h-16 max-w-[1500px] grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 sm:gap-3 sm:px-4 lg:px-6 xl:grid-cols-[1fr_auto_1fr]">
      <Link href="/dashboard" className="col-start-1 flex min-w-0 shrink-0 items-center gap-2.5 justify-self-start" aria-label="Ir ao painel"><Image src="/logos/logo.png" alt="Logo" width={42} height={42} className="shrink-0 object-contain" unoptimized /><div className="hidden min-w-0 flex-col min-[440px]:flex"><span className="truncate whitespace-nowrap text-sm font-bold leading-tight">Conectado em Concursos</span><div className="mt-0.5 flex items-center text-amber-400"><Star className="h-3.5 w-3.5 fill-current stroke-current" /><Star className="h-3.5 w-3.5 fill-current stroke-current" /><Star className="h-3.5 w-3.5 fill-current stroke-current" /><Star className="h-3.5 w-3.5 fill-current stroke-current" /><Star className="h-3.5 w-3.5 fill-current stroke-current" /></div></div></Link>
      <nav className="col-start-2 hidden items-center justify-center gap-1 xl:flex" aria-label="Navegação principal">{primary.map(({ label, href, icon: Icon }) => <Link key={href} href={href} className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition ${pathname === href ? "bg-blue-800 text-white" : "text-blue-50 hover:bg-white/15"}`}><Icon size={16} aria-hidden="true" />{label}</Link>)}<button type="button" aria-expanded={openMore} onClick={() => { setOpenMore(!openMore); setOpenUser(false); }} className={`flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold ${openMore ? "bg-blue-800" : "hover:bg-white/15"}`}>Mais <ChevronDown size={16} /></button></nav>
      <div className="col-start-3 flex items-center justify-end gap-2"><Link href="/submit-exam" className="hidden items-center gap-2 rounded-xl bg-blue-700 px-3 py-2 text-sm font-semibold hover:bg-blue-800 2xl:flex"><Send size={16} /> Enviar Prova</Link><div className="relative"><button type="button" aria-label="Abrir alertas de estudo" aria-expanded={openAlerts} onClick={() => { setOpenAlerts(!openAlerts); setOpenUser(false); setOpenMore(false); setOpenMobile(false); }} className="relative grid h-9 w-9 place-items-center rounded-lg text-blue-50 hover:bg-white/15"><Bell size={19} />{alertCount > 0 && <span className="absolute -right-0.5 -top-0.5 grid min-h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{alertCount > 9 ? "9+" : alertCount}</span>}</button>{openAlerts && <div className="app-user-menu absolute right-0 top-full z-[120] mt-3 w-72 rounded-xl border border-blue-400 bg-blue-700 p-2 shadow-2xl"><p className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-blue-100">Alertas de estudo</p><div className="mt-1 space-y-1">{endingText && <Link href="/plans" className="block rounded-lg bg-amber-300 px-3 py-2 text-sm font-semibold !text-amber-950 hover:bg-amber-200">{endingText}</Link>}{alertCount === 0 ? <p className="px-3 py-2 text-sm text-blue-100">Tudo em dia por aqui.</p> : <><Link href="/study" className="block rounded-lg px-3 py-2 text-sm hover:bg-white/15">{alerts.blocks_today} atividade{alerts.blocks_today !== 1 ? "s" : ""} de estudo hoje</Link><Link href="/questions?progress=review" className="block rounded-lg px-3 py-2 text-sm hover:bg-white/15">{alerts.reviews_due} {alerts.reviews_due !== 1 ? "revisões" : "revisão"} pendente{alerts.reviews_due !== 1 ? "s" : ""}</Link></>}{alerts.exam_in_days !== null && <p className="px-3 py-2 text-sm text-blue-100">{alerts.exam_in_days === 0 ? "Prova hoje! Boa sorte." : `${alerts.exam_in_days} dia${alerts.exam_in_days > 1 ? "s" : ""} para a prova`}</p>}<Link href="/study" className="mt-1 block rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-500">Ver planos de estudo</Link></div></div>}</div>{alerts.can_subscribe && !pathname.startsWith("/plans") && <Link href="/plans" className="flex min-h-9 items-center whitespace-nowrap rounded-lg bg-amber-400 px-3 text-sm font-bold text-slate-950! transition hover:bg-amber-300">Assinar agora</Link>}<div className="relative"><button type="button" aria-label="Abrir opções da conta" aria-expanded={openUser} onClick={() => { setOpenUser(!openUser); setOpenMore(false); setOpenMobile(false); setOpenAlerts(false); }} className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-blue-800 ring-2 ring-white/30">{avatar ? <Image src={avatar} alt="Foto de perfil" width={36} height={36} className="h-9 w-9 object-cover" unoptimized /> : me?.avatar_preset ? <AvatarPreset id={me.avatar_preset} className="h-9 w-9 text-xl" /> : <User size={18} />}</button>{openUser && <div className="app-user-menu absolute right-0 top-full z-[120] mt-3 w-52 rounded-xl border border-blue-400 bg-blue-700 p-2 shadow-2xl"><p className="truncate px-3 py-2 text-xs text-blue-100">{name}</p><div className="my-1 border-t border-white/15" /><Link className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/15" href="/profile"><User size={16} aria-hidden="true" />Meu perfil</Link><Link className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/15" href="/assinatura"><ReceiptText size={16} aria-hidden="true" />Minha assinatura</Link>{(pathname === "/lousa" || pathname === "/chatIA") && <ThemeToggle inline />}{me?.is_staff && <Link className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/15" href="/admin"><Shield size={16} aria-hidden="true" />Painel de Gestão</Link>}<div className="my-1 border-t border-white/15" /><LogoutLink className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/15" href={backendUrl("accounts/logout/")}><LogOut size={16} aria-hidden="true" />Sair</LogoutLink></div>}</div><button type="button" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/15 xl:hidden" aria-label={openMobile ? "Fechar menu" : "Abrir menu"} aria-expanded={openMobile} onClick={() => { setOpenMobile(!openMobile); setOpenUser(false); setOpenMore(false); setOpenAlerts(false); }}>{openMobile ? <X size={22} /> : <Menu size={22} />}</button></div>
    </div>
    {openMore && <div className="app-more-menu absolute right-4 top-full z-[110] hidden w-[min(920px,calc(100vw-2rem))] rounded-b-2xl border border-blue-400 bg-blue-600 p-5 shadow-2xl xl:block"><div className="grid grid-cols-3 gap-x-8 gap-y-7">{visibleGroups.map((group) => <section key={group.title}><h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-blue-100">{group.title}</h2><div className="space-y-1">{group.items.map(({ label, href, icon: Icon }) => <Link key={label} href={href} className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm transition hover:bg-white/15"><Icon size={16} className="shrink-0" />{label}</Link>)}</div></section>)}</div>{me?.is_staff && <div className="mt-5 flex gap-4 border-t border-white/20 pt-4 text-sm"><Link href="/admin" className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/15"><Shield size={16} /> Painel de Gestão</Link></div>}</div>}
    {openMobile && <nav aria-label="Menu móvel" className="app-mobile-menu absolute left-0 right-0 top-full z-[110] max-h-[calc(100vh-4rem)] overflow-y-auto border-t border-blue-400 bg-blue-600 p-4 shadow-2xl xl:hidden"><div className="grid gap-1 sm:grid-cols-2">{primary.map(({ label, href, icon: Icon }) => <Link key={href} href={href} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-white/15"><Icon size={16} aria-hidden="true" />{label}</Link>)}</div><div className="mt-4 grid gap-5 border-t border-white/20 pt-4 sm:grid-cols-2 lg:grid-cols-3">{visibleGroups.map((group) => <section key={group.title}><h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-blue-100">{group.title}</h2>{group.items.map(({ label, href, icon: Icon }) => <Link key={label} href={href} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-white/15"><Icon size={16} />{label}</Link>)}</section>)}</div><Link href="/submit-exam" className="mt-4 flex items-center gap-2 border-t border-white/20 px-2 py-3 text-sm font-semibold"><FileText size={16} /> Enviar Prova</Link>{me?.is_staff && <Link href="/admin" className="flex items-center gap-2 px-2 py-3 text-sm"><Shield size={16} /> Painel de Gestão</Link>}</nav>}
  </header>;
}
