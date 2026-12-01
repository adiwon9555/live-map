# Real-Time Location Sharing: Mobile Design (HLD + LLD)

*A React Native app that lets friends see each other's live location on a map during events like concerts, marathons and trips.*

- **Part A: HLD** covers what we're building, the big decisions, and how the system fits together.
- **Part B: LLD** covers how the mobile app is built: modules, data, messages, key flows and core logic.

**Terms used in this doc**

| Term | Meaning |
|---|---|
| Session | A group of friends sharing with each other for one event, for example "Coldplay crew, Sat night" |
| Sharer / Viewer | The phone sending its location / the phone looking at the map. Every phone can be both |
| Fix | One location reading from the phone: latitude, longitude, accuracy and time |
| HIGH / LOW / STATIONARY | The phone's power modes: precise and frequent / rough and occasional / GPS off because the user is still |
| Hz | Times per second. 10 Hz means 10 times a second |
| Cursor | A bookmark: the ID of the last update the app received, used to catch up after a disconnect |

---

# Part A: High-Level Design

## 1. Requirements

**1.1 What the brief asks for**
- Share my live location during an event.
- See my friends' live locations on a map.
- See a trail of each friend's recent movement. I've assumed the last 15 minutes.

**Supporting features I've assumed** (needed to make the above work, or to keep it safe)
- **Sessions:** a group with an end time, joined by an invite link. This decides who can see whom, and until when.
- **Start and stop sharing at any time.** Sharing also stops on its own when the session ends.
- **An age on each dot**, for example "3 min ago", so an old position isn't mistaken for a live one.
- **Leave, remove or block** members, for safety.

**Optional, not in the brief:** a friend list with distance and direction ("Priya · 350 m NE"). It uses the same data and helps screen-reader users. Dropping it changes nothing else in the design.

**1.2 Quality targets**

| Goal | Target |
|---|---|
| Feels live | A friend's move shows on my map within 3 s if their app is open, and within 15 s if it's in the background (95% of the time) |
| Light on battery | About 3–5% battery per hour of sharing |
| Smooth map | No stutter with 100 friends on the map, on a mid-range Android phone |
| Works on bad networks | After a network drop, the friend's current position shows within seconds of reconnecting, and their trail fills in |
| Safe | Sharing starts only when the user chooses, always has an end time (24 h at most), and stops with one tap |

**1.3 Not in v1:** sharing with no end time, location history older than 15 minutes, directions or navigation, and a web app.

**1.4 Assumptions and scale**

| Assumption | Number | Why it matters for the design |
|---|---|---|
| Friends in one session | Usually 5–20, designed for up to **100** | This is how many dots one phone must draw smoothly |
| People sharing at one big venue | About **50,000** at once, across thousands of sessions | This is the load the servers and the venue network must handle |
| How often a friend's location updates in HIGH | About once every **7 s** (walking ~1.4 m/s, sending every 10 m) | Sets how many messages a viewer receives |
| Messages a viewer receives with 100 friends in HIGH | 100 ÷ 7 s ≈ **15 a second**, more in bursts | That's more than our map limit of 10 updates a second. So the app must not redraw the map per message. Messages go into a store, and the map redraws on its own timer |
| Uploads at a big venue | All in HIGH: each phone sends one request every ~10 s, so 50,000 ÷ 10 ≈ **5,000 a second**. All in LOW: 50,000 ÷ 75 s ≈ **700 a second** | Each phone groups its own locations into one request instead of sending one per location, which saves its battery and reduces server load. LOW is the default, so most of the time the load is the lower number. On the server, many phones' locations are written to Redis together |
| Time spent in HIGH | About **10–20%** of sharing time, because people check the map in short bursts | This is how the battery target is met, and why we track time-in-HIGH after every release |
| Reconnects when a venue network comes back | 50,000 phones, each waiting a random 0–30 s, is under **2,000 a second** instead of 50,000 at once | Why reconnects use a random delay |

**Tech stack:** React Native (New Architecture), `@rnmapbox/maps` for the map, `react-native-background-geolocation` for location, MMKV for local storage, and FCM/APNs for push.

## 2. Key decisions

