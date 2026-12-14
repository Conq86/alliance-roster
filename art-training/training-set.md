# Style training set: approved characters

Shawn chose style training (a LoRA trained on the approved characters, run by Codex on his PC) on 2026-12-14. This lists the approved character files to train on. Every file below is a committed final in `ROSTER.md` (Committed table); drafts and rejected versions were never committed, so none are here. Use the files at these paths byte-for-byte; the SHA-256 lets you confirm you have the approved bytes.

Rules the trained style must meet: `CHARACTER-RULES.md`. Badges are a separate format (`BADGE-STYLE.md`) and are not in this set.

## Notes for training

- 53 approved files. 49 belong to current POW members; 4 belong to people not in POW or POWX on 2026-12-12 (marked *not current*). They are still approved art in the same style, so they are fine for style training; leave them out only if you want current members alone.
- Most are 1024x1536 (2:3). A few are other portrait sizes; crop or bucket, never stretch.
- 43 sit on black or dark backgrounds, 10 on light grey or white. The rules prefer black, dark neutral or deep purple, so consider captioning the background so the model doesn't learn light backgrounds as the default.
- Several approved finals have a thin gold border (e.g. Juana de Arco, NishXReign, xHoneybeex). Borders are allowed but not wanted by default; caption them too.
- These are real members. Caption by style and content, not by the person, so the model learns the look and not individual faces or outfits (rule 20: copy the artistic language, not the identity).

## Files

