-- Kitchen Master — Supabase SQL Schema
-- Run this in the Supabase SQL Editor to create all tables
-- IMPORTANT: Drop existing tables first if re-running

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Profiles table (extends Supabase auth.users)
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT,
  email TEXT,
  phone TEXT,
  household_size INT DEFAULT 1,
  food_culture TEXT DEFAULT 'South Indian',
  role TEXT DEFAULT 'user',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Household Members
CREATE TABLE IF NOT EXISTS household_members (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  age INT,
  gender TEXT CHECK (gender IN ('male', 'female', 'other')),
  weight_kg NUMERIC,
  height_cm NUMERIC,
  health_goal TEXT DEFAULT 'Maintenance',
  health_conditions TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Kitchen Items (fields match OpenAPI KitchenItem schema)
CREATE TABLE IF NOT EXISTS kitchen_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  brand TEXT,
  category TEXT,
  qty NUMERIC DEFAULT 1,
  qty_unit TEXT DEFAULT 'pcs',
  unit TEXT DEFAULT 'pcs',
  cat_emoji TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Meal Plans (one row per day, breakfast/lunch/snack/dinner columns)
CREATE TABLE IF NOT EXISTS meal_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_date DATE NOT NULL,
  breakfast TEXT,
  lunch TEXT,
  snack TEXT,
  dinner TEXT,
  breakfast_addons JSONB DEFAULT '[]',
  lunch_addons JSONB DEFAULT '[]',
  snack_addons JSONB DEFAULT '[]',
  dinner_addons JSONB DEFAULT '[]',
  culture TEXT,
  diet TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, plan_date)
);

-- Provision Lists
CREATE TABLE IF NOT EXISTS provision_lists (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  week_start DATE NOT NULL,
  items JSONB DEFAULT '[]',
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Recipes (fields match OpenAPI Recipe schema)
CREATE TABLE IF NOT EXISTS recipes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL UNIQUE,
  cuisine TEXT,
  course TEXT CHECK (course IN ('Breakfast', 'Lunch', 'Dinner', 'Snack')),
  diet_types TEXT[] DEFAULT '{}',
  emoji TEXT DEFAULT '🍽️',
  prep_time INT DEFAULT 30,
  servings INT DEFAULT 2,
  nutrition JSONB DEFAULT '{}',
  ingredients TEXT[] DEFAULT '{}',
  instructions TEXT[] DEFAULT '{}',
  youtube_link TEXT,
  channel TEXT,
  subscribers TEXT,
  cost NUMERIC(10,2),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Saved Recipes
CREATE TABLE IF NOT EXISTS saved_recipes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipe_id UUID NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, recipe_id)
);

-- Saved Community Recipes (favourites for user-shared community recipes).
-- Separate from saved_recipes because community_recipes is a different table
-- (saved_recipes.recipe_id FK references the master `recipes` table only).
CREATE TABLE IF NOT EXISTS saved_community_recipes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  community_recipe_id UUID NOT NULL REFERENCES community_recipes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, community_recipe_id)
);
CREATE INDEX IF NOT EXISTS saved_community_recipes_user_idx ON saved_community_recipes (user_id, created_at DESC);

-- Products (kitchen item catalogue, fields match OpenAPI Product schema)
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  unit TEXT DEFAULT 'pcs',
  brand TEXT,
  cat_emoji TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Row Level Security (RLS)
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE household_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE provision_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;

-- Profiles policies
CREATE POLICY "Users can view own profile" ON profiles FOR SELECT USING (auth.uid() = id);
-- WITH CHECK prevents users from changing their own role column
CREATE POLICY "Users can update own profile" ON profiles
  FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND role = (SELECT role FROM profiles WHERE id = auth.uid())
  );
CREATE POLICY "Users can insert own profile" ON profiles FOR INSERT WITH CHECK (auth.uid() = id);

-- Household members policies
CREATE POLICY "Users can manage own household members" ON household_members FOR ALL USING (auth.uid() = user_id);

-- Kitchen items policies
CREATE POLICY "Users can manage own kitchen items" ON kitchen_items FOR ALL USING (auth.uid() = user_id);

-- Meal plans policies
CREATE POLICY "Users can manage own meal plans" ON meal_plans FOR ALL USING (auth.uid() = user_id);

-- Provision lists policies
CREATE POLICY "Users can manage own provision lists" ON provision_lists FOR ALL USING (auth.uid() = user_id);

-- Saved recipes policies
CREATE POLICY "Users can manage own saved recipes" ON saved_recipes FOR ALL USING (auth.uid() = user_id);

-- Recipes policies (all authenticated users can read)
CREATE POLICY "All users can read active recipes" ON recipes FOR SELECT USING (is_active = true);
CREATE POLICY "Admins can manage recipes" ON recipes FOR ALL USING (
  EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
);

-- Products policies (all authenticated users can read)
CREATE POLICY "All users can read active products" ON products FOR SELECT USING (is_active = true);
CREATE POLICY "Admins can manage products" ON products FOR ALL USING (
  EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
);

