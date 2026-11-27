import { HighwayCorridor } from '../types/tolling';

export const INDIAN_HIGHWAY_CORRIDORS: HighwayCorridor[] = [
  {
    id: 'maduravoyal-bypass-60km',
    code: 'NH-48 / CBP / NH-45',
    name: 'Maduravoyal Bypass – NH-45 (Red Hills 60 km Corridor)',
    hindiName: 'मदुरवोयल बाईपास – चेन्नई 60 किमी कॉरिडोर',
    originLabel: 'Red Hills NH-16 Tollable Entry (0.00 km)',
    destinationLabel: 'Chengalpattu Virtual Toll Endpoint (60.00 km)',
    origin: { lat: 13.1865, lng: 80.1999 },
    destination: { lat: 12.692, lng: 79.994 },
    center: { lat: 12.95, lng: 80.11 },
    zoom: 11,
    tariffPerKmInr: 2.0,
    lengthKm: 60.0,
    hasTunnelSection: true,
    tunnelName: 'Tambaram Outer Underpass & Maduravoyal Cloverleaf',
    v2xCoveragePercent: 99.6,
    checkpoints: [
      {
        id: 'mv-entry',
        label: 'Red Hills NH-16 Bypass Entry (0.00 km)',
        position: { lat: 13.1865, lng: 80.1999 },
        kind: 'entry',
        gnssQuality: '1.8m RTK + NavIC L5 + Galileo',
        detail:
          'Physical Chennai Bypass (Puzhal–Maduravoyal–Perungalathur) spans ~32.6 km; linked with NH-16 Red Hills entry and NH-45 Chengalpattu extension as a verified 60.00 km demo corridor.',
      },
      {
        id: 'mv-cloverleaf',
        label: 'Maduravoyal Cloverleaf & Flyover Grade Separation (12.6 km)',
        position: { lat: 13.078, lng: 80.177 },
        kind: 'v2x',
        gnssQuality: 'Layer-Aware Topology Lock (Level 0 vs L1 Flyover)',
        detail:
          'Non-tollable parallel service roads sit 18 m laterally alongside the bypass; perpendicular L1 flyover traffic incurs ₹0.',
      },
      {
        id: 'mv-exit-42',
        label: 'Vandalur–Guduvanchery Early Exit Ramp (42.00 km)',
        position: { lat: 12.838, lng: 80.065 },
        kind: 'tunnel',
        gnssQuality: 'Exit Ramp + Heading + Connectivity State Gate',
        detail:
          'Exiting at Km 42 settles only the verified 42.00 km (₹84); downstream local & residential travel accrues ₹0.',
      },
      {
        id: 'mv-endpoint-60',
        label: 'Chengalpattu Virtual Toll Endpoint (60.00 km)',
        position: { lat: 12.692, lng: 79.994 },
        kind: 'exit',
        gnssQuality: 'Signed Toll Event + Idempotent Payment Settlement',
        detail:
          'Crossings close at 60.00 km (₹120 at ₹2/km); exiting onto post-toll service or residential streets adds zero toll.',
      },
    ],
  },
  {
    id: 'delhi-mumbai-ne4',
    code: 'NE-4 / NH-48',
    name: 'Delhi–Mumbai Expressway (Sohna–Dausa Sector)',
    hindiName: 'दिल्ली–मुंबई एक्सप्रेसवे',
    originLabel: 'Sohna Toll-Free Entry, Gurugram',
    destinationLabel: 'Dausa Interchange, Rajasthan',
    origin: { lat: 28.2487, lng: 77.0664 },
    destination: { lat: 26.8912, lng: 76.3347 },
    center: { lat: 27.57, lng: 76.7 },
    zoom: 8,
    tariffPerKmInr: 2.15,
    lengthKm: 212,
    hasTunnelSection: true,
    tunnelName: 'Aravalli Eco-Corridor Underpass',
    v2xCoveragePercent: 99.4,
    checkpoints: [
      {
        id: 'dm-entry',
        label: 'Sohna Virtual Geofence Entry',
        position: { lat: 28.2487, lng: 77.0664 },
        kind: 'entry',
        gnssQuality: '2.1m HDOP (GPS + NavIC + Galileo)',
        detail: 'Temporary anonymous session token minted locally inside OBU upon highway map-match.',
      },
      {
        id: 'dm-v2x',
        label: 'Alwar 5G V2X RSU Relay',
        position: { lat: 27.553, lng: 76.6346 },
        kind: 'v2x',
        gnssQuality: '1.9m Multi-Frequency Lock',
        detail: 'Camera-free roadside 5G V2X unit relays encrypted OBU heartbeats and OTA tariff updates.',
      },
      {
        id: 'dm-tunnel',
        label: 'Aravalli Eco-Tunnel IMU Zone',
        position: { lat: 27.214, lng: 76.482 },
        kind: 'tunnel',
        gnssQuality: 'IMU Dead-Reckoning Active',
        detail: 'GNSS signals occluded; OBU switches seamlessly to accelerometer + gyroscope distance tracking.',
      },
      {
        id: 'dm-exit',
        label: 'Dausa Virtual Settlement Exit',
        position: { lat: 26.8912, lng: 76.3347 },
        kind: 'exit',
        gnssQuality: '2.3m Open Sky Lock',
        detail: 'Only (Anonymous Token + Final Toll + Crypto Proof) sent over 5G V2X; path purged.',
      },
    ],
  },
  {
    id: 'mumbai-pune-expressway',
    code: 'NH-48 / MPEW',
    name: 'Mumbai–Pune Expressway (Sahyadri Tunnel Sector)',
    hindiName: 'मुंबई–पुणे एक्सप्रेसवे',
    originLabel: 'Kalamboli Interchange, Navi Mumbai',
    destinationLabel: 'Kiwale Exit, Pune',
    origin: { lat: 19.0338, lng: 73.1033 },
    destination: { lat: 18.6742, lng: 73.7385 },
    center: { lat: 18.83, lng: 73.42 },
    zoom: 10,
    tariffPerKmInr: 2.85,
    lengthKm: 94.5,
    hasTunnelSection: true,
    tunnelName: 'Khandala & Bhatan Ghat Tunnels',
    v2xCoveragePercent: 98.8,
    checkpoints: [
      {
        id: 'mp-entry',
        label: 'Kalamboli Pure-GNSS Entry',
        position: { lat: 19.0338, lng: 73.1033 },
        kind: 'entry',
        gnssQuality: '2.4m Multi-Constellation Lock',
        detail: 'Zero physical toll booths; OBU begins map-matched distance accumulation at entry.',
      },
      {
        id: 'mp-tunnel',
        label: 'Khandala Ghat Tunnel Dead-Reckoning',
        position: { lat: 18.7647, lng: 73.3761 },
        kind: 'tunnel',
        gnssQuality: 'GNSS Occluded · 5G PC5 Sidelink',
        detail: 'Inertial sensors sustain accurate distance measurement inside mountain tunnels while V2V sidelink maintains heartbeat.',
      },
      {
        id: 'mp-v2x',
        label: 'Lonavala V2X Sidelink Node',
        position: { lat: 18.7546, lng: 73.4062 },
        kind: 'v2x',
        gnssQuality: '2.0m NavIC L5 + GPS L1',
        detail: 'High-elevation 5G V2X RSU verifies encrypted health status with sub-10ms latency.',
      },
      {
        id: 'mp-exit',
        label: 'Kiwale Settlement Boundary',
        position: { lat: 18.6742, lng: 73.7385 },
        kind: 'exit',
        gnssQuality: '2.2m Open Sky Lock',
        detail: 'Distance finalized locally; encrypted settlement packet cleared against linked wallet.',
      },
    ],
  },
  {
    id: 'bengaluru-mysuru-nh275',
    code: 'NH-275',
    name: 'Bengaluru–Mysuru Access-Controlled Expressway',
    hindiName: 'बेंगलुरु–मैसूरु एक्सप्रेसवे',
    originLabel: 'Kengeri NICE Junction, Bengaluru',
    destinationLabel: 'Manipal Hospital Junction, Mysuru',
    origin: { lat: 12.9056, lng: 77.4822 },
    destination: { lat: 12.3396, lng: 76.6787 },
    center: { lat: 12.63, lng: 77.08 },
    zoom: 9,
    tariffPerKmInr: 1.95,
    lengthKm: 118,
    hasTunnelSection: false,
    v2xCoveragePercent: 99.1,
    checkpoints: [
      {
        id: 'bm-entry',
        label: 'Kengeri Highway Geofence',
        position: { lat: 12.9056, lng: 77.4822 },
        kind: 'entry',
        gnssQuality: '2.0m Multi-Constellation Lock',
        detail: 'Map-matching distinguishes elevated expressway from parallel toll-free service lanes.',
      },
      {
        id: 'bm-v2x',
        label: 'Ramanagara 5G V2X Corridor Hub',
        position: { lat: 12.7209, lng: 77.2799 },
        kind: 'v2x',
        gnssQuality: '1.8m Clear Sky Lock',
        detail: 'OTA tariff synchronization and continuous anonymized OBU heartbeat relay.',
      },
      {
        id: 'bm-exit',
        label: 'Mysuru Ring Road Exit',
        position: { lat: 12.3396, lng: 76.6787 },
        kind: 'exit',
        gnssQuality: '2.1m Open Sky Lock',
        detail: 'Immediate 5G V2X fee deduction; temporary session token purged after confirmation.',
      },
    ],
  },
  {
    id: 'yamuna-expressway',
    code: 'YEW',
    name: 'Yamuna Expressway (Greater Noida–Agra)',
    hindiName: 'यमुना एक्सप्रेसवे',
    originLabel: 'Zero Point, Greater Noida',
    destinationLabel: 'Kuberpur Interchange, Agra',
    origin: { lat: 28.4595, lng: 77.5218 },
    destination: { lat: 27.2152, lng: 78.0815 },
    center: { lat: 27.84, lng: 77.78 },
    zoom: 8,
    tariffPerKmInr: 2.35,
    lengthKm: 165.5,
    hasTunnelSection: false,
    v2xCoveragePercent: 99.6,
    checkpoints: [
      {
        id: 'ye-entry',
        label: 'Greater Noida Zero Point',
        position: { lat: 28.4595, lng: 77.5218 },
        kind: 'entry',
        gnssQuality: '1.9m Open Corridor Lock',
        detail: '6-lane concrete carriageway map-matched with >99.4% accuracy.',
      },
      {
        id: 'ye-v2x',
        label: 'Mathura 5G V2X Telemetry Node',
        position: { lat: 27.4924, lng: 77.6737 },
        kind: 'v2x',
        gnssQuality: '2.0m Multi-Constellation Lock',
        detail: 'V2V + V2I sidelink relay supports high-density expressway traffic.',
      },
      {
        id: 'ye-exit',
        label: 'Agra Kuberpur Exit',
        position: { lat: 27.2152, lng: 78.0815 },
        kind: 'exit',
        gnssQuality: '2.1m Open Sky Lock',
        detail: 'Zero-barrier exit settlement completed in <10ms over 5G V2X.',
      },
    ],
  },
];

