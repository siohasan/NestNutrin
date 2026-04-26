-- Kitchen Master — Supabase SQL Schema
-- Run this in the Supabase SQL Editor to create all tables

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

-- Kitchen Items
CREATE TABLE IF NOT EXISTS kitchen_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT,
  quantity NUMERIC DEFAULT 1,
  unit TEXT DEFAULT 'pcs',
  emoji TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Meal Plans (one row per day, columns for each meal slot)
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

-- Recipes
CREATE TABLE IF NOT EXISTS recipes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  culture TEXT,
  course TEXT CHECK (course IN ('Breakfast', 'Lunch', 'Dinner', 'Snack')),
  diet TEXT CHECK (diet IN ('Veg', 'Non-Veg', 'Vegan', 'Diabetic', 'Heart Friendly')),
  emoji TEXT DEFAULT '🍽️',
  prep_time_min INT DEFAULT 30,
  kcal INT,
  protein_g NUMERIC,
  fiber_g NUMERIC,
  gl NUMERIC,
  sodium_mg INT,
  ingredients JSONB DEFAULT '[]',
  steps JSONB DEFAULT '[]',
  youtube_link TEXT,
  youtube_channel TEXT,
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

-- Products (kitchen item catalogue)
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT DEFAULT 'pcs',
  brand TEXT,
  emoji TEXT,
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
CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);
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

-- Seed: 30 recipes covering 5 Indian cultures
INSERT INTO recipes (name, culture, course, diet, emoji, prep_time_min, kcal, protein_g, fiber_g, gl, sodium_mg, ingredients, steps, youtube_link, youtube_channel)
VALUES
-- South Indian Breakfast
('Idli & Sambar', 'South Indian', 'Breakfast', 'Veg', '🫓', 20, 200, 8, 3, 8, 280,
 '["Idli Batter 250g", "Toor Dal 100g", "Tomato 1 pc", "Tamarind small ball", "Onion 1 pc", "Mustard seeds 1 tsp", "Curry leaves few", "Turmeric 1/4 tsp", "Sambar powder 2 tsp", "Salt to taste"]',
 '["Ferment idli batter overnight", "Steam idli in moulds 10-12 min", "Boil dal with tomato and tamarind", "Temper with mustard, curry leaves, onion", "Add sambar powder, salt and simmer 10 min", "Serve hot idlis with sambar"]',
 'https://youtube.com', 'Samayal Samayal with Venkatesh Bhat'),
('Dosa & Chutney', 'South Indian', 'Breakfast', 'Veg', '🥞', 15, 250, 6, 2, 12, 300,
 '["Dosa Batter 200g", "Coconut 1/4 pc", "Green chilli 2 pcs", "Ginger small piece", "Roasted chana 2 tbsp", "Curry leaves few", "Oil 2 tsp"]',
 '["Spread batter thin on hot tawa", "Drizzle oil and cook till golden", "Blend coconut chutney: coconut, chilli, ginger, chana, salt", "Temper chutney with mustard and curry leaves"]',
 'https://youtube.com', 'Hebbar Kitchen'),
('Pongal & Vada', 'South Indian', 'Breakfast', 'Veg', '🍚', 30, 350, 12, 4, 15, 380,
 '["Rice 100g", "Moong dal 50g", "Ghee 2 tsp", "Pepper 1 tsp", "Cumin 1 tsp", "Ginger small piece", "Curry leaves few", "Urad dal 50g for vada", "Onion 1 pc for vada"]',
 '["Cook rice and dal together with water", "Season with ghee, pepper, ginger, cumin", "For vada: soak, grind, shape and fry urad dal batter", "Serve pongal with vada and chutney"]',
 'https://youtube.com', 'Samayal Samayal with Venkatesh Bhat'),
-- South Indian Lunch
('Curd Rice', 'South Indian', 'Lunch', 'Veg', '🍚', 20, 350, 9, 1, 16, 200,
 '["Rice 150g", "Curd 100ml", "Milk 50ml", "Mustard seeds 1 tsp", "Green chilli 1 pc", "Ginger small piece", "Pomegranate seeds 2 tbsp", "Coriander leaves few"]',
 '["Cook rice until soft", "Mash rice and mix with curd and milk", "Temper with mustard, green chilli, ginger", "Garnish with pomegranate and coriander", "Serve chilled or at room temperature"]',
 'https://youtube.com', 'Samayal Samayal with Venkatesh Bhat'),
