# Drum recording feedback (v262)

The reported delay is hearing the selected drum kit through a phone speaker while recording, rather than a misplaced chart note. Desktop uses the same recorder.

The old hit callback could extract a fresh song sample, encode it, rebuild a sampler bank and paint the editor before returning. In particular, an enabled empty copied-song bank could trigger extraction even while a saved reusable kit supplied the actual sounds. The underlying game also continued drawing its covered stage and highway while the recorder drew its own canvas.

Live hits now only schedule sounds prepared before the take starts. The start gesture resumes the existing interactive AudioContext and waits for the reusable-kit manager to finish loading, then prepares all pad sounds before scheduling the backing track/count-in. Cancellation during that wait prevents late playback. Touch still triggers on pointerdown, and keys/controller/MIDI use the same recording handler. Notes retain their original transport timestamps, snap and input timing adjustment.

For **Copy this song’s drum sounds**, a pad without a saved sample uses its matching built-in sound during that take. Stop copies/refines the song samples for Preview last take, subsequent takes and saved playback. Personal/shared reusable kits and per-song uploaded samples retain their exact PCM, color selection and volume. Acoustic audio-drum input continues suppressing sampler feedback.

The recorder paints once per animation frame instead of additionally painting inside each input event. While it records, the covered game stage/highway stop rendering; controller polling continues, and normal drawing resumes afterward.

Regression checks exercise rapid touch/key/controller input in four/five lanes with six distinct saved samples, immediate AudioBufferSource scheduling, no extraction/bank preparation or canvas work inside hit callbacks, original audio and note preservation, deferred kit loading, cancellation, copied-sample creation after Stop, and covered-stage rendering. These prove the scheduling and workload changes, not physical speaker latency. Actual tap-to-speaker latency still needs confirmation on the user's phone/browser; an interactive latency hint is a browser request, not a zero-latency guarantee.
