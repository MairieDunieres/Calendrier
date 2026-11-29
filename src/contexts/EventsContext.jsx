import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from './AuthContext';

const EventsContext = createContext();

export const EventsProvider = ({ children }) => {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const { role, isMember } = useAuth();

  const fetchEvents = useCallback(async () => {
    try {
      const { data, error: fetchError } = await supabase
        .from('events')
        .select('*')
        .order('start_time', { ascending: true });

      if (fetchError) throw fetchError;
      setEvents(data || []);
      setError(null);
    } catch (err) {
      console.error('Error fetching events:', err);
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    supabase
      .from('events')
      .select('*')
      .order('start_time', { ascending: true })
      .then(({ data, error: fetchError }) => {
        if (!active) return;
        if (fetchError) {
          console.error('Error fetching events:', fetchError);
          setError(fetchError);
        } else {
          setEvents(data || []);
          setError(null);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [role]);

  const addEvent = async (eventData) => {
    const rawList = Array.isArray(eventData) ? eventData : [eventData];
    const defaultRole = role === 'admin' ? 'admin' : role === 'council' ? 'council' : 'public';
    const defaultSource = defaultRole === 'public' ? 'public_submission' : 'manual';

    const payload = rawList.map((item) => ({
      ...item,
      created_by_role: item.created_by_role || defaultRole,
      source_type: item.source_type || defaultSource,
    }));

    if (isMember) {
      const { data, error: insertError } = await supabase
        .from('events')
        .insert(payload)
        .select();
      if (insertError) throw insertError;
      if (data && data.length > 0) {
        setEvents((prev) =>
          [...prev, ...data].sort((a, b) => new Date(a.start_time) - new Date(b.start_time))
        );
      }
      return data;
    } else {
      // Le public ne peut pas lire les événements en attente (pending)
      const { error: insertError } = await supabase.from('events').insert(payload);
      if (insertError) throw insertError;
      return null;
    }
  };

  const updateEvent = async (id, updates) => {
    const existing = events.find((e) => e.id === id);
    const finalUpdates = { ...updates };
    if (
      existing &&
      (existing.source_type === 'web_ai' || existing.source_type === 'gmail_ai') &&
      finalUpdates.ai_locked === undefined
    ) {
      finalUpdates.ai_locked = true;
    }

    const { data, error: updateError } = await supabase
      .from('events')
      .update(finalUpdates)
      .eq('id', id)
      .select();

    if (updateError) throw updateError;
    if (data && data.length > 0) {
      setEvents((prev) =>
        prev
          .map((e) => (e.id === id ? data[0] : e))
          .sort((a, b) => new Date(a.start_time) - new Date(b.start_time))
      );
    }
    return data;
  };

  const deleteEvent = async (id) => {
    const { error: deleteError } = await supabase.from('events').delete().eq('id', id);
    if (deleteError) throw deleteError;
    setEvents((prev) => prev.filter((e) => e.id !== id));
  };

  return (
    <EventsContext.Provider
      value={{
        events,
        loading,
        error,
        addEvent,
        updateEvent,
        deleteEvent,
        refetch: fetchEvents,
      }}
    >
      {children}
    </EventsContext.Provider>
  );
};

export const useEvents = () => {
  const context = useContext(EventsContext);
  if (!context) {
    throw new Error('useEvents must be used within an EventsProvider');
  }
  return context;
};
