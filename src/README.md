# rocketbox-threejs

Load the [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)
avatars, converted to optimised glTF, in three.js: face shapes by name,
clips on the Biped skeleton with crossfades and in-place walking, detail
levels by distance, and safe disposal of shared GPU resources.

```bash
npm install rocketbox-threejs three
```

```ts
import { loadAvatar } from 'rocketbox-threejs';

const avatar = await loadAvatar({ id: 'Female_Adult_01', lod: 'mid', baseUrl: '/avatars' });
scene.add(avatar.scene);
avatar.setMorph('AK_44_MouthSmileLeft', 0.8);
```

The package holds the loader only. The `.glb` files (115 avatars, in the
levels `high`, `mid`, `low` and `full`) are published as zips on the
[releases page](https://github.com/ch-bas/rocketbox-threejs/releases); copy
the ones you need to your own host. `three` r160 or later is a peer
dependency; `@types/three` is an optional one for TypeScript users.

- [README and quick start](https://github.com/ch-bas/rocketbox-threejs#readme)
- [API reference](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/api.md)
- [Wiki](https://github.com/ch-bas/rocketbox-threejs/wiki)

The loader is MIT licensed ([LICENSE](LICENSE)). The avatars are
Microsoft's, MIT License, Copyright (c) 2020 Microsoft; ship their licence
with the files. This project is not affiliated with or endorsed by Microsoft.