-- Trigger to auto-create profile on user sign-up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, name, email)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'name',
    NEW.email
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Saved Plates (Mood Score Studio — named meal-mode plates a user can reopen).
-- `dishes` is the meal-mode plate: an array of { name, ingredients[], grams }.
CREATE TABLE IF NOT EXISTS saved_plates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  dishes JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS saved_plates_user_idx ON saved_plates (user_id, created_at DESC);
ALTER TABLE saved_plates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage own saved plates" ON saved_plates FOR ALL USING (auth.uid() = user_id);

-- ============================================================
-- SEED: 30 recipes covering 5 Indian cultures
-- ============================================================
INSERT INTO recipes (name, cuisine, course, diet_types, emoji, prep_time, servings, nutrition, ingredients, instructions, youtube_link, channel)
VALUES
-- South Indian Breakfast
('Idli & Sambar', 'South Indian', 'Breakfast', ARRAY['Veg'], '🫓', 20, 2,
 '{"cal":200,"protein":8,"carbs":35,"fat":2,"fiber":3,"sodium":280,"gi":40,"gl":14}',
 ARRAY['Idli Batter 250g', 'Toor Dal 100g', 'Tomato 1 pc', 'Tamarind small ball', 'Onion 1 pc', 'Mustard seeds 1 tsp', 'Curry leaves', 'Sambar powder 2 tsp'],
 ARRAY['Ferment idli batter overnight', 'Steam idli in moulds 10-12 min', 'Boil dal with tomato and tamarind', 'Temper with mustard, curry leaves, onion', 'Add sambar powder and simmer 10 min', 'Serve hot with sambar'],
 'https://youtube.com', 'Samayal Samayal with Venkatesh Bhat'),

('Dosa & Chutney', 'South Indian', 'Breakfast', ARRAY['Veg'], '🥞', 15, 2,
 '{"cal":250,"protein":6,"carbs":42,"fat":5,"fiber":2,"sodium":300,"gi":45,"gl":19}',
 ARRAY['Dosa Batter 200g', 'Coconut 1/4 pc', 'Green chilli 2 pcs', 'Ginger small piece', 'Roasted chana 2 tbsp', 'Oil 2 tsp'],
 ARRAY['Spread batter thin on hot tawa', 'Drizzle oil and cook till golden', 'Blend coconut chutney: coconut, chilli, ginger, chana, salt', 'Temper chutney with mustard and curry leaves'],
 'https://youtube.com', 'Hebbar Kitchen'),

('Pongal & Vada', 'South Indian', 'Breakfast', ARRAY['Veg'], '🍚', 30, 2,
 '{"cal":350,"protein":12,"carbs":55,"fat":8,"fiber":4,"sodium":380,"gi":42,"gl":23}',
 ARRAY['Rice 100g', 'Moong dal 50g', 'Ghee 2 tsp', 'Pepper 1 tsp', 'Cumin 1 tsp', 'Ginger small piece', 'Curry leaves', 'Urad dal 50g for vada'],
 ARRAY['Cook rice and dal together with water', 'Season with ghee, pepper, ginger, cumin', 'For vada: soak and grind urad dal', 'Shape and deep fry vada till golden', 'Serve pongal with vada and chutney'],
 'https://youtube.com', 'Samayal Samayal'),

-- South Indian Lunch
('Rice & Sambar & Rasam', 'South Indian', 'Lunch', ARRAY['Veg'], '🍚', 35, 2,
 '{"cal":480,"protein":14,"carbs":85,"fat":5,"fiber":5,"sodium":380,"gi":50,"gl":43}',
 ARRAY['Rice 200g', 'Toor Dal 80g', 'Tomato 2 pcs', 'Tamarind small ball', 'Pepper 1 tsp', 'Cumin 1 tsp', 'Garlic 3 cloves'],
 ARRAY['Pressure cook rice and dal', 'Make sambar with dal, tomato, tamarind, sambar powder', 'Make rasam with tomato, pepper, cumin, garlic', 'Serve rice with sambar and rasam'],
 'https://youtube.com', 'Samayal Samayal'),

('Curd Rice', 'South Indian', 'Lunch', ARRAY['Veg'], '🍚', 20, 2,
 '{"cal":350,"protein":9,"carbs":58,"fat":4,"fiber":1,"sodium":200,"gi":50,"gl":29}',
 ARRAY['Rice 150g', 'Curd 100ml', 'Milk 50ml', 'Mustard seeds 1 tsp', 'Green chilli 1 pc', 'Pomegranate 2 tbsp'],
 ARRAY['Cook rice until soft and sticky', 'Mash rice, mix with curd and milk', 'Temper with mustard, green chilli, ginger', 'Garnish with pomegranate and coriander'],
 'https://youtube.com', 'Samayal Samayal'),

('Chicken Biryani & Raita', 'South Indian', 'Lunch', ARRAY['Non-Veg'], '🍗', 60, 3,
 '{"cal":650,"protein":28,"carbs":75,"fat":18,"fiber":2,"sodium":680,"gi":45,"gl":34}',
 ARRAY['Basmati rice 200g', 'Chicken 250g', 'Onion 2 pcs', 'Tomato 1 pc', 'Biryani masala 2 tbsp', 'Curd 100ml', 'Mint leaves', 'Saffron', 'Ghee 2 tbsp'],
 ARRAY['Marinate chicken in curd and spices 1 hr', 'Cook rice 70% done', 'Fry onions golden brown', 'Layer rice over chicken in pot', 'Seal and dum cook 25 min', 'Serve with raita'],
 'https://youtube.com', 'Vahchef'),