1. **Native code collects location, not JavaScript.** A native library handles GPS, motion detection, storing locations while offline, and uploading. It keeps working when the phone pauses our JavaScript in the background.
2. **Phones only use precise GPS when someone is watching.** If nobody has the map open, there's no reason to spend battery. When a friend opens the map, the server sends a silent push telling sharers to switch to precise mode.
3. **Each job uses the cheapest channel.** Sharers upload with simple HTTP requests. Viewers get live updates over a WebSocket while the map is open. Wake-ups use push. Sharers never keep a connection open in the background, because keeping it alive drains the battery.
4. **The map SDK draws all the dots and trails itself**, from a single data update. We don't create a React component per friend, so React never redraws because someone moved.
5. **Everything else is TypeScript behind clear interfaces.** It's easy to test, can be updated without an app-store release, and any part can be moved to native code later without touching the rest.

## 3. Architecture

```mermaid
flowchart LR
    S["📱 Sharer<br/>native location engine"] -- "1. upload locations" --> API["Upload API"]
    API -- "2. save + publish" --> R[("Redis<br/>last 15 min + who's watching")]
    R -- "3. send to viewers" --> GW["WebSocket gateway"]
    GW -- "4. live update" --> V["📱 Viewer<br/>map screen"]
    V -. "I'm watching" .-> GW
    GW -. "someone started watching" .-> PUSH["Push service<br/>FCM / APNs"]
    PUSH -. "silent push: go HIGH" .-> S
    API -. "reply: which mode to use" .-> S
```

**How to read it:**
- **Solid lines** carry location data: the sharer uploads, the server stores it and sends it on, and the viewer's map updates.
- **Dotted lines** are the battery-saving loop. When a friend opens the map, a silent push tells every sharer in the session to switch to HIGH. Each upload reply then says whether to stay in HIGH. About 2 minutes after the last viewer closes the map, the reply says to go back to LOW.

**One app, two roles.** Every phone can share and view at the same time, and the two paths don't depend on each other:

| Role | Runs when | Uses |
|---|---|---|
| Sharer | Whenever sharing is on, even in the background | Native location engine, Upload API, push |
| Viewer | Only while the map is on screen | WebSocket, store, scheduler, map |

A phone sitting in a pocket only runs the sharer path. The viewer path does no work until someone opens the map.

| Server component | What it does |
|---|---|
| Upload API | Checks the user is in the session, drops duplicate locations, and replies with the mode to use and whether the session has ended |
| Redis | Keeps the last 15 minutes of locations per session, passes new ones to the gateways, and tracks who is watching |
| WebSocket gateway | Sends viewers a starting picture and then live updates, and records who is watching. Keeps no data of its own, so any copy of it can serve any user |
| Push service | Sends "go HIGH" and "session ended" messages. Never sends locations |

## 4. Privacy, failures and rollout

**Privacy and security**
- Sharing belongs to one session and always has an end time. The server checks membership on every upload and every view. Leaving a session cuts off access immediately.
- Trails are deleted after 15 minutes, and all session data 24 hours after the session ends. Locations never go into logs or analytics.
- Invite links expire and only work for one session. Uploads are rate-limited. All traffic uses TLS, and login tokens are kept in the phone's secure storage (Keychain or Keystore).

**When things go wrong**

| Situation | What happens |
|---|---|
| Venue network goes down | Sharers keep recording locations on the phone. Viewers see each friend's last position with its age. On reconnect, the newest position is sent first, then the last 15 minutes to fill in the trail |
| A gateway server crashes | Viewers reconnect to another server and catch up from their bookmark (cursor). Nothing is lost |
| A push is delayed (can happen on iOS) | Sharers in LOW still upload every 60–90 s, so the wait is never longer than that |
| The sharer's app is killed | Friends see "last seen 10:42". The sharer gets a "Tap to resume sharing" notification |
| The phone's clock is wrong | Ages are worked out from the server's clock, not the phone's |

**Rollout and monitoring**
- **Time spent in HIGH is the key battery metric.** A bug that keeps phones in HIGH would drain batteries without crashing anything, so we alert if this number shifts after a release.
- All limits and intervals come from remote config, so they can be tuned without an app release. New versions roll out in stages (1%, 10%, 50%, 100%), and a kill switch can force every phone into LOW.
- Performance is tested on a low-end Android phone with 100 simulated friends.

