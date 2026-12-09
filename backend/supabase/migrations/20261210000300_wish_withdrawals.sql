-- =====================================================================
-- FLOVA Phase 1: Good week / lean week — Slow-week money withdrawals
-- Adds public.wish_withdrawals (RLS) and atomic RPC
-- public.withdraw_from_wish_goal(p_goal, p_amount, p_note).
-- Updates sync_wish_contribution() so future contributions net out withdrawals.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.wish_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id uuid NOT NULL REFERENCES public.wish_goals(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000.00),
  withdrawn_at timestamptz NOT NULL DEFAULT now(),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 200)
);

CREATE INDEX IF NOT EXISTS wish_withdrawals_goal_id_idx ON public.wish_withdrawals(goal_id);
CREATE INDEX IF NOT EXISTS wish_withdrawals_user_id_idx ON public.wish_withdrawals(user_id);

ALTER TABLE public.wish_withdrawals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own wish withdrawals" ON public.wish_withdrawals;
CREATE POLICY "Users can select own wish withdrawals"
  ON public.wish_withdrawals
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own wish withdrawals" ON public.wish_withdrawals;
CREATE POLICY "Users can insert own wish withdrawals"
  ON public.wish_withdrawals
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.wish_goals
       WHERE wish_goals.id = wish_withdrawals.goal_id
         AND wish_goals.user_id = auth.uid()
    )
  );

REVOKE ALL ON public.wish_withdrawals FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.wish_withdrawals TO authenticated;

-- Keep wish_goals.saved_amount net of withdrawals whenever contributions change.
CREATE OR REPLACE FUNCTION public.sync_wish_contribution()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_goal_id uuid;
  v_target numeric(12,2);
  v_saved numeric(12,2);
  v_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_goal_id := OLD.goal_id;
  ELSE
    v_goal_id := NEW.goal_id;
  END IF;

  SELECT target_amount, status
    INTO v_target, v_status
    FROM public.wish_goals
   WHERE id = v_goal_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT GREATEST(
    0.00,
    COALESCE((SELECT SUM(amount) FROM public.wish_contributions WHERE goal_id = v_goal_id), 0.00)
    - COALESCE((SELECT SUM(amount) FROM public.wish_withdrawals WHERE goal_id = v_goal_id), 0.00)
  ) INTO v_saved;

  IF v_saved >= v_target AND v_status = 'active' THEN
    v_status := 'completed';
  ELSIF v_saved < v_target AND v_status = 'completed' THEN
    v_status := 'active';
  END IF;

  UPDATE public.wish_goals
     SET saved_amount = v_saved,
         status = v_status,
         updated_at = now()
   WHERE id = v_goal_id;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_from_wish_goal(
  p_goal uuid,
  p_amount numeric,
  p_note text DEFAULT NULL
)
RETURNS public.wish_withdrawals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_goal_user uuid;
  v_saved numeric(12,2);
  v_target numeric(12,2);
  v_status text;
  v_new_saved numeric(12,2);
  v_row public.wish_withdrawals;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000.00 THEN
    RAISE EXCEPTION 'Withdrawal amount must be > 0 and <= 1000000';
  END IF;

  IF p_note IS NOT NULL AND char_length(p_note) > 200 THEN
    RAISE EXCEPTION 'Withdrawal note must be <= 200 characters';
  END IF;

  SELECT user_id, saved_amount, target_amount, status
    INTO v_goal_user, v_saved, v_target, v_status
    FROM public.wish_goals
   WHERE id = p_goal
     FOR UPDATE;

  IF NOT FOUND OR v_goal_user <> v_uid THEN
    RAISE EXCEPTION 'Savings goal not found';
  END IF;

  IF p_amount > v_saved THEN
    RAISE EXCEPTION 'Insufficient saved amount in goal';
  END IF;

  INSERT INTO public.wish_withdrawals (goal_id, user_id, amount, notes)
  VALUES (p_goal, v_uid, p_amount, p_note)
  RETURNING * INTO v_row;

  v_new_saved := v_saved - p_amount;
  IF v_new_saved < v_target AND v_status = 'completed' THEN
    v_status := 'active';
  END IF;

  UPDATE public.wish_goals
     SET saved_amount = v_new_saved,
         status = v_status,
         updated_at = now()
   WHERE id = p_goal;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.withdraw_from_wish_goal(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_from_wish_goal(uuid, numeric, text) TO authenticated;