-- North Indian Breakfast
('Paratha & Curd', 'North Indian', 'Breakfast', ARRAY['Veg'], '🫓', 25, 2,
 '{"cal":400,"protein":10,"carbs":60,"fat":12,"fiber":3,"sodium":350,"gi":52,"gl":31}',
 ARRAY['Whole wheat atta 150g', 'Curd 150ml', 'Butter 1 tbsp', 'Jeera 1 tsp'],
 ARRAY['Knead smooth dough with atta, water, salt', 'Roll into thick discs', 'Cook on tawa with butter each side', 'Serve with thick curd and pickle'],
 'https://youtube.com', 'Nisha Madhulika'),

('Poha', 'North Indian', 'Breakfast', ARRAY['Vegan'], '🥣', 15, 2,
 '{"cal":200,"protein":4,"carbs":38,"fat":4,"fiber":2,"sodium":280,"gi":42,"gl":16}',
 ARRAY['Poha 150g', 'Onion 1 pc', 'Potato 1 pc small', 'Peanuts 30g', 'Mustard seeds 1 tsp', 'Curry leaves', 'Turmeric 1/4 tsp'],
 ARRAY['Rinse poha and drain', 'Heat oil, temper mustard seeds, curry leaves', 'Add onion and potato, cook 3 min', 'Add poha, turmeric, salt and mix', 'Garnish with peanuts and coriander'],
 'https://youtube.com', 'Nisha Madhulika'),

('Chole Bhature', 'North Indian', 'Breakfast', ARRAY['Veg'], '🍛', 45, 2,
 '{"cal":600,"protein":18,"carbs":88,"fat":18,"fiber":8,"sodium":520,"gi":52,"gl":46}',
 ARRAY['Kabuli chana 200g soaked overnight', 'Maida 200g', 'Curd 50ml', 'Onion 2 pcs', 'Tomato 2 pcs', 'Chole masala 2 tbsp'],
 ARRAY['Pressure cook chana with spices', 'Make bhature dough with maida, curd, baking soda', 'Cook chole with onion-tomato masala', 'Roll and deep fry bhature till puffed', 'Serve hot together'],
 'https://youtube.com', 'Nisha Madhulika'),

-- North Indian Lunch
('Dal Tadka & Rice', 'North Indian', 'Lunch', ARRAY['Vegan'], '🍛', 30, 2,
 '{"cal":480,"protein":16,"carbs":82,"fat":8,"fiber":6,"sodium":320,"gi":46,"gl":38}',
 ARRAY['Toor dal 200g', 'Rice 150g', 'Onion 1 pc', 'Tomato 1 pc', 'Ghee 2 tsp', 'Cumin seeds 1 tsp', 'Garlic 3 cloves', 'Red chilli 2 pcs'],
 ARRAY['Pressure cook dal with turmeric', 'Cook rice separately', 'Make tadka: heat ghee, add cumin, garlic, red chilli', 'Add onion-tomato, cook till soft', 'Add cooked dal, simmer 5 min', 'Pour tadka over dal'],
 'https://youtube.com', 'Nisha Madhulika'),

('Paneer Butter Masala & Roti', 'North Indian', 'Lunch', ARRAY['Veg'], '🧀', 35, 2,
 '{"cal":600,"protein":22,"carbs":62,"fat":28,"fiber":3,"sodium":580,"gi":42,"gl":26}',
 ARRAY['Paneer 200g', 'Tomato 3 pcs', 'Onion 1 pc', 'Cashews 10 pcs', 'Cream 50ml', 'Butter 2 tbsp', 'Whole wheat roti 2 pcs'],
 ARRAY['Blend tomato, onion, cashew to smooth paste', 'Cook paste in butter until oil separates', 'Add spices: coriander, chilli, garam masala', 'Add cubed paneer and cream', 'Simmer 5 min', 'Serve with freshly cooked roti'],
 'https://youtube.com', 'Vahchef'),

('Rajma Chawal', 'North Indian', 'Lunch', ARRAY['Vegan'], '🍛', 40, 2,
 '{"cal":500,"protein":18,"carbs":88,"fat":6,"fiber":9,"sodium":400,"gi":28,"gl":25}',
 ARRAY['Rajma 150g soaked overnight', 'Rice 150g', 'Onion 2 pcs', 'Tomato 2 pcs', 'Ginger garlic paste 2 tbsp', 'Rajma masala 2 tsp'],
 ARRAY['Pressure cook soaked rajma till soft', 'Cook rice separately', 'Make masala with onion, tomato, ginger garlic', 'Add rajma to masala and simmer 15 min', 'Serve over rice'],
 'https://youtube.com', 'Nisha Madhulika'),

