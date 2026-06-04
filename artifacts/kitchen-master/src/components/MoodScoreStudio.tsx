/**
 * MoodScoreStudio — the in-app interactive mood calculator.
 *
 * Two modes:
 *   - Ingredients: build a single dish ingredient-by-ingredient (typed search
 *     auto-matches the 558-food DB), drag a name left/right to scrub its weight,
 *     adjust servings. Live per-100 g / per-serving score.
 *   - Meal: combine several whole dishes at the grams you actually eat
 *     (e.g. rice 300 g + sambar 150 g + fish fry 80 g) into one plate score.
 *
 * Both modes share the same scoring engine and the same score panel (hero +
 * sub-score bars + nutrient breakdown + Per 100 g / Per portion basis toggle).
 *
 * Self-contained scoped CSS (.mss-*), so it works regardless of your styling
 * setup (Tailwind/plain CSS/etc.) and can be restyled later.
 */
import React, { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetRecipes } from "@workspace/api-client-react";
import {
  scoreRecipe,
  scoreMeal,
  resolveIngredient,
  FOOD_LIST,
  BY_CODE,
} from "@/lib/mood-score";
import type { ScoreBlock, Contributor } from "@/lib/mood-score";
import { supabase } from "@/lib/supabase";

type Row = { q: string; code: string | null; grams: number; conf: number };
type MealDish = { id: string; name: string; ingredients: string[]; grams: number };

/* ───────────── saved plates (meal-mode persistence) ───────────── */

type SavedPlate = {
  id: string;
  name: string;
  dishes: { name: string; ingredients: string[]; grams: number }[];
  created_at?: string;
};

async function authToken(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? "";
}

