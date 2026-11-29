import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../contexts/AuthContext';
import { getOrCreateClientToken, savePublicName } from '../lib/calendarExport';

export function useAttendees() {
  const { isMember, role } = useAuth();
  const [publicCountsMap, setPublicCountsMap] = useState({});
  const [myPublicRsvpsMap, setMyPublicRsvpsMap] = useState({});
  const [rsvpReady, setRsvpReady] = useState(true);

  const clientToken = getOrCreateClientToken();

  const refreshPublicOverview = useCallback(async () => {
    try {
      const [{ data: countsData, error: countsErr }, { data: mineData, error: mineErr }] =
        await Promise.all([
          supabase.rpc('get_public_rsvp_counts'),
          supabase.rpc('get_my_public_rsvps', { p_client_token: clientToken }),
        ]);

      if (countsErr || mineErr) {
        setRsvpReady(false);
        return;
      }

      setRsvpReady(true);
      const counts = {};
      (countsData || []).forEach((row) => {
        counts[row.event_id] = Number(row.total_people) || 0;
      });
      setPublicCountsMap(counts);

      const mine = {};
      (mineData || []).forEach((row) => {
        mine[row.event_id] = row;
      });
      setMyPublicRsvpsMap(mine);
    } catch {
      setRsvpReady(false);
    }
  }, [clientToken]);

  useEffect(() => {
    let active = true;
    Promise.all([
      supabase.rpc('get_public_rsvp_counts'),
      supabase.rpc('get_my_public_rsvps', { p_client_token: clientToken }),
    ])
      .then(([{ data: countsData, error: countsErr }, { data: mineData, error: mineErr }]) => {
        if (!active) return;
        if (countsErr || mineErr) {
          setRsvpReady(false);
          return;
        }
        setRsvpReady(true);
        const counts = {};
        (countsData || []).forEach((row) => {
          counts[row.event_id] = Number(row.total_people) || 0;
        });
        setPublicCountsMap(counts);

        const mine = {};
        (mineData || []).forEach((row) => {
          mine[row.event_id] = row;
        });
        setMyPublicRsvpsMap(mine);
      })
      .catch(() => {
        if (active) setRsvpReady(false);
      });
    return () => {
      active = false;
    };
  }, [clientToken, role]);

  const submitPublicRsvp = async (eventId, displayName, guestsCount) => {
    const cleanName = displayName.trim();
    const { data, error } = await supabase.rpc('upsert_public_rsvp', {
      p_event_id: eventId,
      p_display_name: cleanName,
      p_guests_count: Number(guestsCount) || 1,
      p_client_token: clientToken,
    });
    if (error) throw error;

    savePublicName(cleanName);
    await refreshPublicOverview();
    return Array.isArray(data) ? data[0] : data;
  };

  const cancelPublicRsvp = async (eventId) => {
    const { error } = await supabase.rpc('delete_public_rsvp', {
      p_event_id: eventId,
      p_client_token: clientToken,
    });
    if (error) throw error;
    await refreshPublicOverview();
  };

  const fetchEventAttendees = useCallback(
    async (eventId) => {
      if (!isMember || !eventId) return [];
      const { data, error } = await supabase
        .from('event_attendees')
        .select('*')
        .eq('event_id', eventId)
        .order('created_at', { ascending: true });

      if (error) throw error;
      return data || [];
    },
    [isMember]
  );

  const upsertCouncilRsvp = async (eventId, displayName, status, comment = '') => {
    const cleanName = displayName.trim();
    if (!cleanName) throw new Error('Veuillez sélectionner ou saisir votre nom.');

    // Vérifier si une ligne existe déjà pour ce conseiller (case-insensitive)
    const { data: existingList, error: findErr } = await supabase
      .from('event_attendees')
      .select('id, display_name')
      .eq('event_id', eventId)
      .eq('attendee_type', 'council');

    if (findErr) throw findErr;

    const existing = (existingList || []).find(
      (row) => row.display_name.trim().toLowerCase() === cleanName.toLowerCase()
    );

    if (existing) {
      const { data, error } = await supabase
        .from('event_attendees')
        .update({
          display_name: cleanName,
          status,
          comment: comment.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select();
      if (error) throw error;
      return data?.[0];
    }

    const { data, error } = await supabase
      .from('event_attendees')
      .insert({
        event_id: eventId,
        attendee_type: 'council',
        display_name: cleanName,
        status,
        guests_count: 1,
        comment: comment.trim() || null,
        client_token: clientToken,
      })
      .select();

    if (error) throw error;
    return data?.[0];
  };

  const deleteCouncilRsvp = async (attendeeId) => {
    const { error } = await supabase
      .from('event_attendees')
      .delete()
      .eq('id', attendeeId);
    if (error) throw error;
  };

  const deleteAttendee = async (attendeeId) => {
    const { error } = await supabase
      .from('event_attendees')
      .delete()
      .eq('id', attendeeId);
    if (error) throw error;
    await refreshPublicOverview();
  };

  return {
    rsvpReady,
    publicCountsMap,
    myPublicRsvpsMap,
    refreshPublicOverview,
    submitPublicRsvp,
    cancelPublicRsvp,
    fetchEventAttendees,
    upsertCouncilRsvp,
    deleteCouncilRsvp,
    deleteAttendee,
  };
}