-- Kerala Breakfast
('Appam & Veg Stew', 'Kerala', 'Breakfast', ARRAY['Veg'], '🫓', 25, 2,
 '{"cal":320,"protein":8,"carbs":52,"fat":10,"fiber":3,"sodium":280,"gi":40,"gl":21}',
 ARRAY['Rice flour 200g', 'Coconut milk 200ml', 'Yeast 1/2 tsp', 'Mixed vegetables 200g', 'Potato 2 pcs', 'Carrot 1 pc', 'Green peas 50g', 'Coconut cream 100ml'],
 ARRAY['Mix rice flour with coconut milk and yeast, ferment overnight', 'Cook appam in special pan, thin edges thick centre', 'Simmer vegetables in coconut milk with mild spices', 'Serve together'],
 'https://youtube.com', 'Kerala Kitchen'),

('Puttu & Kadala Curry', 'Kerala', 'Breakfast', ARRAY['Vegan'], '🫙', 25, 2,
 '{"cal":300,"protein":10,"carbs":52,"fat":5,"fiber":5,"sodium":260,"gi":38,"gl":20}',
 ARRAY['Rice flour 200g', 'Grated coconut 100g', 'Chickpea 150g', 'Onion 1 pc', 'Tomato 1 pc', 'Kerala spices mix'],
 ARRAY['Steam rice flour layered with coconut in puttu maker', 'Soak and pressure cook kadala/chickpea', 'Make spicy coconut-onion masala curry', 'Serve puttu with kadala curry'],
 'https://youtube.com', 'Kerala Kitchen'),

-- Kerala Lunch
('Rice & Fish Curry', 'Kerala', 'Lunch', ARRAY['Non-Veg'], '🐟', 35, 2,
 '{"cal":520,"protein":30,"carbs":68,"fat":14,"fiber":2,"sodium":650,"gi":50,"gl":34}',
 ARRAY['Red rice 200g', 'Fish 300g', 'Coconut 1/2 pc', 'Kodampuli 2 pcs', 'Green chilli 4 pcs', 'Shallots 10 pcs', 'Coconut oil 2 tbsp'],
 ARRAY['Grind coconut with water to make gravy', 'Boil with kodampuli and green chilli', 'Add fish pieces and cook till done', 'Season with coconut oil and curry leaves', 'Serve over red rice'],
 'https://youtube.com', 'Kerala Kitchen'),

('Onam Sadya', 'Kerala', 'Lunch', ARRAY['Veg'], '🍽️', 120, 4,
 '{"cal":700,"protein":18,"carbs":120,"fat":15,"fiber":9,"sodium":420,"gi":48,"gl":58}',
 ARRAY['Red rice 200g', 'Coconut 1 pc', 'Mixed vegetables 400g', 'Banana 1 pc', 'Papad 2 pcs', 'Assorted pickles'],
 ARRAY['Cook red rice', 'Prepare avial: mixed vegetables in coconut gravy', 'Make thoran with each vegetable separately', 'Prepare pachadi and kichadi', 'Serve all on banana leaf in traditional order'],
 'https://youtube.com', 'Kerala Kitchen'),

-- Bengali Breakfast
('Luchi & Aloo Dum', 'Bengali', 'Breakfast', ARRAY['Veg'], '🍞', 30, 2,
 '{"cal":450,"protein":10,"carbs":72,"fat":14,"fiber":3,"sodium":420,"gi":55,"gl":40}',
 ARRAY['Maida 200g', 'Potato 4 pcs', 'Onion 1 pc', 'Tomato 1 pc', 'Mustard oil 3 tbsp', 'Whole spices'],
 ARRAY['Knead soft maida dough with oil and salt', 'Roll small round loochis and deep fry till puffed', 'Cook aloo dum: fry spices, add potato in tomato gravy'],
 'https://youtube.com', 'Bong Eats'),

-- Bengali Lunch
('Macher Jhol & Rice', 'Bengali', 'Lunch', ARRAY['Non-Veg'], '🐟', 35, 2,
 '{"cal":520,"protein":28,"carbs":68,"fat":12,"fiber":2,"sodium":580,"gi":50,"gl":34}',
 ARRAY['Rohu fish 300g', 'Rice 200g', 'Potato 2 pcs', 'Tomato 1 pc', 'Mustard oil 3 tbsp', 'Turmeric 1 tsp', 'Cumin paste 1 tbsp'],
 ARRAY['Marinate fish with salt and turmeric', 'Fry fish lightly in mustard oil', 'Fry potato pieces till golden', 'Cook tomato with spices, add fish and potato', 'Simmer 10 min, serve over steamed rice'],
 'https://youtube.com', 'Bong Eats'),

-- Gujarati Breakfast
('Thepla & Curd', 'Gujarati', 'Breakfast', ARRAY['Veg'], '🫓', 20, 2,
 '{"cal":350,"protein":9,"carbs":55,"fat":10,"fiber":4,"sodium":280,"gi":45,"gl":25}',
 ARRAY['Atta 200g', 'Methi leaves 100g', 'Curd 50g', 'Turmeric 1/2 tsp', 'Red chilli powder 1 tsp', 'Coriander cumin powder 1 tsp', 'Oil 2 tbsp'],
 ARRAY['Mix atta with methi, curd and spices into dough', 'Roll thin rounds', 'Cook on tawa with oil both sides', 'Serve with thick curd and pickle'],
 'https://youtube.com', 'Gujarati Rasoi'),