| # | Member | File | Size | Mode | Background | Current | SHA-256 |
|---|---|---|---|---|---|---|---|
| 1 | AllFatherFalcon | `characters/allfatherfalcon.png` | 1122x1402 | RGBA | black/dark | yes | `7cee15d69ca3ec895f27bac6f4efaf070a23ac639643a26bc6fec86b9f8b22c3` |
| 2 | Arkyngl | `characters/arkyngl.png` | 1086x1448 | RGBA | black/dark | yes | `5054bf3d3fd2551d28d375471a36b157edba5385e406c70f75b1f5180007c922` |
| 3 | Crazy Fewl | `characters/crazy-fewl.png` | 1086x1448 | RGBA | black/dark | yes | `deac0876ee4f7dc18294dcebedb24bd799c48d7e3cf36d67ffd2671abd25c10b` |
| 4 | DaWG | `characters/dawg.png` | 1024x1536 | RGBA | black/dark | yes | `459a6d1ef0f974d7f22eff6e3ab636d2e0ada48e15cf519c8ec25cfb74695c40` |
| 5 | MrStealYaGrl | `characters/mrstealyagrl.png` | 1214x1295 | RGBA | black/dark | yes | `f9899523f8f7e0f64fe175be1448bec1058359551248249dadd43be970dc76ee` |
| 6 | Ninja Chicken Z | `characters/ninja-chicken-z.png` | 1086x1448 | RGBA | black/dark | not current | `0f00cb9ccf578b77bd93b3d8822b36b7ff027ea4c952a6754a891d136f5d73a2` |
| 7 | RuthlessX | `characters/ruthlessx.png` | 1152x1536 | RGB | black/dark | yes | `0c837622b73dfee6c0a113facb26cf261256cbebe96f3aa4a876c87a449218f3` |
| 8 | WildFG | `characters/wildfg.png` | 1086x1448 | RGBA | black/dark | yes | `c86610686f8b2a6c1c5ea314a53369a942cd06155280e555d293d013f908397d` |
| 9 | xNanoX | `characters/xnanox.png` | 1024x1536 | RGBA | black/dark | yes | `27f1644026e554fd005c4acc74ea41d93536f84951f49591273ee6dc7be7bc61` |
| 10 | Conq86 | `characters/conq86.png` | 1024x1536 | RGB | black/dark | yes | `e74ac004f4dbf888a73bc9ccd745f8b51f4863f1536d3f21b320b39028fea631` |
| 11 | PixelWarlord | `characters/pixelwarlord.png` | 1024x1536 | RGBA | black/dark | yes | `50f3d7b890dd13ebea442506b5ff7f286e82663c3b01df480133134d22b91954` |
| 12 | guardianx91 | `characters/guardianx91.png` | 1086x1448 | RGBA | black/dark | yes | `d7d8663b57e0a00039c35876f5d15dd863f620c7879c9813cfe4e81661da0b84` |
| 13 | 仈仟 | `characters/baqian.png` | 1024x1536 | RGBA | black/dark | not current | `77df56655614f123ff7b13180832749a06e7cfc3b83af2304270cb4b3a280ef7` |
| 14 | Db66 | `characters/db66.png` | 1024x1536 | RGB | black/dark | yes | `071dc3c1db9350f00d1e164dd60631d352c35c489a0cf2f0f17cb842b49cde06` |
| 15 | Creeping-Death | `characters/creeping-death.png` | 1024x1536 | RGBA | black/dark | yes | `a91fa447f0682f0ed2e95d54355ab5b25257a13dfd72c5442c90357d21e3580f` |
| 16 | Kumud | `characters/kumud.png` | 1024x1536 | RGBA | black/dark | yes | `aab8c8ffc5a3cca4a47dcd8c61ae005b24f465b949c06ab3de5d696022255950` |
| 17 | KelGris | `characters/kelgris.png` | 1024x1536 | RGB | black/dark | yes | `e5e38e096d7b6e74f02cba7f15d9c6791d41eed86f0628ad3ef16be9de0f3465` |
| 18 | Hotchoclat | `characters/hotchoclat.png` | 1086x1448 | RGB | black/dark | yes | `52a89c72dbc91d0cd58957d4620b69468f194e77dea7a136ce2b7850ef9fd678` |
| 19 | ŁIØN | `characters/lion.png` | 1024x1536 | RGB | black/dark | yes | `4225366ac8cfaae198bce9e5555c47ea4a6d4602f1ff31e7c33d124e238061cd` |
| 20 | HD4U | `characters/hd4u.png` | 1086x1448 | RGB | black/dark | yes | `255c54b7087dcc84e9928409a14a8bcff6df68f5b881f74590a7598459f1c6ac` |
| 21 | SofaKingFast | `characters/sofakingfast.png` | 1024x1536 | RGBA | black/dark | yes | `f7a953f89d0f807c4ddbae27013c0c56240a6952f51c79e31692eb6977c63fa0` |
| 22 | D-DAY01 | `characters/d-day01.png` | 1024x1536 | RGB | black/dark | yes | `26270462344a4ca4426e1428ef424e555e3f1567be3901c37fcd696854f5eabf` |
| 23 | salem232 | `characters/salem232.png` | 1024x1536 | RGBA | black/dark | yes | `73240bc139155636dadeb1bbf42e457e2911ea237c2c7e93469f5ddaec3d0a73` |
| 24 | MED | `characters/med.png` | 1024x1536 | RGBA | black/dark | yes | `7f29d1b54ffd249c94134fa031c06f1976c03441d9e3ff080abe6e01ade6b920` |
| 25 | DrVenkmanOG | `characters/drvenkmanog.png` | 1024x1536 | RGBA | black/dark | not current | `fec8c5d61344013a7d03ac2927919f6fa0a2f6200c2ac50e868f66cce392737d` |
| 26 | Sarah86 | `characters/sarah86.png` | 1024x1536 | RGBA | black/dark | yes | `497e631184854eaddfc7d04d70ef814df384ed04ce78326140749d3d0ce4de1d` |
| 27 | -Ninefingers- | `characters/-ninefingers-.png` | 1024x1536 | RGB | black/dark | yes | `e85a179152b17c0750ec620ffd59a7ac0e93f56bf4cf81143c96335ef083020e` |
| 28 | ROoKs | `characters/rooks.png` | 1086x1448 | RGBA | black/dark | yes | `a50bd2aaf7bc3e0c2bd900e51345f584c07901c3250181349b3c281f11f29caa` |
| 29 | MTK1928 | `characters/mtk1928.png` | 1024x1536 | RGBA | black/dark | yes | `2b2fcc6fd4741aec88689f591f97ec0558fbe20dcc0f32218969761de47a4a11` |
| 30 | Nez1234 | `characters/nez1234.png` | 1024x1536 | RGBA | black/dark | yes | `6679bf240da9b4a864bab535f514a1691f1916fa58fb63cfb0c9cd96e53dbe64` |
| 31 | PigRoastKing | `characters/pigroastking.png` | 1024x1536 | RGBA | black/dark | yes | `5bca073b95ed6f2b090e701cbbfba7baac700bb4801ce90ec46c04d1611ae5fb` |
| 32 | Milman29 | `characters/milman29.png` | 1086x1448 | RGB | black/dark | not current | `a5c6acc685cfd145a00ea19881bc372846f2c220f517ee8ec8dd205ddcc7eaaa` |
| 33 | ScatCat | `characters/scatcat.png` | 1024x1536 | RGB | black/dark | yes | `81a6b8cee6a4376edab872cd6ea7640d5c3ae3e3880fd9fbb15fab0bd330eef5` |
| 34 | M0rax | `characters/m0rax.png` | 1122x1402 | RGB | light grey/white | yes | `08a7505028ad36f95b7138f8dd84b193265fc6ec5877c8589a82684a3cd4a78c` |
| 35 | Jurassic69 | `characters/jurassic69.png` | 1024x1536 | RGBA | black/dark | yes | `6c6921cd753dee4356c1a46f836321794218569ddc0b74d49f04ced845a73272` |
| 36 | x Q x | `characters/x-q-x.png` | 1024x1536 | RGB | black/dark | yes | `a1377a2a7178b79c1befdd6b8964bd45390ba2d3ba610c06c190f583347ee243` |
| 37 | Syd Smith II | `characters/syd-smith-ii.png` | 1024x1536 | RGB | light grey/white | yes | `bf447c3ba3d03b37b85b63e1a327e2ce0e33761e627cf1742f19ff97adc88500` |
| 38 | zombie slayer1 | `characters/zombie-slayer1.png` | 1024x1536 | RGB | light grey/white | yes | `0e52de1b680bff9c4dcdebc0121fbb661d35dc7094452fbd5e1caf644552ffca` |
| 39 | PRIDE9 | `characters/pride9.png` | 1024x1536 | RGB | light grey/white | yes | `4baf566c9cc0710d7c363211656c5d6dbe3a0d1a84003ff4902b62f695b072d6` |
| 40 | Ace ¥ | `characters/ace-yen.png` | 1024x1536 | RGB | light grey/white | yes | `9d75a28951861e2418c6435f34bd2d61e84897792378cb19bca2b924438bd518` |
| 41 | SpeedB | `characters/speedb.png` | 1024x1536 | RGB | light grey/white | yes | `4ca015f18b55377d896bad319ee6698e0d279543313d894ee62160c6a739712d` |
| 42 | WoT | `characters/wot.png` | 1024x1536 | RGB | light grey/white | yes | `748dfb89898966d37fff4a95cd0725eb67c3f4cc74328500fd1bf8902ad9b534` |
| 43 | Staton | `characters/staton.png` | 1024x1536 | RGB | light grey/white | yes | `ac71bf48747622401564c0dd4175208bb244eb134217f95d4b2b6283e1459b91` |
| 44 | Dontbotherme | `characters/dontbotherme.png` | 1024x1536 | RGBA | black/dark | yes | `481a925cff50622feb51cf019a8577e8332d89285772c397401c31180895be5a` |
| 45 | Jessiebug1986 | `characters/jessiebug1986.png` | 1024x1536 | RGB | light grey/white | yes | `238e316e2dc621fe5d4e500aff2ddc2270a27ea06379a635405c53811fe3dcc4` |
| 46 | RD5002 | `characters/rd5002.png` | 1024x1536 | RGB | light grey/white | yes | `f3a154dc080318956807a6a8fe2083e33386e3b0d2ae95e5c0aa76930635b6ea` |
| 47 | Ahmad mag | `characters/ahmad-mag.png` | 1024x1536 | RGBA | black/dark | yes | `acb33aabd29c4803ab49aa1108d6b076975a75ee8ef706a01b77b12aa0fba961` |
| 48 | RODxOxD | `characters/rodxoxd.png` | 1024x1536 | RGBA | black/dark | yes | `77c361baadf0ddc32be9bdf11f2428e3bf1437ee21084d7b91b1e8b54c84d0ad` |
| 49 | Juana de Arco | `characters/juana-de-arco.png` | 1024x1536 | RGB | black/dark | yes | `8b3c0fbc671765e93461c3e45ce7a5e6de6ec9f433a3d9fc42cf7e2a9c0cbcc8` |
| 50 | NishXReign | `characters/nishxreign.png` | 1024x1536 | RGB | black/dark | yes | `12ada4b1b58b01f096bfb6bd83dc7d235297fabd08d804eec54ef3cb9db0d4cf` |
| 51 | xHoneybeex | `characters/xhoneybeex.png` | 1024x1536 | RGB | black/dark | yes | `6725b962c4541cb05062b96d3ead85575fdbf9bd1508e28f9d273d7b03fcd5ca` |
| 52 | StetsonSuave | `characters/stetsonsuave.png` | 1024x1536 | RGB | black/dark | yes | `dff35f6468127e7f6a842c885537e2730886e91dcb1c199cea92affe2569233e` |
| 53 | Queen Bee | `characters/queen-bee.png` | 1024x1536 | RGB | black/dark | yes | `b1ae9fa068846d5ee259b8f7446a4813c0585cb4dfedc05c4cc425d9e837e523` |
