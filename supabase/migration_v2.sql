-- ==============================================================================
-- Migration v2 NON-DESTRUCTIVE — Calendrier Unifié Dunières
-- Exécuter dans Supabase -> SQL Editor -> Run
-- Préserve 100 % des événements et paramètres existants.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. Fonctions utilitaires d'identification des rôles (Admin / Conseil)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.role() = 'authenticated'
     AND lower(coalesce(auth.jwt() ->> 'email', '')) = 'admin@admin.fr';
$$;

CREATE OR REPLACE FUNCTION public.is_council()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.role() = 'authenticated'
     AND lower(coalesce(auth.jwt() ->> 'email', '')) = 'conseil@dunieres.fr';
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

-- ------------------------------------------------------------------------------
-- 2. Enrichissement non-destructif de la table 'events'
-- ------------------------------------------------------------------------------
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS created_by_role TEXT NOT NULL DEFAULT 'admin';
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS external_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS source_name TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS price TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS attachment_url TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS attachment_type TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS all_day BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS allow_rsvp BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS ai_locked BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS ai_metadata JSONB DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS events_external_id_unique
  ON public.events (external_id)
  WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS events_start_time_idx
  ON public.events (start_time);

-- ------------------------------------------------------------------------------
-- 3. Table de liste noire IA (empêche la recréation d'événements supprimés)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_ignored_events (
  external_id TEXT PRIMARY KEY,
  title TEXT,
  ignored_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ai_ignored_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage ai_ignored_events" ON public.ai_ignored_events;
CREATE POLICY "Admins can manage ai_ignored_events" ON public.ai_ignored_events
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.record_ignored_ai_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.external_id IS NOT NULL THEN
    INSERT INTO public.ai_ignored_events (external_id, title)
    VALUES (OLD.external_id, OLD.title)
    ON CONFLICT (external_id) DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_record_ignored_ai_event ON public.events;
CREATE TRIGGER trg_record_ignored_ai_event
  AFTER DELETE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.record_ignored_ai_event();

-- ------------------------------------------------------------------------------
-- 4. Table des inscriptions / manifestations de présence ('event_attendees')
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_attendees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  attendee_type TEXT NOT NULL CHECK (attendee_type IN ('public', 'council')),
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'maybe', 'absent')),
  guests_count INT NOT NULL DEFAULT 1 CHECK (guests_count BETWEEN 1 AND 20),
  comment TEXT,
  client_token TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS event_attendees_public_unique
  ON public.event_attendees (event_id, client_token)
  WHERE attendee_type = 'public';

CREATE UNIQUE INDEX IF NOT EXISTS event_attendees_council_unique
  ON public.event_attendees (event_id, lower(display_name))
  WHERE attendee_type = 'council';

CREATE INDEX IF NOT EXISTS event_attendees_event_id_idx
  ON public.event_attendees (event_id);

ALTER TABLE public.event_attendees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view all attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Council can insert council attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Council can update council attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Council can delete council attendees" ON public.event_attendees;
DROP POLICY IF EXISTS "Admins can manage all attendees" ON public.event_attendees;

-- Conseil & Admin peuvent voir toutes les présences (public + élus)
CREATE POLICY "Members can view all attendees" ON public.event_attendees
  FOR SELECT USING (public.is_authenticated_member());

-- Le Conseil peut déclarer/modifier/retirer sa présence (attendee_type = 'council' uniquement)
CREATE POLICY "Council can insert council attendees" ON public.event_attendees
  FOR INSERT WITH CHECK (public.is_council() AND attendee_type = 'council');

CREATE POLICY "Council can update council attendees" ON public.event_attendees
  FOR UPDATE USING (public.is_council() AND attendee_type = 'council')
  WITH CHECK (public.is_council() AND attendee_type = 'council');

CREATE POLICY "Council can delete council attendees" ON public.event_attendees
  FOR DELETE USING (public.is_council() AND attendee_type = 'council');

