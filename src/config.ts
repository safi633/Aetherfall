/** Tunable game values. */
export const CONFIG = {
  /** Length of one full day and night cycle, in real minutes. */
  dayMinutes: 15,
  /** Time of day a new game starts at: 0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset. */
  startTime: 0.34,
  /** Where "rest until morning / night" skips to. */
  morning: 0.28,
  night: 0.86,
  /** Doors open when the player is closer than this (metres). */
  doorRange: 3,
  dragonHp: 320,
  /** Health lost per second. */
  lavaDps: 16,
  freezeDps: 4,
};
