# NestNutrin

**Smart meals for a healthier family.**  
Live app: **[https://nestnutrin.com](https://nestnutrin.com)**

NestNutrin is a family meal-planning and nutrition companion built for **home cooks**, **nutrition-minded parents**, and **automation systems** (bots / agents) that need structured food data to decide a weekly plan.

> Eat well · Plan smart · Waste less

---

## Who it is for

| Audience | How NestNutrin helps |
|---|---|
| **Homemakers & busy parents** | Plan breakfast → dinner without guesswork; keep kitchen stock and shopping lists in one place |
| **Nutrition-focused users** | See calories, macros, fibre, sodium, and mood/nutrition signals per recipe and per 100g |
| **Dietitians & coaches** | Reusable recipe catalog + community plates as a shared library |
| **Food robots / AI agents** | Stable public catalogs (recipes, products, nutrition cache) + authenticated user context for personal weekly plans |

---

## Concept

Most calorie apps only **log the past**. NestNutrin is built to **decide the week ahead**:

1. **Know the kitchen** — what is already at home  
2. **Know the people** — household members and preferences  
3. **Know the food** — recipes and ingredients with nutrition density  
4. **Plan the week** — meals that fit calories, culture, budget, and leftovers  
5. **Shop smart** — turn the gap into a list, with regional grocery deep-links  
6. **Learn** — receipts, price book, and favourites improve the next plan  

That same loop is what a **weekly food-plan robot** needs: structured catalogs + private household state + a planner.

---

## What you get today (product)

- **3,000+ recipes** with nutrition (calories, protein, carbs, fat, fibre, GL, and more)
- **Meal planner** for the household week  
- **Kitchen inventory** and provision lists  
- **Smart shopping** suggestions and partner grocery links (UAE / India focused)  
- **Nutrition pulse** and mood-oriented food scoring  
- **Receipt scan** and household expenses  
- **Community recipes** (public share + private drafts)  
- **Auth**: email, Google, Apple, passkeys  
- **PWA** install on phone (`Version 2.2` on web)

---

## For robots & developers

NestNutrin is useful as a **food decision layer**:

**Public-by-design catalogs** (via the live app / Supabase anon with RLS):
- Active `recipes` and `products`
- `nn_meals` / meal ingredient cards (age/group meal library)
- Nutrition reference cache and health quotes

**Private per user (login required)**:
- Profiles, household members, meal plans, kitchen items  
- Imported personal recipes, price book, receipts, expenses  
- Saved plates / favourites  

**Agent pattern (high level)**  
1. Authenticate the household user  
2. Read kitchen + members + constraints (calories, diet, budget)  
3. Rank catalog recipes for the week  
4. Write a `meal_plans` draft  
5. Emit a shopping list from missing ingredients  

> Do **not** embed service-role keys in agents. Use user sessions or a locked-down backend.

---

## Live links

| | |
|---|---|
| App | https://nestnutrin.com |
| www | https://www.nestnutrin.com |
| Support | nestnutrin@gmail.com |

---

## Privacy & security note

- User kitchen, plans, receipts, imports, and personal prices are **protected by Row Level Security** (owner-only).  
- Public catalogs (active recipes/products and shared nutrition data) are intentionally readable so planners and agents can work.  
- Community recipes expose only rows marked `is_public`.  

---

## Status

| Item | Value |
|---|---|
| Web | Live on Vercel (`nestnutrin.com`) |
| Backend | Supabase (NestNutrin org) |
| App version | 2.2 |
| Open source app code | This repo hosts the **public product brief & docs**. Full application source may be added in follow-up commits. |

---

## Roadmap ideas

- Official weekly-plan API for agents  
- Export meal plans as iCal / JSON  
- Multi-region grocery packs  
- Open recipe contribution guidelines  

---

## License

Documentation in this repository: **MIT** (unless noted otherwise).  
Product, brand name **NestNutrin**, and production data remain © NestNutrin / operators.  
Third-party recipe text and media remain with their original authors where applicable.

---

## Contact

Homemakers, nutrition professionals, and builders of food robots:  
**nestnutrin@gmail.com** · **https://nestnutrin.com**
