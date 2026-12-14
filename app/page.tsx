"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Macros = { calories: number; protein_g: number; carbs_g: number; fat_g: number };
type Item = Macros & { name: string; portion: string };
type Meal = Macros & {
  meal_name: string;
  items: Item[];
  confidence: "low" | "medium" | "high";
  notes: string;
};
type Entry = Macros & { id: string; date: string; time: number; name: string; thumb?: string };
type Goals = Macros;

const STORE_KEY = "platewise:entries:v1";
const GOALS_KEY = "platewise:goals:v1";
const DEFAULT_GOALS: Goals = { calories: 2200, protein_g: 150, carbs_g: 220, fat_g: 70 };

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function shiftDay(key: string, delta: number) {
  const [y, m, d] = key.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + delta));
}

function dayLabel(key: string) {
  const today = dayKey(new Date());
  if (key === today) return "Today";
  if (key === shiftDay(today, -1)) return "Yesterday";
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

/** Load a photo, shrink it, and return base64 JPEG for the AI plus a tiny thumbnail for the log. */
async function prepareImage(file: File): Promise<{ base64: string; preview: string; thumb: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Could not read that image."));
      i.src = url;
    });
    const draw = (max: number, quality: number) => {
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", quality);
    };
    const preview = draw(1280, 0.85);
    const thumb = draw(160, 0.7);
    return { base64: preview.split(",")[1], preview, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const round = (n: number) => Math.round(n);

function Ring({ value, goal }: { value: number; goal: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, goal > 0 ? value / goal : 0);
  const left = goal - value;
  return (
    <div className="ring">
      <svg width="120" height="120" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--line)" strokeWidth="10" />
        <circle
          cx="60" cy="60" r={r} fill="none"
          stroke={value > goal ? "var(--protein)" : "var(--cal)"}
          strokeWidth="10" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset .5s ease" }}
        />
      </svg>
      <div className="center">
        <div className="big">{round(Math.abs(left))}</div>
        <div className="small">{left >= 0 ? "kcal left" : "kcal over"}</div>
      </div>
    </div>
  );
}

function MacroBar({ label, value, goal, color }: { label: string; value: number; goal: number; color: string }) {
  return (
    <div className="macro">
      <div className="row">
        <b>{label}</b>
        <span>{round(value)} / {goal}g</span>
      </div>
      <div className="bar"><i style={{ width: `${Math.min(100, goal ? (value / goal) * 100 : 0)}%`, background: color }} /></div>
    </div>
  );
}