('Chicken Biryani & Raita', 'South Indian', 'Lunch', 'Non-Veg', '🍗', 60, 650, 28, 2, 18, 680,
 '["Basmati rice 200g", "Chicken 250g", "Onion 2 pcs", "Tomato 1 pc", "Biryani masala 2 tbsp", "Curd 100ml", "Mint leaves handful", "Saffron few strands", "Ghee 2 tbsp"]',
 '["Marinate chicken in curd and spices 1 hr", "Cook rice 70% done", "Fry onions golden", "Layer rice over chicken", "Seal and dum cook 25 min", "Serve with raita"]',
 'https://youtube.com', 'Vahchef'),
-- North Indian Breakfast
('Paratha & Curd', 'North Indian', 'Breakfast', 'Veg', '🫓', 25, 400, 10, 3, 14, 350,
 '["Whole wheat atta 150g", "Curd 150ml", "Butter 1 tbsp", "Jeera 1 tsp", "Salt to taste"]',
 '["Knead smooth dough with atta, water, salt", "Roll into thick discs", "Cook on tawa with butter each side", "Serve with thick curd and pickle"]',
 'https://youtube.com', 'Nisha Madhulika'),
('Chole Bhature', 'North Indian', 'Breakfast', 'Veg', '🍛', 45, 600, 18, 8, 16, 520,
 '["Kabuli chana 200g soaked overnight", "Maida 200g for bhature", "Curd 50ml", "Onion 2 pcs", "Tomato 2 pcs", "Chole masala 2 tbsp", "Baking soda pinch"]',
 '["Pressure cook chana", "Make bhature dough with maida, curd, baking soda", "Cook chole with onion-tomato masala", "Roll and deep fry bhature", "Serve hot together"]',
 'https://youtube.com', 'Nisha Madhulika'),
-- North Indian Lunch
('Dal Tadka & Rice', 'North Indian', 'Lunch', 'Vegan', '🍛', 30, 480, 16, 6, 14, 320,
 '["Toor dal 200g", "Rice 150g", "Onion 1 pc", "Tomato 1 pc", "Ghee 2 tsp", "Cumin seeds 1 tsp", "Garlic 3 cloves", "Red chilli 2 pcs", "Coriander handful"]',
 '["Pressure cook dal with turmeric", "Cook rice separately", "Make tadka: heat ghee, add cumin, garlic, red chilli", "Add onion-tomato, cook till soft", "Add cooked dal, simmer 5 min", "Pour tadka over, garnish coriander"]',
 'https://youtube.com', 'Nisha Madhulika'),
('Paneer Butter Masala & Roti', 'North Indian', 'Lunch', 'Veg', '🧀', 35, 600, 22, 3, 14, 580,
 '["Paneer 200g", "Tomato 3 pcs", "Onion 1 pc", "Cashews 10 pcs", "Cream 50ml", "Butter 2 tbsp", "Kasoori methi 1 tsp", "Whole wheat roti 2 pcs"]',
 '["Blend tomato, onion, cashew to paste", "Cook paste in butter until oil separates", "Add spices: coriander, chilli, garam masala", "Add cubed paneer and cream", "Simmer 5 min", "Garnish kasoori methi, serve with roti"]',
 'https://youtube.com', 'Vahchef'),
-- Kerala Breakfast
('Appam & Veg Stew', 'Kerala', 'Breakfast', 'Veg', '🫓', 20, 320, 8, 3, 10, 280,
 '["Rice flour 200g", "Coconut milk 200ml", "Yeast 1/2 tsp", "Mixed vegetables 200g", "Potato 2 pcs", "Carrot 1 pc", "Green peas 50g", "Coconut cream 100ml"]',
 '["Mix rice flour with coconut milk and yeast", "Ferment overnight", "Cook appam in special pan, thin at edges thick at centre", "Simmer vegetables in coconut milk with mild spices"]',
 'https://youtube.com', 'Kerala Kitchen'),