('Dhokla', 'Gujarati', 'Breakfast', ARRAY['Vegan'], '🟡', 30, 3,
 '{"cal":180,"protein":8,"carbs":30,"fat":3,"fiber":2,"sodium":350,"gi":40,"gl":12}',
 ARRAY['Besan 200g', 'Curd 100g', 'Eno fruit salt 1 tsp', 'Mustard seeds 1 tsp', 'Curry leaves', 'Sugar 1 tsp', 'Lemon juice 2 tbsp'],
 ARRAY['Mix besan with water, curd to smooth batter', 'Add Eno, mix quickly and steam 20 min', 'Cool slightly, cut into pieces', 'Temper with mustard, green chilli, sugar water', 'Pour over dhokla, garnish coriander'],
 'https://youtube.com', 'Gujarati Rasoi'),

-- Gujarati Lunch
('Dal Dhokli', 'Gujarati', 'Lunch', ARRAY['Vegan'], '🍲', 40, 2,
 '{"cal":480,"protein":14,"carbs":82,"fat":8,"fiber":6,"sodium":380,"gi":42,"gl":34}',
 ARRAY['Toor dal 200g', 'Atta 150g', 'Tomato 2 pcs', 'Peanuts 50g', 'Jaggery 2 tsp', 'Tamarind small ball'],
 ARRAY['Cook dal with tomato, peanuts, tamarind, jaggery', 'Roll thin dough sheets from atta, cut into pieces', 'Drop dough pieces into simmering dal', 'Cook 15 min till dough is done', 'Serve hot garnished with coriander'],
 'https://youtube.com', 'Gujarati Rasoi'),

('Undhiyu & Puri', 'Gujarati', 'Lunch', ARRAY['Veg'], '🥘', 60, 3,
 '{"cal":580,"protein":15,"carbs":78,"fat":22,"fiber":8,"sodium":450,"gi":44,"gl":34}',
 ARRAY['Mixed winter vegetables 400g', 'Methi muthia 8 pcs', 'Coconut 50g', 'Green masala 3 tbsp', 'Maida for puri'],
 ARRAY['Make methi muthia from methi and besan', 'Layer vegetables and muthia in pot', 'Add green chutney and masala', 'Cook on slow heat 30-40 min', 'Serve with deep fried puris'],
 'https://youtube.com', 'Gujarati Rasoi'),

-- Dinners across cultures
('Upma', 'South Indian', 'Breakfast', ARRAY['Vegan'], '🍚', 20, 2,
 '{"cal":180,"protein":5,"carbs":32,"fat":5,"fiber":2,"sodium":320,"gi":42,"gl":13}',
 ARRAY['Rava/Semolina 150g', 'Onion 1 pc', 'Green chilli 2 pcs', 'Mustard seeds 1 tsp', 'Curry leaves', 'Oil 2 tbsp', 'Cashews 10 pcs'],
 ARRAY['Dry roast rava till fragrant', 'Heat oil, temper mustard, curry leaves', 'Add onion, chilli, ginger, fry 2 min', 'Add water and bring to boil', 'Add rava, stir quickly', 'Cover and cook 3 min'],
 'https://youtube.com', 'Hebbar Kitchen'),

('Chapathi & Potato Curry', 'South Indian', 'Dinner', ARRAY['Vegan'], '🫓', 25, 2,
 '{"cal":380,"protein":9,"carbs":68,"fat":8,"fiber":4,"sodium":300,"gi":48,"gl":33}',
 ARRAY['Whole wheat atta 150g', 'Potato 3 pcs', 'Onion 1 pc', 'Tomato 1 pc', 'Curry leaves', 'Turmeric, chilli powder'],
 ARRAY['Knead chapathi dough, rest 20 min', 'Roll thin chapathis and cook on tawa', 'Boil potatoes, peel and cube', 'Make onion-tomato masala, add potatoes'],
 'https://youtube.com', 'Hebbar Kitchen'),

('Butter Chicken & Naan', 'North Indian', 'Dinner', ARRAY['Non-Veg'], '🍗', 50, 2,
 '{"cal":700,"protein":38,"carbs":62,"fat":28,"fiber":2,"sodium":720,"gi":50,"gl":31}',
 ARRAY['Chicken 300g', 'Maida for naan 200g', 'Butter 3 tbsp', 'Cream 100ml', 'Tomato 4 pcs', 'Cashews 15 pcs'],
 ARRAY['Marinate chicken in yogurt and spices', 'Grill or pan roast chicken', 'Blend tomato, cashew for sauce', 'Cook sauce in butter, add chicken and cream', 'Simmer 15 min', 'Serve with baked naan'],
 'https://youtube.com', 'Ranveer Brar'),

