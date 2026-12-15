# Changelog

All notable changes to this integration are documented here.

## [1.13.0]

### Fixed

- **PV lines widget no longer blanks out at night or after a Raspberry Pi
  restart**: the hourly and 7-day charts are now drawn from the recorded
  per-row history, not from the live string power (zero at night, absent
  until the first poll). Only the instantaneous power tiles disappear when
  nothing is producing.
- Docker image manifest label is escaped correctly on Windows and verified
  after build: installs no longer fail with `INVALID_MANIFEST`.
- `npm run publish:image` builds and pushes a multi-arch image with that label.

## [1.12.0]

### Added

- **Optional MQTT publishing** of the production for other integrations: at
  every poll, a retained JSON payload on a configurable topic carries the AC
  power (W), the lifetime index (kWh) and today's production (kWh). This lets
  the P1 meter integration compute exact autoconsumption and the solar part of
  its energy chart without a Gladys scene or a second Modbus client. Disabled
  by default; broker address, port, topic and credentials are configurable.

## [1.11.0]

### Changed

- **Production widget: the period and its total now share one big heading**
  (e.g. "March 2026 · 145.2 kWh"), replacing the separate value tile and
  chart title — less wasted space in the card.
- **Month view is now day by day** (one bar per recorded day of the selected
  month) instead of a rolling 12-month comparison.
- **Year view is now month by month** (one bar per recorded month of the
  selected year) instead of a 5-year comparison.
- The three view tabs are replaced by one **View: Day / Month / Year** button
  that cycles to the next view in a single tap — no form, no Send button
  (Gladys allows only four buttons per widget).

### Added

- **Forward navigation**: a dedicated **Next** button sits to the right of
  **Previous**, so you can step both ways at any position without exceeding
  the four-button budget.
- **PV lines widget: the same Next button** next to Previous (one day, or
  one week in the 7-day view) to browse the per-row history forward.
- `huawei-sun2000-gladys:1.11.0` image.

## [1.10.0]

### Added

- **Month view is now a rolling 12-month chart**: 12 bars, one per month,
  even the months with no production (shown as 0), with a "Previous" button
  to step the window back one month.
- **Year view is now a multi-year chart**: one bar per year (annual total),
  5 years, to compare several years side by side, with the same navigation.

### Changed

- The month view no longer shows the day-by-day of a single month (the Day
  view covers that); it is now the rolling 12-month comparison.
- `huawei-sun2000-gladys:1.10.0` image.

## [1.9.0]

### Fixed

- **The production widget's tab buttons were dropped by the core**: buttons
  sharing the same `action.key` inside one content are rejected
  ("duplicate action key") — the three tabs all declared `view`. Each button
  now carries its own key (`view_day` / `view_month` / `view_year`, and
  `view_hourly` / `view_week` on the strings widget). A test now runs every
  widget content through the SDK's `validateWidgetContent` — the exact
  rules the Gladys core applies — so a content the core would silently trim
  or drop fails the build.

### Added

- **Overview widget**: the requested indicators — `Today` (daily yield),
  `Total yield` (the lifetime index), `Efficiency` and `Grid voltage` —
  next to the live AC tile and the gauge. The day/month/year counters stay
  out (they live in the production widget).
- **Strings widget**: a **hour-by-hour view** of the selected day (one
  series per row, 24 bars) alongside the 7-day view, switched by tab-like
  buttons; the hourly profile per row is accumulated from the power delta
  of every poll (same honest model: offline gaps are not counted).

### Changed

- **The overview no longer carries the Start / Stop buttons**: a pill
  cannot show the inverter state, which made the control confusing. The
  state stays in the status line; the on/off control remains on the device
  page (and in scenes) where its state is visible.
- `huawei-sun2000-gladys:1.10.0` image.

## [1.8.0]

### Added

- **PV rows (strings) widget** (`huawei_strings`): live power tiles for the
  rows the inverter reports (`String 1 power` … `String 4 power`, derived
  from the measured U x I) and a 7-day bar chart of the **estimated energy
  per row**. The inverter has no per-string energy counter: the module
  integrates the measured power between polls; offline periods are not
  counted (an estimate must not invent what was not observed).
- Four new features: `String 1..4 power` (W, derived U x I).
- The production widget ships as **one widget with tab-like buttons**
  (Day / Month / Year): Gladys offers no tabs inside a widget and only one
  focal component per content, so the three views share the chart slot. The
  active tab is highlighted, clicking a tab resets its period to the current
  one, and "Previous" steps back one period.

### Changed

- The production widget replaces the three separate `huawei_day` /
  `huawei_month` / `huawei_year` widgets (manifest now: overview, production,
  strings).
- `huawei-sun2000-gladys:1.10.0` image.

## [1.7.0]

### Added