('Puttu & Kadala Curry', 'Kerala', 'Breakfast', 'Vegan', '🫙', 25, 300, 10, 5, 11, 260,
 '["Rice flour 200g", "Grated coconut 100g", "Kadala/chickpea 150g", "Onion 1 pc", "Tomato 1 pc", "Kerala spices"]',
 '["Steam rice flour layered with coconut in puttu maker", "Soak and pressure cook kadala", "Make spicy coconut-onion masala curry", "Serve puttu with kadala curry"]',
 'https://youtube.com', 'Kerala Kitchen'),
-- Kerala Lunch
('Rice & Fish Curry', 'Kerala', 'Lunch', 'Non-Veg', '🐟', 35, 520, 30, 2, 16, 650,
 '["Red rice 200g", "Fish 300g", "Coconut 1/2 pc", "Kodampuli 2 pcs", "Green chilli 4 pcs", "Shallots 10 pcs", "Coconut oil 2 tbsp", "Turmeric 1/2 tsp"]',
 '["Grind coconut with water for gravy", "Boil with kodampuli and green chilli", "Add fish pieces and cook till done", "Season with coconut oil and curry leaves", "Serve over red rice"]',
 'https://youtube.com', 'Kerala Kitchen'),
('Onam Sadya', 'Kerala', 'Lunch', 'Veg', '🍽️', 120, 700, 18, 9, 16, 420,
 '["Red rice 200g", "Coconut 1 pc", "Mixed vegetables 400g", "Banana 1 pc", "Papad 2 pcs", "Pickles assorted"]',
 '["Cook rice", "Prepare avial with mixed vegetables in coconut", "Make thoran with each vegetable", "Prepare pachadi and kichadi", "Serve all on banana leaf in traditional order"]',
 'https://youtube.com', 'Kerala Kitchen'),
-- Bengali Breakfast
('Luchi & Aloo Dum', 'Bengali', 'Breakfast', 'Veg', '🍞', 30, 450, 10, 3, 18, 420,
 '["Maida 200g", "Potato 4 pcs", "Onion 1 pc", "Tomato 1 pc", "Mustard oil 3 tbsp", "Whole spices: cinnamon, cardamom, bay leaf"]',
 '["Knead soft maida dough with oil", "Roll small round loochis", "Deep fry till puffed and golden", "Cook aloo dum: fry spices, add mashed potato, tomato gravy"]',
 'https://youtube.com', 'Bong Eats'),
('Macher Jhol & Rice', 'Bengali', 'Lunch', 'Non-Veg', '🐟', 35, 520, 28, 2, 16, 580,
 '["Rohu fish 300g", "Rice 200g", "Potato 2 pcs", "Tomato 1 pc", "Mustard oil 3 tbsp", "Turmeric 1 tsp", "Cumin paste 1 tbsp", "Green chilli 3 pcs"]',
 '["Marinate fish with salt, turmeric", "Fry fish lightly in mustard oil", "Fry potato pieces", "Cook tomato with spices", "Add fish, potato and water", "Simmer 10 min, serve over rice"]',
 'https://youtube.com', 'Bong Eats'),
-- Gujarati Breakfast
('Thepla & Curd', 'Gujarati', 'Breakfast', 'Veg', '🫓', 20, 350, 9, 4, 12, 280,
 '["Atta 200g", "Methi leaves 100g", "Curd 50g", "Turmeric 1/2 tsp", "Red chilli powder 1 tsp", "Coriander cumin powder 1 tsp", "Oil 2 tbsp", "Thick curd to serve 150ml"]',
 '["Mix atta with methi, curd and spices", "Knead into soft dough", "Roll thin rounds", "Cook on tawa with oil both sides", "Serve with thick curd and pickle"]',
 'https://youtube.com', 'Gujarati Rasoi'),
