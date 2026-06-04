/**
 * MoodScoreStudio — the in-app interactive mood calculator.
 *
 * Same engine, same math, same behaviour as the standalone Studio:
 *   - add / delete / edit ingredients (typed search auto-matches the 558-food DB)
 *   - drag an ingredient name left/right to scrub its weight (1–1000 g)
 *   - adjust servings (− / +)
 *   - live score (no button): per-100 g headline + per-serving, sub-score bars,
 *     and the "what's driving this score" nutrient breakdown.
 *
 * Drop into the kitchen-master frontend. Self-contained scoped CSS (.mss-*), so it
 * works regardless of your styling setup (Tailwind/plain CSS/etc.) and can be
 * restyled later.
 *
 * Adjust the import path below to wherever you placed the engine
 * (e.g. "@/lib/mood-score").
 */
import React, { useMemo, useState } from "react";
import { useGetRecipes } from "@workspace/api-client-react";
import { scoreRecipe, resolveIngredient, FOOD_LIST, BY_CODE } from "@/lib/mood-score";

type Row = { q: string; code: string | null; grams: number; conf: number };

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

export default function MoodScoreStudio({
  initialIngredients,
  initialServings = 4,
  title = "Mood Score",
}: MoodScoreStudioProps) {
  const [rows, setRows] = useState<Row[]>(() =>
    (initialIngredients && initialIngredients.length
      ? initialIngredients.map(resolveToRow)
      : [{ q: "", code: null, grams: 50, conf: 0 }])
  );
  const [servings, setServings] = useState<number>(Math.max(1, initialServings));
  const [openDropdown, setOpenDropdown] = useState<number | null>(null);
  const [scoreBasis, setScoreBasis] = useState<"100g" | "portion">("100g");

  // --- recipe search & load ---
  const [recipeQuery, setRecipeQuery] = useState("");
  const [recipeDropOpen, setRecipeDropOpen] = useState(false);
  const { data: recipeList } = useGetRecipes({});
  const recipeHits = useMemo(() => {
    const q = recipeQuery.trim().toLowerCase();
    if (!q) return [];
    return (recipeList ?? [])
      .filter((r) => r?.name?.toLowerCase().includes(q))
      .slice(0, 20);
  }, [recipeList, recipeQuery]);
  const loadRecipe = (r: { name?: string; ingredients?: string[] | null; servings?: number | null }) => {
    const ings = (r.ingredients ?? []).filter(Boolean);
    setRows(ings.length ? ings.map(resolveToRow) : [{ q: "", code: null, grams: 50, conf: 0 }]);
    setServings(Math.max(1, r.servings ?? 4));
    setRecipeQuery(r.name ?? "");
    setRecipeDropOpen(false);
    setOpenDropdown(null);
  };

  // live scoring
  const result = useMemo(() => {
    const ingredients = rows.map((r) =>
      r.code ? { code: r.code, grams: r.grams } : { text: r.q, grams: r.grams }
    );
    return scoreRecipe({ ingredients, servings });
  }, [rows, servings]);

  // --- row mutations ---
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

  // --- drag-to-adjust grams (pointer events; tap still edits) ---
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

  const dropHits = (q: string) =>
    FOOD_LIST.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())).slice(0, 30);

  const colr = (v: number) => (v >= 6.5 ? "#7fae6b" : v >= 4 ? "#e8b53c" : "#d8694a");
  const isPortion = scoreBasis === "portion";
  // primary = the block the toggle selects; alt = the other block (shown as a mini stat)
  const primary = isPortion ? result.perServing : result.per100g;
  const alt = isPortion ? result.per100g : result.perServing;
  const primaryContrib = isPortion ? result.contributorsServing : result.contributors;

  return (
    <div className="mss-root">
      <style>{MSS_CSS}</style>

      <div className="mss-grid">
        {/* Builder */}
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

        {/* Score */}
        <div className="mss-card">
          <h3 className="mss-h">Mood density</h3>
          <div className="mss-basis" role="group" aria-label="Score basis">
            {(["100g", "portion"] as const).map((b) => (
              <button
                key={b}
                type="button"
                className={"mss-basisbtn" + (scoreBasis === b ? " on" : "")}
                aria-pressed={scoreBasis === b}
                onClick={() => setScoreBasis(b)}
              >
                {b === "100g" ? "Per 100 g" : "Per portion"}
              </button>
            ))}
          </div>
          {result.matchedCount < 1 ? (
            <div className="mss-empty">Add at least one matched ingredient.</div>
          ) : (
            <>
              <div className="mss-hero">
                <div className="mss-lab">
                  {isPortion ? `per serving (${result.servingGrams} g)` : "per 100 g of dish"}
                </div>
                <div className="mss-big" style={{ color: colr(primary.score) }}>{primary.score}</div>
                <div className="mss-of">/ 10 · percentile vs 558 foods</div>
                <small>fixed scale {primary.scoreFixed} · M={primary.M} · {primary.percentile}ᵗʰ pct</small>
              </div>
              <div className="mss-sec">
                <div className="mss-mini">
                  <div className="mss-v" style={{ color: colr(alt.score) }}>{alt.score}</div>
                  <div className="mss-l">
                    {isPortion ? "per 100 g" : `per serving (${result.servingGrams} g)`}
                  </div>
                </div>
                <div className="mss-mini">
                  <div className="mss-v">{result.matchedCount}/{result.ingredientCount}</div>
                  <div className="mss-l">scored</div>
                </div>
                <div className="mss-mini">
                  <div className="mss-v">{result.dishGrams}g</div>
                  <div className="mss-l">dish weight</div>
                </div>
              </div>
              {[
                ["Antidepressant nutrients (60%)", primary.A, "#7fae6b"],
                ["Serotonin support (25%)", primary.S, "#e8b53c"],
                ["Dopamine support (15%)", primary.D, "#e8843c"],
              ].map(([label, val, col]) => (
                <div className="mss-bar" key={label as string}>
                  <div className="mss-bt">
                    <span>{label as string}</span><span>{Math.round(val as number)}</span>
                  </div>
                  <div className="mss-track">
                    <div className="mss-fill" style={{ width: `${val}%`, background: col as string }} />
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
              <div className="mss-note">
                {isPortion
                  ? "Per portion uses your servings setting. Per 100 g (portion-fair) is shown alongside."
                  : "Per 100 g is the headline (portion-fair). Per portion uses your servings setting."}{" "}
                Nutrient-density indicator, not a clinical claim.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const MSS_CSS = `
.mss-root{--mss-bg:hsl(var(--card));--mss-p2:hsl(var(--muted));--mss-ink:hsl(var(--foreground));--mss-mut:hsl(var(--muted-foreground));--mss-line:hsl(var(--border));--mss-acc:hsl(var(--secondary));font-family:ui-sans-serif,system-ui,sans-serif;color:var(--mss-ink);container-type:inline-size}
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
.mss-controls{display:flex;gap:12px;align-items:center;margin-top:14px;border-top:1px solid var(--mss-line);padding-top:14px}
.mss-flabel{font-size:11px;color:var(--mss-mut);text-transform:uppercase;letter-spacing:.06em}
.mss-servadj{display:flex;align-items:center}
.mss-servadj button{width:34px;height:38px;background:var(--mss-p2);border:1px solid var(--mss-line);color:var(--mss-acc);font-size:18px;cursor:pointer}
.mss-servadj button:first-child{border-radius:9px 0 0 9px}.mss-servadj button:last-child{border-radius:0 9px 9px 0}
.mss-servadj input{width:54px;height:38px;text-align:center;background:var(--mss-p2);border:1px solid var(--mss-line);border-left:none;border-right:none;color:var(--mss-ink);font-size:14px}
.mss-note{font-size:12px;color:var(--mss-mut);margin-top:14px;border-top:1px solid var(--mss-line);padding-top:11px;line-height:1.5}
.mss-empty{color:var(--mss-mut);font-size:14px;text-align:center;padding:34px 10px}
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
`;