---

# Part B: Low-Level Design (Mobile)

## 5. Module structure

```mermaid
flowchart TB
    subgraph UI["UI layer: React screens"]
        MapScreen["MapScreen"]
        FriendList["FriendListSheet"]
        ShareBanner["ShareBanner"]
    end
    subgraph Domain["Logic layer: plain TypeScript, no React"]
        Session["SessionController"]
        Store["FriendsStore"]
        Sched["RenderScheduler"]
        Policy["PowerPolicy"]
    end
    subgraph Platform["Adapters: wrap native code behind interfaces"]
        Loc["LocationEngine"]
        Sock["SocketClient"]
        MapA["MapAdapter"]
        Push["PushHandler"]
        KV["Persistence (MMKV)"]
    end

    MapScreen --> Sched
    FriendList --> Store
    Session --> Loc
    Session --> Sock
    Sock --> Store
    Store --> Sched --> MapA
    Push --> Session
    Policy --> Session
    Store --> KV
```

The app has three layers. **Screens** show things. **Logic** decides things. **Adapters** talk to the phone, the network and the map. Each layer only talks to the one below it.

**What each module does**

| Module | Layer | Runs in | Responsible for | Not responsible for |
|---|---|---|---|---|
| `MapScreen` | UI | 🟦 React Native | Showing the map, starting the scheduler when the screen opens and stopping it when it closes, handling taps | Friend positions (it never reads them directly) |
| `FriendListSheet` | UI | 🟦 React Native | The list of friends with distance and age, refreshed at most once a second | Live data |
| `ShareBanner` | UI | 🟦 React Native | "Sharing with 6 people · ends 1:00 AM" and the Stop button | Sharing logic, which it hands to `SessionController` |
| `SessionController` | Logic | 🟦 TypeScript | Starting and stopping sharing, the end time, permission state, and telling the engine which mode to use | GPS or network details |
| `FriendsStore` | Logic | 🟦 TypeScript | Each friend's latest position, trail, age, and where their dot is heading | Drawing |
| `RenderScheduler` | Logic | 🟦 TypeScript (can move to 🟧 native later, see §12) | Updating the map at most 10 times a second, moving dots smoothly, and doing nothing when nobody moves | Receiving data |
| `PowerPolicy` | Logic | 🟦 TypeScript | Choosing HIGH, LOW or STATIONARY from the current situation. A pure function with no side effects | Calling native code |
| `LocationEngine` | Adapter | 🟦 Thin TS wrapper → 🟧 **native** location library (iOS and Android) | Wrapping the native location library: GPS, motion, offline storage, background upload. The real work runs natively, even when JS is paused | Choosing the mode |
| `SocketClient` | Adapter | 🟦 TypeScript, using React Native's built-in WebSocket (🟧 native underneath) | The WebSocket connection: staying connected, reconnecting, catching up from the cursor, decoding messages | What the messages mean |
| `MapAdapter` | Adapter | 🟦 Thin TS wrapper → 🟧 **native** map SDK (Mapbox iOS and Android) | Sending new data to the map and telling us what area is on screen. All drawing happens natively | Which friends are where |
| `PushHandler` | Adapter | 🟦 TS handler → 🟧 **native** push (FCM on Android, APNs on iOS) | Receiving silent pushes ("go HIGH", "session ended") and passing them to `SessionController`. Native code wakes the app so the handler can run | Acting on them |
| `Persistence` | Adapter | 🟦 TS API → 🟧 **native** MMKV storage (called directly through JSI) | Saving to and reading from MMKV: current session, cursor, last-known positions | Business rules |

🟦 = written by us in React Native / TypeScript. 🟧 = native code, provided by a library or by React Native itself.

**In v1 we write no custom native code.** Every native part comes from a well-maintained library, and our TypeScript adapters wrap it. If we later need our own native code (a native animator, or the iOS lock-screen widget), it goes behind the same adapter interfaces, so nothing else changes.

**Two examples of the modules working together**

