// The Arena's amber-on-black look as workspace theme tokens. It fills the same
// token names as THEME_PALETTES (components/ui/theme-palette), so any page that
// paints from those tokens can switch to the Arena look without other changes.
// Colours come from the "Whiparc Arena" design canvas.
export const ARENA_PALETTE: Record<string, string> = {
  '--ground': '#0A0906',
  // Cards in the design are rgba(255,106,61,.05) over the screen colour.
  '--panel': '#160E09',
  '--elevated': '#1E110A',
  '--line': 'rgba(255,106,61,.25)',
  // The screen grid from the design: 28px lines.
  '--grid': 'rgba(255,106,61,.055)',
  '--ink': '#FFD4B0',
  '--ink2': '#C98A64',
  '--ink3': '#A3826E',
  '--accent-ink': '#FF8A63',
  '--accent': '#FF6A3D',
  '--accent-hover': '#FF8055',
  '--on-accent': '#0A0906',
  '--amber': '#F59E0B',
  '--success': '#22C55E',
  '--danger': '#EF4444',
  '--chip': 'rgba(255,106,61,.06)',
  '--k8s-ink': '#7DD3FC',
  '--target-ink': '#5EEAD4',
};
