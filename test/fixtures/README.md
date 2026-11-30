# Fixtures

`devnet_replay.json` is one real recording of Flop devnet, made by `npm run record` (`scripts/record-fixtures.mjs`) against https://explorer.devnet.flop.network, https://rpc.devnet.flop.network, https://testnet.flopscan.io and justweight's published snapshot. It covers one `build` over 1,800 blocks and two `has-spent` calls: the top spender in that window and an address with no settlements as agent. It holds every HTTP response (status and body) and every chain read.

`testnet_replay.json` is one real recording of FLOP Testnet, made by `npm run record -- --network testnet` against https://testnet.flopscan.io and https://testnet.flop.network (plus the justweight snapshot). It covers one short `build` window and two `has-spent` calls, including the `/api/health` 404 and the `/api/stats` + `/api/blocks/<n>` + RPC pin that `finalizedHead` uses on testnet. POST JSON-RPC calls are keyed by method and body, not only by URL. After the build, later has-spent calls only add new URLs; they do not overwrite /api/stats or the settlement pages the build already recorded.

The justweight snapshot is trimmed to `generatedAt` and `flop.watch`, the only fields this tool reads. Nothing else is edited.

Tests that need other conditions (testnet up with 0 or 4 settlements, explorer 503, a lagging RPC node, a chain that disagrees, an explorer that ignores the agent filter) apply synthetic edits in the test itself and say so.
