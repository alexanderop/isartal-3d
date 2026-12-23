# Isartal in 3D

Read README.md first. It says how the data is made and how a town is added.

- Run `pnpm check` before you call something done, and look at visible changes in a browser on a wide and a narrow screen.
- `tools/history.py` refers to buildings by their number in `towns/geretsried.bin`. Rebuild it after rebuilding Geretsried, and check its `KNOWN` list and the `building` numbers in `src/map/tour.ts`.
- Vue does not keep `v-for` refs in list order. Pins carry their place in `data-id`.
- Every claim in the story needs a source in `src/map/tour.ts`. Where the sources leave a gap, the text says so.
- Credits are part of the licences. Keep them in the panel at the bottom right.
