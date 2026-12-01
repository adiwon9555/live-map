# Live Map: friend pins demo

A small React Native app that implements the **viewer-side rendering** from the design doc. Simulated friends move around a venue. Their pins glide smoothly, trails fade with age, and pins fade or turn grey as their positions get old. An on-screen counter shows that messages coming in and map updates going out are decoupled.

The server is replaced by `SimulatedSocket`, which implements the same `SocketClient` interface a real WebSocket client would.

## Run it

You need Node 20+, and Xcode (iOS) or Android Studio (Android).

```bash
cd live-map
npm run setup        # npm install, then `expo install --fix` to align versions with the Expo SDK
npm run ios          # or: npm run android
```

The first build takes a few minutes, because it generates and compiles the native projects. It does **not** run in Expo Go, because MapLibre is a native module.

There's no API key to set: map tiles come from OpenFreeMap, which is free and open.

```bash
npm test             # unit tests for the store, scheduler, ring buffer and codec (no device needed)
npm run typecheck
```

## What to try

| Action | What it shows |
|---|---|
| Watch the top card | **msgs in /s** vs **map updates /s**. Map updates never go above ~10/s, and drop to **0** when nobody moves |
| **Burst ×200** | 200 messages arrive at once, like a reconnect backlog. The map still gets ~10 updates that second |
| **Redraw per message: ON** | The naive approach: one map update per message, and pins jump instead of gliding. Compare the counter |
| **Friends 10 / 25 / 50 / 100** | Scale up. Zoom out to see pins group into numbered bubbles, and tap a bubble to zoom in |
| Tap a pin | Name, accuracy circle, "updated 12 s ago" or "Here since 10:42", and a low-battery badge |
| Wait | Some friends go silent and turn **stale** (faded), then **lost** (grey). Others stop and show as **still** |
| **Pause** | No messages, so no map updates. The JS thread stays idle |

Freshness thresholds are shortened for the demo (30 s and 90 s instead of 1 min and 5 min) so you can see every state. They're set in `src/config.ts`.

## How the code maps to the design doc

```
SimulatedSocket ─► codec ─► FriendsStore.apply() ─► RenderScheduler (≤10 Hz) ─► MapAdapter ─► MapLibre (native)
  (SocketClient)             plain TS, ring buffers    idle when still            sinks → leaf components
                                   └────────► LiveStats (≤1 Hz) ─► React overlay and friend card
```

| Doc section | File |
|---|---|
| §6 `SocketClient` interface | `src/adapters/socketClient.ts` |
| §6 `MapAdapter` interface | `src/adapters/mapAdapter.ts` |
| §7 messages and codec | `src/protocol/messages.ts`, `src/protocol/codec.ts` |
| §10 `store.apply()`: first sighting, late fix, glide or snap | `src/domain/friendsStore.ts` |
| §10 scheduler: ≤10 Hz pins, ≤1 Hz trails, idle when still | `src/domain/renderScheduler.ts` |
| §10 trail age buckets, accuracy filter, freshness styling | `src/domain/features.ts` |
| Ring buffer (200-point trail cap) | `src/domain/ringBuffer.ts` |
| Map layers (data-driven style JSON) | `src/map/layers.ts` |
| The only file that imports the map SDK | `src/map/LiveMapView.tsx` |
| Wiring (the composition root) | `src/app/createLiveMap.ts` |

### Design points to call out

- **React isn't in the hot path.** `MapScreen` and `LiveMapView` render once. Each map source is a small leaf component fed by a `LayerSink`, so a position update re-renders only that leaf, which passes new data to the native source. The overlay and the friend card update at most once a second.
- **Switching to a real server** means replacing `SimulatedSocket` in `createLiveMap.ts`. Every simulated message already goes through `encode` and `decode` as JSON text.
- **Switching to Mapbox** means rewriting `src/map/` (two files). The domain only knows the `MapAdapter` interface.
- **If profiling showed stutter,** a native animator would sit behind `MapAdapter`, as the doc describes in §12, without changing the store or the protocol.

## Project layout

```
App.tsx, index.ts, app.json      Expo entry and config (MapLibre config plugin)
src/config.ts                    every threshold in one place (remote config in production)
src/protocol/                    message types and codec
src/adapters/                    SocketClient and MapAdapter interfaces
src/domain/                      store, scheduler, ring buffer, geo maths, GeoJSON builders
src/sim/                         simulated server
src/map/                         MapLibre-specific view and layer styles
src/ui/                          screen, overlay, controls, friend card, stats
__tests__/                       node:test unit tests (run with tsx)
```