async function plateFetch<T>(path: string, opts?: RequestInit): Promise<T> {
  const token = await authToken();
  const res = await fetch(path, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(opts?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((err as { error?: string }).error ?? res.statusText);
  }
  return res.json() as Promise<T>;
}

function newDishId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

export interface MoodScoreStudioProps {
  /** Optional: pre-load a recipe's ingredient lines (free text, e.g. "Toor dal 1 cup"). */
  initialIngredients?: string[];
  /** Optional: pre-load servings (defaults to 4). */
  initialServings?: number;
  /** Optional title shown above the builder. */
  title?: string;
}

function resolveToRow(text: string): Row {
  const r = resolveIngredient(text);
  return { q: text, code: r.code, grams: r.grams || 50, conf: r.confidence };
}

const colr = (v: number) => (v >= 6.5 ? "#7fae6b" : v >= 4 ? "#e8b53c" : "#d8694a");

/* ───────────────────────── shared score panel ───────────────────────── */

interface MiniStat {
  v: React.ReactNode;
  l: string;
}

interface ScorePanelProps {
  per100g: ScoreBlock;
  perServing: ScoreBlock;
  contributors: Contributor[];
  contributorsServing: Contributor[];
  scoreBasis: "100g" | "portion";
  onBasisChange: (b: "100g" | "portion") => void;
  /** label for the per-100 g basis, e.g. "per 100 g of dish" / "per 100 g of plate" */
  hundredLabel: string;
  /** label for the per-portion basis, e.g. "per serving (250 g)" / "whole plate (630 g)" */
  portionLabel: string;
  /** the two mini stat cards shown after the alt-basis score */
  extraMinis: MiniStat[];
  note: React.ReactNode;
  empty: boolean;
  emptyMessage: string;
}

function ScorePanel({
  per100g,
  perServing,
  contributors,
  contributorsServing,
  scoreBasis,
  onBasisChange,
  hundredLabel,
  portionLabel,
  extraMinis,
  note,
  empty,
  emptyMessage,
}: ScorePanelProps) {
  const isPortion = scoreBasis === "portion";
  const primary = isPortion ? perServing : per100g;
  const alt = isPortion ? per100g : perServing;
  const primaryContrib = isPortion ? contributorsServing : contributors;
  const primaryLabel = isPortion ? portionLabel : hundredLabel;
  const altLabel = isPortion ? hundredLabel : portionLabel;

  return (
    <div className="mss-card">
      <h3 className="mss-h">Mood density</h3>
      <div className="mss-basis" role="group" aria-label="Score basis">
        {(["100g", "portion"] as const).map((b) => (
          <button
            key={b}
            type="button"
            className={"mss-basisbtn" + (scoreBasis === b ? " on" : "")}
            aria-pressed={scoreBasis === b}
            onClick={() => onBasisChange(b)}
          >
            {b === "100g" ? "Per 100 g" : "Per portion"}
          </button>
        ))}
      </div>
      {empty ? (
        <div className="mss-empty">{emptyMessage}</div>
      ) : (
        <>
          <div className="mss-hero">
            <div className="mss-lab">{primaryLabel}</div>
            <div className="mss-big" style={{ color: colr(primary.score) }}>{primary.score}</div>
            <div className="mss-of">/ 10 · percentile vs 558 foods</div>
            <small>fixed scale {primary.scoreFixed} · M={primary.M} · {primary.percentile}ᵗʰ pct</small>
          </div>
          <div className="mss-sec">
            <div className="mss-mini">
              <div className="mss-v" style={{ color: colr(alt.score) }}>{alt.score}</div>
              <div className="mss-l">{altLabel}</div>
            </div>
            {extraMinis.map((m, idx) => (
              <div className="mss-mini" key={idx}>
                <div className="mss-v">{m.v}</div>
                <div className="mss-l">{m.l}</div>
              </div>
            ))}
          </div>
          {([
            ["Antidepressant nutrients (60%)", primary.A, "#7fae6b"],
            ["Serotonin support (25%)", primary.S, "#e8b53c"],
            ["Dopamine support (15%)", primary.D, "#e8843c"],
          ] as const).map(([label, val, col]) => (
            <div className="mss-bar" key={label}>
              <div className="mss-bt">
                <span>{label}</span><span>{Math.round(val)}</span>
              </div>
              <div className="mss-track">
                <div className="mss-fill" style={{ width: `${val}%`, background: col }} />
              </div>
            </div>
          ))}
          <details className="mss-det">
            <summary>What's driving this score?</summary>
            <table className="mss-contrib">
              <tbody>
                {primaryContrib.map((c) => (
                  <tr key={c.key}>
                    <td>{c.label}</td>
                    <td>{c.amount} → {c.pctRDA}% RDA</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <div className="mss-note">{note}</div>
        </>
      )}
    </div>
  );
}

/* ───────────────────────────── studio ───────────────────────────── */

export default function MoodScoreStudio({
  initialIngredients,
  initialServings = 4,
  title = "Mood Score",
}: MoodScoreStudioProps) {
  const [mode, setMode] = useState<"ingredients" | "meal">("ingredients");
  const [scoreBasis, setScoreBasis] = useState<"100g" | "portion">("100g");

  // ── ingredients mode state ──
  const [rows, setRows] = useState<Row[]>(() =>
    (initialIngredients && initialIngredients.length
      ? initialIngredients.map(resolveToRow)
      : [{ q: "", code: null, grams: 50, conf: 0 }])
  );
  const [servings, setServings] = useState<number>(Math.max(1, initialServings));
  const [openDropdown, setOpenDropdown] = useState<number | null>(null);

  // recipe search & load (ingredients mode)
  const [recipeQuery, setRecipeQuery] = useState("");
  const [recipeDropOpen, setRecipeDropOpen] = useState(false);

  // ── meal mode state ──
  const [dishes, setDishes] = useState<MealDish[]>([]);
  const [dishQuery, setDishQuery] = useState("");
  const [dishDropOpen, setDishDropOpen] = useState(false);

  // ── saved plates (meal-mode persistence) ──
  const qc = useQueryClient();
  const [plateName, setPlateName] = useState("");
  const [plateErr, setPlateErr] = useState<string | null>(null);
  /** id of the saved plate currently loaded into the builder (null = a new, unsaved plate) */
  const [loadedPlateId, setLoadedPlateId] = useState<string | null>(null);
  /** id of the saved plate whose name is being edited inline (null = none) */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const savedPlatesQuery = useQuery({
    queryKey: ["saved-plates"],
    queryFn: () => plateFetch<SavedPlate[]>("/api/saved-plates"),
    enabled: mode === "meal",
    staleTime: 30_000,
  });
  const savedPlates = savedPlatesQuery.data ?? [];

  const dishPayload = (ds: MealDish[]) =>
    ds.map((d) => ({ name: d.name, ingredients: d.ingredients, grams: d.grams }));

  const savePlate = useMutation({
    mutationFn: (body: { name: string; dishes: MealDish[] }) =>
      plateFetch<SavedPlate>("/api/saved-plates", {
        method: "POST",
        body: JSON.stringify({ name: body.name, dishes: dishPayload(body.dishes) }),
      }),
    onSuccess: (saved) => {
      setPlateName(saved?.name ?? "");
      setLoadedPlateId(saved?.id ?? null);
      setPlateErr(null);
      void qc.invalidateQueries({ queryKey: ["saved-plates"] });
    },
    onError: (e: unknown) =>
      setPlateErr(e instanceof Error ? e.message : "Could not save plate"),
  });

  const updatePlate = useMutation({
    mutationFn: (body: { id: string; name?: string; dishes?: MealDish[] }) =>
      plateFetch<SavedPlate>(`/api/saved-plates/${body.id}`, {
        method: "PUT",
        body: JSON.stringify({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.dishes !== undefined ? { dishes: dishPayload(body.dishes) } : {}),
        }),
      }),
    onSuccess: (saved) => {
      setPlateErr(null);
      setEditingId(null);
      if (saved?.id && saved.id === loadedPlateId) setPlateName(saved.name);
      void qc.invalidateQueries({ queryKey: ["saved-plates"] });
    },
    onError: (e: unknown) =>
      setPlateErr(e instanceof Error ? e.message : "Could not update plate"),
  });

  const deletePlate = useMutation({
    mutationFn: (id: string) =>
      plateFetch<{ success: boolean }>(`/api/saved-plates/${id}`, { method: "DELETE" }),
    onSuccess: (_res, id) => {
      if (id === loadedPlateId) setLoadedPlateId(null);
      if (id === editingId) setEditingId(null);
      void qc.invalidateQueries({ queryKey: ["saved-plates"] });
    },
  });

  const onSavePlate = () => {
    const name = plateName.trim();
    if (!name || dishes.length === 0) return;
    savePlate.mutate({ name, dishes });
  };

  const onUpdatePlate = () => {
    if (!loadedPlateId || dishes.length === 0) return;
    const name = plateName.trim();
    updatePlate.mutate({ id: loadedPlateId, name: name || undefined, dishes });
  };

  const onRenameSave = (id: string) => {
    const name = editingName.trim();
    if (!name) return;
    updatePlate.mutate({ id, name });
  };

  const loadPlate = (plate: SavedPlate) => {
    setDishes(
      (plate.dishes ?? []).map((d) => ({
        id: newDishId(),
        name: d.name ?? "Dish",
        ingredients: Array.isArray(d.ingredients) ? d.ingredients : [],
        grams: Math.max(1, Math.round(Number(d.grams) || 1)),
      })),
    );
    setPlateName(plate.name);
    setLoadedPlateId(plate.id);
    setPlateErr(null);
    setDishQuery("");
    setDishDropOpen(false);
  };

  const startNewPlate = () => {
    setDishes([]);
    setPlateName("");
    setLoadedPlateId(null);
    setPlateErr(null);
  };

  const { data: recipeList } = useGetRecipes({});
  const matchHits = (q: string) => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return (recipeList ?? [])
      .filter((r) => r?.name?.toLowerCase().includes(t))
      .slice(0, 20);
  };
  const recipeHits = useMemo(() => matchHits(recipeQuery), [recipeList, recipeQuery]);
  const dishHits = useMemo(() => matchHits(dishQuery), [recipeList, dishQuery]);

  const loadRecipe = (r: { name?: string; ingredients?: string[] | null; servings?: number | null }) => {
    const ings = (r.ingredients ?? []).filter(Boolean);
    setRows(ings.length ? ings.map(resolveToRow) : [{ q: "", code: null, grams: 50, conf: 0 }]);
    setServings(Math.max(1, r.servings ?? 4));
    setRecipeQuery(r.name ?? "");
    setRecipeDropOpen(false);
    setOpenDropdown(null);
  };

  const addDish = (r: { id?: string; name?: string; ingredients?: string[] | null; servings?: number | null }) => {
    const ings = (r.ingredients ?? []).filter(Boolean);
    // default eaten grams ≈ one serving of the recipe (else a sensible portion)
    let defaultGrams = 150;
    if (ings.length) {
      const res = scoreRecipe({ ingredients: ings, servings: r.servings ?? 4 });
      if (res.servingGrams > 0) defaultGrams = Math.round(res.servingGrams);
    }
    const id =
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`);
    setDishes((d) => [
      ...d,
      { id, name: r.name ?? "Dish", ingredients: ings, grams: Math.max(1, defaultGrams) },
    ]);
    setDishQuery("");
    setDishDropOpen(false);
  };
  const setDishGrams = (id: string, grams: number) =>
    setDishes((d) => d.map((x) => (x.id === id ? { ...x, grams } : x)));
  const delDish = (id: string) => setDishes((d) => d.filter((x) => x.id !== id));

  // ── live scoring ──
  const result = useMemo(() => {
    const ingredients = rows.map((r) =>
      r.code ? { code: r.code, grams: r.grams } : { text: r.q, grams: r.grams }
    );
    return scoreRecipe({ ingredients, servings });
  }, [rows, servings]);

  const mealResult = useMemo(
    () => scoreMeal({ dishes: dishes.map((d) => ({ name: d.name, ingredients: d.ingredients, grams: d.grams })) }),
    [dishes]
  );

  // ── row mutations (ingredients mode) ──
  const setRow = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const addRow = () => setRows((rs) => [...rs, { q: "", code: null, grams: 50, conf: 0 }]);
  const delRow = (i: number) => setRows((rs) => rs.filter((_, idx) => idx !== i));

  const onType = (i: number, val: string) => {
    const m = resolveIngredient(val);
    setRow(i, { q: val, code: m.code, conf: m.confidence });
    setOpenDropdown(val.trim().length >= 2 ? i : null);
  };
  const pickFood = (i: number, code: string) => {
    setRow(i, { q: BY_CODE[code].name, code, conf: 1 });
    setOpenDropdown(null);
  };

  // ── drag-to-adjust grams (ingredient rows) ──
  const dragRef = React.useRef<{ i: number; x: number; g: number; active: boolean } | null>(null);
  const onPointerDown = (i: number, e: React.PointerEvent) => {
    dragRef.current = { i, x: e.clientX, g: rows[i].grams || 1, active: false };
  };
  const onPointerMove = (i: number, e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.i !== i) return;
    const dx = e.clientX - d.x;
    if (!d.active && Math.abs(dx) > 6) {
      d.active = true;
      (e.target as HTMLElement).blur?.();
      try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch {}
      setOpenDropdown(null);
    }
    if (d.active) {
      e.preventDefault();
      const g = Math.max(1, Math.min(1000, Math.round(d.g + dx * 3)));
      setRow(i, { grams: g });
    }
  };
  const onPointerUp = () => { dragRef.current = null; };

  // ── drag-to-adjust grams (dish rows) ──
  const dishDragRef = React.useRef<{ id: string; x: number; g: number; active: boolean } | null>(null);
  const onDishPointerDown = (id: string, g: number, e: React.PointerEvent) => {
    dishDragRef.current = { id, x: e.clientX, g: g || 1, active: false };
  };
  const onDishPointerMove = (id: string, e: React.PointerEvent) => {
    const d = dishDragRef.current;
    if (!d || d.id !== id) return;
    const dx = e.clientX - d.x;
    if (!d.active && Math.abs(dx) > 6) {
      d.active = true;
      try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    }
    if (d.active) {
      e.preventDefault();
      const g = Math.max(1, Math.min(2000, Math.round(d.g + dx * 4)));
      setDishGrams(id, g);
    }
  };
  const onDishPointerUp = () => { dishDragRef.current = null; };

  const dropHits = (q: string) =>
    FOOD_LIST.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())).slice(0, 30);

  const isPortion = scoreBasis === "portion";

  return (
    <div className="mss-root">
      <style>{MSS_CSS}</style>

      <div className="mss-mode" role="group" aria-label="Studio mode">
        {(["ingredients", "meal"] as const).map((m) => (
          <button
            key={m}
            type="button"
            className={"mss-modebtn" + (mode === m ? " on" : "")}
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
          >
            {m === "ingredients" ? "Ingredients" : "Meal (combine dishes)"}
          </button>
        ))}
      </div>

      <div className="mss-grid">
        {mode === "ingredients" ? (
          <>
            {/* Ingredients builder */}
            <div className="mss-card">
              <h3 className="mss-h">{title} · build</h3>
              <div className="mss-meta">
                {result.dishGrams} g · {result.matchedCount}/{result.ingredientCount} matched
              </div>

              <div className="mss-search">
                <input
                  className="mss-in"
                  placeholder="🔎 Search & load a recipe…"
                  value={recipeQuery}
                  onChange={(e) => { setRecipeQuery(e.target.value); setRecipeDropOpen(true); }}
                  onFocus={() => setRecipeDropOpen(true)}
                  onBlur={() => setTimeout(() => setRecipeDropOpen(false), 180)}
                />
                {recipeDropOpen && recipeHits.length > 0 && (
                  <div className="mss-results">
                    {recipeHits.map((r) => (
                      <div key={r.id} onMouseDown={() => loadRecipe(r)}>
                        {r.name}
                        <span className="mss-grp">{r.ingredients?.length ?? 0} ingredients</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {rows.map((row, i) => {
                const f = row.code ? BY_CODE[row.code] : null;
                const tagCls = f ? (row.conf >= 0.9 ? "ok" : "warn") : "no";
                const tag = f
                  ? "→ " + f.name + (row.conf < 0.9 ? " (check)" : "")
                  : "no match — ignored";
                return (
                  <div className="mss-row" key={i}>
                    <div className="mss-name">
                      <input
                        className="mss-in"
                        placeholder="Type ingredient…"
                        value={row.q}
                        style={{ touchAction: "pan-y", cursor: "ew-resize" }}
                        onChange={(e) => onType(i, e.target.value)}
                        onPointerDown={(e) => onPointerDown(i, e)}
                        onPointerMove={(e) => onPointerMove(i, e)}
                        onPointerUp={onPointerUp}
                        onPointerCancel={onPointerUp}
                        onBlur={() => setTimeout(() => setOpenDropdown((d) => (d === i ? null : d)), 180)}
                      />
                      <div className={"mss-tag " + tagCls}>{tag}</div>
                      {openDropdown === i && (
                        <div className="mss-results">
                          {dropHits(row.q).map((food) => (
                            <div key={food.code} onMouseDown={() => pickFood(i, food.code)}>
                              {food.name}
                              <span className="mss-grp">{food.group}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <input
                        className="mss-g"
                        type="number"
                        min={0}
                        value={row.grams}
                        onChange={(e) => setRow(i, { grams: +e.target.value || 0 })}
                      />
                      <div className="mss-gunit">grams</div>
                    </div>
                    <button className="mss-del" onClick={() => delRow(i)} title="Delete">×</button>
                  </div>
                );
              })}

              <button className="mss-add" onClick={addRow}>+ Add ingredient</button>

              <div className="mss-controls">
                <span className="mss-flabel">Servings</span>
                <div className="mss-servadj">
                  <button onClick={() => setServings((s) => Math.max(1, s - 1))}>−</button>
                  <input
                    type="number"
                    min={1}
                    value={servings}
                    onChange={(e) => setServings(Math.max(1, +e.target.value || 1))}
                  />
                  <button onClick={() => setServings((s) => s + 1)}>+</button>
                </div>
              </div>
              <div className="mss-note">
                Type to auto-match (green = matched). Edit grams inline, or swipe an ingredient name
                left/right to scrub weight (1–1000 g). The score updates live.
              </div>
            </div>

            <ScorePanel
              per100g={result.per100g}
              perServing={result.perServing}
              contributors={result.contributors}
              contributorsServing={result.contributorsServing}
              scoreBasis={scoreBasis}
              onBasisChange={setScoreBasis}
              hundredLabel="per 100 g of dish"
              portionLabel={`per serving (${result.servingGrams} g)`}
              extraMinis={[
                { v: `${result.matchedCount}/${result.ingredientCount}`, l: "scored" },
                { v: `${result.dishGrams}g`, l: "dish weight" },
              ]}
              empty={result.matchedCount < 1}
              emptyMessage="Add at least one matched ingredient."
              note={
                <>
                  {isPortion
                    ? "Per portion uses your servings setting. Per 100 g (portion-fair) is shown alongside."
                    : "Per 100 g is the headline (portion-fair). Per portion uses your servings setting."}{" "}
                  Nutrient-density indicator, not a clinical claim.
                </>
              }
            />
          </>
        ) : (
          <>
            {/* Meal plate builder */}
            <div className="mss-card">
              <h3 className="mss-h">Build your plate</h3>
              <div className="mss-meta">
                {mealResult.plateGrams} g · {mealResult.matchedDishCount}/{mealResult.dishCount} dishes
              </div>

              <div className="mss-search">
                <input
                  className="mss-in"
                  placeholder="🔎 Search & add a dish…"
                  value={dishQuery}
                  onChange={(e) => { setDishQuery(e.target.value); setDishDropOpen(true); }}
                  onFocus={() => setDishDropOpen(true)}
                  onBlur={() => setTimeout(() => setDishDropOpen(false), 180)}
                />
                {dishDropOpen && dishHits.length > 0 && (
                  <div className="mss-results">
                    {dishHits.map((r) => (
                      <div key={r.id} onMouseDown={() => addDish(r)}>
                        {r.name}
                        <span className="mss-grp">{r.ingredients?.length ?? 0} ingredients</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {dishes.length === 0 ? (
                <div className="mss-empty">
                  Search above to add whole dishes to your plate — e.g. rice 300 g, sambar 150 g,
                  fish fry 80 g. The combined score updates live.
                </div>
              ) : (
                dishes.map((dish, idx) => {
                  const dr = mealResult.dishes[idx];
                  return (
                    <div className="mss-drow" key={dish.id}>
                      <div className="mss-dname">
                        <div
                          className="mss-dtitle"
                          style={{ touchAction: "pan-y", cursor: "ew-resize" }}
                          onPointerDown={(e) => onDishPointerDown(dish.id, dish.grams, e)}
                          onPointerMove={(e) => onDishPointerMove(dish.id, e)}
                          onPointerUp={onDishPointerUp}
                          onPointerCancel={onDishPointerUp}
                          title="Drag left/right to scrub grams"
                        >
                          {dish.name}
                        </div>
                        <div className="mss-dtag">
                          {dr && dr.hasData ? (
                            <span style={{ color: colr(dr.score) }}>mood {dr.score}/10</span>
                          ) : (
                            <span className="mss-dno">no match — ignored</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <input
                          className="mss-g"
                          type="number"
                          min={0}
                          value={dish.grams}
                          onChange={(e) => setDishGrams(dish.id, +e.target.value || 0)}
                        />
                        <div className="mss-gunit">grams</div>
                      </div>
                      <button className="mss-del" onClick={() => delDish(dish.id)} title="Remove">×</button>
                    </div>
                  );
                })
              )}

              <div className="mss-note">
                Add each dish at the grams you actually eat, or swipe a dish name left/right to scrub
                its weight. Per-dish mood scores show what's pulling the plate up or down.
              </div>

              {/* Save / update the current plate */}
              <div className="mss-saverow">
                <input
                  className="mss-in"
                  placeholder="Name this plate — e.g. my usual lunch thali"
                  value={plateName}
                  maxLength={120}
                  onChange={(e) => { setPlateName(e.target.value); setPlateErr(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") (loadedPlateId ? onUpdatePlate() : onSavePlate()); }}
                />
                {loadedPlateId ? (
                  <button
                    className="mss-savebtn"
                    type="button"
                    disabled={dishes.length === 0 || updatePlate.isPending}
                    onClick={onUpdatePlate}
                    title="Overwrite the loaded plate with these dishes and name"
                  >
                    {updatePlate.isPending ? "Updating…" : "Update plate"}
                  </button>
                ) : (
                  <button
                    className="mss-savebtn"
                    type="button"
                    disabled={!plateName.trim() || dishes.length === 0 || savePlate.isPending}
                    onClick={onSavePlate}
                  >
                    {savePlate.isPending ? "Saving…" : "Save plate"}
                  </button>
                )}
              </div>
              {loadedPlateId && (
                <div className="mss-savealt">
                  <button
                    type="button"
                    className="mss-link"
                    disabled={!plateName.trim() || dishes.length === 0 || savePlate.isPending}
                    onClick={onSavePlate}
                    title="Save these dishes as a new plate"
                  >
                    Save as new
                  </button>
                  <span className="mss-dot">·</span>
                  <button type="button" className="mss-link" onClick={startNewPlate}>
                    Start a new plate
                  </button>
                </div>
              )}
              {plateErr && <div className="mss-saveerr">{plateErr}</div>}

              {/* Reopen a saved plate */}
              <div className="mss-saved">
                <div className="mss-savedh">Saved plates</div>
                {savedPlatesQuery.isLoading ? (
                  <div className="mss-savedempty">Loading…</div>
                ) : savedPlates.length === 0 ? (
                  <div className="mss-savedempty">
                    No saved plates yet. Build a plate above, name it, and save it to reopen later.
                  </div>
                ) : (
                  savedPlates.map((p) =>
                    editingId === p.id ? (
                      <div className="mss-platerow" key={p.id}>
                        <input
                          className="mss-in"
                          autoFocus
                          value={editingName}
                          maxLength={120}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") onRenameSave(p.id);
                            if (e.key === "Escape") setEditingId(null);
                          }}
                        />
                        <button
                          type="button"
                          className="mss-iconbtn ok"
                          title="Save name"
                          disabled={!editingName.trim() || updatePlate.isPending}
                          onClick={() => onRenameSave(p.id)}
                        >
                          ✓
                        </button>
                        <button
                          type="button"
                          className="mss-iconbtn"
                          title="Cancel"
                          onClick={() => setEditingId(null)}
                        >
                          ×
                        </button>
                      </div>
                    ) : (
                      <div
                        className={"mss-platerow" + (loadedPlateId === p.id ? " on" : "")}
                        key={p.id}
                      >
                        <button
                          type="button"
                          className="mss-plateopen"
                          onClick={() => loadPlate(p)}
                          title="Reopen this plate"
                        >
                          <span className="mss-platename">{p.name}</span>
                          <span className="mss-platemeta">
                            {loadedPlateId === p.id ? "loaded · " : ""}
                            {p.dishes?.length ?? 0} dish{(p.dishes?.length ?? 0) === 1 ? "" : "es"}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="mss-iconbtn"
                          title="Rename plate"
                          onClick={() => { setEditingId(p.id); setEditingName(p.name); setPlateErr(null); }}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="mss-del"
                          title="Delete plate"
                          disabled={deletePlate.isPending}
                          onClick={() => deletePlate.mutate(p.id)}
                        >
                          ×
                        </button>
                      </div>
                    ),
                  )
                )}
              </div>
            </div>

            <ScorePanel
              per100g={mealResult.per100g}
              perServing={mealResult.perServing}
              contributors={mealResult.contributors}
              contributorsServing={mealResult.contributorsServing}
              scoreBasis={scoreBasis}
              onBasisChange={setScoreBasis}
              hundredLabel="per 100 g of plate"
              portionLabel={`whole plate (${mealResult.plateGrams} g)`}
              extraMinis={[
                { v: `${mealResult.matchedDishCount}/${mealResult.dishCount}`, l: "dishes" },
                { v: `${mealResult.plateGrams}g`, l: "plate weight" },
              ]}
              empty={mealResult.matchedDishCount < 1}
              emptyMessage="Add at least one matched dish to your plate."
              note={
                <>
                  {isPortion
                    ? "Whole plate = everything you added, scored together. Per 100 g (density) is shown alongside."
                    : "Per 100 g is the plate's density (portion-fair). Whole plate scores everything you added together."}{" "}
                  Nutrient-density indicator, not a clinical claim.
                </>
              }
            />
          </>
        )}
      </div>
    </div>
  );
}

const MSS_CSS = `
.mss-root{--mss-bg:hsl(var(--card));--mss-p2:hsl(var(--muted));--mss-ink:hsl(var(--foreground));--mss-mut:hsl(var(--muted-foreground));--mss-line:hsl(var(--border));--mss-acc:hsl(var(--secondary));font-family:ui-sans-serif,system-ui,sans-serif;color:var(--mss-ink);container-type:inline-size}
.mss-mode{display:inline-flex;gap:4px;background:var(--mss-p2);border:1px solid var(--mss-line);border-radius:11px;padding:4px;margin-bottom:16px}
.mss-modebtn{border:none;background:none;color:var(--mss-mut);font-family:inherit;font-size:12.5px;font-weight:600;padding:8px 16px;border-radius:8px;cursor:pointer}
.mss-modebtn.on{background:var(--mss-acc);color:hsl(var(--secondary-foreground))}
.mss-grid{display:grid;grid-template-columns:1fr;gap:18px}
@container (min-width:560px){.mss-grid{grid-template-columns:1.2fr .9fr}}
.mss-card{background:var(--mss-bg);border:1px solid var(--mss-line);border-radius:16px;padding:18px}
.mss-h{font-size:17px;font-weight:700;margin:0 0 4px}
.mss-basis{display:inline-flex;gap:4px;background:var(--mss-p2);border:1px solid var(--mss-line);border-radius:11px;padding:4px;margin-bottom:14px}
.mss-basisbtn{border:none;background:none;color:var(--mss-mut);font-family:inherit;font-size:12.5px;font-weight:600;padding:7px 14px;border-radius:8px;cursor:pointer}
.mss-basisbtn.on{background:var(--mss-acc);color:hsl(var(--secondary-foreground))}
.mss-meta{font-size:12px;color:var(--mss-mut);margin-bottom:12px;font-family:ui-monospace,monospace}
.mss-search{position:relative;margin-bottom:14px}
.mss-search .mss-results{top:42px}
.mss-row{display:grid;grid-template-columns:1fr 64px 28px;gap:8px;margin-bottom:9px;align-items:start}
.mss-name{position:relative}
.mss-in,.mss-g{width:100%;background:var(--mss-p2);border:1px solid var(--mss-line);color:var(--mss-ink);border-radius:9px;padding:9px 10px;font-size:13px}
.mss-g{text-align:right}
.mss-in:focus,.mss-g:focus{outline:none;border-color:var(--mss-acc)}
.mss-tag{font-size:10px;font-family:ui-monospace,monospace;margin-top:3px;padding-left:3px;color:#7fae6b}
.mss-tag.warn{color:#e8b53c}.mss-tag.no{color:#d8694a}
.mss-gunit{font-size:10px;color:var(--mss-mut);text-align:center;margin-top:3px}
.mss-results{position:absolute;z-index:40;left:0;right:0;top:40px;background:var(--mss-p2);border:1px solid var(--mss-line);border-radius:9px;max-height:220px;overflow:auto;box-shadow:0 14px 40px rgba(0,0,0,.5)}
.mss-results div{padding:8px 11px;font-size:12.5px;cursor:pointer;border-bottom:1px solid hsl(var(--border))}
.mss-results div:hover{background:hsl(var(--accent)/0.12);color:var(--mss-acc)}
.mss-grp{display:block;font-size:10px;color:var(--mss-mut);text-transform:uppercase}
.mss-del{background:none;border:none;color:var(--mss-mut);cursor:pointer;font-size:18px;padding:7px 0 0}
.mss-del:hover{color:#d8694a}
.mss-add{margin-top:4px;background:var(--mss-p2);border:1px dashed var(--mss-line);color:var(--mss-acc);border-radius:9px;padding:10px;width:100%;cursor:pointer;font-size:13px}
.mss-drow{display:grid;grid-template-columns:1fr 64px 28px;gap:8px;margin-bottom:9px;align-items:start}
.mss-dname{min-width:0}
.mss-dtitle{background:var(--mss-p2);border:1px solid var(--mss-line);color:var(--mss-ink);border-radius:9px;padding:9px 10px;font-size:13px;font-weight:600;user-select:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mss-dtag{font-size:10px;font-family:ui-monospace,monospace;margin-top:3px;padding-left:3px}
.mss-dno{color:#d8694a}
.mss-controls{display:flex;gap:12px;align-items:center;margin-top:14px;border-top:1px solid var(--mss-line);padding-top:14px}
.mss-flabel{font-size:11px;color:var(--mss-mut);text-transform:uppercase;letter-spacing:.06em}
.mss-servadj{display:flex;align-items:center}
.mss-servadj button{width:34px;height:38px;background:var(--mss-p2);border:1px solid var(--mss-line);color:var(--mss-acc);font-size:18px;cursor:pointer}
.mss-servadj button:first-child{border-radius:9px 0 0 9px}.mss-servadj button:last-child{border-radius:0 9px 9px 0}
.mss-servadj input{width:54px;height:38px;text-align:center;background:var(--mss-p2);border:1px solid var(--mss-line);border-left:none;border-right:none;color:var(--mss-ink);font-size:14px}
.mss-note{font-size:12px;color:var(--mss-mut);margin-top:14px;border-top:1px solid var(--mss-line);padding-top:11px;line-height:1.5}
.mss-empty{color:var(--mss-mut);font-size:14px;text-align:center;padding:34px 10px;line-height:1.5}
.mss-hero{background:var(--mss-p2);border:1px solid var(--mss-line);border-radius:14px;padding:18px;text-align:center;margin-bottom:12px}
.mss-lab{font-size:11px;text-transform:uppercase;letter-spacing:.1em;color:var(--mss-mut)}
.mss-big{font-size:62px;font-weight:800;line-height:1;margin:4px 0}
.mss-of{font-size:13px;color:var(--mss-mut)}
.mss-hero small{display:block;color:var(--mss-mut);font-size:12px;margin-top:7px;font-family:ui-monospace,monospace}
.mss-sec{display:flex;gap:10px;margin-bottom:10px}
.mss-mini{flex:1;background:var(--mss-p2);border:1px solid var(--mss-line);border-radius:12px;padding:10px;text-align:center}
.mss-v{font-size:22px;font-weight:700}
.mss-l{font-size:9.5px;color:var(--mss-mut);text-transform:uppercase}
.mss-bar{margin-bottom:9px}
.mss-bt{display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px}
.mss-track{height:8px;background:hsl(var(--muted));border-radius:6px;overflow:hidden}
.mss-fill{height:100%;border-radius:6px}
.mss-det{margin-top:12px;border-top:1px solid var(--mss-line);padding-top:11px}
.mss-det summary{cursor:pointer;font-size:13px;color:var(--mss-acc)}
.mss-contrib{width:100%;border-collapse:collapse;font-size:12px;margin-top:9px}
.mss-contrib td{padding:4px 6px;border-bottom:1px solid var(--mss-p2)}
.mss-contrib td:last-child{text-align:right;font-family:ui-monospace,monospace;color:var(--mss-mut)}
.mss-saverow{display:flex;gap:8px;margin-top:14px;border-top:1px solid var(--mss-line);padding-top:14px}
.mss-saverow .mss-in{flex:1}
.mss-savebtn{flex:none;background:var(--mss-acc);color:hsl(var(--secondary-foreground));border:none;border-radius:9px;padding:9px 16px;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}
.mss-savebtn:disabled{opacity:.5;cursor:not-allowed}
.mss-saveerr{color:#d8694a;font-size:12px;margin-top:7px}
.mss-savealt{display:flex;align-items:center;gap:8px;margin-top:8px}
.mss-link{background:none;border:none;color:var(--mss-acc);font-family:inherit;font-size:12px;font-weight:600;cursor:pointer;padding:0}
.mss-link:disabled{opacity:.5;cursor:not-allowed}
.mss-dot{color:var(--mss-mut)}
.mss-iconbtn{flex:none;background:var(--mss-p2);border:1px solid var(--mss-line);color:var(--mss-mut);border-radius:9px;width:32px;height:34px;font-size:14px;cursor:pointer}
.mss-iconbtn:hover{border-color:var(--mss-acc);color:var(--mss-acc)}
.mss-iconbtn.ok{color:#7fae6b}
.mss-iconbtn:disabled{opacity:.5;cursor:not-allowed}
.mss-platerow.on .mss-plateopen{border-color:var(--mss-acc);background:hsl(var(--accent)/0.10)}
.mss-saved{margin-top:14px}
.mss-savedh{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--mss-mut);margin-bottom:8px}
.mss-savedempty{color:var(--mss-mut);font-size:12.5px;line-height:1.5}
.mss-platerow{display:flex;align-items:center;gap:8px;margin-bottom:7px}
.mss-plateopen{flex:1;display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--mss-p2);border:1px solid var(--mss-line);color:var(--mss-ink);border-radius:9px;padding:9px 11px;font-size:13px;cursor:pointer;text-align:left;min-width:0}
.mss-plateopen:hover{border-color:var(--mss-acc)}
.mss-platename{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mss-platemeta{flex:none;font-size:10.5px;color:var(--mss-mut);font-family:ui-monospace,monospace}
`;
