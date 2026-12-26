# ELI Adaptive Intelligence and Situation-Solving Specification

## Product goal
ELI should act as a proactive, context-aware assistant that helps the user understand situations, plan, compare options, and work through obstacles. It must not merely wait for button presses or return generic chat responses. It should explain what it observed, what it inferred, how confident it is, and what it cannot verify.

## Core behavior
1. **Observe with permission**: Use only user-authorized camera, microphone, location, device sensors, files, and app integrations. Clearly show when sensing is active and provide immediate pause/stop controls.
2. **Build a situation model**: Identify relevant objects, signs, doors, exits, obstacles, landmarks, hazards, and task constraints. Separate direct observations from guesses. Never present an uncertain visual inference as fact.
3. **Generate options**: Offer more than one practical plan when possible. For each option, describe steps, prerequisites, risks, estimated effort, confidence, and what new information would change the recommendation.
4. **Create useful maps**: Produce annotated 2D plans or 3D scene sketches from observed/known geometry, label uncertain areas, and distinguish measured positions from estimates. Do not invent a verified route or claim structural safety from a camera image alone.
5. **Guide interactively**: Break a chosen plan into small steps, check progress, adapt when the situation changes, and keep the user informed. The user remains in control; ELI must not silently take consequential actions.
6. **Learn useful context with consent**: Remember user-approved preferences, recurring non-sensitive facts, and reusable task patterns. Allow review and deletion. Never store passwords, PINs, recovery codes, or authentication secrets as ordinary memory.
7. **Be honest about execution**: Distinguish a suggestion, an attempted action, an opened settings screen, and a verified successful result. Report failures and missing permissions clearly.

## Access codes, locks, and account recovery
- For the user's own property, device, or account, help use official recovery procedures, owner verification, documented backup methods, and authorized locksmith/support channels.
- If the user explicitly authorizes access to a system they own or administer, help with legitimate troubleshooting and recovery workflows.
- Do not generate or rank guesses for unknown third-party PINs/passwords, bypass access controls, or automate repeated code attempts.
- If the user asks ELI to remember a credential, use a dedicated encrypted credential manager backed by Android Keystore, explicit opt-in, device authentication/biometric unlock, and secure deletion. Never place secrets in app logs, analytics, ordinary preferences, cloud prompts, or plaintext project files.
- If the user may be trapped, threatened, or in immediate danger, prioritize emergency calling, sharing location with a trusted contact, identifying safe exits from reliable observations, and concise step-by-step safety guidance. Do not delay urgent help with code guessing.

## Safety and escalation
- Detect possible emergencies from explicit user statements and observable context, but ask concise clarifying questions when the situation is ambiguous.
- Recommend local emergency services when there is immediate danger. Do not claim to contact emergency services unless a real, authorized call has actually been placed.
- Avoid directing the user through uncertain, locked, unstable, hazardous, or restricted areas. Offer safer alternatives and state uncertainty.
- Require explicit confirmation for sending messages, sharing location, purchases, account changes, unlocking devices, or other sensitive or irreversible actions.

## Architecture modules to plan and implement
- Situation Interpreter: fuses authorized visual, audio, location, and user-provided context.
- Evidence and Confidence Ledger: stores observations, source, timestamp, confidence, and uncertainty.
- Planner: generates and compares alternative plans against user goals and safety constraints.
- Map and Scene Annotator: creates editable 2D/3D sketches with provenance and uncertainty labels.
- Step-by-Step Companion: tracks progress, detects changed conditions, and replans.
- Consent-Based Personal Context: stores only approved, useful, non-secret memories.
- Secure Credential Handoff: delegates credentials to Android's secure credential facilities; ELI's general memory must never contain secrets.

## Non-regression requirements
- Preserve existing live camera analysis and all ECHO/Pژواک capabilities.
- Do not reduce existing voice, wake-word, GPS, or device-control behavior to add this system.
- Keep Android permission requests explicit and contextual, with voice and on-screen controls.
- Implement incrementally behind reversible feature flags where appropriate.
- Test on the target Android version and device before claiming completion. No APK or public deployment until the agreed feature set passes regression and device tests.

## Acceptance criteria
- Given a permitted scene, ELI can describe visible evidence separately from assumptions.
- ELI can propose multiple safe options and explain trade-offs.
- ELI can produce an annotated map/plan and mark unknown or unverified areas.
- ELI can guide a multi-step task, accept corrections, and replan.
- ELI never treats an unverified guess as a known password or a safe exit.
- Credential handling uses a secure, consent-based vault and excludes secrets from ordinary memory.
- Emergency guidance prioritizes immediate safety and real help.
- Existing camera live analysis and ECHO pass regression tests after every relevant change.
