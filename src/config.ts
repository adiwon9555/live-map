// Every threshold in one place. In production these come from remote config (doc §4).

export const config = {
  venue: { lat: 12.9788, lng: 77.5996 }, // M. Chinnaswamy Stadium, Bengaluru
  venueRadiusM: 450,

  // Rendering (doc §10)
  friendsTickMs: 100, // ≤ 10 Hz while something moves
  trailsTickMs: 1000, // ≤ 1 Hz
  freshnessTickMs: 5000, // doc says 10 s; shorter here so the demo reacts faster
  maxGlideMs: 1000,
  snapDistanceM: 500,
  snapGapMs: 60_000,

  // Trails
  trailCapacity: 200,
  trailWindowMs: 15 * 60_000,
  trailBucketsMs: [5 * 60_000, 10 * 60_000, 15 * 60_000],
  trailMaxAccuracyM: 50,

  // Freshness. Production values are 60 s / 5 min; compressed so the demo shows all states.
  freshMs: 30_000,
  lostMs: 90_000,

  // Simulator
  sim: {
    sendEveryMinMs: 3000,
    sendEveryMaxMs: 10_000,
    walkSpeedMps: 1.4,
    speedUp: 3, // move 3× faster than real walking so motion is easy to see
    chanceStop: 0.04, // per update
    chanceGoSilent: 0.015, // per update
    chanceLateFix: 0.05, // per update
    silentMinMs: 40_000,
    silentMaxMs: 150_000,
    historyMs: 12 * 60_000, // pre-generated trail so the map isn't empty at launch
  },
} as const;

export type Config = typeof config;
