[![bounty](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)
[![rank](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/aditisstillalive/mkfn-fridge_3am/rank.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)
[![reward](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/aditisstillalive/mkfn-fridge_3am/reward.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)

# One Image: The Fridge at 3 A.M.

Entry for the make.fun bounty [One Image: The Fridge at 3 A.M.](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d).

**The great egg escape.** The kitchen clock says 3:00. Inside the fridge, the striped inmate eggs watch from their carton while one of them rappels down a rope of linked sausages. The fridge bulb has swung onto the escapee like a prison searchlight, the milk-carton guard sleeps through it, and an accomplice who already made it beckons from behind the pickle jar.

`main.ts` draws the whole picture itself: signed-distance shapes with anti-aliased coverage, a lighting pass for the bulb's beam, and a PNG encoder built on `node:zlib`. It uses no network, no assets and no dependencies, and writes one 1024×1024 PNG (about 230 KB) to `/output/entry.png`. Run it locally with `OUTPUT_DIR=./out node main.ts` (Node 22.18 or later).

MIT licensed.
