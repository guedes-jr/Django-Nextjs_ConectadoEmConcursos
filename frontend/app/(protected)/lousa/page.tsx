"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { FilePlus2, Pencil, Trash2 } from "lucide-react";

import {
  Sketch,
  createSketch,
  deleteSketch,
  getSketch,
  listSketches,
  updateSketch,
} from "@/lib/sketches";

const Excalidraw = dynamic(
  async () => {
    const mod = await import("@excalidraw/excalidraw");
    const ExcalidrawComponent = mod.Excalidraw as any;
    const MainMenuComponent = mod.MainMenu as any;
    return function ExcalidrawLoaded(props: { children?: ReactNode; [key: string]: unknown }) {
      const { children, ...rest } = props;
      return (
        <ExcalidrawComponent {...rest}>
          <MainMenuComponent>
            <MainMenuComponent.DefaultItems.LoadScene />
            <MainMenuComponent.DefaultItems.SaveToActiveFile />
            <MainMenuComponent.DefaultItems.Export />
            <MainMenuComponent.DefaultItems.SaveAsImage />
            <MainMenuComponent.DefaultItems.SearchMenu />
            <MainMenuComponent.DefaultItems.Help />
            <MainMenuComponent.DefaultItems.ClearCanvas />
            <MainMenuComponent.Separator />
            <MainMenuComponent.DefaultItems.ToggleTheme />
            <MainMenuComponent.DefaultItems.ChangeCanvasBackground />
          </MainMenuComponent>
          {children}
        </ExcalidrawComponent>
      );
    };
  },
  { ssr: false }
);

type SaveStatus = "idle" | "saving" | "saved" | "error";
type Draft = { id: number | null };
type PendingSave = { draft: Draft; title: string; scene: any };

// Only these survive a JSON round trip and belong to the drawing. The live
// appState also holds runtime objects (e.g. the `collaborators` Map becomes `{}`
// in JSON) that crash Excalidraw when restored.
const savedAppState = ["viewBackgroundColor", "gridSize", "gridStep", "gridModeEnabled", "scrollX", "scrollY", "zoom"];

function toScene(data: any) {
  const appState = data?.appState ?? {};
  return {
    elements: Array.isArray(data?.elements) ? data.elements : [],
    appState: Object.fromEntries(savedAppState.filter((key) => appState[key] != null).map((key) => [key, appState[key]])),
    files: data?.files ?? {},
  };
}