- *A friend's new position arrives:* `SocketClient` decodes it → `FriendsStore` saves where the dot should go → `RenderScheduler` wakes up, works out the in-between positions, and → `MapAdapter` sends one update to the map. No React screen redraws.
- *A "go HIGH" push arrives on the sharer's phone:* `PushHandler` → `SessionController` notes the new HIGH end time → `PowerPolicy` returns HIGH → `SessionController` tells `LocationEngine` to switch to HIGH.

Each module does one job, so each can be tested on its own with fake versions of its neighbours.

**The dependency rule:** screens depend on the logic layer, and the logic layer depends only on adapter *interfaces*, never on native code directly. So the logic can be tested without a phone, and an adapter can be replaced (for example with a native animator, or with MapLibre instead of Mapbox) without changing the logic.

```
src/
  features/      map/  session/  friends/        ← screens and components
  domain/        sessionController.ts  friendsStore.ts  renderScheduler.ts  powerPolicy.ts
  adapters/      locationEngine.ts  socketClient.ts  mapAdapter.ts  pushHandler.ts  persistence.ts
  protocol/      messages.ts  codec.ts
  config/        remoteConfig.ts                  ← every limit and interval, with safe defaults
```

## 6. Data and interfaces

**Main data types**

```ts
type Mode = 'OFF' | 'STATIONARY' | 'LOW' | 'HIGH';

// One location reading
type Fix = {
  lat: number; lng: number;
  acc: number;                 // accuracy, in metres
  ts: number;                  // phone's time. Only used to order one person's trail
  speed?: number; heading?: number;
  motion: 'still' | 'foot' | 'vehicle';
};

// What the viewer's app keeps for each friend
type FriendState = {
  userId: string;
  latest: Fix;                 // newest real position
  serverTs: number;            // when the server received it. Used for "3 min ago"
  drawn: LatLng;               // where the dot is on screen right now
  from: LatLng; target: LatLng;        // the dot glides from here to there
  animStart: number; animMs: number;   // when the glide started, and how long it takes
  trail: RingBuffer<Fix>;      // last 15 min, at most 200 points
  status: 'fresh' | 'stale' | 'lost' | 'stationary' | 'paused';
  badges: { lowBattery?: boolean; approximate?: boolean };
};
```

**Adapter interfaces** (the points where native code plugs in)

```ts
interface LocationEngine {
  start(sessionId: string, cfg: EngineConfig): Promise<void>;
  setMode(mode: Mode): void;
  stop(): Promise<void>;
  onEvent(cb: (e: EngineEvent) => void): Unsubscribe;   // new fix, motion change, permission change
}

interface SocketClient {
  subscribe(sessionId: string, cursor?: string): void;   // opens the connection if it isn't open yet
  unsubscribe(sessionId: string): void;                  // closes it 30 s after the last unsubscribe
  onMessage(cb: (m: ServerMessage) => void): Unsubscribe;
  onStateChange(cb: (s: 'connected' | 'reconnecting' | 'offline') => void): Unsubscribe;  // drives the "Reconnecting…" banner
}
// No generic send(): pings, re-subscribing after a reconnect, and cursors are handled inside SocketClient.
// Locations are uploaded over HTTP, not this socket.

interface MapAdapter {
  setFriends(fc: FeatureCollection): void;   // at most 10 times a second
  setTrails(fc: FeatureCollection): void;    // at most once a second
  setSelection(fc: FeatureCollection | null): void;
  visibleBounds(): Bounds;
}
```

**Saved on the phone (MMKV):** the current session, the cursor, friends' last-known positions (so the map shows something instantly on launch), and when sharing ends. Full trails are never saved.

## 7. API and messages

**Sharer upload (HTTP).** The native engine sends this, so it works even when JavaScript is paused.

```
POST /v1/sessions/{id}/locations
Body:     { fixes: Fix[] }                     // up to 100 at a time
Reply:    { mode: "HIGH" | "LOW", highUntil: 1764151320000, session: "active" | "ended" }
```

`highUntil` is when HIGH mode should end. The server keeps pushing it forward while someone is watching.

**Viewer messages (WebSocket)**

