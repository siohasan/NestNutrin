---
name: Nutrition scoring — unknown vs zero
description: Health/nutrition sub-scores must treat a missing metric as neutral, never collapse it to 0.
---

When computing a recipe HealthScore, a missing metric must be treated as
*unavailable* (neutral sub-score), not as a real value of 0.

**Why:** A `value || 0` fallback on glycemic load made an unknown GL look like a
perfect 0, which scored the maximum GL sub-score (10) and silently inflated the
overall HealthScore (e.g. Idli showing a great score despite being rice-heavy).
A genuine measured 0 is still meaningful and should score normally.

**How to apply:** Detect availability explicitly (`v != null && !Number.isNaN(v)`)
before banding. When unavailable, use a neutral sub-score and skip any
penalty/warning logic that depends on that metric. A real 0 still flows through
the normal banding. This applies to any future nutrition metric, not just GL.
