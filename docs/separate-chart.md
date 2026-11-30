# Save as separate chart (v264)

The editor previously saved recorded takes under the open song's ID. Saving a blank-highway take replaced the selected instrument/difficulty, even when the button said Add to setlist. Previewing alone never wrote that draft.

After Stop recording, use **Save as separate chart** in the take-review bar. The same option is available below the editor for manual note edits. A prefilled **Separate chart name** can be changed before saving. Success returns to Your setlist and selects the copy. The copy contains the original audio, all saved instruments/difficulties, and the current draft for the selected chart. Existing save buttons explicitly say when they replace the current chart. No existing song is changed merely by installing this update.

Copies use a new random 256-bit storage ID. Their chartCopy metadata records the source ID, audio SHA-256, selected part/difficulty and creation time. createOnly storage rejects an existing destination ID inside the write transaction. The separate-save path writes only the new entry. A failed save retains the draft and never retries against the original ID.

Drum sample banks are rebound to the new ID with unchanged voices, PCM and volume. Other chart notes, timing and lyrics are retained; newly edited or recorded lyrics belong to the copy. Setlist summaries retain the copy marker so title/artist deduplication does not hide intentional alternate charts. Normal duplicate-song merging is unchanged. Names already in use receive a numeric suffix.

Riffpack export/restoration retains the copy's ID and every saved chart difficulty. Audio verification uses its separate audio fingerprint, preserving the integrity check despite the random storage ID. Reconnecting audio or recovering bundled audio retains the copy ID and does not merge it into the normal song. Uploaded background videos/links remain associated with their existing song entry and can be attached separately to a new chart copy.

Tests cover all four instruments on mobile and desktop, exact preservation of the original storage records, reopening both entries, failure rollback, unique IDs, title deduplication, custom/copied drum PCM, synced vocal words, chart-only audio attachment, backup restoration and rejection of modified audio. Existing recording, playback, storage and offline-update checks remain covered.
