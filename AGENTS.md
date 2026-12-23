# Isartal in 3D

Read README.md first. It says how the data is made and how a town is added.

- Run `pnpm check` before you call something done, and look at visible changes in a browser on a wide and a narrow screen.
- `tools/history.py` refers to buildings by their number in `towns/geretsried.bin`. Rebuild it after rebuilding Geretsried, and check its `KNOWN` list and the `building` numbers in `src/map/tour.ts`.
- Vue does not keep `v-for` refs in list order. Pins carry their place in `data-id`.
- Every claim in the story needs a source in `src/map/tour.ts`. Where the sources leave a gap, the text says so.
- Credits are part of the licences. Keep them in the panel at the bottom right.

## A living miniature Isar valley

Take inspiration from Hamburg’s Miniatur Wunderland. Someone who watches the map for ten minutes
should keep discovering small stories, even without touching the controls.

- Start with a real place and a reason for people to be there. Give each town its own character.
  A market morning on Geretsried’s Karl-Lederer-Platz and a raft launch in Wolfratshausen
  should feel different. Verify local details and schedules before using them.
- Connect actions. When the S7 arrives, passengers walk to the bus, board through open doors
  and leave on the X970. Reuse the map clock, routes, terrain and existing people and vehicles.
- Let everyday life run on its own. Add small discoveries up close and occasional events visitors
  can trigger by touch, mouse or keyboard. In a fire drill, the station doors open, traffic gives
  way to the engines and the crew returns home. Label staged events clearly as simulations.
- Keep the valley readable from afar. Spend detail near the camera, simplify distant activity
  and derive state from map time so scenes still make sense after a time jump or town reload.
  Respect reduced motion and battery saver. Keep the phone startup budget in README.md.

When choosing what to build next, prioritise traffic and signals, then people with daily routines,
interactive events, farming and animals, and life on the rivers. Build one complete local scene
before extending the same behaviour across the valley.
