import { create } from 'zustand';
import { clampInputs, parseShockModel, predictStrata, type Inputs, type ShockModel, type StratumPrediction } from '../simulation/shockModel';

interface SimulationState {
  model: ShockModel | null; error: string | null; enabled: boolean; drawerOpen: boolean;
  inputs: Inputs | null; predictions: StratumPrediction[];
  load: () => Promise<void>; open: () => void; close: () => void; setEnabled: (enabled: boolean) => void; setInputs: (inputs: Inputs) => void;
}
export const useSimulationStore = create<SimulationState>((set, get) => ({
  model: null, error: null, enabled: false, drawerOpen: false, inputs: null, predictions: [],
  load: async () => {
    if (get().model) return;
    try {
      const response = await fetch('/data/shock_model.json');
      if (!response.ok) throw new Error(`Model HTTP ${response.status}`);
      const model = parseShockModel(await response.json());
      const inputs = clampInputs(model, model.baselines['2026']);
      set({ model, inputs, predictions: predictStrata(model, inputs), error: null });
    } catch (err) { set({ error: err instanceof Error ? err.message : String(err) }); }
  },
  open: () => { set({ drawerOpen: true, enabled: true }); void get().load(); },
  close: () => set({ drawerOpen: false }),
  setEnabled: (enabled) => set({ enabled }),
  setInputs: (values) => { const model = get().model; if (!model) return; const inputs = clampInputs(model, values); set({ inputs, enabled: true, predictions: predictStrata(model, inputs) }); },
}));