('Parotta & Chicken Curry', 'Kerala', 'Dinner', ARRAY['Non-Veg'], '🫓', 45, 2,
 '{"cal":650,"protein":32,"carbs":72,"fat":22,"fiber":3,"sodium":620,"gi":50,"gl":36}',
 ARRAY['Maida 300g', 'Chicken 300g', 'Coconut 1/4 pc', 'Onion 2 pcs', 'Tomato 2 pcs', 'Kerala masala 2 tbsp'],
 ARRAY['Knead maida with oil and water, rest 30 min', 'Roll and fold repeatedly to create layers', 'Cook parotta on tawa with oil', 'Make coconut-based chicken curry with Kerala spices'],
 'https://youtube.com', 'Kerala Kitchen'),

('Khichuri & Begun Bhaja', 'Bengali', 'Dinner', ARRAY['Vegan'], '🍲', 35, 2,
 '{"cal":420,"protein":14,"carbs":72,"fat":10,"fiber":5,"sodium":320,"gi":48,"gl":35}',
 ARRAY['Rice 150g', 'Moong dal 100g', 'Eggplant 2 pcs', 'Turmeric 1 tsp', 'Cumin seeds 1 tsp', 'Bay leaf 2 pcs', 'Mustard oil 3 tbsp'],
 ARRAY['Dry roast moong dal till fragrant', 'Cook rice and dal with turmeric, cumin, bay leaf', 'Slice eggplant, marinate with salt and turmeric', 'Shallow fry eggplant slices until golden', 'Serve khichuri with begun bhaja and papad'],
 'https://youtube.com', 'Bong Eats'),

('Khichdi & Kadhi', 'Gujarati', 'Dinner', ARRAY['Veg'], '🍲', 30, 2,
 '{"cal":420,"protein":14,"carbs":68,"fat":10,"fiber":4,"sodium":380,"gi":48,"gl":33}',
 ARRAY['Rice 150g', 'Moong dal 100g', 'Curd 200ml', 'Besan 3 tbsp', 'Ginger 1 piece', 'Green chilli 2 pcs', 'Mustard seeds 1 tsp'],
 ARRAY['Pressure cook rice and dal with turmeric and ghee', 'Blend curd with besan and water for kadhi', 'Cook kadhi: temper mustard, add curd mixture, simmer 15 min', 'Season with ginger, green chilli, curry leaves'],
 'https://youtube.com', 'Gujarati Rasoi'),

-- Snacks
('Sundal', 'South Indian', 'Snack', ARRAY['Vegan'], '🫘', 20, 2,
 '{"cal":165,"protein":8,"carbs":25,"fat":4,"fiber":5,"sodium":150,"gi":22,"gl":6}',
 ARRAY['Chickpeas 200g soaked overnight', 'Coconut grated 50g', 'Mustard seeds 1 tsp', 'Red chilli 2 pcs', 'Curry leaves', 'Lemon juice 1 tbsp'],
 ARRAY['Boil chickpeas till soft but firm', 'Temper with mustard, red chilli, curry leaves', 'Add chickpeas and toss well', 'Add coconut and lemon juice', 'Serve warm'],
 'https://youtube.com', 'Hebbar Kitchen'),

('Chana Chaat', 'North Indian', 'Snack', ARRAY['Vegan'], '🫘', 15, 2,
 '{"cal":200,"protein":10,"carbs":32,"fat":4,"fiber":6,"sodium":320,"gi":25,"gl":8}',
 ARRAY['Boiled chickpeas 200g', 'Onion 1 pc', 'Tomato 1 pc', 'Coriander handful', 'Chaat masala 1 tsp', 'Lemon juice 2 tbsp', 'Green chutney 2 tbsp'],
 ARRAY['Drain boiled chickpeas', 'Chop onion, tomato, coriander fine', 'Mix all with spices', 'Add chutney and lemon juice', 'Toss and serve immediately'],
 'https://youtube.com', 'Nisha Madhulika'),

('Dhokla & Chutney', 'Gujarati', 'Snack', ARRAY['Vegan'], '🟡', 30, 3,
 '{"cal":180,"protein":8,"carbs":30,"fat":3,"fiber":2,"sodium":350,"gi":40,"gl":12}',
 ARRAY['Besan 200g', 'Curd 100g', 'Eno 1 tsp', 'Mustard seeds 1 tsp', 'Curry leaves', 'Green chilli 2 pcs'],
 ARRAY['Mix besan with water and curd to smooth batter', 'Add Eno and pour in greased tray', 'Steam 20 min', 'Cut into pieces', 'Temper and pour over pieces', 'Serve with green chutney'],
 'https://youtube.com', 'Gujarati Rasoi')

ON CONFLICT DO NOTHING;