('Dhokla', 'Gujarati', 'Breakfast', 'Vegan', '🟡', 30, 180, 8, 2, 10, 350,
 '["Besan 200g", "Curd 100g", "Eno fruit salt 1 tsp", "Mustard seeds 1 tsp", "Curry leaves few", "Green chilli 2 pcs", "Sugar 1 tsp", "Lemon juice 2 tbsp"]',
 '["Mix besan with water, curd to smooth batter", "Add Eno, mix quickly and steam 20 min", "Cool slightly, cut into pieces", "Temper with mustard, green chilli, sugar water", "Pour over dhokla, garnish coriander"]',
 'https://youtube.com', 'Gujarati Rasoi'),
-- Gujarati Lunch
('Dal Dhokli', 'Gujarati', 'Lunch', 'Vegan', '🍲', 40, 480, 14, 6, 14, 380,
 '["Toor dal 200g", "Atta 150g", "Tomato 2 pcs", "Peanuts 50g", "Jaggery 2 tsp", "Tamarind small ball", "Turmeric, coriander cumin powder"]',
 '["Cook dal with tomato, peanuts, tamarind, jaggery", "Roll thin dough sheets from atta, cut into pieces", "Drop dough pieces into simmering dal", "Cook 15 min till dough is done", "Serve hot garnished with coriander"]',
 'https://youtube.com', 'Gujarati Rasoi'),
('Undhiyu & Puri', 'Gujarati', 'Lunch', 'Veg', '🥘', 60, 580, 15, 8, 14, 450,
 '["Mixed winter vegetables 400g", "Methi muthia 8 pcs", "Coconut 50g", "Sesame seeds 2 tbsp", "Coriander cumin masala 2 tbsp", "Maida for puri"]',
 '["Make methi muthia: mix methi with besan, spices, roll and steam", "Layer vegetables and muthia in pot", "Add green chutney and masala", "Cook on slow heat 30-40 min", "Serve with deep fried puris"]',
 'https://youtube.com', 'Gujarati Rasoi'),
-- Additional South Indian
('Upma', 'South Indian', 'Breakfast', 'Vegan', '🍚', 20, 180, 5, 2, 13, 320,
 '["Rava/Semolina 150g", "Onion 1 pc", "Green chilli 2 pcs", "Ginger small piece", "Mustard seeds 1 tsp", "Curry leaves few", "Oil 2 tbsp", "Cashews 10 pcs"]',
 '["Dry roast rava till fragrant", "Heat oil, temper mustard, curry leaves", "Add onion, chilli, ginger, fry 2 min", "Add water and bring to boil", "Add rava, stir quickly to avoid lumps", "Cover and cook 3 min"]',
 'https://youtube.com', 'Hebbar Kitchen'),
('Rasam & Rice', 'South Indian', 'Dinner', 'Vegan', '🍲', 20, 280, 6, 2, 14, 310,
 '["Rice 150g", "Tomato 2 pcs", "Tamarind small ball", "Pepper 1 tsp", "Cumin 1 tsp", "Garlic 3 cloves", "Mustard seeds 1 tsp"]',
 '["Cook rice", "Boil tomato and tamarind", "Add pepper, cumin, garlic", "Simmer 5 min", "Temper with mustard and serve over rice"]',
 'https://youtube.com', 'Samayal Samayal'),
('Chapathi & Potato Curry', 'South Indian', 'Dinner', 'Vegan', '🫓', 25, 380, 9, 4, 15, 300,
 '["Whole wheat atta 150g", "Potato 3 pcs", "Onion 1 pc", "Tomato 1 pc", "Curry leaves few", "Turmeric, chilli powder"]',
 '["Knead chapathi dough, rest 20 min", "Roll thin chapathis and cook on tawa", "Boil potatoes, peel and mash lightly", "Make onion-tomato masala, add potatoes"]',
 'https://youtube.com', 'Hebbar Kitchen'),
-- North Indian Dinner
('Butter Chicken & Naan', 'North Indian', 'Dinner', 'Non-Veg', '🍗', 50, 700, 38, 2, 16, 720,
 '["Chicken 300g", "Maida for naan 200g", "Butter 3 tbsp", "Cream 100ml", "Tomato 4 pcs", "Cashews 15 pcs", "Ginger garlic paste 2 tbsp"]',
 '["Marinate chicken in yogurt and spices", "Grill or pan roast chicken", "Blend tomato, cashew, ginger garlic to paste", "Cook sauce in butter, add chicken and cream", "Simmer 15 min", "Bake naan in tandoor or tawa"]',
 'https://youtube.com', 'Ranveer Brar'),
