/** Retain an existing call preference without allowing new selections when disabled. */
export function phoneCallPreferenceError(enabled: boolean | undefined, selected: unknown, previouslySelected = false) {
  return enabled === false && selected && !previouslySelected
    ? 'Phone-call updates are disabled for this shop. Choose email or an available text option.'
    : '';
}