export default function Home() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [goals, setGoals] = useState<Goals>(DEFAULT_GOALS);
  const [loaded, setLoaded] = useState(false);
  const [day, setDay] = useState(() => dayKey(new Date()));

  // capture flow
  const [sheet, setSheet] = useState<null | "capture" | "goals">(null);
  const [photo, setPhoto] = useState<{ base64: string; preview: string; thumb: string } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meal, setMeal] = useState<Meal | null>(null);
  const [edit, setEdit] = useState<Macros & { name: string }>({ name: "", calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
  const [servings, setServings] = useState(1);

  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const e = localStorage.getItem(STORE_KEY);
      if (e) setEntries(JSON.parse(e));
      const g = localStorage.getItem(GOALS_KEY);
      if (g) setGoals({ ...DEFAULT_GOALS, ...JSON.parse(g) });
    } catch {}
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(entries));
    } catch {
      // Storage full: drop thumbnails from the oldest entries and retry once.
      const slim = entries.map((e, i) => (i < entries.length - 20 ? { ...e, thumb: undefined } : e));
      try { localStorage.setItem(STORE_KEY, JSON.stringify(slim)); } catch {}
    }
  }, [entries, loaded]);

  useEffect(() => {
    if (loaded) localStorage.setItem(GOALS_KEY, JSON.stringify(goals));
  }, [goals, loaded]);

  const todays = useMemo(
    () => entries.filter((e) => e.date === day).sort((a, b) => b.time - a.time),
    [entries, day],
  );
  const totals = useMemo(
    () =>
      todays.reduce(
        (t, e) => ({
          calories: t.calories + e.calories,
          protein_g: t.protein_g + e.protein_g,
          carbs_g: t.carbs_g + e.carbs_g,
          fat_g: t.fat_g + e.fat_g,
        }),
        { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
      ),
    [todays],
  );

  const resetCapture = () => {
    setPhoto(null); setNote(""); setMeal(null); setError(null); setBusy(false); setServings(1);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    resetCapture();
    setSheet("capture");
    try {
      const p = await prepareImage(file);
      setPhoto(p);
      await analyze(p.base64, "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that image.");
    }
  };

  const analyze = async (base64: string, description: string) => {
    setBusy(true); setError(null); setMeal(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: base64, mediaType: "image/jpeg", note: description }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      const m: Meal = data.meal;
      setMeal(m);
      setEdit({ name: m.meal_name, calories: m.calories, protein_g: m.protein_g, carbs_g: m.carbs_g, fat_g: m.fat_g });
      setServings(1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const entry: Entry = {
      id: Math.random().toString(36).slice(2) + Date.now().toString(36),
      date: day,
      time: Date.now(),
      name: edit.name.trim() || "Meal",
      calories: round(edit.calories * servings),
      protein_g: round(edit.protein_g * servings),
      carbs_g: round(edit.carbs_g * servings),
      fat_g: round(edit.fat_g * servings),
      thumb: photo?.thumb,
    };
    setEntries((prev) => [...prev, entry]);
    setSheet(null);
    resetCapture();
  };

  const remove = (id: string) => setEntries((prev) => prev.filter((e) => e.id !== id));

  const today = dayKey(new Date());
  const numField = (key: keyof Macros, label: string, color: string) => (
    <div className="stat">
      <input
        inputMode="decimal"
        value={Number.isFinite(edit[key]) ? round(edit[key] * servings) : ""}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          setEdit({ ...edit, [key]: Number.isFinite(v) ? v / servings : 0 });
        }}
      />
      <label><span className="dot" style={{ background: color }} />{label}</label>
    </div>
  );

  return (
    <main className="app">
      <header className="top">
        <div className="brand">Platewise</div>
        <button className="iconbtn" aria-label="Daily goals" onClick={() => setSheet("goals")}>⚙︎</button>
      </header>

      <nav className="daynav">
        <button aria-label="Previous day" onClick={() => setDay(shiftDay(day, -1))}>‹</button>
        <div className="label">{dayLabel(day)}</div>
        <button aria-label="Next day" disabled={day >= today} onClick={() => setDay(shiftDay(day, 1))}>›</button>
      </nav>

      <section className="card summary">
        <Ring value={totals.calories} goal={goals.calories} />
        <div className="macros">
          <MacroBar label="Protein" value={totals.protein_g} goal={goals.protein_g} color="var(--protein)" />
          <MacroBar label="Carbs" value={totals.carbs_g} goal={goals.carbs_g} color="var(--carbs)" />
          <MacroBar label="Fat" value={totals.fat_g} goal={goals.fat_g} color="var(--fat)" />
        </div>
      </section>
      <div className="note" style={{ textAlign: "center", marginTop: -6 }}>
        {round(totals.calories)} of {goals.calories} kcal eaten
      </div>

      <div className="section-title">Meals</div>
      <section className="card">
        {todays.length === 0 ? (
          <div className="empty">{loaded ? "Nothing logged yet. Snap your first meal." : " "}</div>
        ) : (
          todays.map((e) => (
            <div className="entry" key={e.id}>
              {e.thumb ? <img src={e.thumb} alt="" /> : <div className="ph" />}
              <div className="info">
                <div className="name">{e.name}</div>
                <div className="meta">
                  P {e.protein_g}g · C {e.carbs_g}g · F {e.fat_g}g ·{" "}
                  {new Date(e.time).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                </div>
              </div>
              <div className="kcal">{e.calories}</div>
              <button className="del" aria-label={`Delete ${e.name}`} onClick={() => remove(e.id)}>✕</button>
            </div>
          ))
        )}
      </section>

      <input ref={cameraRef} className="hidden" type="file" accept="image/*" capture="environment"
        onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={libraryRef} className="hidden" type="file" accept="image/*"
        onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />

      <div className="dock">
        <div className="dock-inner">
          <button className="btn secondary" aria-label="Upload a photo" onClick={() => libraryRef.current?.click()}>🖼️</button>
          <button className="btn primary" onClick={() => cameraRef.current?.click()}>📷 Snap food</button>
        </div>
      </div>

      {sheet === "capture" && (
        <div className="sheet-backdrop" onClick={() => !busy && (setSheet(null), resetCapture())}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            {photo ? <img className="preview" src={photo.preview} alt="Your meal" /> : <div className="preview" />}

            {busy && (
              <div className="loading">
                <div className="spinner" />
                <div>Analyzing your meal…</div>
              </div>
            )}

            {error && <div className="error">{error}</div>}

            {meal && !busy && (
              <>
                <label className="field">
                  <span>Meal</span>
                  <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                </label>

                <div className="grid4">
                  {numField("calories", "kcal", "var(--cal)")}
                  {numField("protein_g", "protein", "var(--protein)")}
                  {numField("carbs_g", "carbs", "var(--carbs)")}
                  {numField("fat_g", "fat", "var(--fat)")}
                </div>

                <div className="servings">
                  <span>Servings</span>
                  <div className="stepper">
                    <button aria-label="Fewer servings" onClick={() => setServings((s) => Math.max(0.5, s - 0.5))}>−</button>
                    <b>{servings}</b>
                    <button aria-label="More servings" onClick={() => setServings((s) => Math.min(10, s + 0.5))}>+</button>
                  </div>
                </div>

                {meal.items.length > 0 && (
                  <div className="card items">
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <b>What I see</b>
                      <span className="pill">{meal.confidence} confidence</span>
                    </div>
                    <ul>
                      {meal.items.map((it, i) => (
                        <li key={i}>
                          <div>
                            <div>{it.name}</div>
                            <div className="p">{it.portion}</div>
                          </div>
                          <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            <div>{round(it.calories)} kcal</div>
                            <div className="p">P {round(it.protein_g)} · C {round(it.carbs_g)} · F {round(it.fat_g)}</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                    {meal.notes && <p className="note">{meal.notes}</p>}
                  </div>
                )}
              </>
            )}

            {!busy && photo && (
              <label className="field">
                <span>Not quite right? Describe it and re-check</span>
                <textarea
                  rows={2}
                  placeholder="e.g. chicken thigh not breast, about 1 cup of rice"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            )}

            <div className="actions">
              {!busy && photo && (
                <button className="btn secondary" style={{ flex: 1 }} onClick={() => analyze(photo.base64, note)}>
                  {meal ? "Re-check" : "Try again"}
                </button>
              )}
              {meal && !busy && (
                <button className="btn primary" style={{ flex: 2 }} onClick={save}>Add to log</button>
              )}
            </div>
          </div>
        </div>
      )}

      {sheet === "goals" && (
        <div className="sheet-backdrop" onClick={() => setSheet(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h2>Daily goals</h2>
            {([
              ["calories", "Calories (kcal)"],
              ["protein_g", "Protein (g)"],
              ["carbs_g", "Carbs (g)"],
              ["fat_g", "Fat (g)"],
            ] as [keyof Goals, string][]).map(([k, label]) => (
              <label className="field" key={k}>
                <span>{label}</span>
                <input
                  inputMode="numeric"
                  value={goals[k]}
                  onChange={(e) => setGoals({ ...goals, [k]: parseInt(e.target.value || "0", 10) || 0 })}
                />
              </label>
            ))}
            <p className="note">Your log is saved on this device only.</p>
            <div className="actions">
              <button className="btn primary" onClick={() => setSheet(null)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