('Mutton Rogan Josh & Rice', 'North Indian', 'Dinner', 'Non-Veg', '🥩', 90, 650, 40, 3, 16, 680,
 '["Mutton 300g", "Kashmiri red chilli 4 pcs", "Fennel seeds 1 tsp", "Cardamom 4 pcs", "Curd 100ml", "Onion 2 pcs", "Ghee 3 tbsp"]',
 '["Marinate mutton in spice paste", "Slow cook with ghee and onions", "Add fennel, cardamom, kashmiri chilli", "Pressure cook with curd until tender", "Simmer to thicken gravy", "Serve over steamed rice"]',
 'https://youtube.com', 'Ranveer Brar'),
-- Kerala Dinner
('Parotta & Chicken Curry', 'Kerala', 'Dinner', 'Non-Veg', '🫓', 45, 650, 32, 3, 16, 620,
 '["Maida 300g", "Chicken 300g", "Coconut 1/4 pc", "Onion 2 pcs", "Tomato 2 pcs", "Kerala masala 2 tbsp"]',
 '["Knead maida with oil and water, rest 30 min", "Roll and fold repeatedly to create layers", "Cook parotta on tawa with oil", "Make coconut-based chicken curry with Kerala spices"]',
 'https://youtube.com', 'Kerala Kitchen'),
-- Bengali Dinner
('Khichuri & Begun Bhaja', 'Bengali', 'Dinner', 'Vegan', '🍲', 35, 420, 14, 5, 16, 320,
 '["Rice 150g", "Moong dal 100g", "Eggplant 2 pcs", "Turmeric 1 tsp", "Cumin seeds 1 tsp", "Bay leaf 2 pcs", "Mustard oil 3 tbsp"]',
 '["Dry roast moong dal till fragrant", "Cook rice and dal with turmeric, cumin, bay leaf", "Slice eggplant, marinate with salt and turmeric", "Shallow fry eggplant slices until golden", "Serve khichuri with begun bhaja and papad"]',
 'https://youtube.com', 'Bong Eats'),
-- Gujarati Dinner
('Khichdi & Kadhi', 'Gujarati', 'Dinner', 'Veg', '🍲', 30, 420, 14, 4, 15, 380,
 '["Rice 150g", "Moong dal 100g", "Curd 200ml", "Besan 3 tbsp", "Ginger 1 piece", "Green chilli 2 pcs", "Mustard seeds 1 tsp", "Curry leaves few"]',
 '["Pressure cook rice and dal with turmeric and ghee", "Blend curd with besan and water", "Cook kadhi: heat tempering, add curd mixture, simmer 15 min", "Season with ginger, green chilli, curry leaves"]',
 'https://youtube.com', 'Gujarati Rasoi'),
-- Snack Recipes
('Sundal', 'South Indian', 'Snack', 'Vegan', '🫘', 20, 165, 8, 5, 6, 150,
 '["Chickpeas 200g soaked overnight", "Coconut grated 50g", "Mustard seeds 1 tsp", "Red chilli 2 pcs", "Curry leaves few", "Lemon juice 1 tbsp"]',
 '["Boil chickpeas till soft but not mushy", "Temper with mustard, red chilli, curry leaves", "Add chickpeas and toss well", "Add coconut and lemon juice", "Serve warm or at room temperature"]',
 'https://youtube.com', 'Hebbar Kitchen'),
('Dhokla & Chutney', 'Gujarati', 'Snack', 'Vegan', '🟡', 30, 180, 8, 2, 10, 350,
 '["Besan 200g", "Curd 100g", "Eno 1 tsp", "Mustard seeds 1 tsp", "Curry leaves few", "Green chilli 2 pcs", "Sugar 1 tsp", "Lemon juice 2 tbsp"]',
 '["Mix besan with water, curd to smooth batter", "Add Eno, mix quickly and pour in greased tray", "Steam 20 min", "Cool and cut into pieces", "Temper and pour over pieces", "Serve with green chutney"]',
 'https://youtube.com', 'Gujarati Rasoi'),
