# ELI Capability Universe and Modular Roadmap

## Product direction
ELI is intended to be a voice-first, multimodal, tool-using personal assistant inspired by fictional assistants, but every capability must be grounded in a real device API, connected service, sensor, or explicitly labelled estimate. The goal is not a fixed menu: ELI should discover available tools, explain what each can do, request the right permission, execute approved workflows, verify outcomes, and report limitations.

## Non-negotiable engineering rules
- Preserve existing live camera analysis, ECHO/acoustic experiments, GPS, voice, connectivity, and existing workflows. New modules must not silently replace or disable them.
- Use capability adapters with a stable manifest: id, version, description, supported actions, required permissions, device/API requirements, risk class, foreground/background support, offline support, and verification method.
- Separate intent understanding, planning, permission/consent, execution, and outcome verification. Do not let the language model directly invoke arbitrary device APIs.
- Every sensor or recording action must have a visible state, clear purpose, start/stop controls, and an explanation of where data goes.
- Distinguish measured values, computed values, estimates, and unknowns. Include units, confidence, method, timestamp, and known error bounds where possible.
- Ask for confirmation before sending, sharing, purchasing, deleting, unlocking, changing account/security settings, or other consequential actions.
- Do not claim a capability is supported until the exact device/API path has been implemented and tested on the target device.
- Feature flags and regression tests must protect the existing camera and ECHO functionality.

## Capability families

### 1. Voice and conversation
- Persian natural-language commands, aliases, normalization, contextual follow-up, interruption, cancel/undo where possible.
- Wake phrase while app is open; investigate Android-supported foreground wake/voice services for background use without promising impossible always-on behavior.
- Speech-to-text, text-to-speech, language selection, noise handling, speaker output selection, conversation summaries.
- Voice-controlled navigation and operation of every ELI module, with touch alternatives.
- Clear listening/recording indicator and immediate stop command.

### 2. Vision and scene understanding
- Live camera description, object/text/sign recognition, OCR, document capture, barcode/QR reading, image comparison, visual search.
- User-selected object tracking, scene change detection, visual annotations, accessible descriptions.
- Estimate object dimensions only with a calibrated known reference; report uncertainty.
- Multi-frame inspection and user-approved capture history.
- No claims of seeing when the camera is off or no frame was actually received.

### 3. Distance, measurement, and spatial tools
- GPS distance between coordinates, route distance, bearing/heading, elevation where reliable data exists.
- Average, minimum, maximum, median, variance, and change over repeated measurements.
- Camera-based approximate size/distance only with known camera calibration, a known reference, depth sensor, or another documented method.
- ARCore/depth/LiDAR support only on compatible devices; fallback to labelled estimates or manual measurement.
- Ruler, angle/protractor, level/inclinometer, compass, area/perimeter, coordinate conversion, unit conversion.
- Acoustic time-of-flight experiments only as research-grade estimates with calibration and environmental error; never represent them as reliable through-wall/through-rock ranging without validated hardware.
- Measurement record: value, unit, method, reference, device, timestamp, uncertainty, and repeatability.

### 4. Maps, navigation, and location
- Current location only after permission; GPS accuracy and last-fix age shown.
- Nearby places, route alternatives, ETA, distance, direction, offline saved places/maps where licensing permits.
- Manual 2D plans, observed landmarks/exits/obstacles, evidence ledger, and future camera-assisted maps.
- Geofences and arrival/departure reminders with explicit setup.
- Emergency location sharing only after user confirmation, except user-configured emergency workflows supported by platform policy.

### 5. Device control and connectivity
- Wi-Fi status/scan where Android allows; Bluetooth discovery, paired-device status, approved pairing and connection flows.
- Media playback, volume, brightness, flashlight, screen/settings navigation, battery/device status, orientation and supported sensors.
- Camera, microphone, location and notification permissions with contextual explanation.
- Accessibility-driven UI workflows only after user enables the Android accessibility service; disclose limits and require confirmation for risky controls.
- Native Android modules for capabilities unavailable to a web page. Never imply web code can bypass Android permission boundaries.