| Direction | Message | Contains | Sent when |
|---|---|---|---|
| App → server | `subscribe` | `sessionId`, `cursor` (optional) | The map opens, or the app reconnects |
| App → server | `ping` | | Every 25 s, to check the connection is alive |
| Server → app | `snapshot` | Every friend's latest position and trail, plus a cursor | First connect, or when the cursor is too old to catch up from |
| Server → app | `delta` | One friend's new position, its server time, badges, and a cursor | Each new location |
| Server → app | `status` | A friend's state: `stationary`, `paused` or `left` | When it changes |
| Server → app | `end` | `sessionId` | The session ended, or the user lost access |

**Silent push messages**

```json
{ "type": "boost", "sessionId": "abc", "highUntil": 1764151320000 }
{ "type": "end",   "sessionId": "abc" }
```

**Server storage, for reference**

| Key | What it holds |
|---|---|
| `session:{id}:stream` | The session's locations from the last 15 minutes, in order. Used for trails and for catching up after a disconnect |
| `session:{id}:watchers` | Who has the map open right now. Entries expire on their own if not refreshed |
| `session:{id}:latest` | Each friend's latest position, for building snapshots quickly |

## 8. Key flows

**8.1 Starting to share**

```mermaid
sequenceDiagram
    autonumber
    actor U as Priya
    participant App as SessionController
    participant OS as iOS / Android
    participant Eng as LocationEngine
    participant API as Upload API

    U->>App: taps "Share my location"
    App->>U: explains who will see it and until when
    App->>OS: asks for location permission
    OS-->>App: granted
    App->>Eng: start sharing in LOW mode
    Note over Eng: On Android this starts a foreground service<br/>with a notification and a Stop button
    Eng->>API: uploads first location
    API-->>Eng: stay in LOW, session active
    App->>U: shows "Sharing with 6 people · ends 1:00 AM"
```

**8.2 A viewer opens the map**

```mermaid
sequenceDiagram
    autonumber
    actor V as You
    participant Map as MapScreen + Store
    participant GW as Gateway
    participant P as Push
    participant S as Priya's phone

    V->>Map: opens the map
    Map->>Map: shows last-known dots straight away, faded
    Map->>GW: subscribe to the session
    GW-->>Map: snapshot of everyone
    GW->>P: someone is watching, wake the sharers
    P->>S: silent push, go HIGH
    S->>S: turns on precise GPS, gets a fix in a few seconds
    S->>GW: uploads it, via the Upload API and Redis
    GW-->>Map: Priya's new position
    Map->>V: her dot glides to where she really is, about 5 to 15 s after opening
```

**8.3 Reconnecting after a drop**

```mermaid
sequenceDiagram
    autonumber
    participant App as SocketClient
    participant GW as Any gateway server
    participant R as Redis

    Note over App: connection lost, or 2 pings unanswered
    App->>App: waits a random time, growing from 0.5 s up to 30 s
    App->>GW: subscribe, last update I got was 203
    GW->>R: anything after 203?
    alt 203 is within the last 15 min
        R-->>GW: updates 204 to 206
        GW-->>App: sends the missed updates
    else 203 is too old
        GW-->>App: sends a fresh snapshot instead
    end
```

The random wait stops thousands of phones from reconnecting at the same instant. If the phone switches network (Wi-Fi to mobile data), it reconnects straight away, without waiting.

## 9. Power modes

```mermaid
stateDiagram-v2
    direction LR
    [*] --> LOW: start sharing
    LOW --> HIGH: someone opens the map
    HIGH --> LOW: nobody watching for 2 min, or low battery
    LOW --> STATIONARY: not moving for ~3 min
    HIGH --> STATIONARY: not moving for ~3 min
    STATIONARY --> LOW: starts moving
```

| Mode | When | GPS | Sends a new location every | Uploads in the background |
|---|---|---|---|---|
| **HIGH** | Moving, and someone is watching | Most precise | 10 m on foot, 30 m in a vehicle | Every ~10 s, or after 5 locations. Immediately if the app is open |
| **LOW** | Moving, nobody watching, or battery below 20% | Rough, about 100 m | 50 m | Every **60–90 s** |
| **STATIONARY** | Not moving for about 3 min | Off. Movement or leaving the area wakes it up (on iOS without "Always" permission, see §11) | n/a | Only when the state changes |

