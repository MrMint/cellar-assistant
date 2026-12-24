# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## [1.13.0](https://github.com/MrMint/cellar-assistant/compare/v1.12.0...v1.13.0) (2026-12-24)


### Features

* new import, All bottles, To finish, How many and Drink tonight, and the rest of the QA review's fixes ([#1264](https://github.com/MrMint/cellar-assistant/issues/1264)) ([a10e6a4](https://github.com/MrMint/cellar-assistant/commit/a10e6a4189d603b88df328ae47fd0a42e9161e17))

## [1.12.0](https://github.com/MrMint/cellar-assistant/compare/v1.11.0...v1.12.0) (2026-12-22)


### Features

* fixes from the December 2026 QA review across capture, drafts, cellars, Home and map ([#1188](https://github.com/MrMint/cellar-assistant/issues/1188)) ([c0a53bf](https://github.com/MrMint/cellar-assistant/commit/c0a53bfd22185ff0f4be6c1305d093001364bcaa))

## [1.11.0](https://github.com/MrMint/cellar-assistant/compare/v1.10.0...v1.11.0) (2026-12-19)


### Features

* move to Bun 1.5 — bun check, typed lint, compiled images, bun fmt ([#1118](https://github.com/MrMint/cellar-assistant/issues/1118)) ([43523d8](https://github.com/MrMint/cellar-assistant/commit/43523d8fbf2d56243fe06e22823f0914266c212c))

## [1.10.0](https://github.com/MrMint/cellar-assistant/compare/v1.9.1...v1.10.0) (2026-12-16)


### Features

* **ai:** move the decision seams to gemini-decision-2 ([#1108](https://github.com/MrMint/cellar-assistant/issues/1108)) ([604c241](https://github.com/MrMint/cellar-assistant/commit/604c2414e397d7f9cd4b0f7ed38d93e432891169))

## [1.9.1](https://github.com/MrMint/cellar-assistant/compare/v1.9.0...v1.9.1) (2026-12-12)


### Bug Fixes

* **map:** cluster labels only when they say something (L20) ([#1102](https://github.com/MrMint/cellar-assistant/issues/1102)) ([241a3f8](https://github.com/MrMint/cellar-assistant/commit/241a3f868f017a346ef90d7d74b0f467df0f1159))
* **map:** cluster lead kind must be a majority and unusual (L21) ([#1104](https://github.com/MrMint/cellar-assistant/issues/1104)) ([f47f026](https://github.com/MrMint/cellar-assistant/commit/f47f02690ede7e93fa4044b350791e1a6c1b1a03))
* **map:** In view counts, a capped list, the world view, taps, and chrome that never covers (mapperf fix3-desk) ([#1103](https://github.com/MrMint/cellar-assistant/issues/1103)) ([2dbd40d](https://github.com/MrMint/cellar-assistant/commit/2dbd40d75ee0167b269b417748b9b33639b5dd02))
* **map:** open on you when located, not fitted to all your places (L22) ([#1105](https://github.com/MrMint/cellar-assistant/issues/1105)) ([4ed2235](https://github.com/MrMint/cellar-assistant/commit/4ed22357084e47daed8d8fa303fb4d4b51894078))
* **map:** the In view guard refuses instead of blocking reads; kinds on mapBrowse; per-tile filter budget; bounded index swap (mapperf fix2-server) ([#1099](https://github.com/MrMint/cellar-assistant/issues/1099)) ([ae05be1](https://github.com/MrMint/cellar-assistant/commit/ae05be16a450eb0e8b7b096fb6419a471bc603ff))
* **map:** zoom-in notice, dot taps, Back camera, desktop board routes (mapperf fix2-client) ([#1098](https://github.com/MrMint/cellar-assistant/issues/1098)) ([2c39c4e](https://github.com/MrMint/cellar-assistant/commit/2c39c4e25ad261312f6496461d7053361c61a8c7))
* **map:** zoom-in wins the pill, no cluster words from z13, a move scrolls In view to its top (W2-P1, W2-P3, W2-P4) ([#1101](https://github.com/MrMint/cellar-assistant/issues/1101)) ([d502f23](https://github.com/MrMint/cellar-assistant/commit/d502f2350dbca9af9266e517c0dcdb2232dd2c8e))
* **places:** swap back reversed coordinates, refuse points outside their country ([#1106](https://github.com/MrMint/cellar-assistant/issues/1106)) ([0e0ee83](https://github.com/MrMint/cellar-assistant/commit/0e0ee83ce85d6bd87b981e1ef23209da34f12b5a))

## [1.9.0](https://github.com/MrMint/cellar-assistant/compare/v1.8.1...v1.9.0) (2026-12-11)


### Features

* **board-harness:** QA checks from Fettle (a11y, sheet, vitals) and a primary-flows Walk ([#1048](https://github.com/MrMint/cellar-assistant/issues/1048)) ([a194cb1](https://github.com/MrMint/cellar-assistant/commit/a194cb1939d13518c97e8410d996bb273e5b0194))


### Bug Fixes

* qa-fix, four rounds of fixes from the Fettle QA checks (71 defects) ([#1084](https://github.com/MrMint/cellar-assistant/issues/1084)) ([917a734](https://github.com/MrMint/cellar-assistant/commit/917a734ec3ba634fe9519068cb13679825a5ceef))


### Performance Improvements

* **map:** the map is fast again at prod scale, and draws places by kind (mapperf) ([#1096](https://github.com/MrMint/cellar-assistant/issues/1096)) ([339cd3a](https://github.com/MrMint/cellar-assistant/commit/339cd3a4092d6592370504de375c0f3f353fb03e))

## [1.8.1](https://github.com/MrMint/cellar-assistant/compare/v1.8.0...v1.8.1) (2026-12-11)


### Bug Fixes

* **db:** re-stamp flavour_profiles after the newest migration so production can apply it ([#1046](https://github.com/MrMint/cellar-assistant/issues/1046)) ([0a23738](https://github.com/MrMint/cellar-assistant/commit/0a23738e3bc2a772eba197178592cc76e1950851))

## [1.8.0](https://github.com/MrMint/cellar-assistant/compare/v1.7.0...v1.8.0) (2026-12-11)


### Features

* **ai:** decisions — closed-set AI questions on gemini-decision-1, one scan button, flavour profiles, duplicate check ([#963](https://github.com/MrMint/cellar-assistant/issues/963)) ([b5f0fc3](https://github.com/MrMint/cellar-assistant/commit/b5f0fc3261cae32eebe213557fb7fe683b9af2d1))
* phase 5C desktop, the app toward the desktop boards (J-40 to J-50) ([#1043](https://github.com/MrMint/cellar-assistant/issues/1043)) ([c9ef955](https://github.com/MrMint/cellar-assistant/commit/c9ef955b1678907178b0b41aa386b1dd0f0bfa7a))

## [1.7.0](https://github.com/MrMint/cellar-assistant/compare/v1.6.1...v1.7.0) (2026-12-10)


### Features

* **hooks:** SessionStart fast-forwards the primary checkout to origin/main ([#952](https://github.com/MrMint/cellar-assistant/issues/952)) ([4298859](https://github.com/MrMint/cellar-assistant/commit/4298859094616ec01454e1d4f68979263e733f28))
* **tools:** lead tools for multi-agent builds (ci-wait, merge-stream, grant-owns) and skill updates ([#949](https://github.com/MrMint/cellar-assistant/issues/949)) ([cae547f](https://github.com/MrMint/cellar-assistant/commit/cae547f00827fff57f37a76686c9706a8da0724d))


### Bug Fixes

* **infra:** the edge forwards map tiles to the api ([#940](https://github.com/MrMint/cellar-assistant/issues/940)) ([15ee56c](https://github.com/MrMint/cellar-assistant/commit/15ee56c222f3e33952874edd4723833ac08b071a))
* **tier-list:** no keyboard on pull-to-search; rows show item pictures again ([#941](https://github.com/MrMint/cellar-assistant/issues/941)) ([e4d9608](https://github.com/MrMint/cellar-assistant/commit/e4d96087e9859414cdd741a335d3dd05772d0829))

## [1.6.1](https://github.com/MrMint/cellar-assistant/compare/v1.6.0...v1.6.1) (2026-12-10)


### Bug Fixes

* **build:** let the Vercel build pass on its Node 26 minor ([#935](https://github.com/MrMint/cellar-assistant/issues/935)) ([70004b5](https://github.com/MrMint/cellar-assistant/commit/70004b5f3861df996421814d3afd3af9ee692795))

## [1.6.0](https://github.com/MrMint/cellar-assistant/compare/v1.5.0...v1.6.0) (2026-12-09)


### Features

* **ai:** read labels on 3.5 Flash-Lite with a rewritten prompt; cap Gemini output ([#823](https://github.com/MrMint/cellar-assistant/issues/823)) ([82d91e6](https://github.com/MrMint/cellar-assistant/commit/82d91e6bb7c4f7a708c1d63eb002243d280afb3b))
* **boards:** commit the round A boards and their manifest steps ([#804](https://github.com/MrMint/cellar-assistant/issues/804)) ([a63bd4c](https://github.com/MrMint/cellar-assistant/commit/a63bd4c4e72cc1db9a694bcd261c510ab6e5520e))
* **boards:** desktop layouts for Home, Cellars, Lists, Map and Add ([#808](https://github.com/MrMint/cellar-assistant/issues/808)) ([4521bf4](https://github.com/MrMint/cellar-assistant/commit/4521bf48a3c0b02a1ab27b805bf3d79bb2894a3a))
* **boards:** manifest steps for the 14 mobile boards (phase 3 recast) ([#803](https://github.com/MrMint/cellar-assistant/issues/803)) ([5aeea1a](https://github.com/MrMint/cellar-assistant/commit/5aeea1a8912ae37aa8baa9af2522dd317a26ad4e))
* **boards:** round 8: every review finding fixed, the new IA, and a 5-slot tab bar ([#807](https://github.com/MrMint/cellar-assistant/issues/807)) ([3242c3f](https://github.com/MrMint/cellar-assistant/commit/3242c3ff04f9b54e524a86e551d402fdaa12b39b))
* **boards:** today, refined — the owner's four refinements on every board ([#806](https://github.com/MrMint/cellar-assistant/issues/806)) ([1dd27a6](https://github.com/MrMint/cellar-assistant/commit/1dd27a63248aefd272ec709f995482ff249e3e10))
* **phase5a:** foundations — tokens, shell, toasts, seed, map and feed back ends, and the design track ([#832](https://github.com/MrMint/cellar-assistant/issues/832)) ([9f98901](https://github.com/MrMint/cellar-assistant/commit/9f9890180e6f11c4509db89d391c4d1850164284))
* **phase5b:** phone screens rebuilt toward their boards ([#932](https://github.com/MrMint/cellar-assistant/issues/932)) ([ade7191](https://github.com/MrMint/cellar-assistant/commit/ade71912b53fadd6c3624751bc09b217bfabe43f))


### Bug Fixes

* **ci:** release-please opens its PR with the app token ([#933](https://github.com/MrMint/cellar-assistant/issues/933)) ([f0f459d](https://github.com/MrMint/cellar-assistant/commit/f0f459d5d94fa2977ece369e20a4f670026cdc19))
* **deps:** dependency sweep 2026-12-07 — Next 16.5, motion 15, Node 26.14, Dapr 1.19.3, otel-lgtm 0.42 ([#844](https://github.com/MrMint/cellar-assistant/issues/844)) ([4d1b45f](https://github.com/MrMint/cellar-assistant/commit/4d1b45fb93bb2742baaf4b9ac7ae0030326feb1f))
* **seed:** starter cellars for the seeded test accounts ([#802](https://github.com/MrMint/cellar-assistant/issues/802)) ([d8f5b40](https://github.com/MrMint/cellar-assistant/commit/d8f5b4053625eb195b9ef1ef4da3d88c16f8f7b7))

## [1.5.0](https://github.com/MrMint/cellar-assistant/compare/v1.4.0...v1.5.0) (2026-12-03)


### Features

* **api:** optional offset on Cellar.itemGroups and TierList.items (C4) ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* boards as the spec — board harness, fixture cast, dev:client (phases 1–2) ([#791](https://github.com/MrMint/cellar-assistant/issues/791)) ([721fa88](https://github.com/MrMint/cellar-assistant/commit/721fa88134b254ad823e1c2da47416bd4b825dfe))
* **fixtures:** seed the states the recast boards draw ([#798](https://github.com/MrMint/cellar-assistant/issues/798)) ([6e0c326](https://github.com/MrMint/cellar-assistant/commit/6e0c32625d0a18d2ad15528888d6a0962d46ddc2))


### Bug Fixes

* **actors:** a late taste phrasing for old inputs no longer overwrites the newer line (F-6) ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **actors:** a revoke reaches FileActor despite a failed reload, and durably via the outbox (F-5) ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **client:** fall back on any refused offset page, never parse the message ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **client:** offset deploy-order fallback, paging tail, no ViewerQuery on add pages ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **client:** search crashes when a place is among the results ([1dcc010](https://github.com/MrMint/cellar-assistant/commit/1dcc010262a4fe235aa034238464af523a16b48d))
* **client:** search crashes when a place is among the results ([3fcd20d](https://github.com/MrMint/cellar-assistant/commit/3fcd20dacdd677976bffefc60d23ab330d2a1181))


### Performance Improvements

* **actors:** actor.activated and host.loop_delay events ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **actors:** drop the process-wide friendships cache ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **actors:** FileActor.read in one turn, held public-referent fact, referentsChanged from ItemActor and PlaceActor ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **actors:** TasteActor.profile holds its phrased line and answers within 400 ms ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **api:** a tier-list row's item and owner review are one ItemActor.cardWithReviewBy call ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **api:** one request-scoped FileActor.read per file for ItemImage.file, File.url and File.urlExpiresAt ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **api:** per-request actor-call count, Server-Timing and graphql.request event ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **client:** API token in an httpOnly cookie, viewer id from the JWT ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **client:** exchange the token and read the session in parallel in the proxy ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **client:** Lexical off first load; readAllPages (missed from the last commit) ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **client:** log Server-Timing per server GraphQL fetch; /api/edge-timing ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **client:** read cellar and tier-list pages 2..n at once by offset; getViewerId over the leftover ViewerQuerys ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **client:** tier-list detail loads maplibre and dnd-kit on demand ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))
* **db:** nine FK indexes, pg_stat_statements, prod Postgres sizing and slow-query flags ([9676e77](https://github.com/MrMint/cellar-assistant/commit/9676e77b34b81d99f13df6de25a2299c7b386d47))

## [1.4.0](https://github.com/MrMint/cellar-assistant/compare/v1.3.1...v1.4.0) (2026-12-03)


### Features

* **client:** a sharper shutter photo, the reader on a downscaled copy ([9ce0e5a](https://github.com/MrMint/cellar-assistant/commit/9ce0e5a30408ac91925371320b33fa5ef5dd8775))
* **client:** aim focus at the tap on Android, back-lens choice on iPhone ([a3d390d](https://github.com/MrMint/cellar-assistant/commit/a3d390d3cb2bfc4bb0f7e163269f8c201652e819))
* **client:** auto-shutter after a barcode, off by default ([16e54f9](https://github.com/MrMint/cellar-assistant/commit/16e54f9c307738208965c997e79c0fbaebfa5bec))
* **client:** camera zoom, tap to focus and lens choice ([d270ea3](https://github.com/MrMint/cellar-assistant/commit/d270ea3bd89fc2b7301415cba594d6e35b8fe383))
* **client:** capture camera — auto-shutter after a barcode (off by default) ([70f0e23](https://github.com/MrMint/cellar-assistant/commit/70f0e235c88c223f1a0a39bc904bdbcd5c81bbf1))
* **client:** capture camera — explain before the first ask, centre barcode ([c0b5de8](https://github.com/MrMint/cellar-assistant/commit/c0b5de8c2c13399f29d98ae3dce0a62d3c6bcc0c))
* **client:** capture camera — quality hints at the shutter, torch hint ([6fb3a8b](https://github.com/MrMint/cellar-assistant/commit/6fb3a8b13cabaf7ce502c3a44e35117c47b2f616))
* **client:** capture camera — sharper shutter photo, one stream across modes ([a5ad53b](https://github.com/MrMint/cellar-assistant/commit/a5ad53b2b167c07561818553979b5a7bc119649e))
* **client:** check a shutter photo for blur, dark and glare before the read ([2520fbb](https://github.com/MrMint/cellar-assistant/commit/2520fbb4998fcba17ed8fa822ea378607e90d325))
* **client:** explain the camera before the browser's first ask ([42474fb](https://github.com/MrMint/cellar-assistant/commit/42474fb8caf080a6e9fe00034398860fbb15582d))
* **client:** find and flatten the menu page before a menu scan ([90ea18c](https://github.com/MrMint/cellar-assistant/commit/90ea18c5c6d428a5d199960a5ccfd9be797640cb))
* **client:** find and flatten the menu page before a menu scan ([59cc917](https://github.com/MrMint/cellar-assistant/commit/59cc91790f47f536240cd3854abad3b236d8120e))
* **client:** keep the camera on across Bottle · Menu · Recipe ([ea462c6](https://github.com/MrMint/cellar-assistant/commit/ea462c62ad0670ea76c29cb3a3b4338cc96a63a3))
* **client:** pinch zoom, 1×/2× chips and tap to focus on the capture camera ([75265b1](https://github.com/MrMint/cellar-assistant/commit/75265b1874c0ea1951133d196e554cd64314d999))
* **client:** pulse the light and say "Too dark" on a dark picture ([b712cd4](https://github.com/MrMint/cellar-assistant/commit/b712cd42b6c445f6541c58adc3f24535101a9a43))
* **client:** take the barcode nearest the centre of the picture ([6de93d9](https://github.com/MrMint/cellar-assistant/commit/6de93d928dc2026687678d9ee83d578e93fe3f33))


### Bug Fixes

* **client:** a refused pointer capture doesn't drop the tap ([06150a0](https://github.com/MrMint/cellar-assistant/commit/06150a08b63ca44814492c7f7a648b0cba98892a))
* **client:** flatten a menu page to its true proportions; let the top corners be dragged ([a7a526b](https://github.com/MrMint/cellar-assistant/commit/a7a526b97f76ac0bf61c808e37d3d1655c8c02b6))
* **client:** focus ring reads on a pale label ([6ecf96b](https://github.com/MrMint/cellar-assistant/commit/6ecf96b37337ca3404a954ed5f7d913f0e4006ad))
* **client:** search camera, barcode replace, stale barcode in Add ([68e102f](https://github.com/MrMint/cellar-assistant/commit/68e102f437a16f46b7ce22c006c5251d5f9dac90))
* **client:** search camera, barcode replace, stale barcode in Add ([e412596](https://github.com/MrMint/cellar-assistant/commit/e412596cd972419dfc2e24c4bf45d017fd7929f9))
* **client:** take a parked stream only for the same constraints ([41e3f90](https://github.com/MrMint/cellar-assistant/commit/41e3f9059d930b8a50ca6fba5277bc7249a243ef))
* **search:** Back closes the scan sheet and stays on search ([b9e6576](https://github.com/MrMint/cellar-assistant/commit/b9e657628cac43657acdbc363a9a608f563470b6))

## [1.3.1](https://github.com/MrMint/cellar-assistant/compare/v1.3.0...v1.3.1) (2026-11-30)


### Bug Fixes

* **deploy:** stop recreating postgres on every Loki deploy; 10% Dapr trace sampling in prod ([9317d0f](https://github.com/MrMint/cellar-assistant/commit/9317d0f6751405bd4320776657747457e1997748))
* **deploy:** stop recreating postgres on every Loki deploy; sample 10% of Dapr traces in prod ([b9fc55a](https://github.com/MrMint/cellar-assistant/commit/b9fc55ae34c54a8f29b75fb389cdc9e2985b7daf))


### Performance Improvements

* **api:** one ItemActor.card call per list card instead of five ([817dccc](https://github.com/MrMint/cellar-assistant/commit/817dcccbdd4249c2591b5d17a3b3761c27e54a98))
* **api:** one ItemActor.card call per list card instead of five ([a2ca365](https://github.com/MrMint/cellar-assistant/commit/a2ca365e9ffac0a68d2566b1f6239b489de60064))

## [1.3.0](https://github.com/MrMint/cellar-assistant/compare/v1.2.0...v1.3.0) (2026-11-29)


### Features

* **client:** Cache Components with an instant shell, real 404s for public links ([8b4a047](https://github.com/MrMint/cellar-assistant/commit/8b4a047d56ab47d2e1b670ae99fbe6c5909fb872))
* **client:** Cache Components with an instant shell, real 404s for public links ([65aa639](https://github.com/MrMint/cellar-assistant/commit/65aa63973c66ee7f1d5940dd6801f8558b5fedb1))


### Bug Fixes

* **client:** proxy imports only alias-free modules ([99482f2](https://github.com/MrMint/cellar-assistant/commit/99482f23e807eb441968f70d9a5e8e7261886c5e))


### Performance Improvements

* **backend:** item FK indexes, session cookie cache, cheaper actor reads ([1a0c373](https://github.com/MrMint/cellar-assistant/commit/1a0c3731d1d89d70b5770494140f94c50a3f1699))
* **backend:** item FK indexes, session cookie cache, cheaper actor reads ([940a1a1](https://github.com/MrMint/cellar-assistant/commit/940a1a1ffc1a2d251c4383983737a217caa3e696))

## [1.2.0](https://github.com/MrMint/cellar-assistant/compare/v1.1.1...v1.2.0) (2026-11-29)


### Features

* **client:** drag-to-rate on touch, instant navigation and writes, iPhone and visual polish ([8d68982](https://github.com/MrMint/cellar-assistant/commit/8d68982a5c91b916a8851ffc54244e6ba18f97f8))
* **client:** slide across the stars to rate, on touch as well as with a mouse ([1836bd9](https://github.com/MrMint/cellar-assistant/commit/1836bd9579c6deef7faedd157130ba8b8ff1a6ef))


### Bug Fixes

* **client:** touch, iPhone and visual polish ([31b9373](https://github.com/MrMint/cellar-assistant/commit/31b9373ce92bafa5f35a7e8a8a2ff1fe0cf9aab5))


### Performance Improvements

* **client:** instant navigation and writes that show at once ([67bc984](https://github.com/MrMint/cellar-assistant/commit/67bc984434245caf921323116e1aeda73bd59b46))
* **client:** list and card images through next/image ([fa6bf08](https://github.com/MrMint/cellar-assistant/commit/fa6bf08a9ece6c814eee704021536721c42d425d))
* **client:** turn on the React Compiler; drop unused recharts ([cb89bbf](https://github.com/MrMint/cellar-assistant/commit/cb89bbff45db62e63b7d96e37ccc0943693142d8))

## [1.1.1](https://github.com/MrMint/cellar-assistant/compare/v1.1.0...v1.1.1) (2026-11-29)


### Bug Fixes

* **client:** blur every item photo in from its stored placeholder ([bc4f24d](https://github.com/MrMint/cellar-assistant/commit/bc4f24da38c884174ae6dd653ab7dbd74f229641))
* **client:** blur every item photo in from its stored placeholder ([fac342e](https://github.com/MrMint/cellar-assistant/commit/fac342e6ddb15b0449cfb2f099f6986c1acb0623))

## [1.1.0](https://github.com/MrMint/cellar-assistant/compare/v1.0.1...v1.1.0) (2026-11-29)


### Features

* restore blurred image placeholders with ThumbHash ([186f732](https://github.com/MrMint/cellar-assistant/commit/186f732401384ba9d82d1879e068c9e2ee965abe))
* restore blurred image placeholders with ThumbHash ([3c1f415](https://github.com/MrMint/cellar-assistant/commit/3c1f415afa91d98c1541f46f0ac817f8942cd783))


### Bug Fixes

* **client:** pin Node in the client's package.json so Vercel builds on 26 ([8bcab84](https://github.com/MrMint/cellar-assistant/commit/8bcab848ae8fad6bfca996ac233c95774df2ec21))
* **client:** pin Node in the client's package.json so Vercel builds on 26 ([4d5195d](https://github.com/MrMint/cellar-assistant/commit/4d5195d571c8d5accd115e93b792ece092c97210))

## [1.0.1](https://github.com/MrMint/cellar-assistant/compare/v1.0.0...v1.0.1) (2026-11-28)


### Miscellaneous Chores

* release 1.0.1 ([d20b45e](https://github.com/MrMint/cellar-assistant/commit/d20b45ebdbaace9c7ba97e570955992415096434))

## 1.0.0 (2026-11-28)


### Features

* **actors:** per-user AI period cap, myQuota, and requestInsights (SV-A) ([b378d34](https://github.com/MrMint/cellar-assistant/commit/b378d343b2c58611d50b8ad348a19a7d1f8f1a8b))
* **api:** myAiQuota and requestTierListInsights, BUDGET_USER_CAPS period grammar, quota demo seed (SV-A) ([8e79f4d](https://github.com/MrMint/cellar-assistant/commit/8e79f4d6439b6019c76a7f7adcf5f85a2810a8e2))
* **api:** saveDraft, needsDetails connection, needsDetailsCount, Item.unconfirmedFields (SV-B MC-drafts) ([b4c0e41](https://github.com/MrMint/cellar-assistant/commit/b4c0e413ee4102eb9e0a5709e7a6745361637f46))
* **auth:** Shell-Entry sign-in and sign-up — providers first, Show toggle, Create an account ([fa64f61](https://github.com/MrMint/cellar-assistant/commit/fa64f6105ffb8803cd9854f8648c29dd6b8c5ee6))
* **cellars:** move a bottle to another cellar with updateCellarItem(cellarId) (SV-B, MC-move) ([087b06f](https://github.com/MrMint/cellar-assistant/commit/087b06ff1d10a5f26a74c281b8fc3c6a74e30124))
* **client:** kit tokens in dark and light, the theme setting, Inter only ([07b4d70](https://github.com/MrMint/cellar-assistant/commit/07b4d70ac00ccdad4cd45a2f79864946d8bea5f0))
* **client:** motion tokens, lib/feedback (haptics + sound) and the sounds offline ([8442e8b](https://github.com/MrMint/cellar-assistant/commit/8442e8b23ffa25dd8a7e70f993780b3b3cb2b703))
* **crumbs:** the first crumb names the rail item (Search for /) ([66c0eec](https://github.com/MrMint/cellar-assistant/commit/66c0eec9b992c9c1f2420e026b53b335a902573f))
* **dev:** bun run dev:seed:demo — a large synthetic demo dataset ([987681b](https://github.com/MrMint/cellar-assistant/commit/987681bc957e17e1beeb4fcdbffd569599c8482e))
* **dev:** bun run dev:seed:demo — a large synthetic demo dataset ([313b3ff](https://github.com/MrMint/cellar-assistant/commit/313b3ff1acb137004a0d255ad80bdf9d994fccff))
* **drafts:** saved Needs-details drafts in item_onboardings, listed by DraftsCollectionActor (SV-B, MC-drafts) ([eda695e](https://github.com/MrMint/cellar-assistant/commit/eda695e1ff3f91a43bfe8b77692afea82dd5bcb9))
* **drink-log:** feedback on the log sheet's own buttons ([1d744eb](https://github.com/MrMint/cellar-assistant/commit/1d744eb6c0ad99605bda4f214f4b93e23d810e5f))
* **drink-log:** the log sheet as drawn — score, note and tags, then Who/When/Where/Photo ([1f7a3b0](https://github.com/MrMint/cellar-assistant/commit/1f7a3b057aa8f41ac900885b5f7b1fd4085a751a))
* **home:** friends feed on the kit's activity cards, with All/Rated/Ranked/Added chips ([a810766](https://github.com/MrMint/cellar-assistant/commit/a8107663b23d90e774b983df6a4e4da35c4b2d27))
* **home:** nearby on the kit's place rows, the place you're at first; loading shell in Home's columns ([59fbaae](https://github.com/MrMint/cellar-assistant/commit/59fbaaef0ffedfe509aef212a0d240036454398c))
* **home:** Nearby reads "Near &lt;place&gt;" and "n from you" (CROSS-LOT distance origin); first-crumb test ([200f875](https://github.com/MrMint/cellar-assistant/commit/200f875b97fe1bec074344da641c8a4d2ae5beaf))
* **invite:** Shell-Entry invite — Join, Accept with Undo, dead link ([0077341](https://github.com/MrMint/cellar-assistant/commit/00773412654ebb1ab14a53754e97af773b1f71e7))
* **item:** Edit details, the two helpers side by side, kit tokens ([2e48be9](https://github.com/MrMint/cellar-assistant/commit/2e48be95c13c6bf1f6ec83b9a257616668b88abf))
* **item:** ItemCard on kit tokens and Stars; t-* type in owned files (L26) ([f4f060f](https://github.com/MrMint/cellar-assistant/commit/f4f060f88002fb92f8d8928da2138cbacc335ce2))
* **item:** taste header as a compare row, freshness sheet as drawn ([b35068c](https://github.com/MrMint/cellar-assistant/commit/b35068c6e442d8352a222bbece672e047dd4e37a))
* **me:** Loved as kit cellar tiles; Want to try in Drinks, Places and Recipes sections ([1d9d393](https://github.com/MrMint/cellar-assistant/commit/1d9d393160ad49a6da72e6f5a2b6efeccf9c7947))
* **me:** the Shell-Me hub — number tiles, Lists and People with counts, Accept in place, Settings row ([251a720](https://github.com/MrMint/cellar-assistant/commit/251a7206ca261e59793405f3da0cad700b0d1f13))
* **pwa:** Shell-Entry install sheet — steps, Later, Stop asking with Undo, opened from Settings ([5c47349](https://github.com/MrMint/cellar-assistant/commit/5c47349816e1b774b43dd3e87535c756bc21fa67))
* **recap:** totals and periods with activity (MC-recap) ([8a64943](https://github.com/MrMint/cellar-assistant/commit/8a6494397c68e6ce710d10900b750f20d536de0c))
* **recipes:** community pick label on a recipe group (MC-pick) ([6d73ff0](https://github.com/MrMint/cellar-assistant/commit/6d73ff03de88dd6725ea87f05c1613690b7a2e02))
* **seed:** demo-seed-social exports seed(ctx: DemoSeedContext) for SV-B's loader ([c95dbab](https://github.com/MrMint/cellar-assistant/commit/c95dbab56694905e9103dd9dfad5fdd902731cde))
* **seed:** demo-seed-social, the community pick and Test Two's shared ratings (L36) ([9d3cb37](https://github.com/MrMint/cellar-assistant/commit/9d3cb37b22d8737eccdf8f9356bb3596c7d6ec98))
* **seed:** needs-details drafts in two cellars, optional quota/social/avatar seed modules (SV-B) ([dca7e53](https://github.com/MrMint/cellar-assistant/commit/dca7e53b96c7f4cf26ced556b6e39135f90bd3cd))
* **taste:** side-by-side compare rows with a friend (MC-compare) ([8062362](https://github.com/MrMint/cellar-assistant/commit/80623622a76c8eac9b26cc459a2a3cc3d73fe4ff))


### Bug Fixes

* clear the remaining CodeQL alerts in files [#675](https://github.com/MrMint/cellar-assistant/issues/675) touches ([dcdf15c](https://github.com/MrMint/cellar-assistant/commit/dcdf15cb31f619c81ef3dc0c48bde0e569f3da5c))
* **client:** c3's guard-test findings ([7546154](https://github.com/MrMint/cellar-assistant/commit/7546154176db44bd8ed6d10357388fdf6126f7b4))
* **client:** haptics read reduced motion from useReducedMotion, not matchMedia ([30fa450](https://github.com/MrMint/cellar-assistant/commit/30fa45013248761ae2f65aadbf3c9e30b476ab4d))
* **client:** the three CodeQL alerts on [#749](https://github.com/MrMint/cellar-assistant/issues/749) ([cc50bd4](https://github.com/MrMint/cellar-assistant/commit/cc50bd4f782cf194c936015eedfd6163d9b1d97d))
* **deploy:** pull-deploy exports the release tree world-readable ([df79081](https://github.com/MrMint/cellar-assistant/commit/df79081ae60c291f77c825c7a39c7848d3bab423))
* **deploy:** pull-deploy exports the release tree world-readable ([40a1c91](https://github.com/MrMint/cellar-assistant/commit/40a1c91295dbc613e2925ced898599faa8c19f62))
* **home:** the count line formats without toLocale* (hydration-safety) ([c2b05c9](https://github.com/MrMint/cellar-assistant/commit/c2b05c94f174e266596601070513f9594a23db39))
* **item:** pane reads through useQuery; bottle dates through Timestamp ([ac74800](https://github.com/MrMint/cellar-assistant/commit/ac74800917b0b2966883fe08a000cef23d92f9a2))
* **me:** stamps recap row on kit tokens; setAvatar through useMutation ([ec62c5f](https://github.com/MrMint/cellar-assistant/commit/ec62c5f33627b07f41239d7effb37bf466ef4b34))
* **shell:** tab bar sits on the page surface, not the photo glass ([2502f7a](https://github.com/MrMint/cellar-assistant/commit/2502f7aba61d6e53decac57d318c82bed7c3cb5b))
* **test:** CodeQL findings on [#675](https://github.com/MrMint/cellar-assistant/issues/675) — crypto randomness in e2e, fixpoint tag stripping ([993172d](https://github.com/MrMint/cellar-assistant/commit/993172ddf4addf155485d5fbeae65903f69bf9ca))
* **test:** strip markup by scanning, not regex replace (CodeQL on [#675](https://github.com/MrMint/cellar-assistant/issues/675)) ([7122ddd](https://github.com/MrMint/cellar-assistant/commit/7122ddd644955a7635ef5e06ca29394dc60a1a82))
* **tokens:** tab bar height is the kit's 64, not 49 (H-6 from [#683](https://github.com/MrMint/cellar-assistant/issues/683)) ([b425465](https://github.com/MrMint/cellar-assistant/commit/b425465d086f345e9b9bc116cd5c2ba5ebf9435d))
* **ux-c:** drinking-window axis ends on the last real date (W-6) ([675b80b](https://github.com/MrMint/cellar-assistant/commit/675b80b3aef99507028825b8461e8f3983177292))
* **ux-c:** fback — browser Back types the traversal inside Next's own transition (E-6, W-9) ([0767bfc](https://github.com/MrMint/cellar-assistant/commit/0767bfc256dab6de2eba71f3a33f1c5f5b7e4a3c))
* **ux-c:** fmorph — only the pressed card carries the title morph name (W-8, H-23); fixes keep coords.accuracy (H-22) ([6a0b2a0](https://github.com/MrMint/cellar-assistant/commit/6a0b2a04b086bb688a7955bbbf82f050c21c8bf9))
* **ux-c:** fshell — nav-history records in the layout phase (E-6, W-9); m09/m08/m07-pour spec fixes (E-7, E-5, E-3); sealed rows keep list-row (H-19); drop rebuyOffer body (H-20) ([e758b84](https://github.com/MrMint/cellar-assistant/commit/e758b84bd4d84e35bb8b417844710001bad25aff))
* **ux-c:** new-place sheet shows the fix's accuracy when the caller has it (W-16) ([4836379](https://github.com/MrMint/cellar-assistant/commit/483637938a79982953ec3d852b19f0df7595c874))
* **ux-c:** search opens focused (W-12); accepted request leaves Incoming, request toast (W-13) ([18c21a5](https://github.com/MrMint/cellar-assistant/commit/18c21a5929c8c2c04fb9c09ee2c871c97f18f692))
* **ux-c:** Seen at refreshes after a log (W-14) and keeps its scan prompt when empty (W-15) ([494ab54](https://github.com/MrMint/cellar-assistant/commit/494ab54e7ac5b549c3145c469099c414a4486b56))
* **ux-c:** steep guide adds the board's re-steep line where the table has one (W-23) ([da198ef](https://github.com/MrMint/cellar-assistant/commit/da198efe17d412d84a823a7aeec71205525ccda4))
* **ux-c:** success sheet says Add another after a typed-in add (W-21) ([064f2ae](https://github.com/MrMint/cellar-assistant/commit/064f2ae623337d00ab806e22ce4b7dc71869a39f))
* **ux-c:** tea and coffee pages use their own words: tin/bag, Steep/Brew, cup, Best by (W-20) ([de5c100](https://github.com/MrMint/cellar-assistant/commit/de5c1008bbfd0df78d28c913e3a0947d0faea76f))
* **ux-c:** W-1 Compare is not offered for an unrated pick, and an empty band saves only on a tap ([ef6ce8d](https://github.com/MrMint/cellar-assistant/commit/ef6ce8db8030c0c465a0c1a290239805e27c4cbc))
* **ux-c:** W-10 the tier list page has Back, like every other pushed page ([557fca8](https://github.com/MrMint/cellar-assistant/commit/557fca8d030902fc5ebb132ebeca746ebe9bd8df))
* **ux-c:** W-17 recap chips cased as the item page prints them; W-18 a stamp reads as a tier (3+) ([3c73e1b](https://github.com/MrMint/cellar-assistant/commit/3c73e1bee4dc04adae168e01ee4be86676852180))
* **ux-c:** W-19 a cloned list is named as a copy, with its owner (Sam's reds (from Sam)) ([7dabd77](https://github.com/MrMint/cellar-assistant/commit/7dabd77b47297734f6aacd76f77223bd16a3380d))
* **ux-c:** W-22 an insights job that produced nothing is a calm line on Home, not an error card ([78c69d9](https://github.com/MrMint/cellar-assistant/commit/78c69d9a8e6793d743db74fb7698127e53f86997))


### Reverts

* **bar:** leave ItemCocktails.tsx to the lead (check.json owns names it without .tsx) ([e3b0152](https://github.com/MrMint/cellar-assistant/commit/e3b0152225dc98f3588e0f51d85f8dd0152a7963))

## [0.59.0](https://github.com/MrMint/cellar-assistant/compare/v0.58.5...v0.59.0) (2026-10-08)


### Features

* **ai:** local text+image embeddings via llama-server (Qwen3-VL-Embedding-2B) ([22a68dd](https://github.com/MrMint/cellar-assistant/commit/22a68dda012d19674556e1fa7383342d9145263e))
* **auth:** AUTH_PASSWORD_MODE — social-first sign-in, signin-only in production ([64013f1](https://github.com/MrMint/cellar-assistant/commit/64013f1028b71645de1050fa84f4015c947b6da3))
* **client:** restore the /search Photo button and the onboarding photo match (G32) ([4b474cb](https://github.com/MrMint/cellar-assistant/commit/4b474cb3124e897a7821d086ad5a9360c567eccb))
* **deploy:** pull-based deploy on Loki; delete the self-hosted-runner deploy job ([efb24ad](https://github.com/MrMint/cellar-assistant/commit/efb24ad81b86b214ee829a76a3fabfe7bd5ca1ef))
* migrate off Nhost to the self-hosted Dapr-actor stack ([b2c5f54](https://github.com/MrMint/cellar-assistant/commit/b2c5f5411781ac308847f50d01def6074c9450cf))
* migrate off Nhost/Hasura onto Dapr actors on a self-hosted stack ([bb52163](https://github.com/MrMint/cellar-assistant/commit/bb52163fb17c650943b12956a596a694ac77d2e5))
* **places:** Google pre-fill on create-place (G21), photo resume for migrated places, map list paging ([c6e7d66](https://github.com/MrMint/cellar-assistant/commit/c6e7d66c5e45a8d1598ab36edd908f696aeac101))
* **search:** image search (G32) - photo embedded alone, matched against item and per-photo vectors ([cc37ccf](https://github.com/MrMint/cellar-assistant/commit/cc37ccfbb9e61d2041304ab0dfc30374d13e293b))
* **search:** restore the discovery section — Recent Activity and Nearby Places (UI parity G31) ([45a7b0f](https://github.com/MrMint/cellar-assistant/commit/45a7b0f60ccd26ec7851baba4f0a7951457a411e))


### Bug Fixes

* **actors:** the routing boot check fails closed on every route shape ([b12523e](https://github.com/MrMint/cellar-assistant/commit/b12523e2a492674ec2db23e2e6ae12aca917a563))
* **analysis:** repo-only programs resolve workspace packages without node_modules ([17e6f40](https://github.com/MrMint/cellar-assistant/commit/17e6f40ce15b0f040e551d2b1c3e88460861b658))
* **client:** /friends and the cellar co-owner picker read every friend ([7eb1765](https://github.com/MrMint/cellar-assistant/commit/7eb1765c4c0c9667d48855d2bb76c73896e92fa1))
* **client:** ai-generator ingredient count and read-back error; breadcrumb comment ([9088dd7](https://github.com/MrMint/cellar-assistant/commit/9088dd7f951f7e9488c31f7bffb3415650087063))
* **client:** bottle-page "Add photo" mounts the live camera again ([52a58f5](https://github.com/MrMint/cellar-assistant/commit/52a58f5fc3e965e99edb650534e32124fcc48141))
* **client:** cache the copied maplibre worker with the build; survive no WebGL2 ([cf41e91](https://github.com/MrMint/cellar-assistant/commit/cf41e9184a0c05f1140aeab02ad15abf477a7cd9))
* **client:** former-password-user note offers Google or Discord, not Facebook ([46a6b04](https://github.com/MrMint/cellar-assistant/commit/46a6b04558fc53a7534256bc12f4af9501e4e45b))
* **client:** item, bottle and brand pages read their lists to the end ([8ee559a](https://github.com/MrMint/cellar-assistant/commit/8ee559a8ffab196db15bc2cd780571eca1fdf21c))
* **contracts:** canonicalBarcodeCode trims in linear time (CodeQL js/polynomial-redos) ([2cdb344](https://github.com/MrMint/cellar-assistant/commit/2cdb344f39adc7ce092afbb508be6252fccd89fc))
* **db:** build every database from the checked-in baseline by default ([6434dd5](https://github.com/MrMint/cellar-assistant/commit/6434dd508f4829ef6294dda04ec417daa92b234d))
* **deps:** bump Dapr runtime to 1.18.4 and otel-lgtm to 0.35.0 ([e895ce9](https://github.com/MrMint/cellar-assistant/commit/e895ce9e0ae27941ad3fed89e12359c1afa13b1a))
* **deps:** bump every npm dependency to its newest non-major release ([ab7209c](https://github.com/MrMint/cellar-assistant/commit/ab7209cd6911e83872bd7b57de1556b52a8ae717))
* **deps:** bump graphql 16.14.2 -&gt; 17.0.2 ([880d36d](https://github.com/MrMint/cellar-assistant/commit/880d36d3ca8884debc2202cd7057ee163b80938e))
* **deps:** bump maplibre-gl 5.24.0 -&gt; 6.12.0 and self-host its worker ([57b646d](https://github.com/MrMint/cellar-assistant/commit/57b646da050feb6bd258671820e533679d21e163))
* **deps:** full dependency bump — npm, graphql 17, express 5, Actions, Dapr 1.18.4, otel-lgtm 0.35.0 ([526dab7](https://github.com/MrMint/cellar-assistant/commit/526dab70861e3721e2751e161d7d90ceaf041c58))
* **deps:** maplibre-gl 6.12.0 with a self-hosted worker (stacked on [#640](https://github.com/MrMint/cellar-assistant/issues/640)) ([32dde21](https://github.com/MrMint/cellar-assistant/commit/32dde211e19058658bfdfc3984d9d7ffc880558b))
* **deps:** move the actor host to express 5.2.1 ([3e9abcb](https://github.com/MrMint/cellar-assistant/commit/3e9abcb5534c3aea1826a49dcbfc8f71090cd4d5))
* **infra:** pass GOOGLE_PLACES_API_KEY to the actor host ([b95411e](https://github.com/MrMint/cellar-assistant/commit/b95411e56741909ed541af905d9a32f730217a8b))
* **items:** only public photos go into an item's shared vector (G32 follow-up) ([53e5dad](https://github.com/MrMint/cellar-assistant/commit/53e5dade48b695d08eca3deeb66be212c5249801))
* **places:** put fefdd1fe's G21 contract and SDL hunks where they belong ([69c0bb8](https://github.com/MrMint/cellar-assistant/commit/69c0bb8b7cf896d26386eba7a176f60992b72ab2))
* **recipes,brands:** /recipes newest first again; /brands search holds 200 ([af2656f](https://github.com/MrMint/cellar-assistant/commit/af2656f3b22ab666dcfc6fb0035fd92eb229b431))
* **search:** search photos are discarded after use and reaped at 24h (G32 follow-up) ([657063e](https://github.com/MrMint/cellar-assistant/commit/657063e4218814eaf9e22b56aab8a7091e13ab62))
* **stack:** recreating the shared client no longer orphans its loopback sidecar ([2265516](https://github.com/MrMint/cellar-assistant/commit/2265516371c17c290f7f449ee2b5786f2cd4bf68))


### Performance Improvements

* **files:** six-day read-URL window so Vercel's image cache stops thrashing daily ([b552936](https://github.com/MrMint/cellar-assistant/commit/b5529367f2f3737ce482d3ac65276e9e63177e51))
* **files:** six-day read-URL window so Vercel's image cache stops thrashing daily ([67aa97b](https://github.com/MrMint/cellar-assistant/commit/67aa97bd88a01c33e572d4abc6a4a71fe6971d82))
* **files:** stable per-window read URLs with Cache-Control; item photos back on next/image ([624bc83](https://github.com/MrMint/cellar-assistant/commit/624bc830be0c190aeed6a2fd23f30c5aa38fb20e))

## [0.58.5](https://github.com/MrMint/cellar-assistant/compare/v0.58.4...v0.58.5) (2026-07-17)


### Bug Fixes

* **functions:** close authentication bypass in requireAuth ([67ac1e8](https://github.com/MrMint/cellar-assistant/commit/67ac1e87829a98e7f3abfacb84abc01d6a650b01))
* **functions:** close authentication bypass in requireAuth ([b4aed2f](https://github.com/MrMint/cellar-assistant/commit/b4aed2fa30e28ebe6b74ce4a4c82e32647ef847f))
* **functions:** Fail closed on webhook auth via validateWebhookAuth() ([013f02d](https://github.com/MrMint/cellar-assistant/commit/013f02de5b8eda82a1c70b32b69b769f1051e66e))
* **functions:** Fail closed on webhook auth via validateWebhookAuth() ([c48df48](https://github.com/MrMint/cellar-assistant/commit/c48df48b7fb805fc351ae2d84e8730214df5016b))
* **lint:** clear all biome warnings and repair stale files.includes glob ([5afa603](https://github.com/MrMint/cellar-assistant/commit/5afa60328da16e4371cb2614bf3ea98a6ebcef37))
* **lint:** clear all biome warnings and repair stale files.includes glob ([cdf6bc5](https://github.com/MrMint/cellar-assistant/commit/cdf6bc5ef3c6d16eb6b2247a5fcd7ec04a034fad))

## [0.58.4](https://github.com/MrMint/cellar-assistant/compare/v0.58.3...v0.58.4) (2026-07-17)


### Bug Fixes

* **infra:** Pin Hasura to v2.49.2-ce to unblock Nhost deploy ([2092003](https://github.com/MrMint/cellar-assistant/commit/2092003b110005625082467438a23edb3b5516c7))
* **infra:** Pin Hasura to v2.49.2-ce to unblock Nhost deploy ([e2b7e9a](https://github.com/MrMint/cellar-assistant/commit/e2b7e9a1964bdce91f5095d22a327c260e967b5c))

## [0.58.3](https://github.com/MrMint/cellar-assistant/compare/v0.58.2...v0.58.3) (2026-07-17)


### Bug Fixes

* **deps:** release widespread dependency bumps across root, functions & infra ([3e2b64d](https://github.com/MrMint/cellar-assistant/commit/3e2b64dc8459036e103b66960f9cd10afb162f54))
* **deps:** release widespread dependency bumps across root, functions & infra ([91ca9f1](https://github.com/MrMint/cellar-assistant/commit/91ca9f170dc8fbfa6d4d9862c1bb5cbd60f3e79d))

## [0.58.2](https://github.com/MrMint/cellar-assistant/compare/v0.58.1...v0.58.2) (2026-06-20)


### Bug Fixes

* **brands:** drop place_brands_aggregate from the list query (cloud-safe) ([0c79001](https://github.com/MrMint/cellar-assistant/commit/0c79001d78bc95d2054de62daa6a1880b6af915b))
* **brands:** make brand pages work everywhere + reconcile place_brands schema ([a226496](https://github.com/MrMint/cellar-assistant/commit/a22649617f250f886449d2c207e4b2ff543c0eeb))
* **brands:** render brand detail even when place_brands relationship is absent ([b3c557b](https://github.com/MrMint/cellar-assistant/commit/b3c557bf5fc0d2bbcd756c0dcf5a7f1b0aedba79))
* **brands:** track place_brands relationships and select real place fields ([9d7667b](https://github.com/MrMint/cellar-assistant/commit/9d7667b007bfd6425811779deaa9fd75e52d9b84))

## [0.58.1](https://github.com/MrMint/cellar-assistant/compare/v0.58.0...v0.58.1) (2026-06-19)


### Bug Fixes

* **brands:** select canonical child_brands relationship (hotfix for v0.58.0) ([0ce27d2](https://github.com/MrMint/cellar-assistant/commit/0ce27d253b919a867d7678209de10110cd128097))
* **brands:** select canonical child_brands relationship in BrandHierarchy ([ad8b14f](https://github.com/MrMint/cellar-assistant/commit/ad8b14f1c35d4a33f409a34075b94229ec70f211))

## [0.58.0](https://github.com/MrMint/cellar-assistant/compare/v0.57.1...v0.58.0) (2026-06-19)


### Features

* **brands:** brands pages, onboarding brand picker, and dup-safe brand creation ([aaebe8b](https://github.com/MrMint/cellar-assistant/commit/aaebe8bdf14a9d05bad71e7c7d37746b021c8946))
* **brands:** brands pages, onboarding brand picker, and dup-safe brand creation ([cb7bcab](https://github.com/MrMint/cellar-assistant/commit/cb7bcaba6cf6f12660fcd34f25cc3d95f2967ea4))

## [0.57.1](https://github.com/MrMint/cellar-assistant/compare/v0.57.0...v0.57.1) (2026-06-14)


### Bug Fixes

* **tea,sake:** generate enum GraphQL types so dropdowns and AI onboarding work ([4a1530a](https://github.com/MrMint/cellar-assistant/commit/4a1530a8110ad1945537933cd40dbf722a5588c9))
* **tea,sake:** generate enum GraphQL types so dropdowns and AI onboarding work ([7693f3b](https://github.com/MrMint/cellar-assistant/commit/7693f3b883453efa833746e4a34cca8c05013a67))

## [0.57.0](https://github.com/MrMint/cellar-assistant/compare/v0.56.0...v0.57.0) (2026-06-07)


### Features

* add items to tier lists from item & place detail pages ([8d81359](https://github.com/MrMint/cellar-assistant/commit/8d81359bbc39fc0550899331d2a623d98f161cd2))
* add items to tier lists from item & place detail pages ([295598b](https://github.com/MrMint/cellar-assistant/commit/295598bc5fa04004080dc51d62f8099e00f9b463))


### Bug Fixes

* **migrations:** make place_vectors 768 conversion safe on fresh replays ([eaa240d](https://github.com/MrMint/cellar-assistant/commit/eaa240d52910e1ada8be8409317b8e25c70afd52))
* **migrations:** make place_vectors 768 conversion safe on fresh replays ([e7acf13](https://github.com/MrMint/cellar-assistant/commit/e7acf138b41501ed99b91d2e0966e3c1a6d8cc8c))
* pass userId to AddToTierListModal from place detail callers ([eedf759](https://github.com/MrMint/cellar-assistant/commit/eedf759df754b40bb7f039e71a96d8a8d5756460))

## [0.56.0](https://github.com/MrMint/cellar-assistant/compare/v0.55.0...v0.56.0) (2026-06-04)


### Features

* align standalone tea and sake item detail pages with other types ([069edf5](https://github.com/MrMint/cellar-assistant/commit/069edf5d22613fd9482cd299479da63dc065191f))
* align standalone tea and sake item detail pages with other types ([aa0d18a](https://github.com/MrMint/cellar-assistant/commit/aa0d18afb880675b7103e51c2b6bc0fa3ceb8c58))

## [0.55.0](https://github.com/MrMint/cellar-assistant/compare/v0.54.0...v0.55.0) (2026-06-04)


### Features

* align tea and sake cellar item detail pages with other item types ([0425707](https://github.com/MrMint/cellar-assistant/commit/042570722f91687a626d5e53876e4f5134137798))
* align tea and sake item detail pages with other item types ([700d89c](https://github.com/MrMint/cellar-assistant/commit/700d89cbd93ad80abdcad35f8f5d681d356e8067))

## [0.54.0](https://github.com/MrMint/cellar-assistant/compare/v0.53.3...v0.54.0) (2026-06-03)


### Features

* add sake and tea placeholder images ([df8c309](https://github.com/MrMint/cellar-assistant/commit/df8c309b3b65f0132c1e8cd0eadccb2e70613079))
* add sake and tea placeholder images ([783fcb5](https://github.com/MrMint/cellar-assistant/commit/783fcb553b40748d8091b84acafbb2318399f122))

## [0.53.3](https://github.com/MrMint/cellar-assistant/compare/v0.53.2...v0.53.3) (2026-06-03)


### Bug Fixes

* Declare graphql and convert as functions dependencies ([f160013](https://github.com/MrMint/cellar-assistant/commit/f1600135028e7c87ca6d7d972a866b04a763c125))
* Declare graphql and convert as functions dependencies ([a20872c](https://github.com/MrMint/cellar-assistant/commit/a20872c5118519cc9c22e206f0620f7de02ef619))

## [0.53.2](https://github.com/MrMint/cellar-assistant/compare/v0.53.1...v0.53.2) (2026-06-03)


### Bug Fixes

* Pin functions build to pnpm 10 to clear pnpm 11 build-scripts gate ([5885de6](https://github.com/MrMint/cellar-assistant/commit/5885de67ffb98893a2aab3d80028f2c3903c3471))
* Pin functions build to pnpm 10 to clear pnpm 11 build-scripts gate ([11c0cf0](https://github.com/MrMint/cellar-assistant/commit/11c0cf01f3e2eceeca0cba9e9d2b6abb2ec968eb))

## [0.53.1](https://github.com/MrMint/cellar-assistant/compare/v0.53.0...v0.53.1) (2026-06-03)


### Bug Fixes

* Drop obsolete brace-expansion override; handle pnpm 11 build scripts ([42d752f](https://github.com/MrMint/cellar-assistant/commit/42d752f4b920d5ff4ca01185a686d7a12a853d58))
* Drop obsolete brace-expansion override; handle pnpm 11 build scripts ([8d43de9](https://github.com/MrMint/cellar-assistant/commit/8d43de9d5bc1d323d49bc9f731482182ad0b116b))
* move cellar edit button inline after name to avoid overlap ([8df0bd1](https://github.com/MrMint/cellar-assistant/commit/8df0bd12b8937c753deb970920b1038e73a8fbd5))
* move cellar edit button inline after name to avoid overlap ([eb813c6](https://github.com/MrMint/cellar-assistant/commit/eb813c62e1c9e5509668de94f88a111b41a121c7))

## [0.53.0](https://github.com/MrMint/cellar-assistant/compare/v0.52.1...v0.53.0) (2026-06-03)


### Features

* add tea as a new item type ([87f7042](https://github.com/MrMint/cellar-assistant/commit/87f7042e7f7c8ea2af96b5b1ed73d31eb1cd077e))
* add tea as a new item type ([07e142d](https://github.com/MrMint/cellar-assistant/commit/07e142d61f0eeb6ea403eb94f9ab280e541f9dd6))
* **ai:** use gemini-3.5-flash for high quality tier ([0018d84](https://github.com/MrMint/cellar-assistant/commit/0018d84401a48432480133dead4ecea2be4cdaa9))
* **ai:** use gemini-3.5-flash for high quality tier ([6cc020d](https://github.com/MrMint/cellar-assistant/commit/6cc020d8e8fb1cb296d91b320a3b4c72c49e744d))


### Bug Fixes

* generate vectors for sake items ([5c2b1f0](https://github.com/MrMint/cellar-assistant/commit/5c2b1f0d8a015c61231bc1590199a7d974a2aae2))
* generate vectors for sake items ([0e5a8f2](https://github.com/MrMint/cellar-assistant/commit/0e5a8f236df9cf7635d526ddf8c8b6ce50a60560))
* Migrate functions pnpm overrides/build config for pnpm 11 deploy ([5e52212](https://github.com/MrMint/cellar-assistant/commit/5e522122406f89cece050097dbbd02f58bbe9fb9))
* Migrate functions pnpm overrides/build config for pnpm 11 deploy ([41802d6](https://github.com/MrMint/cellar-assistant/commit/41802d68d1e42ed195e5bb0892112c2a2fb38196))

## [0.52.1](https://github.com/MrMint/cellar-assistant/compare/v0.52.0...v0.52.1) (2026-06-03)


### Bug Fixes

* Bump Nhost functions Node runtime to 22 to fix deploy ([9e3a876](https://github.com/MrMint/cellar-assistant/commit/9e3a876f48c6978842e2792576ce4f6e08f26057))
* Bump Nhost functions Node runtime to 22 to fix deploy ([9968cbc](https://github.com/MrMint/cellar-assistant/commit/9968cbc5d746274416cece00b8c7dc8be1f5dc77))

## [0.52.0](https://github.com/MrMint/cellar-assistant/compare/v0.51.0...v0.52.0) (2026-06-02)


### Features

* Cache location and auth cleanup ([c9a2d76](https://github.com/MrMint/cellar-assistant/commit/c9a2d769605f36f7e3f1f234d91ce57fd925e519))
* Cellar page redesign ([e627528](https://github.com/MrMint/cellar-assistant/commit/e627528d8afa57236766b7a76f22211f9c737432))
* Link tier list activity cards to tier list with item highlight ([eb32d9e](https://github.com/MrMint/cellar-assistant/commit/eb32d9e30f98d2ee2a946fa8b42f88d35167811c))
* Show place photos in recent activity tier list cards ([af2bbd7](https://github.com/MrMint/cellar-assistant/commit/af2bbd71a683d8a06a7594cf922bd20671d8dc1d))


### Bug Fixes

* Add type declaration for [@fontsource](https://github.com/fontsource) side-effect imports ([c3e8d06](https://github.com/MrMint/cellar-assistant/commit/c3e8d06811195145e7db81e4c9491c2663f77315))
* Attempt to fix refresh race condition ([2d06772](https://github.com/MrMint/cellar-assistant/commit/2d0677227dd4fe604cb04ecc0c85dc0ffa0ac625))
* Self-host zxing-wasm for the barcode scanner fallback ([abc919e](https://github.com/MrMint/cellar-assistant/commit/abc919ea9c5e253c8d78006219979c8f750b0627))
* Use 100dvh instead of 100vh for mobile Safari viewport ([5cd9539](https://github.com/MrMint/cellar-assistant/commit/5cd953939c0a81167cce0c2ce732c78abd9af899))
* Use 100dvh instead of 100vh for mobile Safari viewport ([e5b5f10](https://github.com/MrMint/cellar-assistant/commit/e5b5f1061b97057a42259846f7ce1e9bc96bedf7))

## [0.51.0](https://github.com/MrMint/cellar-assistant/compare/v0.50.0...v0.51.0) (2026-03-16)


### Features

* Adds enriched data to tier list features ([2223a65](https://github.com/MrMint/cellar-assistant/commit/2223a65aa194cb3fcfbf58b61212c870a2c37e6b))
* Adds path to create an item outside of cellar ([17e9243](https://github.com/MrMint/cellar-assistant/commit/17e924390d1694880141683343ae011c2803d2e0))
* Adds scroll restore to other pages ([c74e993](https://github.com/MrMint/cellar-assistant/commit/c74e99346a74b8afeaf49bca1f05e875ae312a30))
* Adds subtitle to item cards ([0a69365](https://github.com/MrMint/cellar-assistant/commit/0a69365c3db00147d5a1fe0edfa0944f1617e131))
* Big search by name improvements on map ([f869b36](https://github.com/MrMint/cellar-assistant/commit/f869b3640919fcdc404f5e28a565f8fab1316c4a))
* Bump item processing quality to medium ([7bb3308](https://github.com/MrMint/cellar-assistant/commit/7bb330860ed4ed22d612ae145c0de0d307e3cb34))
* Cache images in service worker ([42f709d](https://github.com/MrMint/cellar-assistant/commit/42f709d979ab3ad9ed2a78f4d81076d0d6d03203))
* Cleans up search page ([a863bfc](https://github.com/MrMint/cellar-assistant/commit/a863bfcfa50ac19e8d6d746cd2138b36f2070234))
* Gives extra weight to name trigram match on places ([1e13a2d](https://github.com/MrMint/cellar-assistant/commit/1e13a2d7f0c320a7d7b827df21bc8cc934b1a7a0))
* Improves cellar scroll restore ([2144f35](https://github.com/MrMint/cellar-assistant/commit/2144f3505aeeae45a72e3056e983aa6b0b69920a))
* Link brands in re-process ([15590c9](https://github.com/MrMint/cellar-assistant/commit/15590c98ad4b8c100b559ceaee16b11b011e1e45))
* Model updates ([58f0dcf](https://github.com/MrMint/cellar-assistant/commit/58f0dcf93587b055b76f79cfb2f863d8f882dbc5))
* More search page improvements ([dacab89](https://github.com/MrMint/cellar-assistant/commit/dacab89ae792238609658c1369600269a3603bbc))
* Onboarding reprocess feature ([7bf3309](https://github.com/MrMint/cellar-assistant/commit/7bf3309f5096e20c02c10fc6a31f942f321dcc52))
* Reduce map calls while zoom/pan ([c69dee6](https://github.com/MrMint/cellar-assistant/commit/c69dee6d7936b2dd6230486d97de01b40c264bb7))
* Route avatars through next image cache ([d1a7223](https://github.com/MrMint/cellar-assistant/commit/d1a7223a2c23f6cd9a68acd1a902f4c0dfb51601))
* Routes nhost images through vercel ([2820c81](https://github.com/MrMint/cellar-assistant/commit/2820c8177f8cfe1017894af09e7d395a4f418224))
* Search improvements and add to tier list bug fix ([7b60ef3](https://github.com/MrMint/cellar-assistant/commit/7b60ef379bcd2d47df10b08b98505da395dd7532))
* Search page v2 ([fdfe991](https://github.com/MrMint/cellar-assistant/commit/fdfe99194b27e842501bf3676d317d1262dac18a))
* Some cleanup ([464f8db](https://github.com/MrMint/cellar-assistant/commit/464f8db2704b50eb563b25032b5539d567523246))
* Store re-process info ([22abe6b](https://github.com/MrMint/cellar-assistant/commit/22abe6bf65505424d0f050f42c075424a4afbdb2))
* Testing virtualized cellar items ([9c93169](https://github.com/MrMint/cellar-assistant/commit/9c9316930ab6e73cc5cb73f8093cc1992357caff))
* Tier list analysis ([1be1bda](https://github.com/MrMint/cellar-assistant/commit/1be1bda54d173a26deb4bec7919810107081f1b1))
* Update items during re-process ([e1c24fb](https://github.com/MrMint/cellar-assistant/commit/e1c24fb6f9af9ad5bfefa1ab7005bce811f97fad))
* Update PWA settings ([b0babe7](https://github.com/MrMint/cellar-assistant/commit/b0babe73d00649954bcfa46c8afb22f8c17b95f1))
* Virtualizes and scroll restores more pages ([419f78c](https://github.com/MrMint/cellar-assistant/commit/419f78cb37aaf4dee21df29d75bc04fa8aede457))
* Wires up google places api ([fbc9d61](https://github.com/MrMint/cellar-assistant/commit/fbc9d61499511c431cc6acf8abd59664bb9ed5f6))


### Bug Fixes

* Allow resuming failed reprocessing ([f6c6f4f](https://github.com/MrMint/cellar-assistant/commit/f6c6f4fdc8b013225633c3deb852af0321953b97))
* Cellar item page nav cleanup ([7505ef7](https://github.com/MrMint/cellar-assistant/commit/7505ef76353277d7888d048bce8ffe9a2271f445))
* Fix error on tier list page ([03ad0b8](https://github.com/MrMint/cellar-assistant/commit/03ad0b8e5048147852a051b99f29e8ad7ecac01c))
* Fix redirect ([eb20bc9](https://github.com/MrMint/cellar-assistant/commit/eb20bc9360d3c9f24f33b18f61be9788563db660))
* Fixes missing migrations ([011297e](https://github.com/MrMint/cellar-assistant/commit/011297e9b2af2b3e631737a8d77a5fc06b413512))
* Fixes stale tier list bug ([6d5bcd3](https://github.com/MrMint/cellar-assistant/commit/6d5bcd3d9d4381f0ab025ee289a6fd674a5e58dd))
* Fixes tier list drag and drop error ([1f945e8](https://github.com/MrMint/cellar-assistant/commit/1f945e81750acc103b6e945dc6724a8cc658a5cc))
* Follow up fix on the service worker caching ([2e94ae8](https://github.com/MrMint/cellar-assistant/commit/2e94ae801ddada7f8c7ffa47986bb1b1210dca29))
* Improves image caching ([b47af1a](https://github.com/MrMint/cellar-assistant/commit/b47af1a89779745828eb5a8e84ff883f1ba04b2a))
* Tier list and map fixes ([53c2672](https://github.com/MrMint/cellar-assistant/commit/53c267266d85cc8f92423ea550407d7e6d9be87f))
* Tier list fixes ([da0243d](https://github.com/MrMint/cellar-assistant/commit/da0243d9c1bce6308a2bed74802ae23d9ca14691))

## [0.50.0](https://github.com/MrMint/cellar-assistant/compare/v0.49.0...v0.50.0) (2026-02-10)


### Features

* Adds caching to search vectors ([d761a73](https://github.com/MrMint/cellar-assistant/commit/d761a731541461ff792e30fda5a510b15d2c2b77))
* Implements tier lists ([478d1d2](https://github.com/MrMint/cellar-assistant/commit/478d1d201fff9346461ddcce0eba65d4c6fb6aea))
* Improve map clustering at high zoom ([392eee1](https://github.com/MrMint/cellar-assistant/commit/392eee1da5f76f409c3c95705b97ccebbe6e7537))
* Improves categorization and map clustering ([b259824](https://github.com/MrMint/cellar-assistant/commit/b2598249c25455686e81bd195bd32352f0dc6a57))
* Improves place item scoring ([23f618e](https://github.com/MrMint/cellar-assistant/commit/23f618e48400cb916a417a8550d542f4aeac2287))
* Map and menu match improvements ([a641a47](https://github.com/MrMint/cellar-assistant/commit/a641a47abddb5e5a9195e5387962c1a72c5d4ca5))
* Map improvements ([1ad6a0c](https://github.com/MrMint/cellar-assistant/commit/1ad6a0c85aef97db1fb2591fad8f8ddb45978d69))
* Map mobile UX improvements ([bc018c1](https://github.com/MrMint/cellar-assistant/commit/bc018c12e120a7d363f2a009baae51ba3492b02a))
* Map render performance improvements ([acde1a5](https://github.com/MrMint/cellar-assistant/commit/acde1a5c7e22fd337c3b3514d89da9ba8b9313d3))
* Marker poi changes ([c21a326](https://github.com/MrMint/cellar-assistant/commit/c21a326f7526b7fd05b7cf419f8732720ac8f119))
* Migrates to maplibre-gl ([d1f71a5](https://github.com/MrMint/cellar-assistant/commit/d1f71a55ab304687a21a1635876958b4b5c73de1))
* Moves cellar items page server side ([49f4cc1](https://github.com/MrMint/cellar-assistant/commit/49f4cc176625712bdd72e98eea9e71b2a44b99ed))
* Perf tweaks ([e306137](https://github.com/MrMint/cellar-assistant/commit/e3061374d9855b4d680566698bbb81b334f4c3a7))
* Semantic map search ([0ce3f99](https://github.com/MrMint/cellar-assistant/commit/0ce3f991e67d15cc6bfd1f64c6ec7369639ae702))
* Tier list lock & More map improvements ([444a271](https://github.com/MrMint/cellar-assistant/commit/444a271d38739753c97eaabda49396615547f287))
* Updates map poi markers ([4a79e46](https://github.com/MrMint/cellar-assistant/commit/4a79e464e47a3c65457730be23936c983a16e544))


### Bug Fixes

* Bumps to 20gb ([a54846d](https://github.com/MrMint/cellar-assistant/commit/a54846da7a8dab7b0eb6be12cbbf1c82aabb2e81))
* Disables animations on mobile ([fdeee23](https://github.com/MrMint/cellar-assistant/commit/fdeee236a57162cb48b372e2a06728dc0a7c7c94))
* Fixes bug in category seed ([165c9ef](https://github.com/MrMint/cellar-assistant/commit/165c9ef0bee819de4dc642d4c1733abf4b14d7cf))
* Fixes build error and redirect ([d649f27](https://github.com/MrMint/cellar-assistant/commit/d649f2764b6480b6549d986af7595a9224a1518a))
* Fixes friend page ([e367e0e](https://github.com/MrMint/cellar-assistant/commit/e367e0e9597a511537b352d6e455e4bc2066ada1))
* Fixes migration ([d37a6f7](https://github.com/MrMint/cellar-assistant/commit/d37a6f7bba2a64eb2228761b08fcdb1cace625de))
* Fixes partial migration ([70dda7d](https://github.com/MrMint/cellar-assistant/commit/70dda7df302225b26ec269e55b6e96323a1e944d))
* Fixes perf ([b136b1b](https://github.com/MrMint/cellar-assistant/commit/b136b1b44612852ebc234b12565867f3c00a99e6))
* Fixes semantic search ([31ed638](https://github.com/MrMint/cellar-assistant/commit/31ed6385a7b9f52108810802a82390dc8589dadf))
* Fixing vercel build errors ([1835c00](https://github.com/MrMint/cellar-assistant/commit/1835c00ce6e22ac6e0e423a6d7100e2359f8418a))
* Mobile perf issues ([e0f7d78](https://github.com/MrMint/cellar-assistant/commit/e0f7d78d41c873027884eafb064b6b52c48aed46))
* More perf hacks ([12d6c6f](https://github.com/MrMint/cellar-assistant/commit/12d6c6f083cf18671f73e046bd08504aeb61bdaf))
* More perf improvements ([b150622](https://github.com/MrMint/cellar-assistant/commit/b1506228c50e43e33a20ec7bef1d6c1ecab1382e))
* Reduces place refresh batch sizes ([47f38d3](https://github.com/MrMint/cellar-assistant/commit/47f38d34ae451f20baa0e135a51d9cbc6a74dea9))

## [0.49.0](https://github.com/MrMint/cellar-assistant/compare/v0.48.9...v0.49.0) (2026-02-03)


### Features

* Adds brand detection and linking ([80baad2](https://github.com/MrMint/cellar-assistant/commit/80baad2048df4b29d7f5f232ecb924b46897d2a7))
* Adds concurrency limiters ([3374f53](https://github.com/MrMint/cellar-assistant/commit/3374f5321c2bebbb303f90fe3e6d49059fbd03aa))
* Camera improvements ([3a60021](https://github.com/MrMint/cellar-assistant/commit/3a6002113dfa2a6d0f0be72b64d0948da5d677a4))
* Improves scroll restoration ([374c8dc](https://github.com/MrMint/cellar-assistant/commit/374c8dc9aa8064fcac033fb8c3755dbd5b63a5fe))
* Major additions ([0674a84](https://github.com/MrMint/cellar-assistant/commit/0674a84d61b93583d776e35abde2b5ce8ab51459))
* Migrates to gemini 3 models ([4bb690e](https://github.com/MrMint/cellar-assistant/commit/4bb690e4d83b28d21020b0fed2f07866dbff3b5c))
* Migrates to gemini for text embeddings ([fb7f3c4](https://github.com/MrMint/cellar-assistant/commit/fb7f3c4f8b19243dd85c801d7bb18a77feeda94b))
* Migrates to server actions for mutations ([ed843c7](https://github.com/MrMint/cellar-assistant/commit/ed843c7787f5d40b32566856d6994c0388804a07))


### Bug Fixes

* auth ([1db8fb3](https://github.com/MrMint/cellar-assistant/commit/1db8fb31235fc203788b1f207b91bd3dd653bbf5))
* Auth ([560c01c](https://github.com/MrMint/cellar-assistant/commit/560c01c5ed86f8c3b0264d01d9150ad57acdd7c0))
* Bundle shared packages for Nhost functions deployment ([2642f91](https://github.com/MrMint/cellar-assistant/commit/2642f916249a785e6307c657836d4a542070146c))
* **deps:** update dependency @fontsource/inter to v5.1.1 ([e9d5419](https://github.com/MrMint/cellar-assistant/commit/e9d5419b8dd45b26b8850fa06e0a5e1d0a1a8e37))
* **deps:** update dependency @fontsource/inter to v5.1.1 ([6c23013](https://github.com/MrMint/cellar-assistant/commit/6c230130609035a66ebc2486d8f0283869e200c6))
* **deps:** update dependency @mui/joy to v5.0.0-beta.51 ([1c27ce2](https://github.com/MrMint/cellar-assistant/commit/1c27ce2a8d3cacc29b4ca20b42e346cbf924e28d))
* **deps:** update dependency @mui/joy to v5.0.0-beta.51 ([5a13afb](https://github.com/MrMint/cellar-assistant/commit/5a13afbd2c2d9feec01fddb8efc0113f39fec682))
* **deps:** update dependency @nhost/nextjs to v2.1.24 ([637e1fa](https://github.com/MrMint/cellar-assistant/commit/637e1fa1c3eff466991ae89e0bb618f909af9306))
* **deps:** update dependency @nhost/nextjs to v2.1.24 ([6fbf0df](https://github.com/MrMint/cellar-assistant/commit/6fbf0df5264be29d63c5e49563d398948d63a7fa))
* **deps:** update dependency eslint to v8.57.1 ([43bfd1e](https://github.com/MrMint/cellar-assistant/commit/43bfd1e80b980255a58df168fce9e27ca41e4d06))
* **deps:** update dependency eslint to v8.57.1 ([8305275](https://github.com/MrMint/cellar-assistant/commit/83052752b46318a4e642255d8221636bb079e764))
* **deps:** update dependency form-data to v4.0.1 ([4bbd413](https://github.com/MrMint/cellar-assistant/commit/4bbd41303c91331c7411cfeda0ddba0f38007d17))
* **deps:** update dependency form-data to v4.0.1 ([4dd09de](https://github.com/MrMint/cellar-assistant/commit/4dd09dec1ad5d0b871007b5a1064d6662be5ffca))
* **deps:** update dependency fuzzball to v2.1.3 ([097d782](https://github.com/MrMint/cellar-assistant/commit/097d7829347aaaa5fc97cb52b239a9023e6bc448))
* **deps:** update dependency fuzzball to v2.1.3 ([e086c56](https://github.com/MrMint/cellar-assistant/commit/e086c567f6f4340d751f0984277d8f52c6fb2e42))
* **deps:** update dependency graphql-config to v5.1.3 ([ad02538](https://github.com/MrMint/cellar-assistant/commit/ad025388965faaab6c3d71e53a4103f55b445acc))
* **deps:** update dependency graphql-config to v5.1.3 ([bb80291](https://github.com/MrMint/cellar-assistant/commit/bb8029179880d58180ebe686ac571b322fc488a8))
* **deps:** update dependency leaflet to v2.0.0-alpha.1 ([cfcf63e](https://github.com/MrMint/cellar-assistant/commit/cfcf63e5d8aa3c0ec4eb1829a0d1ebbc130c5202))
* **deps:** update dependency leaflet to v2.0.0-alpha.1 ([ed7c6bf](https://github.com/MrMint/cellar-assistant/commit/ed7c6bf01e69e59e4c4276d77682b3e30a50bc08))
* **deps:** update dependency next to v14.2.15 [security] ([df4beda](https://github.com/MrMint/cellar-assistant/commit/df4beda72de9c706443ed8b6d9935cf212f66217))
* **deps:** update dependency next to v14.2.15 [security] ([37f73fe](https://github.com/MrMint/cellar-assistant/commit/37f73fef2628ac810c9953ec2fe1547ddb4b29f9))
* **deps:** update dependency npm-run-all2 to v6.2.6 ([00c2ed6](https://github.com/MrMint/cellar-assistant/commit/00c2ed67cf9257a8b9be4217fa99fab1d66f67d7))
* **deps:** update dependency npm-run-all2 to v6.2.6 ([3699a66](https://github.com/MrMint/cellar-assistant/commit/3699a66ba66e1c60638a7ae35726028c879e144d))
* **deps:** update dependency react-zxing to v2.0.2 ([73ca1be](https://github.com/MrMint/cellar-assistant/commit/73ca1be0688fecf914f4a4a544d7b1f898fa7827))
* **deps:** update graphqlcodegenerator monorepo ([e1836d0](https://github.com/MrMint/cellar-assistant/commit/e1836d065c9a087c40fad8f3b9235b1254d7c952))
* **deps:** update graphqlcodegenerator monorepo ([148d701](https://github.com/MrMint/cellar-assistant/commit/148d7016e8fd063b279619842205373c808d114f))
* **deps:** update node.js to v20.18.1 ([d1f7396](https://github.com/MrMint/cellar-assistant/commit/d1f739602920453eda397e918cfcac6c36b88521))
* **deps:** update node.js to v20.18.1 ([34205f0](https://github.com/MrMint/cellar-assistant/commit/34205f0a4bf86b6d3e1ba1b7e2a07e9b9aafbd3c))
* Fix barcode scanner bug ([f5a651d](https://github.com/MrMint/cellar-assistant/commit/f5a651d14ef3c07bf60e7e208416fcd2497c0c4d))
* Fix brand matching ([accc93b](https://github.com/MrMint/cellar-assistant/commit/accc93b52a3a240c91bc12ef4eed8d48a224014f))
* Fix error on cellars page ([46f657a](https://github.com/MrMint/cellar-assistant/commit/46f657a1d35a510e5a8137421f3cbc1f3eccc496))
* Fix SSR link error ([6609b79](https://github.com/MrMint/cellar-assistant/commit/6609b79df35fe254d978dafbfde5f4454502022b))
* Fixes beer form ([902724c](https://github.com/MrMint/cellar-assistant/commit/902724cc4bd68d802de890f7db1dbf0098f949f6))
* Fixes big query places query ([18f4b72](https://github.com/MrMint/cellar-assistant/commit/18f4b7292b611e0b90518e386da63967778858fc))
* Fixes functions packages folder ([b72ef83](https://github.com/MrMint/cellar-assistant/commit/b72ef83db7937b3f5c13c0b46d8a09bf54ead964))
* Fixes google cred handling for big query ([be0251f](https://github.com/MrMint/cellar-assistant/commit/be0251f5e196439cb6f697d5664ed57f7ef07a41))
* Fixes postgis install ([2f89f4d](https://github.com/MrMint/cellar-assistant/commit/2f89f4d99d1457694a46cb164215ded93ba1fd26))
* Fixes redirect on login ([f316326](https://github.com/MrMint/cellar-assistant/commit/f316326449c8782007516e99062f4bd17f346fa8))
* Fixes refresh places webhook ([57a763f](https://github.com/MrMint/cellar-assistant/commit/57a763fed50a3d03ea1b570129fcbd59c19a1e0e))
* Fixes vercel corepack build ([c8ea40a](https://github.com/MrMint/cellar-assistant/commit/c8ea40ade0a1b06ffd2a0639c5180b88d8bfbccf))
* Handle sso refresh ([4f51e8a](https://github.com/MrMint/cellar-assistant/commit/4f51e8abacda05445348982e659cdba8fdca41af))
* more auth fixes ([65c7739](https://github.com/MrMint/cellar-assistant/commit/65c773948e2b60fc6dbca37457b2c12df0818d64))
* Remove Next.js dependencies from functions shared package ([135f0e4](https://github.com/MrMint/cellar-assistant/commit/135f0e49e7b16495cf069b159cfb7997c307efe4))
* sso ([e6df6b0](https://github.com/MrMint/cellar-assistant/commit/e6df6b0d06f0cdb46c64209d97bbd6ccecd7814b))

## [0.48.9](https://github.com/MrMint/cellar-assistant/compare/v0.48.8...v0.48.9) (2024-09-15)


### Bug Fixes

* **deps:** update dependency @fontsource/inter to v5.1.0 ([2bdb99d](https://github.com/MrMint/cellar-assistant/commit/2bdb99da01e5c0f6fc42baf4cdce9a93f13853e0))
* **deps:** update dependency @google-cloud/aiplatform to v3.29.0 ([8c2dad5](https://github.com/MrMint/cellar-assistant/commit/8c2dad5783bf83a20fff65d3c6125ea1fe1f0c0e))
* **deps:** update dependency @nhost/nextjs to v2.1.20 ([1e7999d](https://github.com/MrMint/cellar-assistant/commit/1e7999d3097a6ca9dd2d3c390328182fefc60d79))
* **deps:** update dependency @nhost/nhost-js to v3.1.9 ([7cfcb9d](https://github.com/MrMint/cellar-assistant/commit/7cfcb9dca0f55e14bbea0395fd77a6a782d28968))
* **deps:** update dependency @types/node to v20.16.5 ([fa0e8e6](https://github.com/MrMint/cellar-assistant/commit/fa0e8e61d7ec201b5339375f26db136f376ce422))
* **deps:** update dependency npm-run-all2 to v6.2.3 ([40324a3](https://github.com/MrMint/cellar-assistant/commit/40324a3c4998dae5690873f848bad845190646ec))
* **deps:** update nextjs monorepo to v14.2.11 ([b854db8](https://github.com/MrMint/cellar-assistant/commit/b854db84957d0ec83abcc1da8c2d2331d13bfed1))
* **deps:** update xstate monorepo ([53db2c8](https://github.com/MrMint/cellar-assistant/commit/53db2c8c503f7b7854804b7c5cba21582d207091))

## [0.48.8](https://github.com/MrMint/cellar-assistant/compare/v0.48.7...v0.48.8) (2024-09-02)


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.28.0 ([cd8b74b](https://github.com/MrMint/cellar-assistant/commit/cd8b74b73ae8373650e8e350a3338e0837cc8880))
* **deps:** update dependency @types/ramda to v0.30.2 ([8d339b0](https://github.com/MrMint/cellar-assistant/commit/8d339b04ed0d71e1a1469439e481f2cd69554cc1))
* **deps:** update dependency @types/react to v18.3.5 ([af913df](https://github.com/MrMint/cellar-assistant/commit/af913df5c2805b90c97902fcfb166ea4b16e3076))
* **deps:** update dependency autoprefixer to v10.4.20 ([95b6034](https://github.com/MrMint/cellar-assistant/commit/95b6034635cd52662e8f8540d30f1f4c47abb550))
* **deps:** update dependency graphql-config to v5.1.2 ([0e93b9c](https://github.com/MrMint/cellar-assistant/commit/0e93b9c5580dd234fad29b24eacd539cd55c8283))
* **deps:** update dependency prettier to v3.3.3 ([df9a1a8](https://github.com/MrMint/cellar-assistant/commit/df9a1a83f7f619a19bc3d495ae5bc82cd2882bd2))
* **deps:** update dependency react-icons to v5.3.0 ([8e5f5b0](https://github.com/MrMint/cellar-assistant/commit/8e5f5b044007e3047e8cb45290c29ec699b1f5a0))
* **deps:** update dependency xstate to v5.18.0 ([500877c](https://github.com/MrMint/cellar-assistant/commit/500877c1da105dcfb618a914c3b40166200d4c98))
* **deps:** update nextjs monorepo to v14.2.7 ([3a30173](https://github.com/MrMint/cellar-assistant/commit/3a30173decec7a2f343d0700609aaa391143e483))

## [0.48.7](https://github.com/MrMint/cellar-assistant/compare/v0.48.6...v0.48.7) (2024-09-01)


### Bug Fixes

* **deps:** Bump nhost infra versions ([ec29418](https://github.com/MrMint/cellar-assistant/commit/ec294180f872fe5470e5508b3719f1d149da541a))
* **deps:** update dependency @fontsource/inter to v5.0.20 ([3993024](https://github.com/MrMint/cellar-assistant/commit/39930246fb124250a00c771d7b1deb9d1c727afe))
* **deps:** update dependency @google-cloud/vision to v4.3.2 ([24c734f](https://github.com/MrMint/cellar-assistant/commit/24c734f2be1d7195c841d6e4688cf68630e7d17a))
* **deps:** update dependency @graphql-codegen/client-preset to v4.3.3 ([53350dc](https://github.com/MrMint/cellar-assistant/commit/53350dc4eec033bc0116b16805954cb7cea13c91))
* **deps:** update dependency @mui/joy to v5.0.0-beta.48 ([d09fa15](https://github.com/MrMint/cellar-assistant/commit/d09fa15a5403fc473ae725eeddee9ded3aea3457))
* **deps:** update dependency @nhost/nextjs to v2.1.19 ([ad7e0f7](https://github.com/MrMint/cellar-assistant/commit/ad7e0f79601fdb815970ec949d3663babf0ed265))
* **deps:** update dependency @nhost/nhost-js to v3.1.8 ([4905251](https://github.com/MrMint/cellar-assistant/commit/4905251728ee1ee1475bbc9bbb671f9b8626237b))
* **deps:** update dependency npm-run-all2 to v6.2.2 ([36c4ed4](https://github.com/MrMint/cellar-assistant/commit/36c4ed4f72e1b53a702df4042ddf9f1c1d1b0e25))
* **deps:** update dependency react-hook-form to v7.53.0 ([921cf28](https://github.com/MrMint/cellar-assistant/commit/921cf282b040329b4df7b23de7e5e10538ef38e6))
* **deps:** update dependency typescript to v5.5.4 ([a83dde3](https://github.com/MrMint/cellar-assistant/commit/a83dde3b6c4f6ae55b77cbec4bfcc68f1ae70893))
* **deps:** update lexical monorepo to v0.17.1 ([2e66737](https://github.com/MrMint/cellar-assistant/commit/2e66737c7cd9c4417fca884a5909438457587079))

## [0.48.6](https://github.com/MrMint/cellar-assistant/compare/v0.48.5...v0.48.6) (2024-06-29)


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.24.0 ([cf067ee](https://github.com/MrMint/cellar-assistant/commit/cf067ee0b61fcde3b007cf784ea281bb8b67ac8f))
* **deps:** update dependency @graphql-codegen/client-preset to v4.3.1 ([c458685](https://github.com/MrMint/cellar-assistant/commit/c4586851d6ac39a3c55c37fc37514f0e323f41f6))
* **deps:** update dependency graphql to v16.9.0 ([db206a0](https://github.com/MrMint/cellar-assistant/commit/db206a04aa7b9d1fdb4fd389a6f14fbee8f173bf))
* **deps:** update dependency prettier to v3.3.2 ([7dc8185](https://github.com/MrMint/cellar-assistant/commit/7dc81859db39b30bfdc8fae6c7a412dc52f48059))
* **deps:** update dependency react-hook-form to v7.52.0 ([b89e727](https://github.com/MrMint/cellar-assistant/commit/b89e72784d348cf569d049074c42d175bf7282d3))
* **deps:** update dependency react-qr-code to v2.0.15 ([73aa8eb](https://github.com/MrMint/cellar-assistant/commit/73aa8ebebfb8411a80e43d2f936c33cd5de6b910))
* **deps:** update dependency typescript to v5.5.2 ([0749588](https://github.com/MrMint/cellar-assistant/commit/07495886c04e48668909972e0c146b07089ce3ec))
* **deps:** update dependency xstate to v5.14.0 ([2e80ee1](https://github.com/MrMint/cellar-assistant/commit/2e80ee1fb85ab9e6674490cad189e44e210e6d06))
* **deps:** update nextjs monorepo to v14.2.4 ([9fd2f85](https://github.com/MrMint/cellar-assistant/commit/9fd2f85701c6c457716a25096a2824aa276d3ba5))
* **deps:** update nhost authentication to v32 ([abbded5](https://github.com/MrMint/cellar-assistant/commit/abbded564e242942349d4fb516f0a18ded819588))
* **deps:** update nhost functions to node v20 ([f7ed882](https://github.com/MrMint/cellar-assistant/commit/f7ed88291a813cb6c06d4b3ca0dfed2bce073c27))

## [0.48.5](https://github.com/MrMint/cellar-assistant/compare/v0.48.4...v0.48.5) (2024-06-05)


### Bug Fixes

* **deps:** update dependency @google-cloud/vision to v4.3.0 ([0570eac](https://github.com/MrMint/cellar-assistant/commit/0570eac714a615ce54a6bd482636fab57fbb69f7))
* **deps:** update dependency @nhost/nextjs to v2.1.16 ([aa079e8](https://github.com/MrMint/cellar-assistant/commit/aa079e8f6cdef2b181923eabf409978a611bab21))
* **deps:** update dependency @nhost/nhost-js to v3.1.5 ([58de807](https://github.com/MrMint/cellar-assistant/commit/58de807fb6808a3199fc7ddda790a58d1c2e69ab))
* **deps:** update dependency @types/react to v18.3.3 ([c93171f](https://github.com/MrMint/cellar-assistant/commit/c93171f84aeb9573aeab803cf04d6df3f0f23be3))
* **deps:** update dependency @vercel/analytics to v1.3.1 ([89be2b4](https://github.com/MrMint/cellar-assistant/commit/89be2b4db9683dee4ed7b7c1d5ecd0a741c013fc))
* **deps:** update dependency npm-run-all2 to v6.2.0 ([760bd05](https://github.com/MrMint/cellar-assistant/commit/760bd05aecccfc70318d1f8ba8bb164d56008e54))
* **deps:** update dependency ramda to v0.30.1 ([be8df7e](https://github.com/MrMint/cellar-assistant/commit/be8df7ec51c64d46901749788ff9724cd4c6364b))
* **deps:** update dependency react-qr-code to v2.0.14 ([a6cbf5b](https://github.com/MrMint/cellar-assistant/commit/a6cbf5bd392b7a1b09e210dec4ba9db5d8f1ce5c))
* **deps:** update lexical monorepo to v0.16.0 ([121e5ea](https://github.com/MrMint/cellar-assistant/commit/121e5ea4a6f41a262369bdc3d74939a7fa389317))

## [0.48.4](https://github.com/MrMint/cellar-assistant/compare/v0.48.3...v0.48.4) (2024-05-28)


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.21.0 ([472488c](https://github.com/MrMint/cellar-assistant/commit/472488c3457ee894eaebdcc965302d53abb838b2))
* **deps:** update dependency @graphql-codegen/client-preset to v4.2.6 ([edaeaad](https://github.com/MrMint/cellar-assistant/commit/edaeaad64ef072697885a93b3fce8b9e83cff422))
* **deps:** update dependency @nhost/nextjs to v2.1.15 ([7945aaf](https://github.com/MrMint/cellar-assistant/commit/7945aaf8915ed03556720a88f9fb1cd3aa3a3071))
* **deps:** update dependency @types/ramda to v0.30.0 ([3b2358a](https://github.com/MrMint/cellar-assistant/commit/3b2358ad2fb0027ea785c5328e971e8d82800e0d))
* **deps:** update dependency @urql/exchange-auth to v2.2.0 ([e54c90c](https://github.com/MrMint/cellar-assistant/commit/e54c90c41ef65c0dd18338a2d130a1cd058faa32))
* **deps:** update dependency ramda to v0.30.0 ([379670b](https://github.com/MrMint/cellar-assistant/commit/379670b743ccf31c4bade434b71fcb09980dea27))
* **deps:** update dependency react-hook-form to v7.51.5 ([42c1e8f](https://github.com/MrMint/cellar-assistant/commit/42c1e8feda51d555fe6338d6ffb4f87dec772972))
* **deps:** update dependency react-icons to v5.2.1 ([618887e](https://github.com/MrMint/cellar-assistant/commit/618887ed000679f9cfc67c59f3ee920c59065ddb))
* **deps:** update dependency urql to v4.1.0 ([3f051fb](https://github.com/MrMint/cellar-assistant/commit/3f051fbfe533ae0b8b4daf0df18a9fc099221a71))
* **deps:** update dependency xstate to v5.12.0 ([4ce2538](https://github.com/MrMint/cellar-assistant/commit/4ce2538dfc52ee662bab4a06c53b93e340d82fc0))
* **deps:** update dependency xstate to v5.13.0 ([950f9be](https://github.com/MrMint/cellar-assistant/commit/950f9be4be6cdadce7c1461c31bd3f5d1d0a0642))
* **deps:** Update nhost infra verions ([f52c92e](https://github.com/MrMint/cellar-assistant/commit/f52c92e064ece5dc6c5cb6753b135ffacd99a337))
* **deps:** update react monorepo ([34de2c7](https://github.com/MrMint/cellar-assistant/commit/34de2c754100b21e235a63eb09e0b4823cc198c5))
* **deps:** Updates postgres version ([b1c4b39](https://github.com/MrMint/cellar-assistant/commit/b1c4b39201ab5b0410f8852c8e9f26bc9aa2eb8b))

## [0.48.3](https://github.com/MrMint/cellar-assistant/compare/v0.48.2...v0.48.3) (2024-04-27)


### Bug Fixes

* **deps:** update dependency @fontsource/inter to v5.0.18 ([9e57f72](https://github.com/MrMint/cellar-assistant/commit/9e57f7225e9e052d67a5eaccf013f1d4afa39f79))
* **deps:** update dependency @google-cloud/aiplatform to v3.19.0 ([3150551](https://github.com/MrMint/cellar-assistant/commit/315055154670504bbf0c5feecb8618d3b1e4556e))
* **deps:** update dependency @google-cloud/aiplatform to v3.19.1 ([69805ed](https://github.com/MrMint/cellar-assistant/commit/69805edf219ecefd4fcf05cfdf7510bc584c1b68))
* **deps:** update dependency @mui/joy to v5.0.0-beta.36 ([abe30c1](https://github.com/MrMint/cellar-assistant/commit/abe30c17565f5094a921a27c71be4967d61e2855))
* **deps:** update lexical monorepo to v0.14.5 ([11e3171](https://github.com/MrMint/cellar-assistant/commit/11e3171a760356260cf163375475cf758d69ab0f))
* **deps:** update nextjs monorepo to v14.2.3 ([20e4e9d](https://github.com/MrMint/cellar-assistant/commit/20e4e9dc4cc3474d9bf3cac1a7cb63a19a99cdb3))

## [0.48.2](https://github.com/MrMint/cellar-assistant/compare/v0.48.1...v0.48.2) (2024-04-19)


### Bug Fixes

* Fixes unhandled exception rendering item page ([9e078a1](https://github.com/MrMint/cellar-assistant/commit/9e078a116caf7ff8d723d5f534774e83b1ad46ee))

## [0.48.1](https://github.com/MrMint/cellar-assistant/compare/v0.48.0...v0.48.1) (2024-04-14)


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.18.0 ([ee4289b](https://github.com/MrMint/cellar-assistant/commit/ee4289b478611a3958d15d272e75bcf032cc17f2))
* **deps:** update dependency react-hook-form to v7.51.3 ([e80fdb2](https://github.com/MrMint/cellar-assistant/commit/e80fdb258276e4b5bb59774f905b0d18c3cb3fb5))
* **deps:** update dependency typescript to v5.4.5 ([812748e](https://github.com/MrMint/cellar-assistant/commit/812748e5e90eabe7fde9e6d6b2e5dfc376842d2d))
* **deps:** update dependency xstate to v5.10.0 ([96fb0d5](https://github.com/MrMint/cellar-assistant/commit/96fb0d532125164fff28c9fe978485acb790f68a))
* **deps:** update nextjs monorepo to v14.2.1 ([ba4d97b](https://github.com/MrMint/cellar-assistant/commit/ba4d97bf0e23d0dcad2febfc07192c64235c9f1f))
* **deps:** update react monorepo ([332e134](https://github.com/MrMint/cellar-assistant/commit/332e134cfb4d68eb3a368e86fb600b636b96e5fd))
* **deps:** Updates nhost versions ([328b7c8](https://github.com/MrMint/cellar-assistant/commit/328b7c88c6d542202e93cec62e6a1676c7c59121))

## [0.48.0](https://github.com/MrMint/cellar-assistant/compare/v0.47.5...v0.48.0) (2024-04-06)


### Features

* Adds optimistic update for filtering on pages ([30dacbb](https://github.com/MrMint/cellar-assistant/commit/30dacbbbdadbe8db3a1ed3646b509eac48a6f303))


### Bug Fixes

* **deps:** update dependency @google-cloud/vision to v4.2.0 ([353598a](https://github.com/MrMint/cellar-assistant/commit/353598a5de59d405788174f6fb6eb4059a3356ee))
* **deps:** update dependency @nhost/nextjs to v2.1.10 ([ad9f002](https://github.com/MrMint/cellar-assistant/commit/ad9f00245eb3cce50552cc4efb68344a6c890368))
* **deps:** update dependency @nhost/nhost-js to v3.0.11 ([19fe1bf](https://github.com/MrMint/cellar-assistant/commit/19fe1bf0fd9a6a28485d5e893e98d071dc602325))
* **deps:** update dependency hasura to v2.38.0-ce ([802b29e](https://github.com/MrMint/cellar-assistant/commit/802b29e310b0abe9f90e0169eb0551ecb8dfb558))
* **deps:** update dependency typescript to v5.4.4 ([d9b5ae1](https://github.com/MrMint/cellar-assistant/commit/d9b5ae10e4680c0743bcfcdc57e7a7058fb9ae1f))
* **deps:** update dependency urql to v4.0.7 ([ae8cf16](https://github.com/MrMint/cellar-assistant/commit/ae8cf160ed1c18502acc02a6bd558ac2437b09b9))
* **deps:** update lexical monorepo to v0.14.3 ([670c110](https://github.com/MrMint/cellar-assistant/commit/670c110bae2fa755c0cff9b1858ee135bce153ca))
* **deps:** update react monorepo ([46179a8](https://github.com/MrMint/cellar-assistant/commit/46179a80e94617bf46e897a3dffc60d0ff9ff517))

## [0.47.5](https://github.com/MrMint/cellar-assistant/compare/v0.47.4...v0.47.5) (2024-03-30)


### Bug Fixes

* **deps:** update dependency @emotion/styled to v11.11.5 ([be38a0c](https://github.com/MrMint/cellar-assistant/commit/be38a0ca0277df5266723df166ec2730f60f4dd9))
* **deps:** update dependency @google-cloud/aiplatform to v3.17.0 ([382af2b](https://github.com/MrMint/cellar-assistant/commit/382af2bb078fcb463597daf68cf79a80e83acbfb))
* **deps:** update dependency @graphql-codegen/client-preset to v4.2.5 ([4236db0](https://github.com/MrMint/cellar-assistant/commit/4236db0f6a24a155765f909cb7dc7c1f001ba2dc))
* **deps:** update dependency @types/ramda to v0.29.12 ([3f8871a](https://github.com/MrMint/cellar-assistant/commit/3f8871a040736febb8aa103ea8230fd7ad00b7d4))
* **deps:** update dependency graphql-ws to v5.16.0 ([7213a5b](https://github.com/MrMint/cellar-assistant/commit/7213a5b192812488e1d7fe1f19092dcfaf515332))
* **deps:** update dependency react-hook-form to v7.51.2 ([2e0b8e4](https://github.com/MrMint/cellar-assistant/commit/2e0b8e4e011330ec6e8348af8937d2d1b9b36141))
* **deps:** update dependency react-responsive to v10 ([3ded9d4](https://github.com/MrMint/cellar-assistant/commit/3ded9d483d0d5d921fa9369efdc7da74eca70e29))
* **deps:** update lexical monorepo to v0.14.2 ([371e078](https://github.com/MrMint/cellar-assistant/commit/371e0782439102d776be4f97ef46f029fede3821))
* **deps:** update react monorepo ([f8d5dc5](https://github.com/MrMint/cellar-assistant/commit/f8d5dc52e0f84b332d4d516a4980e133bfecb2e0))

## [0.47.4](https://github.com/MrMint/cellar-assistant/compare/v0.47.3...v0.47.4) (2024-03-23)


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.32 ([c5226aa](https://github.com/MrMint/cellar-assistant/commit/c5226aae5fb9668cd93c1304d9b04d7437003caa))
* **deps:** update dependency @nhost/nextjs to v2.1.8 ([b448454](https://github.com/MrMint/cellar-assistant/commit/b44845421554d3eb9ce52ea5c41c4feb451b61a3))
* **deps:** update dependency @nhost/nhost-js to v3.0.10 ([96f589b](https://github.com/MrMint/cellar-assistant/commit/96f589b32a8346fee69318c6a584e45f464adfe6))
* **deps:** update dependency @types/node to v20.11.30 ([b922652](https://github.com/MrMint/cellar-assistant/commit/b922652c794a8b6878487fd39f1008490e987ffe))
* **deps:** update dependency @types/ramda to v0.29.11 ([9ab41b9](https://github.com/MrMint/cellar-assistant/commit/9ab41b9d598eef0e6173dc232c791fd345895c5c))
* **deps:** update dependency autoprefixer to v10.4.19 ([a1269b8](https://github.com/MrMint/cellar-assistant/commit/a1269b8b753d3523915ba5375e4269a598fd506d))
* **deps:** update dependency date-fns to v3.6.0 ([1cfd5c4](https://github.com/MrMint/cellar-assistant/commit/1cfd5c466721d58b0218611b10534e8abb9dc615))
* **deps:** update dependency react-hook-form to v7.51.1 ([26092e4](https://github.com/MrMint/cellar-assistant/commit/26092e42b166f4ae8e6b1ab0d6ec9300ff594d44))
* **deps:** update dependency typescript to v5.4.3 ([fdbaeb1](https://github.com/MrMint/cellar-assistant/commit/fdbaeb1b33d1313d0109e890447b2f94cfdf11e4))
* **deps:** update nextjs monorepo to v14.1.4 ([e91fe0b](https://github.com/MrMint/cellar-assistant/commit/e91fe0b2ea58cf11d8f354869c3bb70cf0445b66))
* **deps:** update react monorepo ([872a799](https://github.com/MrMint/cellar-assistant/commit/872a7998fc56218e2a4c7d7d9ddc9824e019920a))

## [0.47.3](https://github.com/MrMint/cellar-assistant/compare/v0.47.2...v0.47.3) (2024-03-07)


### Bug Fixes

* **deps:** update dependency @emotion/react to v11.11.4 ([0f91411](https://github.com/MrMint/cellar-assistant/commit/0f9141104869a304b6a014aa094d7d451fb12c6f))
* **deps:** update dependency @fontsource/inter to v5.0.17 ([7063b1a](https://github.com/MrMint/cellar-assistant/commit/7063b1ae992bf7d5cd27e0b7103bd6946a0633ef))
* **deps:** update dependency @google-cloud/aiplatform to v3.14.0 ([d021277](https://github.com/MrMint/cellar-assistant/commit/d02127715fb907b21dbf7f52819dd1c51a462d87))
* **deps:** update dependency @mui/joy to v5.0.0-beta.30 ([1c11ecf](https://github.com/MrMint/cellar-assistant/commit/1c11ecf72e6d0b886021e9898fec2f448c8b457b))
* **deps:** update dependency @nhost/nextjs to v2.1.6 ([bd40c5e](https://github.com/MrMint/cellar-assistant/commit/bd40c5e9ba305f287adcc840ff5b6c23cc75b5d4))
* **deps:** update dependency @nhost/nhost-js to v3.0.8 ([c836de9](https://github.com/MrMint/cellar-assistant/commit/c836de990ce6dc2d16d3dcab166761771eb6cd92))
* **deps:** update dependency @types/node to v20.11.25 ([7e00f14](https://github.com/MrMint/cellar-assistant/commit/7e00f140dbb44aed673a6a54c3b5e56598c5e721))
* **deps:** update dependency @vercel/analytics to v1.2.2 ([6116b1e](https://github.com/MrMint/cellar-assistant/commit/6116b1e10527ffdde70a5329a0ae1db1ca7243da))
* **deps:** update dependency eslint to v8.57.0 ([6c91fb3](https://github.com/MrMint/cellar-assistant/commit/6c91fb3be7b8f760e933b48f01c3c96a7884afa0))
* **deps:** update dependency xstate to v5.9.1 ([6238dc7](https://github.com/MrMint/cellar-assistant/commit/6238dc7733b56f0cfc60e75d7d96ce02a4892064))
* **deps:** update react monorepo ([de774f8](https://github.com/MrMint/cellar-assistant/commit/de774f88fb1b394a3283834520b1764522175b95))

## [0.47.2](https://github.com/MrMint/cellar-assistant/compare/v0.47.1...v0.47.2) (2024-02-24)


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.13.0 ([6b161c2](https://github.com/MrMint/cellar-assistant/commit/6b161c24cb542aed8168392f52eb6bf0755330f1))
* **deps:** update dependency @google-cloud/vision to v4.1.0 ([9389885](https://github.com/MrMint/cellar-assistant/commit/938988500157b4c7e4b64f3be2e79ab003f4b479))
* **deps:** update dependency @graphql-codegen/client-preset to v4.2.4 ([1e6f2d4](https://github.com/MrMint/cellar-assistant/commit/1e6f2d43519601ae6b6083bb81db2ae1e37e8f47))
* **deps:** update dependency @mui/joy to v5.0.0-beta.28 ([ceca16f](https://github.com/MrMint/cellar-assistant/commit/ceca16ff305b3fbc60597a34f41f7c6362f677bc))
* **deps:** update dependency @nhost/nextjs to v2.1.4 ([9bcfb60](https://github.com/MrMint/cellar-assistant/commit/9bcfb60c301b02a8a128ca6158cd15733b9825b1))
* **deps:** update dependency @nhost/nhost-js to v3.0.7 ([45dbbaf](https://github.com/MrMint/cellar-assistant/commit/45dbbaf87565a097b0c9d5054f929422e87f97a5))
* **deps:** update dependency @parcel/watcher to v2.4.1 ([02eb5f0](https://github.com/MrMint/cellar-assistant/commit/02eb5f0c2c49ffcbedff976d68a5322e6e109cd2))
* **deps:** update dependency graphql-ws to v5.15.0 ([bf336c9](https://github.com/MrMint/cellar-assistant/commit/bf336c9d32c1c2cd56b33b68fb6170af4b50d879))
* **deps:** update react monorepo ([455315e](https://github.com/MrMint/cellar-assistant/commit/455315ef837151dc8c5611f88dc0d6cccc324586))
* **deps:** update xstate monorepo ([4c0862c](https://github.com/MrMint/cellar-assistant/commit/4c0862c10864b0fd5c60e233dcb2e8c9d2b291f8))

## [0.47.1](https://github.com/MrMint/cellar-assistant/compare/v0.47.0...v0.47.1) (2024-02-07)


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.26 ([7fae258](https://github.com/MrMint/cellar-assistant/commit/7fae2583cb10f15630f9f41eeeffa57a2c321042))
* **deps:** update dependency @nhost/nextjs to v2.1.0 ([6f7d565](https://github.com/MrMint/cellar-assistant/commit/6f7d565bab3b9c24d21f4fc1c6719f789a85da05))
* **deps:** update dependency @nhost/nhost-js to v3.0.3 ([943ecf4](https://github.com/MrMint/cellar-assistant/commit/943ecf42a88e90886ea58cdef71d44367ef9ef87))
* **deps:** update dependency @types/react to v18.2.55 ([8607e4c](https://github.com/MrMint/cellar-assistant/commit/8607e4c839cd653ae76bd730d05e783986500923))
* **deps:** update dependency @vercel/analytics to v1.1.3 ([a6ac02b](https://github.com/MrMint/cellar-assistant/commit/a6ac02b7cbc30c879a9ac5b829e2fe4c9e90ce3e))
* **deps:** update dependency prettier to v3.2.5 ([92fce27](https://github.com/MrMint/cellar-assistant/commit/92fce2729f3fa42057df72b04da5aece1ba64605))
* **deps:** update dependency react-hook-form to v7.50.1 ([60eb31a](https://github.com/MrMint/cellar-assistant/commit/60eb31a27284e158eaa9a2653c3c2d39742a63b4))
* **deps:** update dependency xstate to v5.6.1 ([a64352d](https://github.com/MrMint/cellar-assistant/commit/a64352d94ef51baa95657d493837877f8ad8a64b))
* **deps:** update graphqlcodegenerator monorepo ([a013b52](https://github.com/MrMint/cellar-assistant/commit/a013b5290e205e62eb4b806f1da3352085e84e3d))
* Fixes friends page subscription ([e380e87](https://github.com/MrMint/cellar-assistant/commit/e380e873fa6857de3b411bac4a8171b34b7b2161))

## [0.47.0](https://github.com/MrMint/cellar-assistant/compare/v0.46.0...v0.47.0) (2024-02-04)


### Features

* Adds favorites feature ([d6a4e91](https://github.com/MrMint/cellar-assistant/commit/d6a4e914cfe14eebab035c418a54dc09de8ad1ae))
* Improves cold starts by moving gcp init above warming ([dba7c03](https://github.com/MrMint/cellar-assistant/commit/dba7c03faa9f3647712bf64b6c768a23afc80c5a))
* Improves token handling around authorization errors ([3e1b63a](https://github.com/MrMint/cellar-assistant/commit/3e1b63abe85d91b43f905fec04cc3a4abcc2a6ce))


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.25 ([14ed78a](https://github.com/MrMint/cellar-assistant/commit/14ed78a6151235df0df76b547098054c751e4f2c))
* **deps:** update dependency @types/node to v20.11.13 ([515c89f](https://github.com/MrMint/cellar-assistant/commit/515c89fa7aeefd6fc514960eefc8cb9bf611e2ca))
* **deps:** update dependency @types/node to v20.11.16 ([55f2f89](https://github.com/MrMint/cellar-assistant/commit/55f2f89e4310c36ffd5e6f0c191a2bc3fc93aa89))
* **deps:** update dependency @types/react to v18.2.52 ([e386ee0](https://github.com/MrMint/cellar-assistant/commit/e386ee03cb907efb11bea28e6f2de265266d1376))
* **deps:** update dependency npm-run-all2 to v6.1.2 ([8e71e6c](https://github.com/MrMint/cellar-assistant/commit/8e71e6c290ec2cab68a50c554793571d31d536d4))
* **deps:** update dependency react-hook-form to v7.50.0 ([4f59f2a](https://github.com/MrMint/cellar-assistant/commit/4f59f2a57977a9d70927bb4246f81a709af55b22))
* Makes native item share lowercase url ([100a581](https://github.com/MrMint/cellar-assistant/commit/100a581257a19398aaf7c58dccf9fc3660f057bc))

## [0.46.0](https://github.com/MrMint/cellar-assistant/compare/v0.45.0...v0.46.0) (2024-01-30)


### Features

* Adds 200 response for high use function health check ([033ac26](https://github.com/MrMint/cellar-assistant/commit/033ac26eee7a060b9663a01dadd1bf2efa1f1919))


### Bug Fixes

* **deps:** update dependency @types/node to v20.11.10 ([08d1577](https://github.com/MrMint/cellar-assistant/commit/08d15775f2bd527d4803a00b2f35715391a3f4c0))
* **deps:** update dependency xstate to v5.6.0 ([c332bd5](https://github.com/MrMint/cellar-assistant/commit/c332bd54a259f48a87e58731f5f95cab1813bde4))

## [0.45.0](https://github.com/MrMint/cellar-assistant/compare/v0.44.0...v0.45.0) (2024-01-27)


### Features

* Cleans up auth handling and redirects off landing page ([6acff08](https://github.com/MrMint/cellar-assistant/commit/6acff088ad483408659de06c74e9cfc7c105fca8))


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.10.1 ([ca42abe](https://github.com/MrMint/cellar-assistant/commit/ca42abe2c64096d3f0d88612c18443012858c373))
* **deps:** update dependency @google-cloud/vision to v4.0.3 ([e27229c](https://github.com/MrMint/cellar-assistant/commit/e27229c21a0aa4e45840f9b1dc4a7b9052434c89))
* **deps:** update dependency @lexical/react to v0.13.1 ([bc62d58](https://github.com/MrMint/cellar-assistant/commit/bc62d586617f7cb6a1768a57e28e042e80085871))
* **deps:** update dependency @mui/joy to v5.0.0-beta.24 ([de5bba1](https://github.com/MrMint/cellar-assistant/commit/de5bba1b79d8bdf85c3cc6b926fa89bff512263e))
* **deps:** update dependency @nhost/nextjs to v2.0.2 ([bd490a9](https://github.com/MrMint/cellar-assistant/commit/bd490a91a838114e8e193a9e522d8f372f055447))
* **deps:** update dependency @nhost/nhost-js to v3.0.2 ([6e2f95a](https://github.com/MrMint/cellar-assistant/commit/6e2f95a4ffe8c9f0374c0377dc00f001a51278ff))
* **deps:** update dependency @types/node to v20.11.7 ([9c4d2e3](https://github.com/MrMint/cellar-assistant/commit/9c4d2e3856b6b10b3caca838d3329d6952be48a4))
* **deps:** update dependency @types/node to v20.11.8 ([ab3683d](https://github.com/MrMint/cellar-assistant/commit/ab3683df242948fc07fa59e2ed410d20d066c2c2))
* **deps:** update dependency date-fns to v3.3.1 ([97f3a6a](https://github.com/MrMint/cellar-assistant/commit/97f3a6a85625d417af97e2d2b7e35e887a135bb7))
* **deps:** update xstate monorepo ([332850b](https://github.com/MrMint/cellar-assistant/commit/332850bf42bb7b5f75f3f12cf51c09611dd7fa58))

## [0.44.0](https://github.com/MrMint/cellar-assistant/compare/v0.43.0...v0.44.0) (2024-01-22)


### Features

* Adds seed for local development ([839ec37](https://github.com/MrMint/cellar-assistant/commit/839ec37fc372db31961b445495ad5dbd1606177c))


### Bug Fixes

* **deps:** update dependency @types/ramda to v0.29.10 ([47b4ea7](https://github.com/MrMint/cellar-assistant/commit/47b4ea75ecdf514d77b6bb29739f76e5bdb4cdee))

## [0.43.0](https://github.com/MrMint/cellar-assistant/compare/v0.42.0...v0.43.0) (2024-01-20)


### Features

* Adds item counts to cellar items filter component ([8c0fddb](https://github.com/MrMint/cellar-assistant/commit/8c0fddbfd7fd7738566b966ce99fc23d0d76d8c3))
* Adds scroll restore to rankings page ([862cafa](https://github.com/MrMint/cellar-assistant/commit/862cafa1b0f544ae805a2ae000f3fe4e1e2b3e3b))
* Updates scroll restore on cellar page to center item ([bfaf8f2](https://github.com/MrMint/cellar-assistant/commit/bfaf8f2aa18ca4c2924794fda13bcc6a1b71a595))


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.23 ([c35dcd6](https://github.com/MrMint/cellar-assistant/commit/c35dcd6e6ba0eb1bf7a90e33d909fac47a5226a9))
* **deps:** update dependency @parcel/watcher to v2.4.0 ([7b6fd93](https://github.com/MrMint/cellar-assistant/commit/7b6fd93879c536a575e07ac8c6996c247150410a))
* **deps:** update dependency @types/node to v20.11.5 ([5b99d34](https://github.com/MrMint/cellar-assistant/commit/5b99d343fc5a7407b19ece8fb927c9547fe575ed))
* **deps:** update dependency @types/react to v18.2.48 ([9964ae1](https://github.com/MrMint/cellar-assistant/commit/9964ae16e2c70099a949f53c0b6ade76ed0b4906))
* **deps:** update dependency @vercel/analytics to v1.1.2 ([758d231](https://github.com/MrMint/cellar-assistant/commit/758d2312f2b9bdb7383309bc9057a068c43e2362))
* **deps:** update dependency autoprefixer to v10.4.17 ([f857438](https://github.com/MrMint/cellar-assistant/commit/f85743899d936b324fd26d0486c0e308a58706e9))
* **deps:** update dependency date-fns to v3.3.0 ([6740faa](https://github.com/MrMint/cellar-assistant/commit/6740faa2b0809610f83e11da17e7043ea54eb8b4))
* **deps:** update dependency prettier to v3.2.4 ([79698f5](https://github.com/MrMint/cellar-assistant/commit/79698f5e11877e889d5318bc1af4ada7b9932299))
* **deps:** update nextjs monorepo to v14.1.0 ([011f52d](https://github.com/MrMint/cellar-assistant/commit/011f52d703fd6078ca5c31b8aba1344c446cd81f))
* Fix empty item forms submitting default values ([5a87007](https://github.com/MrMint/cellar-assistant/commit/5a87007a7f00926aaea0958d7a41ffee6f328d8a))

## [0.42.0](https://github.com/MrMint/cellar-assistant/compare/v0.41.3...v0.42.0) (2024-01-14)


### Features

* Adds README.md ([2fdfa4d](https://github.com/MrMint/cellar-assistant/commit/2fdfa4d09f914e7bc8fb62a5dc96df4d0d7ec03a))


### Bug Fixes

* **deps:** Bumps nhost auth, postgres and storage to latest versions ([215a239](https://github.com/MrMint/cellar-assistant/commit/215a239ab947d28f66b09ec3bea8793ea2d636c8))
* **deps:** update dependency @google-cloud/aiplatform to v3.10.0 ([adab618](https://github.com/MrMint/cellar-assistant/commit/adab618bf358eadf9c9e6f4974068c0fe21c1f82))
* **deps:** update dependency @lexical/react to v0.12.6 ([fc7866e](https://github.com/MrMint/cellar-assistant/commit/fc7866ebc2a4e26a114904a34149d0b6f21a784e))
* **deps:** update dependency @mui/joy to v5.0.0-beta.22 ([d7ebf27](https://github.com/MrMint/cellar-assistant/commit/d7ebf27ca26925c2a1fe7feb00a662408864cec5))
* **deps:** update dependency @types/node to v20.11.0 ([6943867](https://github.com/MrMint/cellar-assistant/commit/6943867c8a8260847fabe99674e54b9e56e8550f))
* **deps:** update dependency date-fns to v3.2.0 ([a1f2181](https://github.com/MrMint/cellar-assistant/commit/a1f2181996937f1d9c26e98439114cbb58155321))
* **deps:** update dependency prettier to v3.2.2 ([fbe3e6e](https://github.com/MrMint/cellar-assistant/commit/fbe3e6eb5ce1073c534af473dfefd0b27691934b))
* **deps:** update dependency react-hook-form to v7.49.3 ([a8a23a7](https://github.com/MrMint/cellar-assistant/commit/a8a23a779185a8b997508275d1258e6158e1d76e))
* **deps:** update dependency react-icons to v5 ([81e9755](https://github.com/MrMint/cellar-assistant/commit/81e975562a99d23a8c869c04135e602e7a855cdb))
* **deps:** update dependency xstate to v5.5.1 ([83d49a3](https://github.com/MrMint/cellar-assistant/commit/83d49a3327e7b2c399070174b1d07d668d9bf0e0))
* Fixes share item url ([fba5a3d](https://github.com/MrMint/cellar-assistant/commit/fba5a3d8c9e2bc80f4ff954eccb63dd9089e0ea7))

## [0.41.3](https://github.com/MrMint/cellar-assistant/compare/v0.41.2...v0.41.3) (2024-01-08)


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.21 ([f08827d](https://github.com/MrMint/cellar-assistant/commit/f08827dd534b117a9214043bd306874c358077f5))
* **deps:** update dependency @types/node to v20.10.7 ([e6afff0](https://github.com/MrMint/cellar-assistant/commit/e6afff0384fdc302272b1eb296f4354b55125465))
* **deps:** update dependency @types/react to v18.2.47 ([046280f](https://github.com/MrMint/cellar-assistant/commit/046280f809e6da93428d6c9a1111fe00e5e9ae0d))
* **deps:** update dependency date-fns to v3.1.0 ([ac1a7fe](https://github.com/MrMint/cellar-assistant/commit/ac1a7fe15b267a55468fd2d62ad52fee80755360))
* Fixes ranking page not displaying coffee ([a87a9e7](https://github.com/MrMint/cellar-assistant/commit/a87a9e7f3105f157e7dc48e002f6f42cf327128e))

## [0.41.2](https://github.com/MrMint/cellar-assistant/compare/v0.41.1...v0.41.2) (2023-12-30)


### Bug Fixes

* Adds missing coffee relationship to item_score ([81fa59f](https://github.com/MrMint/cellar-assistant/commit/81fa59f7ebbdf109e97717dff5f117a58c4265fa))
* Adds missing coffee relationship to text and image search ([cd23d94](https://github.com/MrMint/cellar-assistant/commit/cd23d940acdce3e5c52344ea7d4c0bffc840107b))
* **deps:** update dependency @lexical/react to v0.12.5 ([746df46](https://github.com/MrMint/cellar-assistant/commit/746df466a8ad352cc984d2952d0faeada25c5314))
* **deps:** update dependency @types/node to v20.10.6 ([4f7ff4e](https://github.com/MrMint/cellar-assistant/commit/4f7ff4eaad414056ff9186b83a8b1138e1698fb6))

## [0.41.1](https://github.com/MrMint/cellar-assistant/compare/v0.41.0...v0.41.1) (2023-12-29)


### Bug Fixes

* Fixes prod build only nextjs search parameters bugs on ranking page ([213fe81](https://github.com/MrMint/cellar-assistant/commit/213fe81fb71064c32ba56065309fb6148f6b8e72))

## [0.41.0](https://github.com/MrMint/cellar-assistant/compare/v0.40.1...v0.41.0) (2023-12-29)


### Features

* Adds .5 fractions to scores ([629a942](https://github.com/MrMint/cellar-assistant/commit/629a94240e78a896725f5454c8279341adab09bf))
* Adds Rankings page ([11f5703](https://github.com/MrMint/cellar-assistant/commit/11f5703f2cd6909140729b6b2149c5167b050437))


### Bug Fixes

* **deps:** update dependency @types/react to v18.2.46 ([b997e47](https://github.com/MrMint/cellar-assistant/commit/b997e479ded2f01792c8106bf15323f539205e00))
* Fixes inconsistent metadata for item_score numeric =&gt; float8 ([bb31254](https://github.com/MrMint/cellar-assistant/commit/bb31254acf91e67dbfe594c2186f5bf94d9b864b))

## [0.40.1](https://github.com/MrMint/cellar-assistant/compare/v0.40.0...v0.40.1) (2023-12-27)


### Bug Fixes

* **deps:** update dependency @emotion/react to v11.11.3 ([1bc17e8](https://github.com/MrMint/cellar-assistant/commit/1bc17e80c32ad5523eb01b9a057ce366235b3cc7))
* **deps:** update dependency @mui/joy to v5.0.0-beta.20 ([3704cb9](https://github.com/MrMint/cellar-assistant/commit/3704cb9a111af63ee99155d52ae0525982a3980c))
* **deps:** update dependency @nhost/nextjs to v2 ([4068d8a](https://github.com/MrMint/cellar-assistant/commit/4068d8a2720dcebc43230814660307b436c84fd9))
* **deps:** update dependency @nhost/nhost-js to v3 ([3ac4a74](https://github.com/MrMint/cellar-assistant/commit/3ac4a74d4671e56da54f63a8f1838818d83fa95d))
* **deps:** update dependency @types/node to v20.10.5 ([0172ca4](https://github.com/MrMint/cellar-assistant/commit/0172ca4d098aa66d5d9a31f178a3dd7760cda230))
* **deps:** update dependency @types/react-dom to v18.2.18 ([6527fee](https://github.com/MrMint/cellar-assistant/commit/6527feeee8406cfdec9a49e9de56738e9677621f))
* **deps:** update dependency date-fns to v3 ([ce7f690](https://github.com/MrMint/cellar-assistant/commit/ce7f690224a3654dabbcbcdb1319de336244a3ce))
* **deps:** update dependency eslint to v8.56.0 ([fbc907c](https://github.com/MrMint/cellar-assistant/commit/fbc907c0c353177f7c0a132e54f4026fbb4af6fb))
* **deps:** update dependency graphql-ws to v5.14.3 ([eb78d98](https://github.com/MrMint/cellar-assistant/commit/eb78d9894680a19f0d6fcc15f458f4bf95eb5684))
* **deps:** update xstate monorepo ([1f324d3](https://github.com/MrMint/cellar-assistant/commit/1f324d3c157fd41bd3e7d1258dceff8432ec26f6))
* stop item onboarding searching again after selecting barcode match ([12fea82](https://github.com/MrMint/cellar-assistant/commit/12fea82ff58c07822858cd543ebfe8390742d8aa))

## [0.40.0](https://github.com/MrMint/cellar-assistant/compare/v0.39.0...v0.40.0) (2023-12-14)


### Features

* Updates Item remaining % slider to reflect permissions ([d513219](https://github.com/MrMint/cellar-assistant/commit/d513219c1500dc8dd25791c21ddaf538f3514b64))


### Bug Fixes

* **deps:** update dependency @types/react to v18.2.45 ([677f866](https://github.com/MrMint/cellar-assistant/commit/677f866434900c4fe1fc7a1e23112ef988a48fc0))
* Trigger cellar item re-fetch on check-in ([c3d6284](https://github.com/MrMint/cellar-assistant/commit/c3d62840edb77c6d915d78494e8da80763f5fe96))

## [0.39.0](https://github.com/MrMint/cellar-assistant/compare/v0.38.0...v0.39.0) (2023-12-13)


### Features

* Updates text search similarity cutoff ([a168346](https://github.com/MrMint/cellar-assistant/commit/a168346663fb08c29060cc36455a26459cadeab1))


### Bug Fixes

* **deps:** update dependency react-hook-form to v7.49.2 ([204ff6e](https://github.com/MrMint/cellar-assistant/commit/204ff6e1681e8e1bfbb7fccaf46e293cc1126cc0))
* **deps:** update dependency xstate to v5.3.0 ([f05b24b](https://github.com/MrMint/cellar-assistant/commit/f05b24b0561a58b1ecc9b5a11e95b729d827c337))
* Fixes item onboarding not using rear label in default creation ([6499186](https://github.com/MrMint/cellar-assistant/commit/6499186af70619f00326c4a8b6d9d499e6430a4a))

## [0.38.0](https://github.com/MrMint/cellar-assistant/compare/v0.37.0...v0.38.0) (2023-12-13)


### Features

* Updates ABV prompt for new model ([24fca5b](https://github.com/MrMint/cellar-assistant/commit/24fca5bac832f04ad4484f185efdd851aa67bd09))


### Bug Fixes

* **deps:** Pins text-bison to 002 and updates text-embedding-gecko to 003 ([9943d2d](https://github.com/MrMint/cellar-assistant/commit/9943d2d1f615bfc39f5dcfed74393aa77339630f))
* **deps:** Removes unused react-easy-crop ([c21891b](https://github.com/MrMint/cellar-assistant/commit/c21891b3d6d48b3872683294b1e7199ee410ff8f))
* **deps:** update dependency @google-cloud/aiplatform to v3.9.0 ([9b7d285](https://github.com/MrMint/cellar-assistant/commit/9b7d285f77fcc7bb2182b31f6b0017bc6ea7886c))
* **deps:** update dependency @mui/joy to v5.0.0-beta.18 ([6feaf56](https://github.com/MrMint/cellar-assistant/commit/6feaf56d5682b2dafe7e0acd540db981e3ae1df0))
* **deps:** update dependency prettier to v3.1.1 ([21b0b71](https://github.com/MrMint/cellar-assistant/commit/21b0b71a486a01304ac6631a2d17ffc593fef117))
* **deps:** update dependency react-hook-form to v7.49.1 ([d462c27](https://github.com/MrMint/cellar-assistant/commit/d462c275c7b8dcbbd42b0a258d362683728a77ff))
* **deps:** update dependency ts-node to v10.9.2 ([5ca7a67](https://github.com/MrMint/cellar-assistant/commit/5ca7a67c41c62ff6fff9c264f77a4bbb789f8e2a))
* **deps:** update dependency xstate to v5.2.1 ([1e364b3](https://github.com/MrMint/cellar-assistant/commit/1e364b3a02c2c86e4e8e1ad7139d3661e40298ec))

## [0.37.0](https://github.com/MrMint/cellar-assistant/compare/v0.36.0...v0.37.0) (2023-12-07)


### Features

* Adds list of cellars containing item to item page ([b9dce30](https://github.com/MrMint/cellar-assistant/commit/b9dce301b4d46254d632e8f20f7cb08bedb2d538))


### Bug Fixes

* **deps:** update dependency @types/node to v20.10.4 ([70b701c](https://github.com/MrMint/cellar-assistant/commit/70b701c3fbf9da17eb1c279dfd3fc4da91f84bda))
* **deps:** update dependency xstate to v5.2.0 ([8490480](https://github.com/MrMint/cellar-assistant/commit/84904806c2a8b5a6c9f08c3ed743d029a0ff2875))
* **deps:** update next monorepo ([f0769ab](https://github.com/MrMint/cellar-assistant/commit/f0769abc8f0d7924d479bd93fe010e2cc793bef3))
* Fixes barcode and image search component width ([34b2e93](https://github.com/MrMint/cellar-assistant/commit/34b2e93b7dea8a1a441cab04f099c8c2c2f8c273))

## [0.36.0](https://github.com/MrMint/cellar-assistant/compare/v0.35.0...v0.36.0) (2023-12-06)


### Features

* Adds item text, barcode and image search ([1d28362](https://github.com/MrMint/cellar-assistant/commit/1d283622c13ffaa97e85d9ab944c6255d06d0660))


### Bug Fixes

* **deps:** update dependency @fontsource/inter to v5.0.16 ([9cd2325](https://github.com/MrMint/cellar-assistant/commit/9cd2325a0151435722b285f51719e5b29c8fdb59))
* **deps:** update dependency typescript to v5.3.3 ([87c6c12](https://github.com/MrMint/cellar-assistant/commit/87c6c128c29d86e53ef78ac75cd4b6c59b390d48))
* **deps:** update xstate monorepo ([304f94e](https://github.com/MrMint/cellar-assistant/commit/304f94eb6399df3395d9b0ea8bf589206f0a7ffd))

## [0.35.0](https://github.com/MrMint/cellar-assistant/compare/v0.34.0...v0.35.0) (2023-12-05)


### Features

* Adds native share support on items ([287580e](https://github.com/MrMint/cellar-assistant/commit/287580eca98a284802f61389eec6d2b5b963bf7b))
* Adds reverse image search to onboarding workflow ([f234fcb](https://github.com/MrMint/cellar-assistant/commit/f234fcbf94d73c015e422b3b8ee49d7eab20d3ac))


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.8.0 ([919200b](https://github.com/MrMint/cellar-assistant/commit/919200b67f57be116761f595db1a9ff5bf20bf61))
* **deps:** update dependency @lexical/react to v0.12.4 ([937e0fb](https://github.com/MrMint/cellar-assistant/commit/937e0fb1a20582bba30764e525f8ebaddea4fbd0))
* **deps:** update dependency @mui/joy to v5.0.0-beta.17 ([417a182](https://github.com/MrMint/cellar-assistant/commit/417a18274f123896710404a29cc2a0df5eca4484))
* **deps:** update dependency @types/node to v20.10.3 ([450705e](https://github.com/MrMint/cellar-assistant/commit/450705e34d067ff64eab0eeefde90723e6c45986))
* **deps:** update dependency @types/react to v18.2.42 ([323dd39](https://github.com/MrMint/cellar-assistant/commit/323dd39f83bdc07e7b1fc200236aad31cf6dac2b))
* **deps:** update dependency eslint to v8.55.0 ([d3a8609](https://github.com/MrMint/cellar-assistant/commit/d3a860949cca4ad831c6adf78ecdc8cf7551a245))
* **deps:** update dependency eslint-config-next to v14.0.3 ([d577a09](https://github.com/MrMint/cellar-assistant/commit/d577a09f26573a3b9fdbd43628e9b99afcd40a6f))
* **deps:** update dependency eslint-config-prettier to v9.1.0 ([738bbcb](https://github.com/MrMint/cellar-assistant/commit/738bbcb97b9847ad4041f0b23310455cb258f6c1))
* **deps:** update dependency xstate to v5.0.2 ([2e3ce3c](https://github.com/MrMint/cellar-assistant/commit/2e3ce3ca677e9295b07ee0413e67e74d214ae47c))
* **deps:** update xstate monorepo ([e1f993a](https://github.com/MrMint/cellar-assistant/commit/e1f993a4fed6e7c5678faf64cb51039a147f355c))

## [0.34.0](https://github.com/MrMint/cellar-assistant/compare/v0.33.0...v0.34.0) (2023-11-29)


### Features

* Adds check-in feature to items ([ed6dde2](https://github.com/MrMint/cellar-assistant/commit/ed6dde2b5e3bea29c80d116b2f9a802274f82d8b))


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.16 ([8b8abe2](https://github.com/MrMint/cellar-assistant/commit/8b8abe258daea6111fc4ca04596497e1e3a7c7aa))
* **deps:** update dependency @types/node to v20.10.1 ([6b1aeb6](https://github.com/MrMint/cellar-assistant/commit/6b1aeb64e3eb92fcf4c7ab886898bf04ec2250c3))
* **deps:** update dependency @types/react to v18.2.39 ([4afbb53](https://github.com/MrMint/cellar-assistant/commit/4afbb537d993b3cfb0db064bc050619b4c8035bd))
* **deps:** update dependency xstate to v5.0.0-beta.49 ([6501ea9](https://github.com/MrMint/cellar-assistant/commit/6501ea928aca95fa1137908f115a1b8d23672ec2))

## [0.33.0](https://github.com/MrMint/cellar-assistant/compare/v0.32.0...v0.33.0) (2023-11-23)


### Features

* Adds scroll restoration to cellar items page when returning from item ([93bc2a5](https://github.com/MrMint/cellar-assistant/commit/93bc2a5611650e884297ed1f564500f399475c45))

## [0.32.0](https://github.com/MrMint/cellar-assistant/compare/v0.31.0...v0.32.0) (2023-11-22)


### Features

* Adds item type filtering to cellar items page ([63060f8](https://github.com/MrMint/cellar-assistant/commit/63060f8b1b016a0bca55d4e9cdd7e7223202900b))


### Bug Fixes

* **deps:** update dependency @types/node to v20.9.4 ([60a78c5](https://github.com/MrMint/cellar-assistant/commit/60a78c5a6e7890b7eb3e40d380c19858fa620b39))
* **deps:** update dependency xstate to v5.0.0-beta.45 ([0c0dba4](https://github.com/MrMint/cellar-assistant/commit/0c0dba4ced4b9b26352e19d05c2f4b50dad8ac39))
* **deps:** update react monorepo ([c55113d](https://github.com/MrMint/cellar-assistant/commit/c55113d26c8b6e1eb96a1abe3242940b1eeb672d))

## [0.31.0](https://github.com/MrMint/cellar-assistant/compare/v0.30.0...v0.31.0) (2023-11-20)


### Features

* Adds coffee item type ([74851ac](https://github.com/MrMint/cellar-assistant/commit/74851acf4e06fb09eac62ca0842b781cdcf9f41d))


### Bug Fixes

* **deps:** update dependency @types/node to v20.9.2 ([fb9e0a2](https://github.com/MrMint/cellar-assistant/commit/fb9e0a2887bf5299eed73138bf40fc2700a7e380))
* **deps:** update dependency typescript to v5.3.2 ([7551fc9](https://github.com/MrMint/cellar-assistant/commit/7551fc9906c01961542df6cd5f290c35e47fa852))

## [0.30.0](https://github.com/MrMint/cellar-assistant/compare/v0.29.0...v0.30.0) (2023-11-18)


### Features

* Adds percentage remaining, open and empty to cellar items ([d3be09e](https://github.com/MrMint/cellar-assistant/commit/d3be09e067ca51f966e2f2b6c70dff0aef8663b8))
* Adds Scotland and Wales as countries ([e81c6a8](https://github.com/MrMint/cellar-assistant/commit/e81c6a8f2ad995559cc6e47af568c47d7e6fc5cd))
* Condenses cellar items view on mobile for large cellars ([ad18fd9](https://github.com/MrMint/cellar-assistant/commit/ad18fd9a7595e1487a979e8cdb38da3ac465c3f3))
* Improves styling on add item type select page ([264b659](https://github.com/MrMint/cellar-assistant/commit/264b6590b1a5a94591b25e2178504cd5801685c1))
* Sets PWA orientation to "any" for landscape support on tablets ([27e9363](https://github.com/MrMint/cellar-assistant/commit/27e9363e0b08c4e4282faf4ad06f4ec0a998bc62))


### Bug Fixes

* **deps:** update dependency eslint to v8.54.0 ([5e838ee](https://github.com/MrMint/cellar-assistant/commit/5e838eeea399b9b514da05c831508918ee693548))
* Fixes item form submitting empty strings for numeric fields when cleared ([d5187ec](https://github.com/MrMint/cellar-assistant/commit/d5187eccc9e68143819558641f38966aafd43fbb))
* Removes non-functional search bar from item page ([592ed8f](https://github.com/MrMint/cellar-assistant/commit/592ed8fb690e7f5bb0c186eaa22be2e8ef563af1))

## [0.29.0](https://github.com/MrMint/cellar-assistant/compare/v0.28.1...v0.29.0) (2023-11-17)


### Features

* Updates PWA install dialog for ios users ([255a90f](https://github.com/MrMint/cellar-assistant/commit/255a90f10dd8c1a3b20acbfa45c7160760320bc3))

## [0.28.1](https://github.com/MrMint/cellar-assistant/compare/v0.28.0...v0.28.1) (2023-11-17)


### Bug Fixes

* Fixes error when creating a cellar with no co-owners ([9693700](https://github.com/MrMint/cellar-assistant/commit/969370030570de1476515bf88928b9486572b6d8))

## [0.28.0](https://github.com/MrMint/cellar-assistant/compare/v0.27.0...v0.28.0) (2023-11-17)


### Features

* Adds cellar co-owners ([bd9d298](https://github.com/MrMint/cellar-assistant/commit/bd9d298c8b088b87418acc080072eaf0e5e58acd))


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.7.0 ([85b3572](https://github.com/MrMint/cellar-assistant/commit/85b357264d9221dee0211975049de2dae6466541))
* **deps:** update dependency @types/node to v20.9.1 ([4c38e03](https://github.com/MrMint/cellar-assistant/commit/4c38e03d97f986b5d5f13da785c7590903eddd30))

## [0.27.0](https://github.com/MrMint/cellar-assistant/compare/v0.26.0...v0.27.0) (2023-11-16)


### Features

* Adds semantic search to cellar items page ([253a733](https://github.com/MrMint/cellar-assistant/commit/253a733aa6a827e90edea0f7fd25bd76a398dcff))
* Updates all item enums to display nice ([6a9f56c](https://github.com/MrMint/cellar-assistant/commit/6a9f56cf93a51f5f54236cbbb5aee379917ac8c6))


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.15 ([4d3f457](https://github.com/MrMint/cellar-assistant/commit/4d3f457685e26ea8f8563d009ae1cbb3a37924a5))
* **deps:** update dependency @nhost/nextjs to v1.13.40 ([ab5cdff](https://github.com/MrMint/cellar-assistant/commit/ab5cdff670a231c9784513819f57c562e875ba5a))
* **deps:** update dependency @nhost/nhost-js to v2.2.18 ([55bfefe](https://github.com/MrMint/cellar-assistant/commit/55bfefe0503827e5c31c4e114d7dd3197ad9fc48))
* **deps:** update dependency @types/ramda to v0.29.9 ([ff10aa6](https://github.com/MrMint/cellar-assistant/commit/ff10aa6c973eb4af93b3b6f9e56406138d406110))
* **deps:** update dependency prettier to v3.1.0 ([d675b60](https://github.com/MrMint/cellar-assistant/commit/d675b601c9a8874ff97d8e7985c54619672c1578))
* **deps:** update dependency react-icons to v4.12.0 ([531ee16](https://github.com/MrMint/cellar-assistant/commit/531ee160ab577555818e096313798c31fc24c0a2))
* **deps:** update dependency urql to v4.0.6 ([c49a8f0](https://github.com/MrMint/cellar-assistant/commit/c49a8f0d5e4488880c38ece0970aea844062abed))
* **deps:** update dependency xstate to v5.0.0-beta.44 ([45867f2](https://github.com/MrMint/cellar-assistant/commit/45867f26b582b0131e0febc9d22da3a7ef136b08))

## [0.26.0](https://github.com/MrMint/cellar-assistant/compare/v0.25.1...v0.26.0) (2023-11-11)


### Features

* Adds scroll restoration ([dcff1fa](https://github.com/MrMint/cellar-assistant/commit/dcff1fa1adfb2096e93e89713422e74cdebe1938))

## [0.25.1](https://github.com/MrMint/cellar-assistant/compare/v0.25.0...v0.25.1) (2023-11-10)


### Bug Fixes

* Fixes beer selection permissions for country column ([74079d0](https://github.com/MrMint/cellar-assistant/commit/74079d088d067233ec8a4550bcf55b546babc9d3))

## [0.25.0](https://github.com/MrMint/cellar-assistant/compare/v0.24.0...v0.25.0) (2023-11-10)


### Features

* Adds QR share code and top level item pages ([eadf7ee](https://github.com/MrMint/cellar-assistant/commit/eadf7eeff21dcc4528e95a11e9449d36ce1ed06e))
* Adds review and score aggregates to item view ([ee6cdad](https://github.com/MrMint/cellar-assistant/commit/ee6cdade8c3d9d38a9c26d3b545347d0d6096348))

## [0.24.0](https://github.com/MrMint/cellar-assistant/compare/v0.23.0...v0.24.0) (2023-11-10)


### Features

* Adds cellar item image changing ([4b2409c](https://github.com/MrMint/cellar-assistant/commit/4b2409cdb71266d2594293a06f07661d1493383b))


### Bug Fixes

* **deps:** update dependency @trivago/prettier-plugin-sort-imports to v4.3.0 ([3034dc8](https://github.com/MrMint/cellar-assistant/commit/3034dc82765492cf522973e451c187b2fbae8fba))
* **deps:** update dependency xstate to v5.0.0-beta.42 ([cb2bb42](https://github.com/MrMint/cellar-assistant/commit/cb2bb42fe49112347e35a48e2b97b89b5c1211be))

## [0.23.0](https://github.com/MrMint/cellar-assistant/compare/v0.22.0...v0.23.0) (2023-11-10)


### Features

* Adds retry logic during analyze onboarding step ([7d0f065](https://github.com/MrMint/cellar-assistant/commit/7d0f0654617dd68a0ebffd651850cd77f5396681))


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.6.0 ([7516d08](https://github.com/MrMint/cellar-assistant/commit/7516d0876d1b185267f386ce5ea31f9d9c1c4bd3))

## [0.22.0](https://github.com/MrMint/cellar-assistant/compare/v0.21.0...v0.22.0) (2023-11-09)


### Features

* Adds cellar editing and supports sharing with friends ([5d86f37](https://github.com/MrMint/cellar-assistant/commit/5d86f37c8a3c121fd47e20733a044eb159a16107))
* Adds friends feature ([4aa6a0d](https://github.com/MrMint/cellar-assistant/commit/4aa6a0d36ecf70071ec48f4218f12bb3c548a336))


### Bug Fixes

* **deps:** update xstate monorepo ([0b681e8](https://github.com/MrMint/cellar-assistant/commit/0b681e885483dfa5a1e371d93ca78c9c5050fa26))

## [0.21.0](https://github.com/MrMint/cellar-assistant/compare/v0.20.0...v0.21.0) (2023-11-08)


### Features

* Adds user edit page ([0dd738d](https://github.com/MrMint/cellar-assistant/commit/0dd738df4226847c00f5b64788c498592e1d11b4))
* Improves image sizing along with aspect ratios for capture/display ([4d68616](https://github.com/MrMint/cellar-assistant/commit/4d68616c6e354e027405811c84bb398fcbfcee15))
* Updates user icon to allow for profile edits/sign out ([aef3a75](https://github.com/MrMint/cellar-assistant/commit/aef3a752661ab16d824aa55b08857fa14e329cdd))


### Bug Fixes

* **deps:** update dependency @types/node to v20.9.0 ([64ef895](https://github.com/MrMint/cellar-assistant/commit/64ef8951febf6a991e0b8052f27088dc08fe3ca1))
* **deps:** update dependency @types/ramda to v0.29.8 ([635b8de](https://github.com/MrMint/cellar-assistant/commit/635b8de76d32d63364d35062b76234f9891bba0d))
* **deps:** update react monorepo ([4015e29](https://github.com/MrMint/cellar-assistant/commit/4015e2996d2ed46b6c8b57e17d20e64ac0f76e90))

## [0.20.0](https://github.com/MrMint/cellar-assistant/compare/v0.19.0...v0.20.0) (2023-11-07)


### Features

* adds async placeholder image generation for user uploads ([93bea3b](https://github.com/MrMint/cellar-assistant/commit/93bea3b605f556c3df9beb539453456fe22558c6))
* Adds placeholder usage to item detail pages ([f612504](https://github.com/MrMint/cellar-assistant/commit/f612504e9c81c6c0a920dee3d4449c60dc5ee629))
* Adds support for EAN_8 and UPC_E barcodes ([cf59813](https://github.com/MrMint/cellar-assistant/commit/cf598130e56ae86ab3c61668cabc3de3b66fed93))
* Makes wine varietal optional ([909715f](https://github.com/MrMint/cellar-assistant/commit/909715fcecce7d2cc5b0e5b9dc8df86699e580b6))


### Bug Fixes

* **deps:** update dependency @google-cloud/aiplatform to v3.5.0 ([6322199](https://github.com/MrMint/cellar-assistant/commit/63221995cbe4cdb6a25ea10e3238e9c5d2b1f5b1))
* **deps:** update dependency @mui/joy to v5.0.0-beta.14 ([6eca75c](https://github.com/MrMint/cellar-assistant/commit/6eca75c8e6624e052c999f43cc06c2f04c61039f))
* **deps:** update dependency @types/react to v18.2.36 ([dcdec38](https://github.com/MrMint/cellar-assistant/commit/dcdec38d2859c9659bcc75a6c2a5e9ac49216080))

## [0.19.0](https://github.com/MrMint/cellar-assistant/compare/v0.18.0...v0.19.0) (2023-11-05)


### Features

* Adds user item reviews ([0121283](https://github.com/MrMint/cellar-assistant/commit/0121283e4134195048ec351551f9400da4c0337e))


### Bug Fixes

* **deps:** update dependency @types/react to v18.2.35 ([cc5896a](https://github.com/MrMint/cellar-assistant/commit/cc5896a1b87c8c55f7e662426dfeb9897283ced7))
* **deps:** update dependency eslint to v8.53.0 ([25bf9fb](https://github.com/MrMint/cellar-assistant/commit/25bf9fb8782cf8d9b028570a3e45a3fd2cf81632))
* **deps:** update dependency react-hook-form to v7.48.2 ([732262c](https://github.com/MrMint/cellar-assistant/commit/732262c7e76391d3e412eaf5233af177af1b9023))
* **deps:** update dependency xstate to v5.0.0-beta.40 ([bf080d3](https://github.com/MrMint/cellar-assistant/commit/bf080d3466ac01b50fd304a5d8294e888d32b608))

## [0.18.0](https://github.com/MrMint/cellar-assistant/compare/v0.17.1...v0.18.0) (2023-11-03)


### Features

* Updates delete to remove the cellar item ([4d975c4](https://github.com/MrMint/cellar-assistant/commit/4d975c413d06c779dda2705c042d3dac67972290))

## [0.17.1](https://github.com/MrMint/cellar-assistant/compare/v0.17.0...v0.17.1) (2023-11-03)


### Bug Fixes

* Disables placeholder generation due to lambda compat issues ([339707a](https://github.com/MrMint/cellar-assistant/commit/339707a0d45f6caefde961c55b33527cb8d5b769))
* Reverts p-limit to v4 ([047a6d8](https://github.com/MrMint/cellar-assistant/commit/047a6d8e46cc80b790d722bc5a3b5294e162dce5))

## [0.17.0](https://github.com/MrMint/cellar-assistant/compare/v0.16.0...v0.17.0) (2023-11-02)


### Features

* Adds loading screens between new onboarding steps ([6dce821](https://github.com/MrMint/cellar-assistant/commit/6dce821093cd9a178b1ea80fe41debcc87154880))
* Update cellar item and item detail pages to display user images ([5451ae8](https://github.com/MrMint/cellar-assistant/commit/5451ae84c15b75d652586aa102b28f6ff6dda833))
* Updates onboarding to include display photo capture ([1847beb](https://github.com/MrMint/cellar-assistant/commit/1847bebd83024a7375bc775077edf07d40c20e5a))


### Bug Fixes

* **deps:** update dependency @types/react to v18.2.34 ([e9f279c](https://github.com/MrMint/cellar-assistant/commit/e9f279c342467441be15b25f960a32ef85d07f24))
* **deps:** update dependency p-limit to v5 ([3839a2d](https://github.com/MrMint/cellar-assistant/commit/3839a2d90ff79730f02adee9e92d7a51f5101370))
* **deps:** update dependency xstate to v5.0.0-beta.39 ([7c49f43](https://github.com/MrMint/cellar-assistant/commit/7c49f43799d502216e35b3bf61e7912f59a7a1db))

## [0.16.0](https://github.com/MrMint/cellar-assistant/compare/v0.15.0...v0.16.0) (2023-11-01)


### Features

* Adds beer to new onboarding experience ([8605d7a](https://github.com/MrMint/cellar-assistant/commit/8605d7ab32f98aad463fbf09ebb7ef1b3fb04290))
* Adds spirits to new onboarding experience ([bbf9fd7](https://github.com/MrMint/cellar-assistant/commit/bbf9fd7df2803cda4168b0c089763ba62d896fe9))
* Improves wine onboarding experience ([b1ca0ab](https://github.com/MrMint/cellar-assistant/commit/b1ca0abac2d6aebc9d33cbca99099fdc6883f70f))


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.13 ([9f01d56](https://github.com/MrMint/cellar-assistant/commit/9f01d56205edd200d4956987f2eda85d55e06a3f))
* **deps:** update dependency @types/node to v20.8.10 ([bb24a93](https://github.com/MrMint/cellar-assistant/commit/bb24a934a4b240eaed6449d129208349e3e2eb61))

## [0.15.0](https://github.com/MrMint/cellar-assistant/compare/v0.14.0...v0.15.0) (2023-10-28)


### Features

* Adds analyzing component during onboarding ([8f22b36](https://github.com/MrMint/cellar-assistant/commit/8f22b36a7d4f49c8e43c4619f58e3e54dfdd7393))
* Makes nav bar mobile responsive ([3450482](https://github.com/MrMint/cellar-assistant/commit/345048203e1bb438df439c5597ed4e994504fbde))
* Requests back label before front ([fa66d20](https://github.com/MrMint/cellar-assistant/commit/fa66d200e12111ba41910ce8e0fc40166e5e23f9))

## [0.14.0](https://github.com/MrMint/cellar-assistant/compare/v0.13.2...v0.14.0) (2023-10-28)


### Features

* Sets up preview environment ([bfeb478](https://github.com/MrMint/cellar-assistant/commit/bfeb4789b38c503a4d92b671fbddfab4ea5f3bb3))

## [0.13.2](https://github.com/MrMint/cellar-assistant/compare/v0.13.1...v0.13.2) (2023-10-28)


### Bug Fixes

* Moves gcp credentials to db ([56e812a](https://github.com/MrMint/cellar-assistant/commit/56e812a5c4fb9c2bbe388fbd28be06ccb89c77db))

## [0.13.1](https://github.com/MrMint/cellar-assistant/compare/v0.13.0...v0.13.1) (2023-10-28)


### Bug Fixes

* Reduces size of GCP key to avoid lamda error ([6ed9c61](https://github.com/MrMint/cellar-assistant/commit/6ed9c61d828ca440323aac3b35a1077f43a7be16))

## [0.13.0](https://github.com/MrMint/cellar-assistant/compare/v0.12.0...v0.13.0) (2023-10-27)


### Features

* Adds Vision & LLM based product onboarding wizard ([30babad](https://github.com/MrMint/cellar-assistant/commit/30babad16de755226d5a0bca7808a8279129fa55))
* Improves barcode scanner success chance ([d5d3317](https://github.com/MrMint/cellar-assistant/commit/d5d3317cc7e81387ee3ce0f27a19a204aaf4ef9e))


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.12 ([6522407](https://github.com/MrMint/cellar-assistant/commit/65224079921c38e8efc56094a91602f18d55f3c3))
* **deps:** update dependency @nhost/nextjs to v1.13.39 ([047cea2](https://github.com/MrMint/cellar-assistant/commit/047cea229190766a2b4acfa03dbd064160fd7b93))
* **deps:** update dependency @types/node to v20.8.8 ([940b6b9](https://github.com/MrMint/cellar-assistant/commit/940b6b9098377e3934c94809af58c06f41a72b82))
* **deps:** update dependency @types/node to v20.8.9 ([89f1553](https://github.com/MrMint/cellar-assistant/commit/89f15534a66029d1a877be2465128176f7bcbdd2))
* **deps:** update dependency @types/react to v18.2.32 ([688b98e](https://github.com/MrMint/cellar-assistant/commit/688b98eb692f5616c19d8a305ea0060b1e5adfee))
* **deps:** update dependency @types/react to v18.2.33 ([e3778aa](https://github.com/MrMint/cellar-assistant/commit/e3778aa2c7bd71b84541c3c5209a7589236da164))
* **deps:** update dependency graphql-ws to v5.14.2 ([3875be1](https://github.com/MrMint/cellar-assistant/commit/3875be161c6e3cc11b354999afe57acd63ca1f5d))
* **deps:** update dependency react-webcam to v7.2.0 ([8186b44](https://github.com/MrMint/cellar-assistant/commit/8186b44f898eea1a3c539245341db24b2b35c2f4))
* **deps:** update dependency xstate to v5.0.0-beta.37 ([84b0e6e](https://github.com/MrMint/cellar-assistant/commit/84b0e6ea1ec55b2eac737e0ce791f86b292d4146))
* **deps:** update dependency xstate to v5.0.0-beta.38 ([e3cfddf](https://github.com/MrMint/cellar-assistant/commit/e3cfddfb39ebeea9656c8a15e1ff919d542a7353))

## [0.12.0](https://github.com/MrMint/cellar-assistant/compare/v0.11.0...v0.12.0) (2023-10-22)


### Features

* Adds install PWA dialog ([2f0d795](https://github.com/MrMint/cellar-assistant/commit/2f0d795a8b9e154519113d3a71b4fa6cb4868221))
* Adds manifest for pwa ([588a2b2](https://github.com/MrMint/cellar-assistant/commit/588a2b20b371cae0d90ef0a60cf2be61d29e9eb7))


### Bug Fixes

* **deps:** update dependency @fontsource/inter to v5.0.15 ([731f200](https://github.com/MrMint/cellar-assistant/commit/731f2006e1c86932975d3fc9d1295118325cd38c))
* **deps:** update dependency @types/react to v18.2.31 ([aefe4c3](https://github.com/MrMint/cellar-assistant/commit/aefe4c389186cc391ea0ebf65481b049c17ba84b))
* **deps:** update dependency eslint to v8.52.0 ([b7e3414](https://github.com/MrMint/cellar-assistant/commit/b7e3414b89e5990b72ab6a5438877f972f54c6ec))
* **deps:** update dependency xstate to v5.0.0-beta.36 ([1ff2019](https://github.com/MrMint/cellar-assistant/commit/1ff2019e33475fac37a51d869c156f6415e76d63))

## [0.11.0](https://github.com/MrMint/cellar-assistant/compare/v0.10.0...v0.11.0) (2023-10-19)


### Features

* Makes header responsive for mobile ([95b11a3](https://github.com/MrMint/cellar-assistant/commit/95b11a31dd7340757c08996266d8cc53540785df))
* Updates nhost redirect to /cellars ([27ce44c](https://github.com/MrMint/cellar-assistant/commit/27ce44c41a3371a6d0e2d5d2298b695f8b9f3772))

## [0.10.0](https://github.com/MrMint/cellar-assistant/compare/v0.9.0...v0.10.0) (2023-10-19)


### Features

* Adds barcode scanning to add beer path ([baf693e](https://github.com/MrMint/cellar-assistant/commit/baf693e5296459f88648dbe6c3642ac5c50f01ba))
* Adds barcode scanning to add spirit path ([7a127dd](https://github.com/MrMint/cellar-assistant/commit/7a127dd2f1ae2a26d8025966ec61edd9ce0dcd79))
* Adds barcode scanning to add wine path ([a3085c5](https://github.com/MrMint/cellar-assistant/commit/a3085c5a6a84fa84491148920f631c385116b7e6))


### Bug Fixes

* **deps:** update dependency @fontsource/inter to v5.0.14 ([6c9f338](https://github.com/MrMint/cellar-assistant/commit/6c9f338e4693b6077151f2bd2cb1fea5abdb3a40))
* **deps:** update dependency @types/react to v18.2.30 ([c708304](https://github.com/MrMint/cellar-assistant/commit/c708304e9b34be307744519faac244954cc434d0))

## [0.9.0](https://github.com/MrMint/cellar-assistant/compare/v0.8.0...v0.9.0) (2023-10-19)


### Features

* Adds Google, Discord and Facebook sso ([0f29d98](https://github.com/MrMint/cellar-assistant/commit/0f29d9841a988f37de8d8e6d3ad5841e0d1e4097))

## [0.8.0](https://github.com/MrMint/cellar-assistant/compare/v0.7.0...v0.8.0) (2023-10-18)


### Features

* Adds ability to delete items ([a1368cb](https://github.com/MrMint/cellar-assistant/commit/a1368cbd43997ad738f08ca079a938264b781ae3))
* Adds edit pages for all item types ([935d5fa](https://github.com/MrMint/cellar-assistant/commit/935d5fadf9d76b8f16b9c86f3fa860303155bee4))


### Bug Fixes

* **deps:** update dependency @types/ramda to v0.29.7 ([a6f10bc](https://github.com/MrMint/cellar-assistant/commit/a6f10bc3694302f4fff6c98710ed5f15f3e089da))
* **deps:** update dependency @types/react-dom to v18.2.14 ([d47df2b](https://github.com/MrMint/cellar-assistant/commit/d47df2bb99b300f8132902790fa4f4734934527b))
* **deps:** update dependency eslint-config-next to v13.5.6 ([9b48fe9](https://github.com/MrMint/cellar-assistant/commit/9b48fe9132eba5bbcf7ab04d91f775022f28536d))
* **deps:** update dependency next to v13.5.6 ([abd51b5](https://github.com/MrMint/cellar-assistant/commit/abd51b56fdfd067c9f5e4d28d5ec5c60c325c9bf))

## [0.7.0](https://github.com/MrMint/cellar-assistant/compare/v0.6.1...v0.7.0) (2023-10-18)


### Features

* Adds logout to side nav ([05387a9](https://github.com/MrMint/cellar-assistant/commit/05387a963ce15ddfe64a9ff3c6056b928e664e95))
* Adds metadata to root page ([f0cab4a](https://github.com/MrMint/cellar-assistant/commit/f0cab4a015e236d078d1318f0f92089bb0ec0a45))
* Implements HeaderBar component ([fba2deb](https://github.com/MrMint/cellar-assistant/commit/fba2deb08b188847dcddb78e86f517de0cffff08))
* Standardizes and cleans up item detail pages ([d679f8f](https://github.com/MrMint/cellar-assistant/commit/d679f8f6041643557ba5575da953dacfbb28f445))


### Bug Fixes

* **deps:** update dependency @types/node to v20.8.7 ([e244079](https://github.com/MrMint/cellar-assistant/commit/e244079c0aafa2074f2aade047312c4b62d33c7d))
* **deps:** update dependency @types/react to v18.2.29 ([67a1f86](https://github.com/MrMint/cellar-assistant/commit/67a1f8606cd1edd3765823d46ace36fe34099768))

## [0.6.1](https://github.com/MrMint/cellar-assistant/compare/v0.6.0...v0.6.1) (2023-10-17)


### Bug Fixes

* Fixes bad enum parse for spirit type select field ([d11752e](https://github.com/MrMint/cellar-assistant/commit/d11752ecb8b6d18362f3ad052fdb58dbb95e221f))

## [0.6.0](https://github.com/MrMint/cellar-assistant/compare/v0.5.0...v0.6.0) (2023-10-17)


### Features

* Adds new fields to beer and adds beer detail page ([1584b10](https://github.com/MrMint/cellar-assistant/commit/1584b10c81a697ed959df4c3ba4b17cc6a26d141))
* Adds new fields to spirits and adds spirit details page ([ad73c8a](https://github.com/MrMint/cellar-assistant/commit/ad73c8a3b810bca016ddb6e53f6d87a99b9f5be1))


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.11 ([e0aaaa0](https://github.com/MrMint/cellar-assistant/commit/e0aaaa03b2533b3733041d3bb1af17e95fc9b1c0))

## [0.5.0](https://github.com/MrMint/cellar-assistant/compare/v0.4.0...v0.5.0) (2023-10-16)


### Features

* Adds new fields to wine and adds wine detail page ([a4f5e7d](https://github.com/MrMint/cellar-assistant/commit/a4f5e7db589a40784e87c06ec78487bfec94d99d))


### Bug Fixes

* **deps:** update nextjs monorepo to v13.5.5 ([5b72711](https://github.com/MrMint/cellar-assistant/commit/5b72711eb70b5c4087825dc6d63c2655d16b41d1))

## [0.4.0](https://github.com/MrMint/cellar-assistant/compare/v0.3.0...v0.4.0) (2023-10-15)


### Features

* Improves styles on mobile devices ([7da11d4](https://github.com/MrMint/cellar-assistant/commit/7da11d43fac32d0d7fa8cfe5277fb1113361cb5b))

## [0.3.0](https://github.com/MrMint/cellar-assistant/compare/v0.2.0...v0.3.0) (2023-10-15)


### Features

* Adds create path for liquors ([ab3fc00](https://github.com/MrMint/cellar-assistant/commit/ab3fc00b728aaca735449e7c35d1b67e6b96d081))
* Adds create path for wine ([e237686](https://github.com/MrMint/cellar-assistant/commit/e237686bec22d9446192d02f7098823663ed78d8))
* Adds hover styles to item & cellar cards ([ee4cf9b](https://github.com/MrMint/cellar-assistant/commit/ee4cf9bf6d0ac19a835c8df5fd6365e3a41cd494))
* Adds item type selection to create flow ([588e21d](https://github.com/MrMint/cellar-assistant/commit/588e21daa1d1700dfea0f1c42e3cb51b8d4d3dae))
* Cleans up styles on items and add pages ([9f666b8](https://github.com/MrMint/cellar-assistant/commit/9f666b81d14fc0e09e882650deba3402e0c7569b))
* Updates cellar cards ([d5226c7](https://github.com/MrMint/cellar-assistant/commit/d5226c72e2bfaf3898c2b6cdd0c6bd9d656c88c5))
* Updates item cards ([908019a](https://github.com/MrMint/cellar-assistant/commit/908019a3608c257e5cdc9eef6d626bd79fe83d65))


### Bug Fixes

* **deps:** update dependency @types/node to v20.8.6 ([50ddc1a](https://github.com/MrMint/cellar-assistant/commit/50ddc1aa6f4b3e00c8ed91ee1c694c32b7dd4769))
* Fixes bad style on sign in/up page ([035c836](https://github.com/MrMint/cellar-assistant/commit/035c836d27a9da77b9160fb23d0ae08f76bba6af))
* Fixes created_by error when adding beers ([b661fc1](https://github.com/MrMint/cellar-assistant/commit/b661fc11a55074678d15f19a03b4a800f456b04b))

## [0.2.0](https://github.com/MrMint/cellar-assistant/compare/v0.1.0...v0.2.0) (2023-10-13)


### Features

* Adds create support for cellars ([0e0b921](https://github.com/MrMint/cellar-assistant/commit/0e0b92114582f7a0d22e8873b2535bd845d42924))
* Adds insert support for beers ([7c176af](https://github.com/MrMint/cellar-assistant/commit/7c176afa8333e0ff2d6d1f5c11e4a0ec5fc3d698))
* Adds sign up page ([fbbdfa5](https://github.com/MrMint/cellar-assistant/commit/fbbdfa59965a7ce2506c5155c3c008aa19740959))

## [0.1.0](https://github.com/MrMint/cellar-assistant/compare/v0.0.7...v0.1.0) (2023-10-12)


### Features

* Adds graphql codegen for type safe gql ([2866c23](https://github.com/MrMint/cellar-assistant/commit/2866c23ee5cbad321269fff665f2d8838b40dbfe))
* Adds items relationship to cellars ([5cc5c3d](https://github.com/MrMint/cellar-assistant/commit/5cc5c3de54d89a6cdc619a3170484e7620fd6b38))
* Adds prettier configuration ([03bcdbb](https://github.com/MrMint/cellar-assistant/commit/03bcdbb1ce85967247c92bbcb67a0538b999510d))
* Removes standard-version(deprecated) in favor or release-please ([91771ae](https://github.com/MrMint/cellar-assistant/commit/91771ae867d1d41682fbb1655463a5e14560287f))


### Bug Fixes

* **deps:** update dependency @types/node to v20.8.5 ([c8ed2be](https://github.com/MrMint/cellar-assistant/commit/c8ed2be5e941e53ff73b54592eaab2eb36665739))
* **deps:** update dependency @vercel/analytics to v1.1.1 ([92ab559](https://github.com/MrMint/cellar-assistant/commit/92ab559a53ebbccc1ed66ebc2713ada48f7c38c3))

### [0.0.7](https://github.com/MrMint/cellar-assistant/compare/v0.0.6...v0.0.7) (2023-10-12)


### Features

* Cleans up landing page ([ef8c85d](https://github.com/MrMint/cellar-assistant/commit/ef8c85da35787d618f600c620b48b67191c46f25))

### [0.0.6](https://github.com/MrMint/cellar-assistant/compare/v0.0.5...v0.0.6) (2023-10-11)


### Features

* Adds nhost config and hasura tables for items and cellars ([e7b82aa](https://github.com/MrMint/cellar-assistant/commit/e7b82aa744a1ad5d01442219db038f5093d3bbb4))


### Bug Fixes

* **deps:** update dependency @mui/joy to v5.0.0-beta.10 ([f72e5e1](https://github.com/MrMint/cellar-assistant/commit/f72e5e19e201c98c0fedabbca904a26aea49f2ae))
* **deps:** update react monorepo ([37928fe](https://github.com/MrMint/cellar-assistant/commit/37928feed7e28333f7e3ee8b0c5e0ac5fadea155))

### [0.0.5](https://github.com/MrMint/cellar-assistant/compare/v0.0.4...v0.0.5) (2023-10-10)


### Features

* Adds Vercel analytics ([81be198](https://github.com/MrMint/cellar-assistant/commit/81be19842913103c12be2a78b5e02d2ff0f33abf))

### [0.0.4](https://github.com/MrMint/cellar-assistant/compare/v0.0.3...v0.0.4) (2023-10-10)


### Bug Fixes

* Adds nhost region & subdomain config ([e0e6031](https://github.com/MrMint/cellar-assistant/commit/e0e60314590cf45435ed5a6c84ec8ac158fdde95))

### [0.0.3](https://github.com/MrMint/cellar-assistant/compare/v0.0.2...v0.0.3) (2023-10-10)


### Bug Fixes

* Adds TS typing to item subscription ([78b5819](https://github.com/MrMint/cellar-assistant/commit/78b58198880f38e3d1b51d51854e172e9e8ef521))

### 0.0.2 (2023-10-10)


### Features

* Initial nextjs boilerplate ([f7a7295](https://github.com/MrMint/cellar-assistant/commit/f7a7295f480568b5ea6ee375aa92da9c9d0a788b))