-- ============================================================
-- SEED: Products catalogue
-- ============================================================
INSERT INTO products (name, category, unit, cat_emoji, is_active)
VALUES
-- Fresh Vegetables
('Onion', 'Fresh Vegetables', 'kg', '🧅', true),
('Tomato', 'Fresh Vegetables', 'kg', '🍅', true),
('Potato', 'Fresh Vegetables', 'kg', '🥔', true),
('Carrot', 'Fresh Vegetables', 'kg', '🥕', true),
('Spinach', 'Fresh Vegetables', 'bunch', '🥬', true),
('Brinjal', 'Fresh Vegetables', 'kg', '🫙', true),
('Capsicum', 'Fresh Vegetables', 'kg', '🫑', true),
('Green Peas', 'Fresh Vegetables', 'kg', '🟢', true),
('Bottle Gourd', 'Fresh Vegetables', 'kg', '🟩', true),
('Bitter Gourd', 'Fresh Vegetables', 'kg', '💚', true),
('Beans', 'Fresh Vegetables', 'kg', '🫘', true),
('Cauliflower', 'Fresh Vegetables', 'pc', '🥦', true),
('Cabbage', 'Fresh Vegetables', 'pc', '🥬', true),
('Ginger', 'Fresh Vegetables', 'pcs', '🫚', true),
('Garlic', 'Fresh Vegetables', 'pcs', '🧄', true),
-- Fresh Fruits
('Banana', 'Fresh Fruits', 'dozen', '🍌', true),
('Apple', 'Fresh Fruits', 'kg', '🍎', true),
('Mango', 'Fresh Fruits', 'kg', '🥭', true),
('Orange', 'Fresh Fruits', 'kg', '🍊', true),
('Guava', 'Fresh Fruits', 'kg', '🍐', true),
-- Eggs, Meat & Fish
('Eggs', 'Eggs, Meat & Fish', 'dozen', '🥚', true),
('Chicken', 'Eggs, Meat & Fish', 'kg', '🍗', true),
('Fish', 'Eggs, Meat & Fish', 'kg', '🐟', true),
('Mutton', 'Eggs, Meat & Fish', 'kg', '🥩', true),
('Prawns', 'Eggs, Meat & Fish', 'kg', '🦐', true),
-- Dairy & Paneer
('Milk', 'Dairy & Paneer', 'L', '🥛', true),
('Curd', 'Dairy & Paneer', 'kg', '🫙', true),
('Paneer', 'Dairy & Paneer', 'kg', '🧀', true),
('Butter', 'Dairy & Paneer', 'g', '🧈', true),
('Cheese', 'Dairy & Paneer', 'g', '🧀', true),
('Cream', 'Dairy & Paneer', 'ml', '🥛', true),
-- Grains & Rice
('Rice', 'Grains & Rice', 'kg', '🍚', true),
('Whole Wheat Atta', 'Grains & Rice', 'kg', '🌾', true),
('Maida', 'Grains & Rice', 'kg', '⬜', true),
('Rava / Semolina', 'Grains & Rice', 'kg', '🟡', true),
('Poha', 'Grains & Rice', 'kg', '🥣', true),
('Basmati Rice', 'Grains & Rice', 'kg', '🍚', true),
('Oats', 'Grains & Rice', 'kg', '🥣', true),
-- Dals & Pulses
('Toor Dal', 'Dals & Pulses', 'kg', '🫘', true),
('Moong Dal', 'Dals & Pulses', 'kg', '🫘', true),
('Urad Dal', 'Dals & Pulses', 'kg', '⚫', true),
('Chana Dal', 'Dals & Pulses', 'kg', '🟡', true),
('Rajma', 'Dals & Pulses', 'kg', '🫘', true),
('Kabuli Chana', 'Dals & Pulses', 'kg', '🤍', true),
-- Oils & Ghee
('Refined Oil', 'Oils & Ghee', 'L', '🫙', true),
('Ghee', 'Oils & Ghee', 'kg', '🧈', true),
('Coconut Oil', 'Oils & Ghee', 'L', '🥥', true),
('Mustard Oil', 'Oils & Ghee', 'L', '🫙', true),
-- Spices & Masalas
('Turmeric', 'Spices & Masalas', 'g', '🟡', true),
('Red Chilli Powder', 'Spices & Masalas', 'g', '🌶️', true),
('Coriander Powder', 'Spices & Masalas', 'g', '🟤', true),
('Cumin Seeds', 'Spices & Masalas', 'g', '⚫', true),
('Mustard Seeds', 'Spices & Masalas', 'g', '🟤', true),
('Garam Masala', 'Spices & Masalas', 'g', '🌿', true),
('Sambar Powder', 'Spices & Masalas', 'g', '🟫', true),
('Curry Leaves', 'Spices & Masalas', 'bunch', '🌿', true),
('Cardamom', 'Spices & Masalas', 'g', '💚', true),
('Bay Leaves', 'Spices & Masalas', 'pcs', '🍃', true),
('Cinnamon', 'Spices & Masalas', 'g', '🟤', true),
-- Condiments
('Salt', 'Condiments', 'kg', '🧂', true),
('Sugar', 'Condiments', 'kg', '⬜', true),
('Tamarind', 'Condiments', 'g', '🟤', true),
('Jaggery', 'Condiments', 'g', '🟫', true),
('Lemon', 'Condiments', 'pcs', '🍋', true),
-- Dry Fruits & Nuts
('Almonds', 'Dry Fruits & Nuts', 'g', '🤎', true),
('Cashews', 'Dry Fruits & Nuts', 'g', '🪙', true),
('Peanuts', 'Dry Fruits & Nuts', 'g', '🥜', true),
('Raisins', 'Dry Fruits & Nuts', 'g', '🍇', true),
('Dates', 'Dry Fruits & Nuts', 'g', '🟫', true)

