import { supabase } from '../config/supabase.js';

export async function getStates() {
  const { data, error } = await supabase.from('states').select('id, name').order('name');

  if (error) {
    throw error;
  }

  return data;
}

export async function getLgasByState(stateId) {
  const { data, error } = await supabase
    .from('lgas')
    .select('id, name, state_id')
    .eq('state_id', stateId)
    .order('name');

  if (error) {
    throw error;
  }

  return data;
}

export async function getGroupsByLga(lgaId) {
  const { data, error } = await supabase
    .from('cds_groups')
    .select('id, name, description, lga_id')
    .eq('lga_id', lgaId)
    .order('name');

  if (error) {
    throw error;
  }

  return data;
}
