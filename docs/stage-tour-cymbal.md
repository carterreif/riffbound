# Stage Tour green cymbal preparation (v261)

Controllers / Drums shows a dedicated cymbal setup after selecting either Stage Tour PC Drums profile: wireless USB dongle or wired USB-C. Assign green cymbal listens for a real browser input, then stores it in both drum layouts in one save:

| Physical control | Four-lane chart | Five-lane chart |
| --- | --- | --- |
| Green cymbal | Green | Orange |
| Green floor-tom pad | Existing Green assignment | Existing separate Green assignment |

The helper preserves every other mapping, including existing Orange alternatives, floor tom, other colors and pedals. It refuses a captured input already assigned to another control so a floor-pad signal cannot be silently moved into Orange. Distinct button combinations are supported by the existing longest-binding match rule. If all eight lane bindings are already occupied, assignment stops without changing either layout. A blocked browser store still applies both maps for the current visit and reports that they could not be saved.

Successful setup opens the five-lane soundcheck so hitting the green cymbal highlights Orange. The current song still chooses the gameplay layout. Generic Add input remains available for Yellow/Blue cymbals and additional pedals. Cancel, timeout, changing devices/profiles and closing setup retain completed maps. Stage Tour guitar, RB4, Guitar Hero and MIDI profiles do not use this helper.

This prepares the requested color conversion; it does not invent USB button numbers or certify unreleased hardware. Automatic device reports and physical dongle/USB-C behavior still require released-device testing. Fixtures use arbitrary button numbers to test the mapping and real UI/gameplay paths, including separate Orange + Green chords.

The manufacturer lists a USB wireless dongle with the base kit and wired USB-C PC mode. Its three cymbals and additional pedal are separate expansion purchases:

- https://stagetour.com/products/drum-controller
- https://stagetour.com/products/stage-tour-drums-pro-cymbals-add-on
