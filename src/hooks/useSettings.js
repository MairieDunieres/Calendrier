import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../contexts/AuthContext';

export const useSettings = () => {
  const [locations, setLocations] = useState([]);
  const [councilMembers, setCouncilMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const { isMember } = useAuth();

  const fetchSettings = useCallback(async () => {
    try {
      const { data: locData, error: locErr } = await supabase
        .from('settings')
        .select('value')
        .eq('key', 'locations')
        .single();

      if (locErr && locErr.code !== 'PGRST116') {
        console.warn('Locations settings fetch warning:', locErr.message);
      }
      setLocations(Array.isArray(locData?.value) ? locData.value : []);

      if (isMember) {
        const { data: memData, error: memErr } = await supabase
          .from('settings')
          .select('value')
          .eq('key', 'council_members')
          .single();

        if (memErr && memErr.code !== 'PGRST116') {
          console.warn('Council members fetch warning:', memErr.message);
        }
        setCouncilMembers(Array.isArray(memData?.value) ? memData.value : []);
      } else {
        setCouncilMembers([]);
      }
    } catch (err) {
      console.error('Error loading settings:', err);
    } finally {
      setLoading(false);
    }
  }, [isMember]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { data: locData } = await supabase
          .from('settings')
          .select('value')
          .eq('key', 'locations')
          .single();
        if (!active) return;
        setLocations(Array.isArray(locData?.value) ? locData.value : []);

        if (isMember) {
          const { data: memData } = await supabase
            .from('settings')
            .select('value')
            .eq('key', 'council_members')
            .single();
          if (!active) return;
          setCouncilMembers(Array.isArray(memData?.value) ? memData.value : []);
        } else {
          setCouncilMembers([]);
        }
      } catch (err) {
        console.error('Error loading settings:', err);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [isMember]);

  const updateLocations = async (newLocations) => {
    const { error } = await supabase
      .from('settings')
      .upsert({ key: 'locations', value: newLocations });
    if (error) throw error;
    setLocations(newLocations);
  };

  const updateCouncilMembers = async (newMembers) => {
    const { error } = await supabase
      .from('settings')
      .upsert({ key: 'council_members', value: newMembers });
    if (error) throw error;
    setCouncilMembers(newMembers);
  };

  return {
    locations,
    councilMembers,
    updateLocations,
    updateCouncilMembers,
    loading,
    refetch: fetchSettings,
  };
};