ON CONFLICT DO NOTHING;
-- ─── Recipe Import feature ────────────────────────────────────────────────
-- New tables only — does NOT touch the existing `recipes` or `community_recipes` tables.
-- Run once in the Supabase SQL Editor.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- A recipe imported by a user via photo / dish photo / URL / text / YouTube.
CREATE TABLE IF NOT EXISTS imported_recipes (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_type     TEXT NOT NULL CHECK (source_type IN ('photo','dish','url','text','youtube')),
  source_value    TEXT,                          -- url / youtube id / pasted text / null for photos
  name            TEXT NOT NULL,
  servings        INT NOT NULL DEFAULT 2,
  time_minutes    INT,
  total_calories  NUMERIC(10,2),
  cal_per_100g    NUMERIC(10,2),
  total_cost      NUMERIC(10,2),
  cost_per_100g   NUMERIC(10,2),
  cost_currency   TEXT NOT NULL DEFAULT 'INR',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS imported_recipes_user_idx ON imported_recipes (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS imported_recipe_ingredients (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipe_id       UUID NOT NULL REFERENCES imported_recipes(id) ON DELETE CASCADE,
  position        INT  NOT NULL DEFAULT 0,
  name            TEXT NOT NULL,
  display_qty     TEXT,
  grams           NUMERIC(10,2),
  cal_per_100g    NUMERIC(10,2),
  protein_per_100g NUMERIC(10,2),
  carbs_per_100g  NUMERIC(10,2),
  fat_per_100g    NUMERIC(10,2),
  nutrition_source TEXT CHECK (nutrition_source IN ('openfoodfacts','fallback_db','ai_estimate','unknown')),
  cost            NUMERIC(10,2),
  cost_unmatched  BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS imported_recipe_ingredients_recipe_idx ON imported_recipe_ingredients (recipe_id, position);

CREATE TABLE IF NOT EXISTS imported_recipe_steps (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipe_id       UUID NOT NULL REFERENCES imported_recipes(id) ON DELETE CASCADE,
  position        INT  NOT NULL DEFAULT 0,
  text            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS imported_recipe_steps_recipe_idx ON imported_recipe_steps (recipe_id, position);

-- Editable price book for cost calculation. user_id NULL = global seed; per-user
-- rows override seeds for that user.
CREATE TABLE IF NOT EXISTS price_book (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  ingredient_name TEXT NOT NULL,
  ingredient_key  TEXT NOT NULL,                 -- lower-cased trimmed name for lookup
  price           NUMERIC(10,2) NOT NULL,
  unit            TEXT NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg','g','l','ml','piece','bunch')),
  currency        TEXT NOT NULL DEFAULT 'INR',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, ingredient_key)
);

CREATE INDEX IF NOT EXISTS price_book_lookup_idx ON price_book (ingredient_key);

-- Seed Indian-rupee defaults (user_id NULL = global). ON CONFLICT keeps existing.
INSERT INTO price_book (user_id, ingredient_name, ingredient_key, price, unit, currency) VALUES
  (NULL, 'Rice',           'rice',           85,  'kg', 'INR'),
  (NULL, 'Chicken',        'chicken',        180, 'kg', 'INR'),
  (NULL, 'Onion',          'onion',          30,  'kg', 'INR'),
  (NULL, 'Tomato',         'tomato',         40,  'kg', 'INR'),
  (NULL, 'Potato',         'potato',         25,  'kg', 'INR'),
  (NULL, 'Yogurt',         'yogurt',         80,  'kg', 'INR'),
  (NULL, 'Milk',           'milk',           55,  'l',  'INR'),
  (NULL, 'Ghee',           'ghee',           550, 'kg', 'INR'),
  (NULL, 'Oil',            'oil',            130, 'l',  'INR'),
  (NULL, 'Eggs',           'eggs',           7,   'piece', 'INR'),
  (NULL, 'Dal',            'dal',            90,  'kg', 'INR'),
  (NULL, 'Flour',          'flour',          40,  'kg', 'INR'),
  (NULL, 'Sugar',          'sugar',          45,  'kg', 'INR'),
  (NULL, 'Paneer',         'paneer',         300, 'kg', 'INR'),
  (NULL, 'Basmati rice',   'basmati rice',   120, 'kg', 'INR'),
  (NULL, 'Biryani masala', 'biryani masala', 350, 'kg', 'INR'),
  (NULL, 'Butter',         'butter',         450, 'kg', 'INR'),
  (NULL, 'Ginger',         'ginger',         120, 'kg', 'INR'),
  (NULL, 'Garlic',         'garlic',         200, 'kg', 'INR'),
  (NULL, 'Turmeric',       'turmeric',       250, 'kg', 'INR'),
  (NULL, 'Cumin',          'cumin',          300, 'kg', 'INR'),
  (NULL, 'Chilli powder',  'chilli powder',  200, 'kg', 'INR'),
  (NULL, 'Coriander',      'coriander',      30,  'bunch', 'INR'),
  (NULL, 'Green chilli',   'green chilli',   80,  'kg', 'INR'),
  (NULL, 'Coconut',        'coconut',        30,  'piece', 'INR')
ON CONFLICT (user_id, ingredient_key) DO NOTHING;