- **Navigable period widgets** (widget actions + `requestWidgetRefresh`):
  - `huawei_day`: the selected day **per hour** (24 bars), with previous /
    next / today buttons;
  - `huawei_month`: the selected month **per day**, with the same month of
    the previous year drawn alongside;
  - `huawei_year`: the selected year **per month**, with the previous year
    alongside.
  The per-hour profiles accumulate the daily-register delta of every poll
  (approximation: the energy produced before the first poll of a day is
  booked into that poll's hour). Hourly detail is kept 40 days, per-day
  totals ~13 months, month buckets 25.
- **Overview widget rework**: the day / month / year counter tiles moved out
  (the period widgets show them now); added the **internal temperature** and
  **DC input** tiles and **Start / Stop buttons** (the standard device
  command path, same warning as the running switch).

### Changed

- The statistics file is versioned (`version: 2`): a version-1 file is
  migrated on load, its daily and monthly history is kept.
- `huawei-sun2000-gladys:1.10.0` image.

### Added (content of the unpublished 1.4.0 / 1.5.0 local releases)

- **Two dashboard widgets** (declared in the manifest, rendered by the Gladys
  core — no custom HTML/CSS, every text is a native `{ en, fr }` object):
  - `huawei-overview`: live AC power tile (bound to the feature, animates at
    each poll), a gauge against the rated power, today / month / year tiles,
    a bar chart of the last 7 days, and status lines for the inverter state
    and the grid exchange (importing / exporting / balanced);
  - `huawei-production`: the three production totals, the inverter's lifetime
    counter, a bar chart of the last 30 days and the months of the running
    year.
- **Production statistics per day / month / year** (`src/stats.js`): the
  inverter only gives the daily yield (register 32114) and the lifetime total;
  the month and year totals are accumulated locally, day after day, in a
  JSON file under `/data` (the only writable location of the sandbox,
  written atomically). Days when nothing was read (offline) are simply
  absent from the series — no value is invented; a lower daily reading
  within a day is ignored (monotonic register); a corrupt file starts clean
  instead of crashing.
- **Bilingual code** (`src/i18n.js`): every user-facing string moved to a
  single translation table. Where Gladys natively localizes (config schema,
  action results, connection status, widget texts), the code carries
  `{ en, fr }` objects; the device and feature names — stored once by Gladys,
  with no per-language mechanism — default to **English** (switch `LOCALE`
  to `'fr'` in `src/i18n.js` before creating the device to store French
  names instead).

### Changed

- New device and feature names in English ("Huawei SUN2000 inverter",
  "AC power", "Daily yield"...). Existing devices keep their stored names:
  delete the device and let the integration rediscover it to get the new
  ones.

## [1.3.0]

### Changed

- Modbus client aligned with the behavior of the working community
  integrations (gboulvin's Gladys integration, wlcrs/huawei_solar), which
  matters on the inverter's **built-in Wi-Fi (port 6607)**:
  - the client now **waits 1 s after the TCP handshake** before sending the
    first request — the first frame sent right after connecting is often
    silently dropped by the Huawei modules;
  - `TCP_NODELAY` is set (no Nagle) after connecting;
  - a **late or unexpected answer is discarded** and the connection kept,
    instead of dropping the connection (reconnect churn);
  - a **clean close during an exchange** rejects that exchange immediately
    (and it is retried on a fresh connection) instead of waiting for the
    timeout;
  - a **connection attempt that hangs is bounded** by the same 10 s timeout.
- Polling is lighter: the 75-register identity block is no longer read every
  cycle (it never changes) — only on the "Test the connection" action. The
  power block alone qualifies the reachability, as in the community
  integration.

## [1.2.0]

### Changed

- The Modbus client keeps **one persistent TCP connection** (opened on the
  first exchange, closed after 30 s of inactivity, retried once on a fresh
  connection after any failure). Some inverters — in particular the built-in
  Wi-Fi module serving Modbus TCP on port 6607 — accept a single connection
  and ignore clients that reconnect for every frame; a connection per frame
  timed out on them. This matches the Home Assistant integration behavior.
- The per-exchange timeout rises from 5 s to 10 s: the built-in Wi-Fi module
  answers slowly.
- Documentation for the "inverter built-in Wi-Fi" configuration (port 6607,
  Local O&M enabled, slave id 0 or 1).

## [1.1.0]

### Added

- On/off switch for the inverter (`Marche / Arrêt de l'onduleur`): writes the
  heartbeat register 49999 (value 1) then the startup (40200) or shutdown
  (40201) command register with value 0, exactly like the Home Assistant
  integration. The switch state is derived from the status register 32089
  (shutdown codes are OFF, starting/on-grid codes are ON, standby codes keep
  the last known value).
- A Modbus exception (code 2) on the command register is turned into a clear
  message: the command may require installer-level permissions.

### Changed

- The switch feature is the first writable feature; every other feature stays
  read-only.

## [1.0.0]

### Added

- Initial release: local (no cloud) Modbus TCP driver for Huawei SUN2000
  inverters (Smart Dongle / SmartLogger, port 502, slave id 0).
- Discovery of one read-only device with 29 features: AC/DC power, day peak,
  daily and total yields, PV strings 1-4 voltage and current, grid voltages,
  phase currents, reactive power, power factor, frequency, efficiency, internal
  temperature, device status and fault code, plus the Smart Power Sensor block
  (signed grid power, imported and exported energy) when a power meter is
  installed.
- Five independent Modbus blocks (identity, strings, power, energy, meter): a
  block the inverter refuses only means "no data this cycle"; the identity and
  power blocks qualify the inverter as reachable.
- `test_connection` action (model, serial number, rated power, status).
- Connection status published to Gladys when the inverter becomes unreachable,
  with a bilingual message.