```ts
// domain/powerPolicy.ts: a pure function, so it's easy to test. Limits come from remote config
export function decideMode(i: PolicyInputs, cfg: PolicyConfig): Mode {
  if (!i.sharing) return 'OFF';
  if (i.motion === 'still' && i.stillForMs >= cfg.stillAfterMs) return 'STATIONARY';
  if (i.osLowPower || i.userBatterySaver || i.batteryPct < cfg.lowBatteryPct) return 'LOW';
  return i.highUntil > i.now ? 'HIGH' : 'LOW';
}
```

- **What feeds it:** the location engine (moving or not, battery level), each upload reply (`highUntil`), and the "go HIGH" push (`highUntil`). Whenever one of these changes, we run `decideMode()` again, and only tell the engine if the mode actually changed.
- **Why upload every ~10 s instead of instantly:** after each send, the phone's mobile radio stays in a high-power state for several seconds. Sending every 2–3 s would keep it on all the time. Every ~10 s lets it rest in between.
- **Why push instead of keeping a connection open:** a background connection needs a small "still here" message every 30–60 s, which wakes the radio all evening. Push uses the connection the phone already keeps open for every app, so it costs almost nothing. The 60–90 s LOW upload is the backup if a push is late.
- **Low battery wins:** below 20%, the phone stays in LOW even if someone is watching. Friends see a low-battery badge, so the slower updates don't worry them.
- **When offline:** locations are saved on the phone. On reconnect, the **newest location is sent first**, so friends see where the person is now. Then locations from the **last 15 minutes** are sent in batches to fill in the trail. Anything older is thrown away, because it would never be shown. A cap of a few hundred saved locations protects against runaway storage.

## 10. Drawing the map

```mermaid
flowchart LR
    A["SocketClient<br/>messages arrive at any rate"] --> B["FriendsStore<br/>saves each update"]
    B -- "wake up" --> C["RenderScheduler<br/>runs only while the map is on screen"]
    C -- "at most 10 times a second,<br/>only while dots are moving" --> D["Friends on the map"]
    C -- "at most once a second" --> E["Trails on the map"]
    B -- "at most once a second" --> F["Friend list"]
```

**The main idea:** saving a message and redrawing the map are separate steps. Messages are saved as soon as they arrive, which is very cheap. The map is redrawn on its own timer, at most 10 times a second, and each redraw includes everything that changed since the last one. Three messages arriving together cause one redraw, not three. If nobody is moving, nothing is redrawn.

**Saving an update**

```ts
apply(u: Delta) {
  const f = this.friends.get(u.userId);
  if (!f) return this.add(u);                      // first time we see this friend: place the dot, no animation
  if (u.fix.ts <= f.latest.ts) {                   // an older location arriving late (offline backlog)
    f.trail.insertSorted(u.fix);                   // add it to the trail, but don't move the dot backwards
    this.trailsDirty = true;
    return;
  }
  const gap = u.fix.ts - f.latest.ts;
  f.trail.push(u.fix);
  f.latest = u.fix; f.serverTs = u.serverTs;
  f.from = f.drawn; f.target = u.fix; f.animStart = performance.now();
  // glide for up to 1 s, but jump straight there after a big move or a long silence
  f.animMs = distanceM(f.drawn, u.fix) > 500 || gap > 60_000 ? 0 : Math.min(gap, 1000);
  this.dirty.add(u.userId); this.trailsDirty = true;
  this.scheduler.wake();
}
```

**Redrawing the map**

```ts
private tick = () => {
  const now = performance.now();
  const bounds = this.map.visibleBounds();
  if (store.isAnimating(now) || store.dirty.size) {
    this.map.setFriends(buildFriendsFC(now, bounds));   // on-screen dots glide, off-screen dots jump
    store.dirty.clear();
  }
  if (store.trailsDirty && now - this.lastTrails >= 1000) {
    this.map.setTrails(buildTrailsFC());
    store.trailsDirty = false; this.lastTrails = now;
  }
  // keep going every 100 ms while there is work. Otherwise stop until the next message
  this.timer = store.isAnimating(now) || store.trailsDirty ? setTimeout(this.tick, 100) : undefined;
};
```

