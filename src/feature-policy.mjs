// Hidden feature cards stay off the settings list. Seats and the chatroom are visible;
// their enable switches still default off until someone turns them on.
export const HIDDEN_FEATURES = Object.freeze({
  'gamebot-minecraft': 'gamebot-minecraftEnabled',
  'gamebot-civilization': 'gamebot-civilizationEnabled',
  immersive: 'immersiveEnabled',
})

export function withHiddenFeatureDefaults(value) {
  const out = { ...(value || {}) }
  for (const key of Object.values(HIDDEN_FEATURES)) {
    if (key && out[key] === undefined) out[key] = false
  }
  return out
}
