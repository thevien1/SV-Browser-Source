# Native screen layout

Optional query/body parameter: window_geometry=screen on both browser start routes. window_pos and window_size then refer to the current desktop display units, not profile screen fingerprint or Chrome scaled DIP. The caller supplies positions from the live host display work area.

Small cells automatically lower UI scale to fit Chromium toolbar minimum width. window_scale remains the effective device scale factor; DPI is accounted for using Electron display metadata. Layout applies once at launch, never forces a user-resized window back during the session.

Windows measures visible native bounds using Win32/DWM and sets them in physical pixels with DPI conversion. macOS reads CoreGraphics window bounds and calibrates CDP coordinates; no Accessibility permission or security bypass is requested.

Clients without window_geometry retain legacy layout behavior. Native fit failure returns an explicit launch error rather than silently reporting success.

Canonical shared helper: GPMAutomateEditor/scripts/window-geometry.cjs, copied to windowGeometry.js here. Keep both synchronized.