export const EXPERT_3D_VISUALIZATION_PROMPT = `ULTRA-DETAILED EXPERT PROMPT (Pure GNSS + 5G V2X Electronic Toll Collection)

Create a highly photorealistic, cinematic, documentary-grade 3D animated film of a fully operational Pure GNSS + 5G V2X Electronic Toll Collection system in India. Quality level: 8K photorealism, Unreal Engine 5 Nanite + Lumen standard, similar to official system demonstration films from Kapsch, Siemens, or Qualcomm V2X showcases.

Critical Visual Rule:
No physical toll plazas, no roadside cameras, no overhead gantries, no RFID/FASTag readers, and no boom barriers anywhere in the entire animation.

Overall Environment & Style:
- Setting: Modern multi-lane Indian National Highway (Delhi-Mumbai Expressway / NH-48), with realistic Indian road markings, kilometer stones, reflective signboards in Hindi and English, median barriers, and natural vegetation.
- Lighting: Start in bright clear daylight, transition smoothly to golden hour, then to clean night scene with highway lights.
- Vehicles: Detailed Indian-spec SUVs, sedans, hatchbacks, and commercial trucks with authentic Indian number plates (white for private, yellow for commercial).

Sequence 1 – Ignition, OBU Activation & 5G V2X Session (0:00–0:25)
- Close-up of engine start button. Transparent cutaway reveals the sleek, matte-black, sealed On-Board Unit (OBU) mounted behind the rear-view mirror.
- OBU activates with cyan blue LED. Multi-constellation GNSS beams (GPS + NavIC + Galileo + GLONASS) lock onto the OBU antenna.
- Simultaneously, refined blue hexagonal 5G V2X waves establish a secure session.
- Holographic overlay: "OBU Self-Check Complete · Multi-Constellation Lock · 5G V2X Session Established · Temporary Anonymous Token Active".

Sequence 2 – Real-Time Highway Movement & Tunnel Dead-Reckoning (0:25–1:20)
- Smooth tracking shot following the vehicle at 90 km/h on the open highway.
- Upper layer: Live orbital satellite constellation with real-time 1–2s position fixes and glowing electric-blue map-matched road segment inside the OBU digital twin.
- Lower layer: Continuous 5G V2X communication ribbon plus occasional V2V sidelink arcs with nearby vehicles.
- Tunnel entry: Satellite beams fade and inertial sensors (accelerometer + gyroscope) take over with an orange dead-reckoning trajectory while 5G V2X sidelink stays active; GNSS reacquires smoothly upon exit.

Sequence 3 – Local Calculation & Privacy Vault (1:20–1:50)
- Dramatic cross-section inside the OBU hardware: raw location history remains locked inside a glowing crystalline vault.
- Map-matching and tariff calculation happen completely on-device.
- Only a compact encrypted packet ("Anonymous Token + Final Toll Amount + Cryptographic Proof") leaves via a protected green 5G V2X data stream.

Sequence 4 – Real-Time Anti-Tampering with 5G V2X Alerts (1:50–2:30)
- Scenario 1: Antenna covered/jammed → GNSS drops while IMU detects motion → red "Signal Tamper Alert".
- Scenario 2: Power cable cut → instant internal backup battery takeover → "Power Tamper Alert".
- Scenario 3: Physical casing forced open → irreversible red lock flag; vehicle registration & fitness renewal blocked.
- Sharp red high-priority 5G V2X alert pulses sent to central compliance dashboard (zero live location surveillance).

Sequence 5 – Large Scale Highway View (2:30–3:15)
- Wide aerial drone shot over hundreds of free-flowing vehicles on the expressway, each carrying subtle dual blue GNSS + 5G V2X links.
- Final title card: "Pure GNSS + 5G V2X | No Cameras | No FASTag | Maximum Privacy & Reliability".`;