('Chana Chaat', 'North Indian', 'Snack', 'Vegan', '🫘', 15, 200, 10, 6, 8, 320,
 '["Boiled chickpeas 200g", "Onion 1 pc", "Tomato 1 pc", "Coriander handful", "Chaat masala 1 tsp", "Cumin powder 1 tsp", "Lemon juice 2 tbsp", "Green chutney 2 tbsp"]',
 '["Drain boiled chickpeas well", "Chop onion, tomato, coriander fine", "Mix all together with spices", "Add chutney and lemon juice", "Toss and serve immediately"]',
 'https://youtube.com', 'Nisha Madhulika')
ON CONFLICT DO NOTHING;

-- Seed Products catalogue
INSERT INTO products (name, category, unit, emoji, is_active)
VALUES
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
('Banana', 'Fresh Fruits', 'dozen', '🍌', true),
('Apple', 'Fresh Fruits', 'kg', '🍎', true),
('Mango', 'Fresh Fruits', 'kg', '🥭', true),
('Orange', 'Fresh Fruits', 'kg', '🍊', true),
('Guava', 'Fresh Fruits', 'kg', '🍐', true),
('Eggs', 'Eggs, Meat & Fish', 'dozen', '🥚', true),
('Chicken', 'Eggs, Meat & Fish', 'kg', '🍗', true),
('Fish', 'Eggs, Meat & Fish', 'kg', '🐟', true),
('Mutton', 'Eggs, Meat & Fish', 'kg', '🥩', true),
('Prawns', 'Eggs, Meat & Fish', 'kg', '🦐', true),
('Milk', 'Dairy & Paneer', 'L', '🥛', true),
('Curd', 'Dairy & Paneer', 'kg', '🫙', true),
('Paneer', 'Dairy & Paneer', 'kg', '🧀', true),
('Butter', 'Dairy & Paneer', 'g', '🧈', true),
('Cheese', 'Dairy & Paneer', 'g', '🧀', true),
('Cream', 'Dairy & Paneer', 'ml', '🥛', true),
('Rice', 'Grains & Rice', 'kg', '🍚', true),
('Whole Wheat Atta', 'Grains & Rice', 'kg', '🌾', true),
('Maida', 'Grains & Rice', 'kg', '⬜', true),
('Rava / Semolina', 'Grains & Rice', 'kg', '🟡', true),
('Poha', 'Grains & Rice', 'kg', '🥣', true),
('Basmati Rice', 'Grains & Rice', 'kg', '🍚', true),
('Oats', 'Grains & Rice', 'kg', '🥣', true),
('Toor Dal', 'Dals & Pulses', 'kg', '🫘', true),
('Moong Dal', 'Dals & Pulses', 'kg', '🫘', true),
('Urad Dal', 'Dals & Pulses', 'kg', '⚫', true),
('Chana Dal', 'Dals & Pulses', 'kg', '🟡', true),
('Rajma', 'Dals & Pulses', 'kg', '🫘', true),
('Kabuli Chana', 'Dals & Pulses', 'kg', '🤍', true),
('Refined Oil', 'Oils & Ghee', 'L', '🫙', true),
('Ghee', 'Oils & Ghee', 'kg', '🧈', true),
('Coconut Oil', 'Oils & Ghee', 'L', '🥥', true),
('Mustard Oil', 'Oils & Ghee', 'L', '🫙', true),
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
('Salt', 'Condiments', 'kg', '🧂', true),
('Sugar', 'Condiments', 'kg', '⬜', true),
('Tamarind', 'Condiments', 'g', '🟤', true),
('Jaggery', 'Condiments', 'g', '🟫', true),
('Lemon', 'Condiments', 'pcs', '🍋', true),
('Almonds', 'Dry Fruits & Nuts', 'g', '🤎', true),
('Cashews', 'Dry Fruits & Nuts', 'g', '🪙', true),
('Peanuts', 'Dry Fruits & Nuts', 'g', '🥜', true),
('Raisins', 'Dry Fruits & Nuts', 'g', '🍇', true),
('Dates', 'Dry Fruits & Nuts', 'g', '🟫', true)
ON CONFLICT DO NOTHING;