**How the glide works:** each redraw moves the dot a fraction of the way from its old spot to its new one. Halfway through the glide time, it's halfway there. At the end, it's at the new spot.

**Map layers (bottom to top)**

| Layer | Updated | Details |
|---|---|---|
| Trails | At most once a second | Each trail is split into 0–5, 5–10 and 10–15 minute pieces, so older parts look fainter. Very inaccurate points (worse than 50 m) are left out so trails don't zig-zag indoors |
| Friends | At most 10 times a second, only while moving | Drawn by the map SDK as one data layer: profile photos for friends, and a numbered bubble when many are close together. The "3 min ago" state is refreshed every 10 s |
| Selected friend | When tapped | Their accuracy circle and name, kept separate so tapping doesn't redraw everyone |
| You | By the map SDK | Your own blue dot never goes through our code |

**Dot ages** use the server's clock: *fresh* under 1 min, *stale* 1–5 min (faded, "3 min ago"), *lost* over 5 min (grey), and "Here since 10:42" if the person stopped moving.

**Memory:** 100 friends × 200 trail points × ~50 bytes is about 1 MB.

## 11. iOS and Android specifics

**iOS**
- Ask for **"While Using the App"** permission when the user taps Share, after a short screen explaining why. If location starts while the app is open, iOS keeps it running in the background and shows a blue indicator at the top of the screen. That covers most of an event.
- Ask for **"Always"** later, and only to restart sharing after the user has been still for a long time. **If they say no**, we don't turn GPS fully off when they're still. We keep the cheapest location setting running instead, so iOS doesn't pause the app. It uses slightly more battery, but sharing keeps working.
- **If Precise Location is off:** still share, but show friends an "approximate" badge and a wide circle, and offer to turn on precise location for this session only.
- **If permission is removed, or was "Allow Once":** friends see "location paused", and the sharer gets a prompt to resume. **If the user force-quits the app:** iOS won't restart it, so friends see "last seen".

**Android**
- Ask for precise and approximate location together. Share from a **foreground service** (a background task with a visible notification), started while the app is open. This only needs normal location permission, not background location permission, which avoids a strict Play Store review. Android 14+ also needs the `FOREGROUND_SERVICE_LOCATION` permission.
- The notification ("Sharing with Coldplay crew until 1:00 AM · **Stop**") needs notification permission on Android 13+. The Stop button works without opening the app.
- **If the phone's battery saver kills the service** (common on Xiaomi, Oppo and some Samsung phones): Android 11+ doesn't let it restart from the background without background permission. Friends see "last seen", and the sharer gets a **"Tap to resume sharing"** notification. We only ask users to exempt the app from battery saving if our data shows their phone brand has this problem.

**Both:** when a user joins a session at a venue, download the map for that area in advance, because venue networks often can't load map tiles.

## 12. Where native code is worth it

**My rule:** use native code when the work has to run while JavaScript is paused, happens many times a second for many objects, or needs a phone feature React Native doesn't expose well.

| Area | Choice | Why |
|---|---|---|
| Location, motion, offline storage, upload | Native library | Has to keep running in the background, and it's where most battery goes |
| Drawing friends, trails and groups | Native map SDK | Drawing 100 moving dots is per-frame work |
| Offline map download | Native map SDK | Already built in |
| Smooth dot movement | JavaScript first | 10 updates a second from JS should be fine for 100 friends. If testing on a cheap phone shows stutter, move it to a small native animator behind `MapAdapter` |
| Logic, messages, screens | TypeScript | Easy to test and to update without an app release |
| Lock-screen widget (v2) | Swift | iOS only allows these to be built in Swift |

## 13. Open questions

- **Very large sessions:** a marathon with thousands of runners in one session would need the server to group dots before sending them, and a different way of sending updates.
- **Location library:** buy a commercial library, or build our own thin native module. The second gives more control but means handling many more edge cases ourselves.
- **Map provider:** Mapbox (maps, design tools and support, charged per user) or MapLibre (free, but we bring our own map data). `MapAdapter` keeps this easy to switch later.