-- L'Admin a tous les droits sur les inscriptions
CREATE POLICY "Admins can manage all attendees" ON public.event_attendees
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ------------------------------------------------------------------------------
-- 5. Fonctions RPC publiques (Option A RGPD : compteurs globaux + propre statut)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_rsvp_counts()
RETURNS TABLE (event_id UUID, total_people BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ea.event_id, COALESCE(SUM(ea.guests_count), 0)::BIGINT AS total_people
  FROM public.event_attendees ea
  INNER JOIN public.events e ON e.id = ea.event_id
  WHERE ea.attendee_type = 'public'
    AND ea.status = 'present'
    AND e.status = 'approved'
    AND e.is_private = false
  GROUP BY ea.event_id;
$$;

CREATE OR REPLACE FUNCTION public.get_my_public_rsvps(p_client_token TEXT)
RETURNS TABLE (
  id UUID,
  event_id UUID,
  display_name TEXT,
  guests_count INT,
  status TEXT,
  updated_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ea.id, ea.event_id, ea.display_name, ea.guests_count, ea.status, ea.updated_at
  FROM public.event_attendees ea
  WHERE ea.attendee_type = 'public'
    AND ea.client_token = p_client_token
    AND length(coalesce(p_client_token, '')) >= 8;
$$;

CREATE OR REPLACE FUNCTION public.upsert_public_rsvp(
  p_event_id UUID,
  p_display_name TEXT,
  p_guests_count INT,
  p_client_token TEXT
)
RETURNS TABLE (
  id UUID,
  event_id UUID,
  display_name TEXT,
  guests_count INT,
  status TEXT,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_event_ok BOOLEAN;
BEGIN
  v_name := trim(coalesce(p_display_name, ''));
  IF length(v_name) < 2 OR length(v_name) > 60 THEN
    RAISE EXCEPTION 'Le prénom doit contenir entre 2 et 60 caractères.';
  END IF;

  IF p_guests_count IS NULL OR p_guests_count < 1 OR p_guests_count > 10 THEN
    RAISE EXCEPTION 'Le nombre de personnes doit être compris entre 1 et 10.';
  END IF;

  IF length(coalesce(p_client_token, '')) < 8 THEN
    RAISE EXCEPTION 'Jeton appareil invalide.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.events e
    WHERE e.id = p_event_id
      AND e.status = 'approved'
      AND e.is_private = false
      AND e.allow_rsvp = true
  ) INTO v_event_ok;

  IF NOT v_event_ok THEN
    RAISE EXCEPTION 'Les inscriptions ne sont pas ouvertes pour cet événement.';
  END IF;

  RETURN QUERY
  INSERT INTO public.event_attendees (
    event_id, attendee_type, display_name, status, guests_count, client_token, updated_at
  )
  VALUES (
    p_event_id, 'public', v_name, 'present', p_guests_count, p_client_token, NOW()
  )
  ON CONFLICT (event_id, client_token) WHERE (attendee_type = 'public')
  DO UPDATE SET
    display_name = EXCLUDED.display_name,
    guests_count = EXCLUDED.guests_count,
    status = 'present',
    updated_at = NOW()
  RETURNING
    event_attendees.id,
    event_attendees.event_id,
    event_attendees.display_name,
    event_attendees.guests_count,
    event_attendees.status,
    event_attendees.updated_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_public_rsvp(
  p_event_id UUID,
  p_client_token TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INT;
BEGIN
  IF length(coalesce(p_client_token, '')) < 8 THEN
    RETURN false;
  END IF;

  DELETE FROM public.event_attendees
  WHERE event_id = p_event_id
    AND attendee_type = 'public'
    AND client_token = p_client_token;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted > 0;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_rsvp_counts() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_public_rsvps(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_public_rsvp(UUID, TEXT, INT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_public_rsvp(UUID, TEXT) TO anon, authenticated;

-- ------------------------------------------------------------------------------
-- 6. Politiques RLS de 'events' (3 niveaux : Public / Conseil / Admin)
-- ------------------------------------------------------------------------------
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view approved public events" ON public.events;
DROP POLICY IF EXISTS "Public can insert pending events" ON public.events;
DROP POLICY IF EXISTS "Public can submit pending public events" ON public.events;
DROP POLICY IF EXISTS "Admins can view all events" ON public.events;
DROP POLICY IF EXISTS "Admins can insert events" ON public.events;
DROP POLICY IF EXISTS "Admins can update events" ON public.events;
DROP POLICY IF EXISTS "Admins can delete events" ON public.events;
DROP POLICY IF EXISTS "Council can view approved events" ON public.events;
DROP POLICY IF EXISTS "Council can insert approved events" ON public.events;
DROP POLICY IF EXISTS "Council can update council events" ON public.events;
DROP POLICY IF EXISTS "Admin full access on events" ON public.events;

-- Tout public : lit uniquement approuvés + non privés
CREATE POLICY "Public can view approved public events" ON public.events
  FOR SELECT USING (status = 'approved' AND is_private = false);

-- Tout public : peut proposer un événement (forcé pending, public, created_by_role = 'public')
CREATE POLICY "Public can submit pending public events" ON public.events
  FOR INSERT WITH CHECK (
    status = 'pending'
    AND is_private = false
    AND created_by_role = 'public'
  );

-- Conseil Municipal : lit tous les événements approuvés (publics + privés)
CREATE POLICY "Council can view approved events" ON public.events
  FOR SELECT USING (public.is_council() AND status = 'approved');

-- Conseil Municipal : crée des événements (publics ou internes) publiés immédiatement
CREATE POLICY "Council can insert approved events" ON public.events
  FOR INSERT WITH CHECK (
    public.is_council()
    AND status = 'approved'
    AND created_by_role = 'council'
  );

-- Conseil Municipal : peut modifier uniquement les événements créés par le conseil (pas de suppression)
CREATE POLICY "Council can update council events" ON public.events
  FOR UPDATE USING (public.is_council() AND created_by_role = 'council')
  WITH CHECK (
    public.is_council()
    AND created_by_role = 'council'
    AND status = 'approved'
  );

-- Admin : accès total (voir pending/privé/public, créer, modifier, valider, supprimer)
CREATE POLICY "Admin full access on events" ON public.events
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ------------------------------------------------------------------------------
-- 7. Paramètres ('settings') : Lieux + Liste des élus du Conseil Municipal
-- ------------------------------------------------------------------------------
INSERT INTO public.settings (key, value)
VALUES
  ('locations', '[]'::jsonb),
  ('council_members', '[]'::jsonb)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read settings" ON public.settings;
DROP POLICY IF EXISTS "Admins can manage settings" ON public.settings;
DROP POLICY IF EXISTS "Public can read locations setting" ON public.settings;
DROP POLICY IF EXISTS "Members can read council_members setting" ON public.settings;

CREATE POLICY "Public can read locations setting" ON public.settings
  FOR SELECT USING (key = 'locations');

CREATE POLICY "Members can read council_members setting" ON public.settings
  FOR SELECT USING (key = 'council_members' AND public.is_authenticated_member());

CREATE POLICY "Admins can manage settings" ON public.settings
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());
