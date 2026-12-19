-- ==============================================================================
-- RLS Hardening & Performance v2 — Calendrier Unifié Dunières
-- 1. Remplace auth.role() (déprécié) par (select auth.uid()) IS NOT NULL
-- 2. Restreint EXECUTE sur les fonctions trigger / helpers
-- 3. Remplace les politiques permissives multiples par des politiques non-recouvrantes TO anon / TO authenticated
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (select auth.uid()) IS NOT NULL
     AND lower(coalesce((select auth.jwt()) ->> 'email', '')) = 'admin@admin.fr';
$$;

CREATE OR REPLACE FUNCTION public.is_council()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (select auth.uid()) IS NOT NULL
     AND lower(coalesce((select auth.jwt()) ->> 'email', '')) = 'conseil@dunieres.fr';
$$;

CREATE OR REPLACE FUNCTION public.is_authenticated_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin() OR public.is_council();
$$;

-- Révocation des droits EXECUTE superflus sur les fonctions internes / trigger
REVOKE EXECUTE ON FUNCTION public.record_ignored_ai_event() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_council() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_authenticated_member() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_council() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_authenticated_member() TO authenticated;

-- ------------------------------------------------------------------------------
-- ai_ignored_events
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins can manage ai_ignored_events" ON public.ai_ignored_events;
CREATE POLICY "Admins can manage ai_ignored_events" ON public.ai_ignored_events
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ------------------------------------------------------------------------------
-- event_attendees (politiques distinctes par action, sans recouvrement)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Members can view all attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Council can insert council attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Council can update council attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Council can delete council attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Admins can manage all attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Members can insert attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Members can update attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Members can delete attendees" ON public.event_attendees;

CREATE POLICY "Members can view all attendees" ON public.event_attendees
  FOR SELECT TO authenticated
  USING (public.is_authenticated_member());

CREATE POLICY "Members can insert attendees" ON public.event_attendees
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR (public.is_council() AND attendee_type = 'council'));

CREATE POLICY "Members can update attendees" ON public.event_attendees
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR (public.is_council() AND attendee_type = 'council'))
  WITH CHECK (public.is_admin() OR (public.is_council() AND attendee_type = 'council'));

CREATE POLICY "Members can delete attendees" ON public.event_attendees
  FOR DELETE TO authenticated
  USING (public.is_admin() OR (public.is_council() AND attendee_type = 'council'));

-- ------------------------------------------------------------------------------
-- events (politiques séparées TO anon / TO authenticated sans recouvrement)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view approved public events" ON public.events;
DROP POLICY IF EXISTS "Public can submit pending public events" ON public.events;
DROP POLICY IF EXISTS "Council can view approved events" ON public.events;
DROP POLICY IF EXISTS "Council can insert approved events" ON public.events;
DROP POLICY IF EXISTS "Council can update council events" ON public.events;
DROP POLICY IF EXISTS "Admin full access on events" ON public.events;
DROP POLICY IF EXISTS "Anon can view approved public events" ON public.events;
DROP POLICY IF EXISTS "Anon can submit pending public events" ON public.events;
DROP POLICY IF EXISTS "Authenticated can view events" ON public.events;
DROP POLICY IF EXISTS "Authenticated can insert events" ON public.events;
DROP POLICY IF EXISTS "Authenticated can update events" ON public.events;
DROP POLICY IF EXISTS "Admins can delete events" ON public.events;

CREATE POLICY "Anon can view approved public events" ON public.events
  FOR SELECT TO anon
  USING (status = 'approved' AND is_private = false);

CREATE POLICY "Anon can submit pending public events" ON public.events
  FOR INSERT TO anon
  WITH CHECK (
    status = 'pending'
    AND is_private = false
    AND created_by_role = 'public'
  );

CREATE POLICY "Authenticated can view events" ON public.events
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_council() AND status = 'approved')
    OR (status = 'approved' AND is_private = false)
  );

CREATE POLICY "Authenticated can insert events" ON public.events
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (public.is_council() AND status = 'approved' AND created_by_role = 'council')
    OR (status = 'pending' AND is_private = false AND created_by_role = 'public')
  );

CREATE POLICY "Authenticated can update events" ON public.events
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR (public.is_council() AND created_by_role = 'council'))
  WITH CHECK (
    public.is_admin()
    OR (public.is_council() AND created_by_role = 'council' AND status = 'approved')
  );

CREATE POLICY "Admins can delete events" ON public.events
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- settings (politiques séparées TO anon / TO authenticated sans recouvrement)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can read locations setting" ON public.settings;
DROP POLICY IF EXISTS "Members can read council_members setting" ON public.settings;
DROP POLICY IF EXISTS "Admins can manage settings" ON public.settings;
DROP POLICY IF EXISTS "Anon can read locations setting" ON public.settings;
DROP POLICY IF EXISTS "Authenticated can read settings" ON public.settings;
DROP POLICY IF EXISTS "Admins can insert settings" ON public.settings;
DROP POLICY IF EXISTS "Admins can update settings" ON public.settings;
DROP POLICY IF EXISTS "Admins can delete settings" ON public.settings;

CREATE POLICY "Anon can read locations setting" ON public.settings
  FOR SELECT TO anon
  USING (key = 'locations');

CREATE POLICY "Authenticated can read settings" ON public.settings
  FOR SELECT TO authenticated
  USING (
    key = 'locations'
    OR (key = 'council_members' AND public.is_authenticated_member())
    OR public.is_admin()
  );

CREATE POLICY "Admins can insert settings" ON public.settings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update settings" ON public.settings
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete settings" ON public.settings
  FOR DELETE TO authenticated
  USING (public.is_admin());
