# ELI readiness audit — 2026-12-29

## Verified in repository / CI

| Area | Current result | Evidence / limitation |
|---|---|---|
| Persistent Persian voice session | Implemented on the feature branch | One activation starts a continuing session; follow-up turns do not need the wake word; «ویس را ببند» closes it. Spoken activation acknowledgement removed. Not yet tested on the Redmi device. |
| Voice session Android service | Native compile passed | Android-native CI job completed successfully. Xiaomi battery restrictions and screen-off behavior still require device testing. |
| Offline voice fallback | Basic local-memory fallback implemented | When the cloud request fails, background ELI can read stored memories and local date/time, and explain what is unavailable. This is not an offline LLM. |
| Offline command recognition | Not complete | The current Android 11 SpeechRecognizer path may use the installed network speech provider. No Persian offline ASR model is integrated yet. |
| Offline knowledge/reasoning | Not complete | Local chat history and memories persist; broad reasoning, current gold prices, web search, and fresh information require a cached source or internet. |
| Owner voice identity | Not implemented | Current EliBiometricPlugin is Android biometric/device-credential authentication, not voiceprint recognition. No owner voice samples are enrolled or compared. |
| Voice-only security | Not satisfied yet | Until speaker verification is integrated and tested, the app cannot honestly claim that other voices are rejected. Do not authorize sensitive operations by voice transcript alone. |
| Background device actions | Not implemented | Background service currently answers conversationally only. It does not open Telegram, search contacts, toggle network, or execute arbitrary app actions while ELI is backgrounded. |
| Foreground app actions | Partial | Existing native plugin can open some apps/settings and control selected device functions. Other-app private data and arbitrary actions are not universally accessible. |
| Android lock-screen unlock | Not available to ELI | Secure lock-screen authentication remains under Android's control. ELI cannot bypass PIN/password/biometric lock. |
| Wi-Fi / Bluetooth | Partial | Status and settings/paired-device flows exist; unrestricted Wi-Fi toggling, scanning, pairing, and connection are not all implemented or allowed to ordinary apps. |
| Camera / tracking / recording | Partial | Visible camera and recording flows exist; current tracking is limited and needs live device tests. Hidden recording is not supported. |
| ECHO / 3D | Not validated as physical 3D sensing | One phone speaker/microphone does not provide calibrated multi-sensor TDOA geometry. The UI must not invent a cavity, object, or layer from insufficient evidence. |
| GPS / navigation | Code exists; device test pending | Permission, accuracy, background behavior, and route handling need testing on the target phone. |
| Self-editing code / changing tabs | Not implemented as autonomous code mutation | A safe in-app workflow needs proposed patch, diff review, isolated tests, explicit approval, and rollback. It must not silently rewrite and run arbitrary code. |

## CI results

- PR #12 persistent voice session: JavaScript tests passed and Android native Java compilation passed.
- PR #13 offline voice-memory fallback: JavaScript tests passed and Android native Java compilation passed.
- These are CI/build checks, not real-device acceptance tests.
- No APK has been built or released; no changes have been merged to the public branch.

## Offline speech and speaker model candidates

The official Vosk model catalogue lists vosk-model-small-fa-0.42 at 53 MB for Persian mobile speech recognition and vosk-model-spk-0.4 at 13 MB for speaker identification. Both are listed under Apache 2.0. Vosk's Android demo documents offline speech recognition and speaker identification. The speaker model's published quality is marked TBD, so its x-vector similarity must be calibrated on the actual device and with different speakers before it can be treated as an authorization factor.

References:
- https://alphacephei.com/vosk/models
- https://alphacephei.com/vosk/android
- https://javadoc.io/static/com.alphacephei/vosk-android/0.3.75/org/vosk/Recognizer.html

## Acceptance gates before APK

1. Integrate offline Persian ASR and local speaker-vector extraction; download models once with integrity checks and show progress.
2. Add owner enrollment in settings with several prompted samples, local-only storage, reset/re-enroll, and a challenge phrase for liveness.
3. Reject unknown/uncertain speakers; keep high-risk operations behind Android BiometricPrompt or system confirmation. Voice similarity alone is not a secure screen-unlock mechanism.
4. Route background commands through the same verified owner gate and a native action registry; default-deny unknown actions.
5. Add an offline local intent/action layer and clearly label data freshness. Never present stale cached prices as today's live price.
6. Test screen-off, app background, process death, reboot, microphone interruption, other-speaker rejection, replay attempts, and battery restrictions on the Redmi Note 8T.
7. Test ECHO blank scans and repeat scans, GPS, camera tracking, app launching, and permissions on the actual phone.
8. Run all CI tests and native compilation, then build a debug APK for device acceptance. Release APK only after the device tests pass.

## Security / platform constraints

- Android permissions and foreground-service indicators cannot be silently bypassed.
- Wi-Fi state changes and secure lock-screen authentication are controlled by Android and may require the user to act in system UI.
- Accessibility permission is powerful and must be explicitly enabled by the owner; it does not grant universal access to every app's private data.
- Voiceprint matching is probabilistic and vulnerable to replay/deepfake attacks unless paired with liveness checks and platform authentication for sensitive actions.