export default function WhiteboardPage() {
  const apiRef = useRef<any>(null);
  const draftRef = useRef<Draft>({ id: null });
  const pendingSave = useRef<PendingSave | null>(null);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const loadRequest = useRef(0);
  const mounted = useRef(false);
  const editorReady = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPayload = useRef("");
  const loadingScene = useRef(false);
  const pendingScene = useRef<any>(null);

  const [sketchId, setSketchId] = useState<number | null>(null);
  const [title, setTitle] = useState("Rascunho");
  const [recent, setRecent] = useState<Sketch[]>([]);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [loadingList, setLoadingList] = useState(true);

  const initialData = useMemo(
    () => ({ elements: [], appState: {}, files: {} }),
    []
  );

  const refreshRecent = useCallback(async () => {
    try {
      setRecent(await listSketches());
    } catch {
      // The list is secondary: keep what is on screen.
    } finally {
      setLoadingList(false);
    }
  }, []);

  const replaceUrl = (id?: number) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("id", String(id));
    else url.searchParams.delete("id");
    window.history.replaceState({}, "", url.toString());
  };

  // Sends the waiting change now. Saves run one at a time, so a new draft is
  // created only once, and each save stays tied to the draft it was drawn on.
  const flushSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const pending = pendingSave.current;
    pendingSave.current = null;
    if (!pending) return saveChain.current;

    const { draft } = pending;
    const name = pending.title.trim() || "Rascunho";
    const payload = JSON.stringify({ title: name, data: pending.scene });
    if (payload === lastPayload.current) return saveChain.current;
    lastPayload.current = payload;
    const { data } = JSON.parse(payload);
    const isCurrent = () => mounted.current && draftRef.current === draft;

    saveChain.current = saveChain.current.then(async () => {
      try {
        if (isCurrent()) setStatus("saving");
        if (draft.id === null) {
          draft.id = (await createSketch(name, data)).id;
          if (isCurrent()) {
            setSketchId(draft.id);
            replaceUrl(draft.id);
          }
        } else {
          await updateSketch(draft.id, { title: name, data });
        }
        if (isCurrent()) {
          setStatus("saved");
          window.setTimeout(() => setStatus((value) => (value === "saved" ? "idle" : value)), 1000);
        }
        if (mounted.current) await refreshRecent();
      } catch {
        if (lastPayload.current === payload) lastPayload.current = "";
        if (isCurrent()) setStatus("error");
      }
    });
    return saveChain.current;
  }, [refreshRecent]);

  const showScene = useCallback((scene: any) => {
    loadingScene.current = true;
    apiRef.current.resetScene();
    apiRef.current.addFiles(Object.values(scene.files));
    apiRef.current.updateScene({ elements: scene.elements, appState: scene.appState });
    window.setTimeout(() => { loadingScene.current = false; }, 0);
  }, []);

  const loadSketch = useCallback(async (id: number) => {
    const request = ++loadRequest.current;
    setStatus("idle");
    await flushSave();
    try {
      const sketch = await getSketch(id);
      if (!mounted.current || request !== loadRequest.current) return;
      const scene = toScene(sketch.data);
      draftRef.current = { id: sketch.id };
      setSketchId(sketch.id);
      setTitle(sketch.title || "Rascunho");
      lastPayload.current = JSON.stringify({ title: sketch.title || "Rascunho", data: scene });
      replaceUrl(sketch.id);
      if (editorReady.current) showScene(scene);
      else pendingScene.current = scene;
    } catch {
      if (mounted.current && request === loadRequest.current) setStatus("error");
    }
  }, [flushSave, showScene]);

  useEffect(() => {
    mounted.current = true;
    void refreshRecent();
    const id = new URLSearchParams(window.location.search).get("id");
    if (id && /^\d+$/.test(id)) void loadSketch(Number(id));
    return () => {
      mounted.current = false;
      editorReady.current = false;
      void flushSave();
    };
  }, [flushSave, loadSketch, refreshRecent]);

  const startNew = () => {
    void flushSave();
    loadRequest.current += 1;
    pendingScene.current = null;
    loadingScene.current = true;
    draftRef.current = { id: null };
    setSketchId(null);
    setTitle("Rascunho");
    setStatus("idle");
    lastPayload.current = "";
    replaceUrl();
    apiRef.current?.resetScene();
    window.setTimeout(() => { loadingScene.current = false; }, 0);
  };

  const handleChange = (elements: any, appState: any, files: any) => {
    // Excalidraw replaces the scene while it starts; restore only after that.
    editorReady.current = true;
    if (pendingScene.current) {
      const scene = pendingScene.current;
      pendingScene.current = null;
      showScene(scene);
      return;
    }
    if (loadingScene.current) return;
    // Opening the page is not a draft yet.
    if (draftRef.current.id === null && !elements.some((element: any) => !element.isDeleted)) return;

    pendingSave.current = { draft: draftRef.current, title, scene: toScene({ elements, appState, files }) };
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flushSave(), 600);
  };

  const saveTitle = async () => {
    const { id } = draftRef.current;
    if (id === null) return;
    try {
      setStatus("saving");
      await updateSketch(id, { title: title.trim() || "Rascunho" });
      setStatus("saved");
      await refreshRecent();
    } catch {
      setStatus("error");
    }
  };

  const removeSketch = async (sketch: Sketch) => {
    if (!window.confirm(`Excluir o rascunho “${sketch.title}”?`)) return;
    const isOpen = draftRef.current.id === sketch.id;
    if (isOpen) pendingSave.current = null;
    await saveChain.current;
    await deleteSketch(sketch.id);
    if (isOpen) startNew();
    await refreshRecent();
  };

  return (
    <main className="whiteboard-page min-h-[calc(100dvh-56px)] bg-slate-50 p-4 dark:bg-slate-950">
      <div className="mx-auto grid max-w-[1500px] gap-4 lg:grid-cols-[280px_1fr]">
        <aside className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100">Meus rascunhos</h1>
              <p className="text-xs text-slate-500">Últimos 10 editados</p>
            </div>
            <button onClick={startNew} title="Novo rascunho" className="rounded-lg bg-blue-600 p-2 text-white hover:bg-blue-700"><FilePlus2 className="h-4 w-4" /></button>
          </div>

          <div className="mt-4 space-y-2">
            {loadingList && <p className="text-sm text-slate-500">Carregando…</p>}
            {recent.map((sketch) => (
              <div key={sketch.id} className={`group flex items-center gap-2 rounded-xl border p-3 ${sketchId === sketch.id ? "border-blue-500 bg-blue-50 dark:bg-blue-950" : "border-slate-200 dark:border-slate-800"}`}>
                <button onClick={() => void loadSketch(sketch.id)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm font-medium text-slate-800 dark:text-slate-200">{sketch.title}</span>
                  <span className="block text-xs text-slate-500">{new Date(sketch.updated_at).toLocaleDateString("pt-BR")}</span>
                </button>
                <button onClick={() => void removeSketch(sketch)} title="Excluir" className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
            {!loadingList && recent.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">Comece desenhando na lousa.</p>}
          </div>
        </aside>

        <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <Pencil className="h-4 w-4 text-slate-400" />
            <input value={title} onChange={(event) => setTitle(event.target.value)} onBlur={() => void saveTitle()} maxLength={120} className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100" placeholder="Título" />
            <div role="status" className="w-24 text-right text-sm text-slate-500">
              {status === "saving" && "Salvando…"}
              {status === "saved" && "Salvo ✓"}
              {status === "error" && "Erro ao salvar"}
            </div>
          </div>

          <div className="h-[78dvh] w-full">
            <Excalidraw
              langCode="pt-BR"
              initialData={initialData}
              excalidrawAPI={(api: any) => {
                apiRef.current = api;
              }}
              onChange={handleChange}
            />
          </div>
        </section>
      </div>
    </main>
  );
}
