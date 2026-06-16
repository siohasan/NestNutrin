-- Run this in your Supabase SQL Editor:
-- Dashboard → SQL Editor → paste and run
--
-- Caches the Gemini product-canonicalisation used by Smart Shopping
-- (/api/shopping/suggestions). Supermarkets label the same product many ways
-- ("Indian Onion", "Egypt Onion", "Turkey Onion"; "Mandarin" vs "Orange"), so
-- the aggregation asks Gemini to map each standardised name to ONE canonical
-- product name and then clubs them into a single row with the summed quantity.
--
-- This table makes that resolution a one-time cost per never-seen name: the
-- server looks names up here first and only calls Gemini for the misses, then
-- upserts the answers. It is a global (cross-user) cache of generic product
-- names — no personal data. The feature still works if this table is absent
-- (it falls back to an in-process cache + un-merged rows), but creating it
-- keeps the AI cost negligible in production where serverless cold starts
-- would otherwise re-resolve on every request.

CREATE TABLE IF NOT EXISTS product_canonical_map (
  alias text PRIMARY KEY,            -- lowercased standardised receipt name
  canonical text NOT NULL,           -- shared canonical product name
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE product_canonical_map ENABLE ROW LEVEL SECURITY;

-- Read and written exclusively by the service-role server, which bypasses RLS,
-- so no end-user policies are required.
