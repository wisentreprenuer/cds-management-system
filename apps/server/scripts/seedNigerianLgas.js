import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { supabase } from '../src/config/supabase.js';

async function seedNigerianLgas() {
  try {
    const file = await readFile(new URL('../data/nigeria-all-lga.json', import.meta.url), 'utf8');

    const lgas = JSON.parse(file);

    if (!Array.isArray(lgas) || lgas.length !== 774) {
      throw new Error('Expected exactly 774 LGA records.');
    }

    // Retrieve all existing states.
    const { data: states, error: statesError } = await supabase.from('states').select('id, name');

    if (statesError) throw statesError;

    // Create a lookup map: state name -> state UUID.
    const stateMap = new Map(states.map((state) => [state.name, state.id]));

    // Convert dataset records into database records.
    const records = lgas.map((lga) => {
      const stateName = lga.parent.name.en;
      const stateId = stateMap.get(stateName);

      if (!stateId) {
        throw new Error(`Unknown state: ${stateName}`);
      }

      return {
        state_id: stateId,
        name: lga.name.en,
      };
    });

    // Insert in batches of 100.
    for (let i = 0; i < records.length; i += 100) {
      const batch = records.slice(i, i + 100);

      const { error } = await supabase.from('lgas').upsert(batch, {
        onConflict: 'state_id,name',
        ignoreDuplicates: true,
      });

      if (error) throw error;

      console.log(`Processed ${Math.min(i + 100, records.length)} / 774 LGAs`);
    }

    console.log('LGA seeding completed successfully.');
  } catch (error) {
    console.error('LGA seeding failed:', error.message);
    process.exitCode = 1;
  }
}

seedNigerianLgas();