### 6. Audio and acoustic tools
- Voice memo recording, pause/resume/stop, local file naming and playback.
- Foreground recording with persistent notification for supported background recording; test Android lifecycle and microphone restrictions.
- Sound level estimates only with calibrated microphone assumptions; sound event classification with confidence.
- ECHO pulse capture, signal diagnostics, repeatability and calibration logs; keep experimental claims clearly separated from validated measurement.

### 7. Productivity and personal workflow
- Reminders, alarms, timers, calendar events, tasks, notes, lists, routines and recurring workflows.
- Read user-authorized notifications and summarize them; draft replies but ask before sending.
- Contacts and calling flows using Android's supported intents and permissions.
- Document scanning, OCR, local search, file organization, export and backup.
- Contextual memory for user-approved non-secret preferences; review, correction, and deletion.

### 8. Web, knowledge, and connected services
- Search, source comparison, citations, price/weather/availability lookup, translation and summarization.
- App connectors for email, calendar, cloud files, maps and other services when explicitly connected.
- Read-only by default where possible; write actions require scoped permission and confirmation.
- Login and account access only through user-approved links and official authentication flows. Never ask ELI to bypass MFA or guess credentials.

### 9. Planning, automation, and adaptive problem solving
- Break goals into steps, identify prerequisites, estimate time/cost/effort, compare alternatives.
- Multi-step workflows with checkpoints, progress state, retry strategy, and recovery after failure.
- Rules and routines with visible triggers, scope, schedule, pause and delete controls.
- Situation model that combines user statements and authorized sensor evidence; track source, time, confidence, freshness and contradictions.
- Replan when new evidence arrives; ask one concise question when a critical fact is missing.

### 10. Safety, privacy, and reliability
- Emergency guidance, trusted-contact workflows, route-risk caveats and accessible step-by-step assistance.
- Encrypted credential handoff to Android credential facilities; never place secrets in ordinary app memory, logs or prompts.
- Local-first processing where practical, retention controls, export/delete controls, and clear network/data-use notices.
- Permission audit, capability health page, offline mode, error log without sensitive payloads, and recovery/rollback.
- No covert recording, surveillance, unauthorized account access, lock bypass, or silent sharing.

## Delivery sequence

### Foundation — first
1. Capability Registry v1: enumerate modules, versions, availability, permissions, risk, and health.
2. Persian Intent Router: normalize speech/text, map intents to declared actions, handle ambiguity and cancel.
3. Permission and Consent Broker: one consistent permission explanation and confirmation flow.
4. Execution Journal: requested → permission granted → attempted → result verified/failed, with timestamps.
5. Regression harness for live camera, ECHO, GPS, voice, map, Wi-Fi and Bluetooth.

### Practical daily tools
6. Native flashlight, timer/alarm/reminder, battery/device status, compass and sensor dashboard where Android APIs allow.
7. Audio recorder foreground service with visible notification and lifecycle-safe stop/recovery.
8. Distance/measurement toolkit: GPS distance, bearing, average measurements, ruler/angle/level with honest method labels.
9. Maps and route planning with offline/cache options and source-backed ETA.

### Perception and intelligence
10. Evidence ledger and situation planner.
11. OCR/barcode/document scanner and visual annotations.
12. Calibrated camera measurement and compatible-device depth/AR integrations.
13. Adaptive multi-step workflows with recovery, checkpoints and user-approved routines.

### Integrations and advanced modules
14. Scoped connectors for calendar, mail, files and supported apps.
15. User-approved notification triage and message drafting.
16. Extensible plugin SDK so future tools can be added without rewriting the assistant core.

## Acceptance and release gates
For each module, maintain a test matrix: browser vs Android native, Android version/device, permission denied/granted, offline/online, app foreground/background, stop/cancel behavior, failure recovery, privacy/data flow, and regression impact. A module is "implemented" only when source checks pass; "device verified" only after real target-device testing. No APK or public deployment until agreed modules pass the release gates and camera/ECHO regression checks.
